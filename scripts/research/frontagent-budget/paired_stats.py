"""Template-level sensitivity for the synthetic 4 by 25 by 4 design."""

from collections import Counter, defaultdict
from statistics import median
import random
from replay import load, root, rows


def change(labels, truth, left, right):
    assert len(set(labels)) == len(labels) == 400
    groups = defaultdict(list)
    for case, y, a, b in zip(labels, truth, left, right, strict=True):
        g, i, _ = map(int, case.split("-"))
        groups[(g, i)].append(int(y == b) - int(y == a))
    assert len(groups) == 100 and all(len(x) == 4 for x in groups.values())
    diff = [[sum(groups[(g, i)]) for i in range(25)] for g in range(4)]
    rng = random.Random(307701)
    boot = sorted(sum(sum(rng.choices(s, k=25)) for s in diff) for _ in range(5000))
    print(
        "paired change in hits",
        sum(map(sum, diff)),
        "central 95% template resamples",
        boot[124],
        boot[4874],
        "improved/unchanged/worse templates",
        *[sum((x > 0) - (x < 0) == s for row in diff for x in row) for s in [1, 0, -1]]
    )


if __name__ == "__main__":
    path = root.parent / "frontagent-wsp" / "paired.csv"
    prev = rows(path if path.exists() else root / "paired.csv")
    alt = load("transfer")
    print("previous primary vs memory rerank on the old bank")
    change(
        [r["case"] for r in prev],
        [r["expected"] for r in prev],
        [r["primary/balance"] for r in prev],
        [r["reranked"] for r in alt],
    )
    d = load("decisions")
    for key in ["base", "memory", "calibrated", "0", "cue", "16"]:
        groups = defaultdict(list)
        for r in d:
            groups[r["case"].rsplit("-", 1)[0]].append(r[key] == r["truth"])
        print(key, "templates by correct domains", sorted(Counter(map(sum, groups.values())).items()))
        if key != "memory":
            change(
                [r["case"] for r in d],
                [r["truth"] for r in d],
                [r["memory"] for r in d],
                [r[key] for r in d],
            )
    for key in ["memory", "16"]:
        print(
            key,
            "error pairs",
            Counter((r["truth"], r[key]) for r in d if r["truth"] != r[key]).most_common(7),
        )
    print(
        "top two coverage",
        *[
            sum(r["truth"] in [r["memory"], r["second"]] and int(r["group"]) == g for r in d)
            for g in range(4)
        ]
    )
    print("median encoder ms", median(float(r["ms"]) for r in d))
    # Report how many wrong selections are irrevocable under the routing rule.
    for g in range(4):
        q = [r for r in d if int(r["group"]) == g]
        eligibility = lambda r: float(r["margin"]) < 0.1
        print(
            g,
            "asked",
            sum(map(eligibility, q)),
            "ceiling",
            sum(r["truth"] == r["memory"] or eligibility(r) and r["truth"] == r["second"] for r in q),
        )
