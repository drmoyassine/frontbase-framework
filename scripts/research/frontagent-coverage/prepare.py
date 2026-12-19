from pathlib import Path
import sys, json, time
from retrieve1 import (
    read,
    mask,
    combine,
    features,
    make_kernel,
    view,
    lookup,
    gate,
    decide,
    supported,
    lib,
    refsets,
)


def pack(name, refs, inputs=None):
    q = read(name + ".json") if inputs is None else inputs
    for row in q:
        assert set(row) == {"q", "labels", "source"}
    s = sum(refs, [])
    assert not set(mask(r["q"]) for r in s) & set(mask(r["q"]) for r in q)
    ref = combine([features(d) for d in refs])
    rep = features(q)
    t = time.perf_counter()
    k = make_kernel(s, q, ref, rep)
    v = view(k, "position words nums")
    z, a = lookup(s, q, v)
    miss = gate(s, a, "signed")
    baseline = decide(q, lookup(s, q, k["prior"])[0])
    coupled = decide(q, z)
    split = decide(q, supported(s, q, v, "split"), miss, 0.4)
    rows = []
    for i, (r, b, c, p) in enumerate(zip(q, baseline, coupled, split, strict=True)):
        rows.append(
            dict(
                i=i,
                source=r["source"],
                baseline=b["pick"],
                coupled=c["pick"],
                split=p["pick"],
                rank=p["rank"],
                p=round(p["missing"], 6),
                ms=round(float(rep[-1][i]), 4),
            )
        )
    print("ms", round((time.perf_counter() - t) * 1000), len(rows), "minimum", lib.low)
    Path(name + "-pred.json").write_text(json.dumps(rows), encoding="utf8")
    return rows


if __name__ == "__main__":
    for name in sys.argv[1:]:
        pack(name, refsets)
