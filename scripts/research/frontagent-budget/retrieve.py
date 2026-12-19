"""Memory-only retrieval. No model or label-determined embedding update."""

from pathlib import Path
import os, sys, ctypes, json, re, hashlib, time, csv
from collections import Counter

os.environ["OPENBLAS_NUM_THREADS"] = "1"
if os.environ.get("B_DEPS"):
    sys.path.insert(0, os.environ["B_DEPS"])
import numpy as np, onnxruntime as ort, tokenizers

p = Path(os.environ.get("B_MODELS", "../frontagent-suite/models"))
low = 10**6


def guard():
    global low
    if os.name == "nt":
        b = (ctypes.c_uint64 * 8)()
        b[0] = 64
        assert ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(b))
        free = b[2] // 1048576
    else:
        free = os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") // 1048576
    low = min(low, free)
    if low < 2304:
        raise RuntimeError("RAM guard")


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-10)


def encode(qs):
    guard()
    cache = Path("slots-" + hashlib.sha256(json.dumps(qs).encode()).hexdigest()[:16] + ".npz")
    if cache.exists():
        with np.load(cache) as data:
            return data["x"], data["ms"]
    assert (
        hashlib.sha256((p / "mini.onnx").read_bytes()).hexdigest()
        == "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
    )
    tok = tokenizers.Tokenizer.from_file(str(p / "mini.tokenizer.json"))
    tok.no_padding()
    tok.no_truncation()
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    rt = ort.InferenceSession(str(p / "mini.onnx"), opt, providers=["CPUExecutionProvider"])
    z = []
    ms = []
    for q in qs:
        guard()
        start = time.perf_counter()
        enc = tok.encode(q)
        ids = np.asarray([enc.ids], dtype=np.int64)
        assert ids.shape[1] <= 128
        h = rt.run(
            None,
            {"input_ids": ids, "attention_mask": np.ones_like(ids), "token_type_ids": np.zeros_like(ids)},
        )[0][0]
        slots = [
            m.span() for m in re.finditer("some", q) if m.end() == len(q) or not q[m.end()].isalpha()
        ]
        nums = np.array([i for i, (a, b) in enumerate(enc.offsets) if (a, b) in slots])
        assert len(nums) >= 2
        z.append(
            [
                h.mean(0),
                h[nums[0]],
                h[nums[1]],
                h[nums[-1]],
                h[nums[-1] + 1 : -1].mean(0) if len(h) > nums[-1] + 2 else h[-1],
            ]
            + [h[min(len(h) - 1, max(0, i + j))] for i in (nums[0], nums[1], nums[-1]) for j in (-1, 1)]
        )
        ms.append(1000 * (time.perf_counter() - start))
    del rt
    np.savez(cache, x=z, ms=ms)
    return np.array(z), np.array(ms)


def lex(qs):
    mat = []
    for q in qs:
        t = re.findall("[a-z]+", q.lower())
        mat.append(Counter(" ".join(t[i : i + k]) for k in (1, 2) for i in range(len(t) - k + 1)))
    m = np.zeros((len(mat), 8192), np.float32)
    for i, v in enumerate(mat):
        for word, n in v.items():
            m[i, int(hashlib.sha256(word.encode()).hexdigest()[:8], 16) % m.shape[1]] += n
    return unit(m)


def features(rows):
    qs = [re.sub(r"\d+", "some", r["q"]).lower() for r in rows]
    z, ms = encode(qs)
    return z, lex(qs), ms


def kernels(s, t):
    z, l, _ = s
    zz, ll, _ = t
    a = np.concatenate((z, zz))
    n = len(z)
    x = unit(a - a[:n].mean(0))

    def sim(x):
        return x @ x[:n].T

    return {
        "base": sim(unit(a[:, 0])),
        "mean": sim(x[:, 0]),
        "nums": sum(sim(x[:, i]) for i in (1, 2, 3)) / 3,
        "end": sim(x[:, 4]),
        "around": sum(sim(x[:, i]) for i in range(5, 11)) / 6,
        "words": sim(np.vstack((l, ll))),
    }


def rank(support, questions, k, reg=None):
    # No test-set statistics. Similarity discounts redundant reference examples.
    n = len(support)
    guard()
    if reg:
        sims = np.linalg.solve(k[:n] + reg * np.eye(n), k[n:].T).T
    else:
        sims = k[n:]
    names = sorted(set(r["key"] for r in support))
    refs = np.asarray([r["key"] for r in support])
    scores = np.stack(
        [sims[:, refs == v].sum(1) if reg else sims[:, refs == v].max(1) for v in names], axis=1
    )
    return [
        sorted([(v, float(a[names.index(v)])) for v in r["labels"]], key=lambda kv: -kv[1])
        for r, a in zip(questions, scores)
    ]


def recipes(k):
    yield "nearest", k["base"], None
    yield "mean", k["mean"], 0.2
    yield "numbers", k["nums"], 0.2
    yield "lex", k["words"], 0.2
    mix = (k["mean"] + k["nums"] + k["words"] + k["end"]) / 4
    yield "mix", mix, 0.2
    yield "mix2", mix, 0.025
    yield "mix3", mix * 0.7 + 0.3 * k["nums"], 0.1
    yield "mix4", mix * 0.6 + 0.4 * k["words"], 0.1
    for i, keys in enumerate(
        [
            "nums around",
            "nums words",
            "nums words around",
            "nums words words around end",
            "nums around mean words end",
            "words words around",
            "nums nums words words around",
        ]
    ):
        a = keys.split()
        v = sum(k[name] for name in a) / len(a)
        yield "slot" + str(i), v, 0.15
        yield "square" + str(i), v + 0.3 * v**2, 0.08


def scores(rows, preds):
    return [
        sum(p == r["key"] for r, p in zip(rows, preds, strict=True) if r["group"] == i) for i in range(4)
    ]


def run(s, q):
    a, b = features(s), features(q)
    print("ref/query", len(s), len(q), "encoder median ms", round(np.median(b[2]), 2), "low", low)
    for name, k, reg in recipes(kernels(a, b)):
        guard()
        yield name, rank(s, q, k, reg)


if __name__ == "__main__":
    d = json.load(open("valid.json"))
    s = [r for k in ("probe", "tune", "validation", "exam") for r in d[k]]
    q = d["confirm"]
    for name, z in run(s, q):
        y = scores(q, [v[0][0] for v in z])
        print(name, y, sum(y))
