"""MiniLM views of a request, its premises and its requested outcome."""

import os, sys, re, json, time, gc
from pathlib import Path

opt = Path(os.environ["OPT_LAB"])
sys.path.insert(0, str(opt))
from sweep import B, development, guard, get_graph, digest, stock_sha, lib, read, refs, n, np, blind, nh
from measure import tok_sha, onnx, clean

cache = Path("cache")
cache.mkdir(exist_ok=True)
dev = development() + read(opt / "reserved-keys.json")
assert len(dev) == 1760 and n == 912


def split(text):
    s = re.sub(r"\d+", "7", text.lower()).strip()
    cuts = [m.end() for m in re.finditer(r"[.!?:]\s+", s)]
    if not cuts:
        cuts = [
            m.start()
            for m in re.finditer(r"\b(?:how (?:many|much|long)|what|find|give|determine|compute)\b", s)
            if m.start() > 1
        ]
    if not cuts:
        return s, s
    return s[: cuts[-1]].strip(), s[cuts[-1] :].strip()


def contrasts(rows):
    groups = {}
    for i, r in enumerate(rows):
        a, b = split(r["q"])
        groups.setdefault(a, []).append(i)
    return [
        (i, j)
        for ix in groups.values()
        for i in ix
        for j in ix
        if rows[i]["key"] != "unknown" and rows[j]["key"] == "unknown"
    ]


def channel(z, mode):
    # Estimate effect sizes exclusively on the 912 references. Standardize across channels.
    assert z.shape[0] == n
    pairs = contrasts(refs)
    assert len(pairs) >= 8
    i, j = np.array(pairs).T
    group = np.array([r["key"] for r in refs])
    if mode == "contrast":
        delta = z[j] - z[i]
        e = np.abs(delta.mean(0)) / (delta.std(0) + 1e-5)
    elif mode == "operation":
        ok = group != "unknown"
        v = z[ok]
        c = np.stack([z[group == k].mean(0) for k in sorted(set(group[ok]))])
        e = c.std(0) / (v.std(0) + 1e-5)
    else:
        raise ValueError(mode)
    return (e - e.mean()) / (e.std() + 1e-8)


def direction(x, mode):
    # [numbers 1/2/last, premise in context, request in context, request minus premise,
    # separate premise, separate request, aligned and unaligned request tokens, local numeric links]
    assert len(x) == n
    support = channel(x[:, 5], "contrast")
    op = channel(x[:, [0, 1, 2]].mean(1), "operation")
    if mode == "joint":
        signal = (support + op) / 2
    elif mode == "contrast":
        signal = support
    elif mode == "independent":
        signal = (channel(x[:, 7] - x[:, 6], "contrast") + op) / 2
    elif mode == "operation":
        signal = op
    else:
        raise ValueError(mode)
    return np.clip(signal, -2, 2).astype(np.float32)


def norm_gain(mode, strength, shuffle):
    if not strength:
        return np.ones(384, dtype=np.float32)
    v = direction(np.load(cache / "dev-stock.npy", mmap_mode="r")[:n], mode)
    if shuffle:
        v = np.random.default_rng(33104).permutation(v)
    return np.exp(v * strength)


def graph(att=0, mode="joint", strength=0, shuffle=False):
    g = get_graph()
    names = {t.name: t for t in g.graph.initializer}
    before = {k: digest(v.SerializeToString()) for k, v in names.items()}
    changed = {}

    def apply(name, gain):
        t = names[name]
        x = nh.to_array(t)
        y = x * gain
        if x.dtype == np.int8:
            assert x.shape == (384, 384)
            y = np.rint(y)
            assert y.min() >= -127 and y.max() <= 127
        else:
            assert x.shape == (384,) and x.dtype == np.float32
        y = y.astype(x.dtype)
        assert np.isfinite(y).all()
        changed[name] = int((x != y).sum())
        t.CopyFrom(nh.from_array(y, name))

    if att:
        heads = np.load(B / "heads.npy", mmap_mode="r")
        for layer in [3, 5]:
            x = heads[layer, :n]
            z = channel(x[:, 4], "contrast") if layer == 3 else channel(x[:, :3].mean(1), "operation")
            a = z.reshape(12, 32).mean(1)
            v = np.clip((a - a.mean()) / (a.std() + 1e-8), -1.5, 1.5)
            if shuffle:
                v = np.random.default_rng(33104 + layer).permutation(v)
            node = next(
                k
                for k in g.graph.node
                if k.name == f"/encoder/layer.{layer}/attention/output/dense/MatMul_quant"
            )
            assert not nh.to_array(names[node.input[3]]).any()
            apply(node.input[1], (1 + att * v).repeat(32)[:, None])
    if strength:
        apply("encoder.layer.5.output.LayerNorm.weight", norm_gain(mode, strength, shuffle))
    assert set(changed) == {k for k, v in names.items() if digest(v.SerializeToString()) != before[k]}
    assert all(v > 0 for v in changed.values())
    return g, changed


