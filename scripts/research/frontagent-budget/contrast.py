"""Retrospective diagnostic. Keep close, opposing examples distinct."""

from transfer import partitions, combined, frozen
from retrieve import features
import json, csv
from development import dev

q = dev["contrasts"]
s = [d for d in partitions if d is not q] + [json.load(open("hold.json"))]


def diagnostic(include_other):
    hits = []
    for bit in range(2):
        train = sum(s, []) + (q[1 - bit :: 2] if include_other else [])
        a = combined(
            [features(d) for d in s]
            + ([tuple(x[1 - bit :: 2] for x in features(q))] if include_other else [])
        )
        b = tuple(x[bit::2] for x in features(q))
        z = frozen(train, q[bit::2], a, b)
        hits.append([int(o[0][0] == r["key"]) for o, r in zip(z, q[bit::2], strict=True)])
    return [a for pair in zip(*hits) for a in pair]


if __name__ == "__main__":
    before = diagnostic(False)
    after = diagnostic(True)
    print(sum(before), sum(after), "correct lost", sum(a > b for a, b in zip(before, after)))
    with open("contrast.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["i", "without_partner", "with_partner"])
        for i, (a, b) in enumerate(zip(before, after)):
            w.writerow([i, a, b])
