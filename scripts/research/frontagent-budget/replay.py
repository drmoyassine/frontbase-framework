"""Model-free replay of exact choices, scope checks and cost."""

import csv
from collections import Counter, defaultdict
from statistics import median
from pathlib import Path

root = Path(__file__).resolve().parent


def rows(path):
    with open(path, encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def load(name):
    return rows(root / (name + ".csv"))


def total(group, good):
    return [sum(g == i and ok for g, ok in zip(group, good, strict=True)) for i in range(4)]


def historical():
    path = root.parent / "frontagent-wsp" / "paired.csv"
    prev = rows(path if path.exists() else root / "paired.csv")
    cls = ["single", "compound", "record", "missing"]
    labels = [cls.index(row["type"]) for row in prev]
    arms = list(prev[0])[6:]
    transfer = load("transfer")
    assert len(prev) == len(transfer) == 400
    pool = [Counter(p[k] for k in arms) for p in prev]
    for r, p, a in zip(transfer, prev, pool, strict=True):
        assert r["case"] == p["case"] and r["reranked"] in a
        assert r["plurality"] == a.most_common(1)[0][0]
    for name in ("plurality", "reranked", "open"):
        print(name, total(labels, [r[name] == p["expected"] for r, p in zip(transfer, prev)]))
    assert total(labels, [p["expected"] in a for p, a in zip(prev, pool)]) == [92, 69, 100, 88]
    for name in ("family", "one", "domain"):
        alt = load(name)
        assert [r["case"] for r in alt] == [r["case"] for r in prev]
        print(name, total(labels, [r["pick"] == p["expected"] for r, p in zip(alt, prev)]))


def cost(bank, n, arms):
    results = defaultdict(dict)
    for row in load(bank):
        name = row["arm"]
        assert name in arms and row["case"] not in results[name]
        assert int(row["wrong"]) == int(row["invalid"]) == 0
        assert (row["op"] == row["truth"]) == bool(int(row["correct"]))
        assert (row["source"] in ("A", "B")) == (row["group"] == "2")
        assert int(row["low"]) >= 2304
        if name.isdigit():
            assert int(row["draft"]) <= int(name)
        assert int(row["prompt"]) + int(row["tokens"]) + int(row["draft"]) <= 4096
        results[name][row["case"]] = row
    assert sorted(results) == sorted(arms)
    for name in arms:
        data = list(results[name].values())
        assert set(results[name]) == set(results["0"]) and len(data) == n
        assert [sum(r["group"] == str(i) for r in data) for i in range(4)] == [n // 4] * 4
        for row in data:
            for field in ["truth", "group", "source"]:
                assert row[field] == results["0"][row["case"]][field]
        score = total([int(r["group"]) for r in data], [int(r["correct"]) for r in data])
        print(
            bank,
            name,
            score,
            sum(score),
            *[median(int(r[k]) for r in data) for k in ("draft", "cache", "first", "total")]
        )
    return results


if __name__ == "__main__":
    historical()
    pilot = cost("pilot", 16, ["0", "0b-2", "0b2", "16", "32", "64", "128", "256", "500"])
    refine = cost("refine", 48, ["0", "0b-2", "cue", "16"])
    from qualify import aggregate

    decisions = load("decisions")
    calls = load("requests")
    assert len(decisions) == len({r["case"] for r in decisions}) == 400
    assert Counter(r["group"] for r in decisions) == Counter({str(i): 100 for i in range(4)})
    active = {r["case"] for r in decisions if float(r["margin"]) < 0.1}
    by = {(r["case"], r["arm"]): r for r in calls}
    assert len(by) == len(calls) == 3 * len(active)
    assert all(
        int(r["low"]) >= 2304 and int(r["draft"]) <= (16 if r["arm"] == "16" else 0) for r in calls
    )
    for r in decisions:
        assert r["source"] == r["expected_source"]
        assert bool(r["source"]) == (r["group"] == "2")
        for arm in ["0", "16", "cue"]:
            req = by.get((r["case"], arm))
            assert bool(req) == (r["case"] in active)
            if req:
                assert req["source"] == r["source"]
            assert r[arm] == (r["second"] if req and req["pick"] == r["second"] else r["memory"])
    print(len(active), "questions routed")
    aggregate(decisions)
    v = load("validation")
    assert len(v) == 80 and [
        r["case"] for r in v if r["case"] in ("A19", "B5") and r["pick"] == r["expected"]
    ] == ["A19", "B5"]
    x = load("contrast")
    assert len(x) == 40
    print("contrasts", *[sum(int(r[k]) for r in x) for k in ["without_partner", "with_partner"]])