def encode(rows, spec):
    guard()
    g, changed = graph(**spec)
    onnx.checker.check_model(g)
    raw = g.SerializeToString()
    del g
    meta = dict(sha=digest(raw), changes=changed, spec=spec)
    print(meta, flush=True)
    tk = lib.p / "mini.tokenizer.json"
    assert digest(tk.read_bytes()) == tok_sha
    tok = lib.tokenizers.Tokenizer.from_file(str(tk))
    tok.no_padding()
    tok.no_truncation()
    options = lib.ort.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    runtime = lib.ort.InferenceSession(raw, options, providers=["CPUExecutionProvider"])
    del raw

    def run(q):
        t = tok.encode(q)
        ids = np.array([t.ids], dtype=np.int64)
        assert 2 < ids.shape[1] < 128
        h = runtime.run(
            None,
            dict(input_ids=ids, attention_mask=np.ones_like(ids), token_type_ids=np.zeros_like(ids)),
        )[0][0]
        return t, h

    def norm(a):
        return a / np.maximum(1e-8, np.linalg.norm(a, axis=-1, keepdims=True))

    def weighted(a, w):
        return w @ a / max(1e-8, w.sum())

    z = np.empty((len(rows), 12, 384), np.float32)
    times = []
    for i, r in enumerate(rows):
        guard()
        start = time.perf_counter()
        a, b = split(r["q"])
        q = re.sub(r"\d+", "some", r["q"].lower())
        t, h = run(q)
        ix = [
            k
            for k, (s, e) in enumerate(t.offsets)
            if q[s:e] == "some" and (e == len(q) or not q[e].isalpha())
        ]
        assert len(ix) in (2, 3), q
        z[i, :3] = h[[ix[0], ix[1], ix[-1]]]
        # Two local spans preserve operand order independently of the requested output.
        for k, j in enumerate([ix[0], ix[-1]], 10):
            z[i, k] = h[max(1, j - 2) : min(len(h) - 1, j + 4)].mean(0)
        q = re.sub(r"\d+", "7", r["q"].lower())
        t, h = run(q)
        end = (
            next((k for k, (s, e) in enumerate(t.offsets) if s >= len(a) and e > s), 1) if a != b else 1
        )
        body = h[1:end] if end > 1 else h[1:-1]
        goal = h[end:-1]
        assert len(body) and len(goal)
        z[i, 3] = body.mean(0)
        z[i, 4] = goal.mean(0)
        z[i, 5] = z[i, 4] - z[i, 3]
        f = run(a)[1][1:-1]
        u = run(b)[1][1:-1]
        z[i, 6] = f.mean(0)
        z[i, 7] = u.mean(0)
        affinity = (norm(u) @ norm(f).T).max(axis=1)
        z[i, 8] = weighted(u, np.exp(3 * affinity))
        z[i, 9] = weighted(u, np.exp(-3 * affinity))
        times.append((time.perf_counter() - start) * 1000)
        if (i + 1) % 500 == 0:
            print("rows", i + 1, "minimum free MiB", lib.low, flush=True)
    runtime = None
    gc.collect()
    assert np.isfinite(z).all() and digest((lib.p / "mini.onnx").read_bytes()) == stock_sha
    meta.update(free=lib.low, median_ms=round(float(np.median(times[n:] or times)), 4))
    return z, meta


def execute(prefix, q, spec):
    clean(q)
    z, meta = encode(blind(refs) + q, spec)
    np.save(cache / (prefix + ".npy"), z)
    (cache / (prefix + ".json")).write_text(json.dumps(meta))
    print(prefix, "done", meta, flush=True)


if __name__ == "__main__":
    print("paired refs", len(contrasts(refs)), flush=True)
    key = sys.argv[1]
    execute("dev-" + key, blind(dev), dict(att={"stock": 0, "amplify": 0.20, "suppress": -0.20}[key]))
