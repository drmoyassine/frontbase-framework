"""Prepare MiniLM decisions from blinded rows. Keep IDs and truth outside the lookup."""

from transfer import partitions, combined, frozen
from retrieve import features
import csv, json, sys


def prepare(name):
    cases = json.load(open(name + ".json", encoding="utf8"))
    refs = partitions + [json.load(open("hold.json", encoding="utf8"))]
    support = sum(refs, [])
    assert not set(r["q"] for r in support) & set(r["q"] for r in cases)
    featureset = combined([features(d) for d in refs])
    query = features(cases)
    order = frozen(support, cases, featureset, query)
    light = frozen(sum(partitions, []), cases, combined([features(d) for d in partitions]), query)
    # A second pass can be simulated with recorded choices. Its cost is
    # reported separately. No subject names, labels or groups enter retrieval.
    rows = []
    for idx, (o, prior) in enumerate(zip(order, light, strict=True)):
        a = sorted(o, key=lambda kv: kv[1] - 0.12 * (kv[0] == "unknown"), reverse=True)
        rows.append(
            dict(
                i=idx,
                base=prior[0][0],
                memory=o[0][0],
                calibrated=a[0][0],
                second=o[1][0],
                margin=round(o[0][1] - o[1][1], 6),
                ms=round(float(query[2][idx]), 3),
            )
        )
    with open(name + "-retrieval.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    print(name, len(cases), "decisions")


if __name__ == "__main__":
    for name in sys.argv[1:]:
        prepare(name)
