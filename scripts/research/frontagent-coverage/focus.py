"""Separate final request and evidence features. Fixed MiniLM token states."""

import re, hashlib, time
from pathlib import Path
from retrieve1 import (
    np,
    lib,
    guard,
    unit,
    view,
    lookup,
    gate,
    decide,
    stats,
    make_kernel,
    features,
    combine,
    read,
    refsets,
)


def extract(rows):
    guard()
    text = [r["q"].lower() for r in rows]
    # Keep numbers semantically neutral, and bind slots by character offsets.
    qs = [re.sub(r"\d+", "7", q) for q in text]
    cache = Path("focus-" + hashlib.sha256("\n".join(qs).encode()).hexdigest()[:20] + ".npz")
    if cache.exists():
        with np.load(cache) as data:
            return data["z"], data["ms"]
    model = lib.p / "mini.onnx"
    tok = lib.p / "mini.tokenizer.json"
    assert (
        hashlib.sha256(model.read_bytes()).hexdigest()
        == "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
    )
    assert (
        hashlib.sha256(tok.read_bytes()).hexdigest()
        == "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"
    )
    tokenizer = lib.tokenizers.Tokenizer.from_file(str(tok))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    opt = lib.ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    rt = lib.ort.InferenceSession(str(model), opt, providers=["CPUExecutionProvider"])
    z = []
    times = []
    for q in qs:
        guard()
        start = time.perf_counter()
        enc = tokenizer.encode(q)
        ids = np.array([enc.ids], np.int64)
        assert ids.shape[1] < 128
        h = rt.run(
            None,
            {"input_ids": ids, "attention_mask": np.ones_like(ids), "token_type_ids": np.zeros_like(ids)},
        )[0][0]
        ix = [i for i, (a, b) in enumerate(enc.offsets) if q[a:b] == "7"]
        assert len(ix) in (2, 3)
        # Isolate a question or request after the final internal boundary.
        toks = enc.tokens
        cuts = [i + 1 for i, t in enumerate(toks[:-3]) if t in (".", "!", "?", ":")]
        cut = max(cuts) if cuts else min(ix[-1] + 1, len(toks) - 3)
        goal = h[cut:-1].mean(0)
        facts = h[1:cut].mean(0)
        axis = [h[ix[0]], h[ix[1]], h[ix[-1]]]
        z.append(
            [
                goal,
                facts,
                goal - facts,
                h[cut : cut + 3].mean(0),
                h[-4:-1].mean(0),
                *axis,
                *[h[i + 1] for i in (ix[0], ix[1], ix[-1])],
                *[h[i - 1] for i in (ix[0], ix[1], ix[-1])],
            ]
        )
        times.append(1000 * (time.perf_counter() - start))
    del rt
    assert np.isfinite(z).all()
    np.savez(cache, z=z, ms=times)
    return np.array(z), np.array(times)


def focus(s, q):
    n = len(s[0])
    z = np.concatenate([s[0], q[0]])
    x = unit(z - z[:n].mean(0))

    def sim(ix):
        return sum(x[:, i] @ x[:n, i].T for i in ix) / len(ix)

    return dict(
        goal=sim([0]),
        facts=sim([1]),
        delta=sim([2]),
        ask=sim([3, 4]),
        slot=sim([5, 6, 7]),
        unit=sim([8, 9, 10]),
        priorword=sim([11, 12, 13]),
    )


def augmented(s, q):
    rep = [features(r) for r in s]
    query = features(q)
    ext = [extract(r) for r in s]
    test = extract(q)
    k = make_kernel(sum(s, []), q, combine(rep), query)
    k.update(focus(combine(ext), test))
    return k, query[2] + test[1]


def dev(refs, q):
    k, ms = augmented(refs, q)
    s = sum(refs, [])
    print("support", len(s), "questions", len(q), "median ms", np.median(ms))
    for expr in [
        "position words nums",
        "goal",
        "ask",
        "delta",
        "slot unit priorword",
        "goal ask delta",
        "slot goal words",
        "position words nums slot unit priorword",
        "slot unit goal ask position",
        "goal ask delta facts position words nums",
        "slot goal unit words position around nums",
    ]:
        v = view(k, expr)
        z, a = lookup(s, q, v)
        output = decide(q, z, gate(s, a, "signed"), 0.4)
        print(expr, end=" ")
        stats(q, output)


if __name__ == "__main__":
    for extra in [[], [read("cards.json")]]:
        dev(refsets[:-1] + extra, refsets[-1])
        dev(refsets + extra, read("second-keys.json"))
