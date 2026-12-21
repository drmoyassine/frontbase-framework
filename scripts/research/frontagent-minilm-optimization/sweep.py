"""One INT8 MiniLM at a time. Reference-only weight edits, frozen 3.0B.2 scorer."""

import os, sys, csv, json, gc
from pathlib import Path

B = Path(os.environ.get("EDIT_LAB", "../sprint30b2")).resolve()
sys.path.insert(0, str(B))
from measure import (
    refs,
    n,
    lib,
    np,
    nh,
    bank,
    blind,
    get_graph,
    digest,
    read,
    guard,
    extract,
    tracing,
    clean,
    stock_sha,
)
from directions import geometry, transform


def table(file):
    with open(file, encoding="utf8") as f:
        return list(csv.DictReader(f))


def save(file, rows):
    with open(file, "w", encoding="utf8", newline="") as f:
        out = csv.DictWriter(f, fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)


def development():
    x = bank("challenge") + bank("transfer") + bank("checkset") + read(B / "fresh-keys.json")
    assert len(x) == 1360
    return x


def gain(layer, kind, shuffle):
    a = np.load(B / "heads.npy", mmap_mode="r")[layer]
    _, c, v, _ = geometry(a, kind)
    r = (c**2).mean((0, 1)).reshape(12, 32).mean(1) / v.reshape(12, 32).mean(1)
    g = np.clip((r - r.mean()) / (r.std() + 1e-10) / 1.5, -1, 1)
    if shuffle:
        g = np.random.default_rng(703 + layer).permutation(g)
    return g.repeat(32)


def norm_vector(amount, shuffle=False):
    if not amount:
        return np.ones(384, np.float32)
    return transform(np.load(B / "trace.npy", mmap_mode="r")[0, :n], "scale", amount, shuffle)


def graph(coeff, scale=0, shuffle=False, bias=False, kind="scale"):
    g = get_graph()
    before = {t.name: digest(t.SerializeToString()) for t in g.graph.initializer}
    weights = {t.name: t for t in g.graph.initializer}
    changed = {}

    def put(name, x):
        t = weights[name]
        old = nh.to_array(t)
        assert old.shape == x.shape and np.isfinite(x).all()
        if old.dtype == np.int8:
            x = np.rint(x)
            assert x.min() >= -127 and x.max() <= 127
        x = x.astype(old.dtype)
        if np.array_equal(old, x):
            return
        changed[name] = int(np.count_nonzero(old != x))
        t.CopyFrom(nh.from_array(x, name))

    if scale:
        mult = norm_vector(scale, shuffle)
        for key in (["weight", "bias"] if bias else ["weight"]):
            name = "encoder.layer.5.output.LayerNorm." + key
            put(name, nh.to_array(weights[name]) * mult)
    for j, k in enumerate(coeff, 3):
        if not k:
            continue
        node = next(
            x
            for x in g.graph.node
            if x.name == f"/encoder/layer.{j}/attention/output/dense/MatMul_quant"
        )
        name = node.input[1]
        w = nh.to_array(weights[name])
        assert (
            w.shape == (384, 384)
            and w.dtype == np.int8
            and not nh.to_array(weights[node.input[3]]).any()
        )
        put(name, w * (1 + k * gain(j, kind, shuffle))[:, None])
    assert set(changed) == {
        t.name for t in g.graph.initializer if digest(t.SerializeToString()) != before[t.name]
    }
    return g, changed


def validate(rows, q, p):
    assert len(p) == len(q) == len(rows)
    for r, t, d in zip(rows, q, p):
        assert set(t) == {"q", "labels", "source"} and r["source"] == t["source"]
        assert d["pick"] in t["labels"] and set(d["rank"]) == set(t["labels"]) - {"unknown"}
        assert np.isfinite(d["missing"]) and d["pick"] == (
            "unknown" if d["missing"] >= 0.44 else d["rank"][0]
        )


def stats(keys, p):
    return np.array([int(r["key"] == d["pick"]) for r, d in zip(keys, p, strict=True)])


def pca(z, idx, tag):
    guard()
    # PCA basis uses only reference token states. Compare 5 slots after reference centering.
    a = z[:n].reshape(-1, 384).astype(float)
    u = a.mean(0)
    a -= u
    vals, axes = np.linalg.eigh(a.T @ a)
    mass = vals[::-1] / vals.sum()
    proj = axes[:, -12:]
    fname = Path("cache") / ("layer" + str(idx) + ".npz")
    if tag == "stock":
        np.savez(fname, p=proj, z=z[n + 960 :], u=u)
    with np.load(fname) as base:
        overlap = np.square(proj.T @ base["p"]).sum() / 12
        movement = (z[n + 960 :] - u) - (base["z"] - base["u"])
        denom = np.maximum(np.linalg.norm(base["z"] - base["u"], axis=2), 1e-8)
        change = np.mean(np.linalg.norm(movement, axis=2) / denom, axis=1)
        k = table(B / "final.csv")
        reg = np.array([r["stock"] == r["truth"] and r["stronger"] != r["truth"] for r in k])
        fix = np.array([r["stock"] != r["truth"] and r["stronger"] == r["truth"] for r in k])
        assert len(change) == 400 and reg.sum() == 15 and fix.sum() == 26
        return dict(
            tag=tag,
            layer=idx,
            pc1=round(mass[0], 6),
            pc12=round(mass[:12].sum(), 6),
            components90=int(np.searchsorted(np.cumsum(mass), 0.9)) + 1,
            overlap12=round(overlap, 6),
            reg_change=round(change[reg].mean(), 6),
            fix_change=round(change[fix].mean(), 6),
            other_change=round(change[~(fix | reg)].mean(), 6),
        )


configs = {
    "stock": [0, 0, 0],
    "prior": [0.7, 0.7, 0.7],
    "half": [0.35, 0.35, 0.35],
    "weak6": [0.7, 0.35, 0.175],
    "weak5": [0.7, 0.175, 0.525],
    "pair46": [0.525, 0, 0.35],
    "pair56": [0, 0.35, 0.525],
    "low4": [0.175, 0.525, 0.7],
    "mild": [0.175, 0.175, 0.175],
}


def encode(tag, coeff, trace):
    guard()
    keys = development()
    q = blind(keys)
    clean(q)
    g, changed = graph(coeff)
    gid = digest(g.SerializeToString())
    if trace:
        g = tracing(g)
        del g.graph.output[1:3]
    z, ms = extract(g, refs + q)
    del g
    if trace:
        layers = [pca(z[i], i + 2 if i else 6, tag) for i in (1, 2, 3, 0)]
        save("cache/" + tag + "-layers.csv", layers)
    np.save("cache/" + tag + ".npy", z[0])
    Path("cache/" + tag + ".json").write_text(
        json.dumps(dict(tag=tag, coeff=coeff, sha256=gid, values=sum(changed.values()), free=lib.low))
    )
    del z
    gc.collect()
    print("finished", tag, lib.low, flush=True)


if __name__ == "__main__":
    Path("cache").mkdir(exist_ok=True)
    guard()
    print("Initial available RAM", lib.low, flush=True)
    if lib.low < 2650:
        raise RuntimeError("need 2650 MiB available for a single encoder")
    for tag in sys.argv[1:] or configs:
        encode(tag, configs[tag], tag in ("stock", "prior"))
    assert digest((lib.p / "mini.onnx").read_bytes()) == stock_sha
