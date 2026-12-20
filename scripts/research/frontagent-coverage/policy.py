"""Freeze the same policy for each new input and the contrasting memory ablation."""

from retrieve1 import read, refsets, lookup, gate, decide, mask, view, guard, lib, np
from focus import augmented
from pathlib import Path
import json, sys, hashlib, time


def classify(refs, q):
    s = sum(refs, [])
    assert not {mask(r["q"]) for r in q} & {mask(r["q"]) for r in s}
    k, ms = augmented(refs, q)
    guard()
    start = time.perf_counter()
    z, _ = lookup(s, q, view(k, "position words nums"))
    _, w = lookup(s, q, view(k, "goal delta position words nums"))
    m = gate(s, w, "prior")
    result = decide(q, z, m, 0.44)
    print(
        "ms scores",
        round((time.perf_counter() - start) * 1000, 1),
        "median encoder ms",
        round(np.median(ms), 2),
        "low",
        lib.low,
    )
    return result, decide(q, z), ms, k


def emit(name):
    q = read(name + ".json")
    assert all(set(r) == {"q", "source", "labels"} for r in q)
    a, _, _, k = classify(refsets, q)
    prev = decide(q, lookup(sum(refsets, []), q, k["prior"])[0])
    del k
    b, joint, ms, _ = classify(refsets + [read("cards.json")], q)
    rows = []
    for i, (r, p, v, z, c) in enumerate(zip(q, prev, a, b, joint, strict=True)):
        rows.append(
            dict(
                i=i,
                source=r["source"],
                baseline=p["pick"],
                no_cards=v["pick"],
                coupled=c["pick"],
                split=z["pick"],
                rank=z["rank"],
                p=round(z["missing"], 6),
                ms=round(float(ms[i]), 4),
            )
        )
    data = json.dumps(rows).encode()
    Path(name + "-final.json").write_bytes(data)
    print(name, len(rows), hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    for name in sys.argv[1:]:
        emit(name)
