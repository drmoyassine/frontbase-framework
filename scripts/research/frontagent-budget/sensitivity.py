from transfer import partitions, combined, frozen
from retrieve import features, scores
from collections import Counter
import json, csv


def score_grid(q, z, rows):
    for frequency in (0, 0.04, 0.12):
        for b in (0, 0.06, 0.12, 0.18, 0.24):
            picks = []
            restrict = []
            for o, r in zip(z, rows, strict=True):
                pool = Counter(list(r.values())[6:])
                order = sorted(
                    o,
                    key=lambda v: v[1] - b * (v[0] == "unknown") + frequency * pool[v[0]] / 10,
                    reverse=True,
                )
                picks.append(order[0][0])
                restrict.append(next(k for k, _ in order if k in pool))
            a, c = scores(q, picks), scores(q, restrict)
            print(frequency, b, a, sum(a), c, sum(c))


if __name__ == "__main__":
    support = sum(partitions, [])
    q = json.load(open("hold.json"))
    z = frozen(support, q, combined([features(d) for d in partitions]))
    score_grid(q, z, list(csv.DictReader(open("paired.csv"))))
