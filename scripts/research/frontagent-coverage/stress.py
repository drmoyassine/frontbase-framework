"""Post-lock sensitivity to authorized examples. Never use these labels in transfer."""

from collections import defaultdict
from pathlib import Path
from policy import classify
from retrieve1 import read, refsets, mask, guard, lib
from score import write


def stress():
    assert Path("transfer-result.csv").exists()
    keys = read("transfer-keys.json")
    q = read("transfer.json")
    refs = refsets + [read("cards.json")]
    assert len(set(mask(x["q"]) for x in q)) == len(q) == 400
    rows = [dict(i=i, source=x["source"], partner="", familiar="", opposed="") for i, x in enumerate(q)]

    def probe(indices, known, field):
        assert not set(indices) & set(known)
        guard()
        p = classify(refs + [[keys[i] for i in known]], [q[i] for i in indices])[0]
        for i, v in zip(indices, p, strict=True):
            rows[i][field] = v["pick"]

    # One verified sibling per wording, always from a different domain.
    for d in range(4):
        ix = list(range(d, 400, 4))
        probe(ix, [i - d + (d + 1) % 4 for i in ix], "familiar")
    # Retain only matched first sentences containing two or more operands,
    # with one supported request and one request missing a fact.
    facts = defaultdict(list)
    for i, x in enumerate(q):
        f, _, tail = mask(x["q"]).partition(".")
        if f.count("some") >= 2 and tail.strip():
            facts[f].append(i)
    pairs = [
        pair
        for pair in facts.values()
        if len(pair) == 2 and sum(keys[i]["key"] == "unknown" for i in pair) == 1
    ]
    print("opposing pairs", len(pairs))
    assert pairs
    # Alternate the held side to balance the added support.
    pairs = [p if i % 2 == 0 else p[::-1] for i, p in enumerate(pairs)]
    for d in (0, 1):
        ix = [p[d] for p in pairs]
        other = [p[1 - d] for p in pairs]
        for i, j in zip(ix, other, strict=True):
            rows[i]["partner"] = j
        probe(ix, other, "opposed")
    print("available MiB", lib.low)
    write("reuse", rows)


if __name__ == "__main__":
    stress()
