"""Standard-library recheck of the retained experimental tables."""

import csv, json, statistics, random
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent


def table(name):
    with (root / (name + ".csv")).open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def score(rows, tag):
    assert all(r[tag] in r["legal"].split("|") for r in rows)
    return [sum(int(r["group"]) == i and r[tag] == r["truth"] for r in rows) for i in range(4)]


def describe(rows, tag):
    total = score(rows, tag)
    guessed = sum(r["truth"] == "unknown" and r[tag] != "unknown" for r in rows)
    refused = sum(r["truth"] != "unknown" and r[tag] == "unknown" for r in rows)
    fixed = sum(r["stock"] != r["truth"] == r[tag] for r in rows)
    broken = sum(r["stock"] == r["truth"] != r[tag] for r in rows)
    print(tag, total, sum(total), "fix/break", fixed, broken, "unsupported/refused", guessed, refused)


def paired(rows, tag):
    rng = random.Random(7004)
    # Stratify by category, resample wording patterns with their four domains.
    draws = []
    for group in range(4):
        part = [r for r in rows if int(r["group"]) == group]
        changes = [(r[tag] == r["truth"]) - (r["stock"] == r["truth"]) for r in part]
        assert len(changes) == 100
        draws.append([sum(changes[i : i + 4]) for i in range(0, 100, 4)])
    samples = sorted(sum(sum(rng.choices(g, k=25)) for g in draws) / 4 for _ in range(10000))
    print(tag, "paired 95% interval (points)", samples[249], samples[9749])


def verify():
    cfg = json.loads((root / "selection.json").read_text(encoding="utf8"))
    dev = table("dev")
    second = table("regress")
    fresh = table("final")
    graphs = table("runs")
    finalists = ["stock", cfg["edit"], "shuffled"]
    for rows, n, count in [(dev, 400, 100), (second, 560, 172), (fresh, 400, 128)]:
        assert len(rows) == len({r["case"] for r in rows}) == n
        assert Counter(r["group"] for r in rows) == {str(i): n // 4 for i in range(4)}
        assert sum(bool(r["expected"]) for r in rows) == count
        for i, r in enumerate(rows):
            assert r["truth"] in r["legal"].split("|")
            assert int(r["case"].split("-")[-1]) == i % 4
    hashes = {}
    for g in graphs:
        name = g["graph"]
        assert int(g["free"]) >= 2304
        assert hashes.setdefault(name, g["sha256"]) == g["sha256"]
        assert (name == "stock") == (int(g["coordinates"]) == 0)
        if g["stage"] == "dev":
            describe(dev, name)
    assert hashes["stock"] == "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
    assert len({hashes[t] for t in finalists}) == 3
    assert set(g["graph"] for g in graphs if g["stage"] == "regress") == set(cfg["shortlist"])
    assert len(graphs) == len(set((g["stage"], g["graph"]) for g in graphs))
    totals = []
    for t in cfg["shortlist"]:
        y = score(dev, t)
        z = score(second[:400], t)
        x = score(second[400:], t)
        changed = next(int(g["coordinates"]) for g in graphs if g["graph"] == t)
        totals.append(
            (min(min(y), min(z), min(x) * 2.5), sum(y + z + x), y[3] + z[3] + x[3] - 240, -changed, t)
        )
        print("previous", t, y, z, x, totals[-1])
    assert cfg["edit"] == max(v for v in totals if v[-1] != "stock")[-1]
    assert cfg["eligible"] == max(totals)[-1]
    for t in finalists:
        for r in fresh:
            assert r[t + "_source"] == r["expected"]
            rank = r[t + "_rank"].split("|")
            assert set(rank) == set(r["legal"].split("|")) - {"unknown"}
            assert r[t] == ("unknown" if float(r[t + "_missing"]) >= 0.44 else rank[0])
        print("primary")
        describe(fresh, t)
        print(
            "qualifies",
            min(score(fresh, t)) >= 95,
            "top 1/2/3",
            [sum(r["truth"] in r[t + "_rank"].split("|")[:k] for r in fresh) for k in (1, 2, 3)],
        )
        if t != "stock":
            paired(fresh, t)
        for mode in ("half", "all"):
            describe(fresh, t + "_" + mode)
            if mode == "half":
                for p in (0, 1):
                    print(
                        "represented" if not p else "unrepresented",
                        score([r for i, r in enumerate(fresh) if i // 4 % 2 == p], t + "_half"),
                    )
        print("two encodings median ms", statistics.median(float(r[t + "_ms"]) for r in fresh))
    swap = table("balanced")
    for t in finalists:
        for i, (r, m) in enumerate(zip(fresh, swap, strict=True)):
            assert int(m["i"]) == i and m["source"] == r["expected"]
            assert m[t + ("_represented" if i // 4 % 2 == 0 else "_omitted")] == r[t + "_half"]
            r.update({k: v for k, v in m.items() if k.startswith(t + "_")})
        for kind in ("represented", "omitted"):
            key = t + "_" + kind
            result = score(fresh, key)
            fixed = sum(r[t] != r["truth"] == r[key] for r in fresh)
            lost = sum(r[t] == r["truth"] != r[key] for r in fresh)
            print("balanced", key, result, sum(result), "fixed/lost vs own baseline", fixed, lost)
    print("minimum free MiB", min(int(g["free"]) for g in graphs))


if __name__ == "__main__":
    verify()
