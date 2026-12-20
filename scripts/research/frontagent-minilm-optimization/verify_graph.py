"""Freeze one intervention, then run separate real ONNX graphs with the original scorer."""

from sweep import (
    B,
    development,
    stock_sha,
    graph,
    table,
    save,
    blind,
    validate,
    guard,
    read,
    stats,
    digest,
    extract,
    lib,
    refs,
    n,
    sys,
    Path,
    np,
    gc,
    json,
)
from measure import lexical, scores, predict
from score_grid import order

X = "358b3f66a3d3e8810335fedfe4340e5a01c2b9ff5e6454b857c8f0d15f62148e"
Y = "3c27d75b485ffdfe3a566f825d6752f636fec227804384b9565fcf13f6da5e08"


def pin():
    assert digest(Path("reserved.json").read_bytes()) == X
    assert digest(Path("reserved-keys.json").read_bytes()) == Y
    candidates = table("search.csv")
    ranked = sorted(candidates, key=order, reverse=True)
    baseline = next(r for r in ranked if r["tag"] == "stock" and float(r["scale"]) == 0)
    old = next(r for r in ranked if r["tag"] == "prior" and float(r["scale"]) == 1)
    row = next(r for r in ranked if r != baseline and r != old)
    coeff = [float(row["L" + str(i)]) for i in [4, 5, 6]]
    spec = dict(coeff=coeff, scale=float(row["scale"]))
    g, changed = graph(**spec)
    assert changed
    selection = dict(
        tag=row["tag"],
        eligible=("stock" if ranked[0] == baseline else "prior" if ranked[0] == old else "candidate"),
        spec=spec,
        changes=changed,
        sha256=digest(g.SerializeToString()),
        search=digest(Path("search.csv").read_text().encode()),
        inputs=X,
        truth=Y,
    )
    del g
    top = max(ranked, key=lambda t: (int(t["total"]), order(t)))
    raw_spec = dict(coeff=[float(top["L" + str(i)]) for i in [4, 5, 6]], scale=float(top["scale"]))
    raw_g, _ = graph(**raw_spec)
    selection["diagnostic"] = dict(
        tag=top["tag"], spec=raw_spec, sha256=digest(raw_g.SerializeToString())
    )
    path = Path("locked.json")
    if path.exists():
        assert read(path) == selection
    else:
        path.write_text(json.dumps(selection, indent=2) + chr(10), encoding="utf8")
    print("Frozen:", selection, flush=True)


def verify(tag):
    guard()
    lock = read("locked.json")
    assert lock["search"] == digest(Path("search.csv").read_text().encode())
    assert digest(Path("reserved.json").read_bytes()) == lock["inputs"] == X
    arms = {
        "stock": dict(coeff=[0, 0, 0]),
        "prior": dict(coeff=[0.7, 0.7, 0.7], scale=1, bias=True),
        "candidate": lock["spec"],
        "raw": lock["diagnostic"]["spec"],
        "shuffled": dict(lock["spec"], shuffle=True),
    }
    q = read("reserved.json")
    dev = development() if tag == "candidate" else []
    joined = blind(dev) + q
    g, changed = graph(**arms[tag])
    sha = digest(g.SerializeToString())
    if tag == "candidate":
        assert sha == lock["sha256"] and changed == lock["changes"]
    if tag in ("stock", "prior"):
        assert sha == read(B / "final" / ("stock.json" if tag == "stock" else "stronger.json"))["sha256"]
    if tag == "raw":
        assert sha == lock["diagnostic"]["sha256"]
    if tag == "shuffled":
        assert sha != lock["sha256"]
    states, ms = extract(g, refs + joined)
    del g
    gc.collect()
    if dev:
        k = lexical(blind(dev))
        pred = predict(blind(dev), states[0, : n + len(dev)], k)
        validate(dev, blind(dev), pred)
        y = stats(dev, pred)
        truth = table("search.csv")
        r = next(
            t for t in truth if t["tag"] == lock["tag"] and float(t["scale"]) == lock["spec"]["scale"]
        )
        assert scores(dev, pred) == [int(r[t]) for t in ("single", "compound", "record", "missing")]
        assert "".join(map(str, y)) == r["hits"]
        save(
            "decisions-dev.csv",
            [
                dict(
                    case=a["id"],
                    group=a["group"],
                    expected=a["source"],
                    source=b["source"],
                    truth=a["key"],
                    legal="|".join(b["labels"]),
                    pick=p["pick"],
                    rank="|".join(p["rank"]),
                    missing=p["missing"],
                )
                for a, b, p in zip(dev, joined, pred)
            ],
        )
        del k
        print("exact development replay", sum(y), flush=True)
    guard()
    k = lexical(q)
    p = predict(q, np.concatenate([states[0, :n], states[0, -len(q) :]]), k)
    del states, k
    assert digest(Path("reserved-keys.json").read_bytes()) == lock["truth"] == Y
    truth = read("reserved-keys.json")
    assert blind(truth) == q and len(q) == 400
    validate(truth, q, p)
    report = [
        dict(
            case=r["id"],
            group=r["group"],
            expected=r["source"],
            source=t["source"],
            truth=r["key"],
            legal="|".join(t["labels"]),
            pick=d["pick"],
            rank="|".join(d["rank"]),
            missing=d["missing"],
        )
        for r, t, d in zip(truth, q, p, strict=True)
    ]
    guard()
    save("cache/" + tag + "-reserved.csv", report)
    meta = dict(
        tag=tag,
        sha256=sha,
        values=sum(changed.values()),
        min_free=lib.low,
        median_ms=float(np.median(ms[-400:])),
    )
    Path("cache/" + tag + "-reserved.json").write_text(json.dumps(meta))
    assert digest((lib.p / "mini.onnx").read_bytes()) == stock_sha
    print(tag, scores(truth, p), meta, flush=True)


def pack():

    inputs = {
        tag: table("cache/" + tag + "-reserved.csv")
        for tag in ["stock", "prior", "candidate", "shuffled", "raw"]
    }
    rows = []
    for i, r in enumerate(inputs["stock"]):
        row = {k: r[k] for k in ("case", "group", "expected", "truth", "legal")}
        for tag, records in inputs.items():
            t = records[i]
            assert all(t[f] == r[f] for f in ("case", "group", "expected", "truth", "legal"))
            row.update({tag + "_" + k: t[k] for k in ("source", "pick", "rank", "missing")})
        rows.append(row)
    save("reserved.csv", rows)
    save("graphs.csv", [read("cache/" + tag + "-reserved.json") for tag in inputs])
    save("layers.csv", table("cache/stock-layers.csv") + table("cache/prior-layers.csv"))


if __name__ == "__main__":
    if sys.argv[1] == "pin":
        pin()
    elif sys.argv[1] == "pack":
        pack()
    else:
        verify(sys.argv[1])
