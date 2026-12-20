"""Weight edits for the six-layer MiniLM encoder. All ONNX copies live in memory."""

from measure import (
    bank,
    blind,
    np,
    n,
    refs,
    lexical,
    predict,
    display,
    extract,
    get_graph,
    nh,
    digest,
    Path,
    guard,
    lib,
    sys,
    head_graph,
)
from directions import geometry, transform
import csv


def attention_weights(layer, mode, amount, shuffle):
    # One number per attention head. Prefer heads whose states differ by task.
    z = np.load("heads.npy", mmap_mode="r")[layer]
    _, means, var, _ = geometry(z, mode)
    ratio = (means**2).mean((0, 1)).reshape(12, 32).mean(1) / var.reshape(12, 32).mean(1)
    centered = (ratio - ratio.mean()) / (ratio.std() + 1e-10)
    gain = 1 + amount * np.clip(centered / 1.5, -1, 1)
    if shuffle:
        gain = np.random.default_rng(703 + layer).permutation(gain)
    return gain.repeat(32)


def edit(norm=0, attention=0, start=0, end=6, mode="scale", shuffle=False):
    g = get_graph()
    before = {a.name: digest(a.SerializeToString()) for a in g.graph.initializer}
    changes = {}

    def apply(name, gain):
        tensor = next(t for t in g.graph.initializer if t.name == name)
        old = nh.to_array(tensor)
        if old.dtype == np.int8:
            assert old.shape == (384, 384) and old.min() >= -64 and old.max() <= 64
            new = np.rint(old * gain[:, None])
            assert np.max(np.abs(new)) <= 127
        else:
            assert old.shape == (384,) and old.dtype == np.float32
            new = old * gain
        new = new.astype(old.dtype)
        assert np.isfinite(new).all()
        changes[name] = int((new != old).sum())
        tensor.CopyFrom(nh.from_array(new, name))

    if norm:
        stock = np.load("trace.npy", mmap_mode="r")[0, :n]
        gain = transform(stock, "scale", norm, shuffle)
        apply("encoder.layer.5.output.LayerNorm.weight", gain)
        apply("encoder.layer.5.output.LayerNorm.bias", gain)
    if attention:
        for i in range(start, end):
            name = f"/encoder/layer.{i}/attention/output/dense/MatMul_quant"
            node = next(v for v in g.graph.node if v.name == name)
            assert not nh.to_array(next(t for t in g.graph.initializer if t.name == node.input[3])).any()
            apply(node.input[1], attention_weights(i, mode, attention, shuffle))
    assert set(changes) == {
        t.name for t in g.graph.initializer if digest(t.SerializeToString()) != before[t.name]
    }
    return g, changes


def evaluate(tag, config, keys, folder="dev"):
    q = blind(keys)
    k = lexical(q)
    g, changed = edit(**config)
    gid = digest(g.SerializeToString())
    print(tag, "changed", sum(changed.values()), "in", len(changed), flush=True)
    states, ms = extract(g, refs + q)
    del g
    x = states[0]
    pred = predict(q, x, k)
    if folder == "dev" and not config.get("attention"):
        # Confirm the fast output-screen calculation against a real graph run.
        raw = np.load("trace.npy", mmap_mode="r")[0]
        y = (
            raw * transform(raw[:n], "scale", config["norm"], config.get("shuffle", False))
            if config.get("norm")
            else raw
        )
        print("max activation difference", abs(x - y).max())
        assert np.allclose(x, y, atol=0.0002)
        assert [v["pick"] for v in predict(q, y, k)] == [v["pick"] for v in pred]
    display(tag, keys, pred)
    rows = []
    for i, (r, v, p) in enumerate(zip(keys, q, pred, strict=True)):
        assert set(p["rank"]) == set(v["labels"]) - {"unknown"} and p["pick"] in v["labels"]
        assert r["source"] == v["source"]
        rows.append(
            dict(
                i=i,
                source=v["source"],
                pick=p["pick"],
                rank="|".join(p["rank"]),
                missing=p["missing"],
                ms=round(ms[n + i], 4),
            )
        )
    root = Path(folder)
    root.mkdir(exist_ok=True)
    with (root / (tag + ".csv")).open("w", encoding="utf8", newline="") as f:
        out = csv.DictWriter(f, fieldnames=rows[0].keys())
        out.writeheader()
        out.writerows(rows)
    with (root / (tag + ".json")).open("w", encoding="utf8") as f:
        import json

        json.dump(dict(variant=tag, sha256=gid, config=config, changes=changed, min_free=lib.low), f)
    return pred


first = dict(
    stock={},
    scale=dict(norm=1),
    scale_random=dict(norm=1, shuffle=True),
    heads=dict(attention=0.35),
    opposite=dict(attention=-0.35),
    missing=dict(attention=0.35, mode="missing"),
    late=dict(attention=0.45, start=3),
    early=dict(attention=0.45, end=3),
)
if __name__ == "__main__":
    if sys.argv[1:] == ["probe"]:
        x, _ = extract(head_graph(), refs)
        np.save("heads.npy", x[1:])
    else:
        for name in sys.argv[1:]:
            evaluate(name, first[name], bank("challenge"))
