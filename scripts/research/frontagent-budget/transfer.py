from development import combined, partitions
from retrieve import features, kernels, rank, scores
from collections import Counter
import numpy as np, time, csv, json


def frozen(support, q, refdata=None, querydata=None):
    a = refdata if refdata is not None else features(support)
    b = querydata if querydata is not None else features(q)
    start = time.perf_counter()
    k = kernels(a, b)
    v = (k["nums"] + 2 * k["words"] + k["around"] + k["end"]) / 5
    out = rank(support, q, v + 0.3 * v * v, 0.08)
    print(
        "encoder ms",
        round(float(np.median(b[2])), 2),
        "lookup batch ms",
        round((time.perf_counter() - start) * 1000, 1),
    )
    return out


def report(q, z):
    print(
        "recall by rank",
        [
            scores(q, [r["key"] if r["key"] in [k for k, _ in o[:i]] else "-" for r, o in zip(q, z)])
            for i in range(1, 4)
        ],
    )


def paired():
    s = sum(partitions, [])
    q = json.load(open("hold.json"))
    z = frozen(s, q, combined([features(d) for d in partitions]))
    report(q, z)
    rows = list(csv.DictReader(open("paired.csv", encoding="utf8")))
    arms = list(rows[0])[6:]
    preds = []
    voted = []
    for r, p, o in zip(q, rows, z, strict=True):
        assert r["id"] == p["case"] and r["source"] == p["scoped_row"] and p["expected"] == r["key"]
        pool = Counter(p[k] for k in arms)
        preds.append(next(k for k, _ in o if k in pool))
        voted.append(pool.most_common(1)[0][0])
    for name, arm in [("plurality", voted), ("reranked", preds), ("open", [v[0][0] for v in z])]:
        sc = scores(q, arm)
        print(name, sc, sum(sc))
    with open("transfer.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["case", "plurality", "reranked", "open", "score", "margin"])
        for r, p, v, o in zip(q, preds, voted, z):
            w.writerow([r["id"], v, p, o[0][0], round(o[0][1], 5), round(o[0][1] - o[1][1], 5)])


if __name__ == "__main__":
    paired()
