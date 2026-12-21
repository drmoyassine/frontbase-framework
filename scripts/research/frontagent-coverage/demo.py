"""Pair 40 extra trials on fresh examples from the public reference collection."""

import sys, json, hashlib
from pathlib import Path
from replay import load
from route1 import audit
from score import read, write


def frozen():
    data = load("checkset-match")
    keys = read("checkset-keys.json")
    items = read("checkset.json")
    assert (
        hashlib.sha256(Path("checkset.json").read_bytes()).hexdigest()
        == "bc7fbe6194d68bfd9c91c31125bc448e9bc6e58322fb931b17c3a4653cdd88a8"
    )
    selected = []
    inputs = []
    ids = []
    for i, r in enumerate(data):
        if not audit(i):
            continue
        q = items[i]
        j = int(r["nearest"])
        assert j % 4 == (i + 1) % 4 and keys[j]["key"] == r["choice"]
        example = keys[j]["q"] + " Calculation: " + keys[j]["labels"][r["choice"]].replace("UNKNOWN", "?")
        ids.append(i)
        selected.append(q)
        inputs.append(
            dict(
                rank=[k for k in q["labels"] if k != "unknown"],
                source=q["source"],
                example=example if float(r["sim"]) >= 0.45 else None,
            )
        )
    return ids, selected, inputs


def run():
    ids, selected, inputs = frozen()
    hashes = []
    for name, value in [("memory", selected), ("memory-pred", inputs)]:
        src = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
        hashes.append(hashlib.sha256(src).hexdigest())
        if "--score" not in sys.argv:
            Path(name + ".json").write_bytes(src)
    print("examples", sum(bool(p["example"]) for p in inputs), hashes)
    if "--score" not in sys.argv:
        return
    lines = Path("memory.log").read_text(encoding="utf-8-sig").splitlines()
    assert all(h in lines[0] for h in hashes) and any(x.startswith("Done ") for x in lines)
    trials = [json.loads(x[6:]) for x in lines if x.startswith("Trial ")]
    assert len(trials) == 80
    write("memory-timing", [dict(original=ids[x["i"]], **x) for x in trials])


if __name__ == "__main__":
    run()
