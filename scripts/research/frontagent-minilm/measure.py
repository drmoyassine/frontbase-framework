"""Instrument stock or modified INT8 MiniLM in a disposable CPU session."""

import sys, os, hashlib, re, gc, time
from pathlib import Path
import json

coverage = Path(os.environ.get("COVERAGE_LAB", "../sprint30b1")).resolve()
sys.path.insert(1, str(coverage))
from retrieve1 import read, refsets, lib, np, words, unit, lookup, gate, decide, view, mask, guard
import onnx
from onnx import numpy_helper as nh

stock_sha = "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
tok_sha = "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"
refs = sum(refsets[:-1], []) + read(coverage / "cards.json")
n = len(refs)
assert n == 912


def bank(name):
    if name == "challenge":
        return refsets[-1]
    return read((coverage if name in ("transfer", "checkset") else Path.cwd()) / (name + "-keys.json"))


def blind(rows):
    return [{k: r[k] for k in ("q", "labels", "source")} for r in rows]


def clean(q):
    assert not set(map(lambda r: mask(r["q"]), refs)) & {mask(r["q"]) for r in q}
    assert all(set(r) == {"q", "labels", "source"} for r in q)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def get_graph():
    guard()
    p = (lib.p / "mini.onnx").read_bytes()
    assert digest(p) == stock_sha
    return onnx.load_from_string(p)


def tracing(g):
    for i in range(5):
        name = f"/encoder/layer.{i}/output/LayerNorm/Add_1_output_0"
        g.graph.output.append(
            onnx.helper.make_tensor_value_info(name, onnx.TensorProto.FLOAT, [1, "seq", 384])
        )
    return g


def head_graph():
    g = get_graph()
    for i in range(6):
        name = f"/encoder/layer.{i}/attention/self/Reshape_3_output_0"
        assert any(name in node.output for node in g.graph.node)
        g.graph.output.append(
            onnx.helper.make_tensor_value_info(name, onnx.TensorProto.FLOAT, [1, "seq", 384])
        )
    return g


def extract(g, rows):
    """Same two input encodings, offsets and five active slots as 3.0B.1."""
    guard()
    blob = g.SerializeToString()
    onnx.checker.check_model(g)
    print("graph", digest(blob)[:16], len(g.graph.output), flush=True)
    tok = lib.p / "mini.tokenizer.json"
    assert digest(tok.read_bytes()) == tok_sha
    tokenizer = lib.tokenizers.Tokenizer.from_file(str(tok))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    opt = lib.ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    rt = lib.ort.InferenceSession(blob, opt, providers=["CPUExecutionProvider"])
    del blob
    hiddens = len(rt.get_outputs())
    z = np.empty((hiddens, len(rows), 5, 384), np.float32)
    ms = []
    for row, item in enumerate(rows):
        guard()
        start = time.perf_counter()
        for style in (0, 1):
            q = re.sub(r"\d+", "7" if style else "some", item["q"]).lower()
            enc = tokenizer.encode(q)
            ids = np.array([enc.ids], np.int64)
            assert ids.shape[1] < 128
            h = rt.run(
                None,
                {
                    "input_ids": ids,
                    "attention_mask": np.ones_like(ids),
                    "token_type_ids": np.zeros_like(ids),
                },
            )
            states = np.stack([y[0] for y in h])
            if style == 0:
                ix = [
                    i
                    for i, (a, b) in enumerate(enc.offsets)
                    if q[a:b] == "some" and (b == len(q) or not q[b].isalpha())
                ]
                assert len(ix) >= 2
                z[:, row, :3] = states[:, [ix[0], ix[1], ix[-1]]]
            else:
                ix = [i for i, (a, b) in enumerate(enc.offsets) if q[a:b] == "7"]
                assert len(ix) in (2, 3)
                toks = enc.tokens
                cuts = [i + 1 for i, t in enumerate(toks[:-3]) if t in (".", "!", "?", ":")]
                cut = max(cuts) if cuts else min(ix[-1] + 1, len(toks) - 3)
                goal = states[:, cut:-1].mean(axis=1)
                z[:, row, 3] = goal
                z[:, row, 4] = goal - states[:, 1:cut].mean(axis=1)
        ms.append((time.perf_counter() - start) * 1000)
        if row % 400 == 399:
            print("encoded", row + 1, "free MiB", lib.low, flush=True)
    del rt
    gc.collect()
    assert np.isfinite(z).all()
    print("encoder median ms", round(float(np.median(ms)), 3), "min free", lib.low, flush=True)
    return z, ms


def lexical(q, refs=refs):
    clean(q)
    n = len(refs)
    guard()

    def sim(x):
        return x @ x[:n].T

    return {"words": sim(lib.lex([mask(r["q"]) for r in refs + q])), "position": sim(words(refs + q))}


def predict(q, x, k, refs=refs):
    n = len(refs)
    assert x.shape == (n + len(q), 5, 384)
    y = unit(x - x[:n].mean(0))

    def sim(i):
        return y[:, i] @ y[:n, i].T

    ks = dict(k, nums=(sim(0) + sim(1) + sim(2)) / 3, goal=sim(3), delta=sim(4))
    ops, _ = lookup(refs, q, view(ks, "position words nums"))
    _, weights = lookup(refs, q, view(ks, "goal delta position words nums"))
    return decide(q, ops, gate(refs, weights, "prior"), 0.44)


def scores(keys, preds):
    pairs = list(zip(keys, preds, strict=True))
    y = [sum(r["key"] == p["pick"] and r["group"] == g for r, p in pairs) for g in range(4)]
    return y


def display(tag, keys, preds):
    y = scores(keys, preds)
    print(
        tag,
        y,
        sum(y),
        "top1",
        sum(
            r["key"] == (p["rank"].split("|")[0] if isinstance(p["rank"], str) else p["rank"][0])
            for r, p in zip(keys, preds)
        ),
        "false abstain",
        sum(r["key"] != "unknown" and p["pick"] == "unknown" for r, p in zip(keys, preds)),
        flush=True,
    )


def trace():
    keys = bank("challenge")
    q = blind(keys)
    k = lexical(q)
    z, ms = extract(tracing(get_graph()), refs + q)
    # Disk cache contains hidden states of the development set only.
    np.save("trace.npy", z)
    for i, x in enumerate(z):
        display("layer" + str((i + 5) % 6), keys, predict(q, x, k))


if __name__ == "__main__":
    trace()
