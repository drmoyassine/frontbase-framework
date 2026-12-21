"""Standard library only. Fail closed on missing trials, score, identity or selection drift."""

from pathlib import Path
import csv, json, math, random, hashlib, unittest

ROOT = Path(__file__).resolve().parent
B = ROOT.parent / "frontagent-minilm"
if not B.exists():
    B = ROOT.parent / "sprint30b2"


def read(path):
    with path.open(encoding="utf8") as f:
        return list(csv.DictReader(f))


def rows(f):
    return read(ROOT / f)


def hits(record, tag=""):
    pick = record[tag + "pick"]
    rank = record[tag + "rank"].split("|")
    gate = float(record[tag + "missing"])
    allowed = record["legal"].split("|")
    assert len(allowed) == len(set(allowed))
    assert record["truth"] in allowed and "unknown" in allowed
    assert (
        math.isfinite(gate) and set(rank) == set(allowed) - {"unknown"} and len(rank) == len(allowed) - 1
    )
    assert pick == ("unknown" if gate >= 0.44 else rank[0])
    assert record[tag + "source"] == record["expected"]
    return int(record["truth"] == pick)


def group(items, fn):
    return [sum(fn(i) for i in items if int(i["group"]) == g) for g in range(4)]


def interval(x):
    # Four domain variants per pattern. Paired bootstrap of entire patterns.
    rng = random.Random(48119)
    patterns = [sum(x[i : i + 4]) for i in range(0, 400, 4)]
    draws = sorted(
        sum(sum(rng.choices(patterns[i : i + 25], k=25)) for i in range(0, 100, 25)) / 4
        for _ in range(10000)
    )
    return draws[249], draws[9749]


def check_search():
    grid = rows("search.csv")
    lock = json.loads((ROOT / "locked.json").read_text())
    assert hashlib.sha256((ROOT / "search.csv").read_text().encode()).hexdigest() == lock["search"]
    assert len(set((r["tag"], r["scale"]) for r in grid)) == len(grid)
    y0 = next(r["hits"] for r in grid if r["tag"] == "stock" and float(r["scale"]) == 0)
    y1 = next(r["hits"] for r in grid if r["tag"] == "prior" and float(r["scale"]) == 1)
    assert y0.count("1") == 924 and y1.count("1") == 935
    top = max(grid, key=lambda r: int(r["total"]))
    assert top["tag"] == lock["diagnostic"]["tag"]
    assert float(top["scale"]) == lock["diagnostic"]["spec"]["scale"]
    dev = rows("decisions-dev.csv")
    assert len(dev) == len({r["case"] for r in dev}) == 1360
    for r in grid:
        y = r["hits"]
        assert len(y) == 1360 and set(y) == {"0", "1"}
        numbers = group([dict(d, y=int(i)) for d, i in zip(dev, y)], lambda i: i["y"])
        assert numbers == [int(r[c]) for c in ("single", "compound", "record", "missing")]
        assert int(r["total"]) == sum(numbers) and int(r["worst"]) == min(numbers)
        bad = sum(k == "1" and v == "0" for k, v in zip(y0, y))
        extra = sum(k == j == "1" and v == "0" for k, j, v in zip(y0, y1, y))
        assert (
            int(r["breaks"]) == bad
            and int(r["new_errors"]) == extra
            and int(r["utility"]) == sum(numbers) - bad - extra
        )
        recovered = sum(k == v == "1" and j == "0" for k, j, v in zip(y0[-400:], y1[-400:], y[-400:]))
        retained = sum(k == "0" and j == v == "1" for k, j, v in zip(y0[-400:], y1[-400:], y[-400:]))
        assert int(r["recovered"]) == recovered and int(r["retained"]) == retained
    rank = lambda r: (int(r["utility"]), int(r["worst"]), int(r["total"]), -int(r["breaks"]), r["tag"])
    assert grid == sorted(grid, key=rank, reverse=True)
    exp = next(r for r in grid if (r["tag"], float(r["scale"])) not in [("stock", 0), ("prior", 1)])
    assert exp["tag"] == lock["tag"] and float(exp["scale"]) == lock["spec"]["scale"]
    assert [float(exp["L" + str(i)]) for i in [4, 5, 6]] == lock["spec"]["coeff"]
    assert "".join(str(hits(r)) for r in dev) == exp["hits"]
    assert all(r["expected"] in ("", "A", "B") for r in dev)
    assert (
        len(grid) == 89 and len({tuple(r[k] for k in ("L4", "L5", "L6", "scale")) for r in grid}) == 89
    )
    print(
        "Development rows correct in any candidate",
        group(list(enumerate_by_group(dev)), lambda r: int(any(g["hits"][r["i"]] == "1" for g in grid))),
    )
    print("Protected recovered, fixes retained", exp["recovered"], exp["retained"])
    print("Development scoped", sum(bool(r["expected"]) for r in dev))


def enumerate_by_group(dev):
    for i, d in enumerate(dev):
        yield dict(i=i, group=d["group"])


def check_final():
    arms = ["stock", "prior", "candidate", "shuffled", "raw"]
    g = rows("graphs.csv")
    assert [r["tag"] for r in g] == arms and len({r["sha256"] for r in g}) == 5
    assert all(int(r["min_free"]) >= 2304 for r in g)
    assert g[2]["sha256"] == json.loads((ROOT / "locked.json").read_text())["sha256"]
    assert g[4]["sha256"] == json.loads((ROOT / "locked.json").read_text())["diagnostic"]["sha256"]
    data = rows("reserved.csv")
    assert len(data) == len({r["case"] for r in data}) == 400
    for i, r in enumerate(data):
        assert r["case"] == f"reserved-{i//100}-{i%100//4}-{i%4}"
        assert int(r["group"]) == i // 100 and r["expected"] in ("", "A", "B")
    assert sum(bool(r["expected"]) for r in data) == 128
    s = {}
    for tag in arms:
        p = tag + "_"
        s[tag] = [hits(r, p) for r in data]
        total = group(data, lambda r: hits(r, p))
        wrong = sum(r["truth"] == "unknown" and r[p + "pick"] != "unknown" for r in data)
        refused = sum(r["truth"] != "unknown" and r[p + "pick"] == "unknown" for r in data)
        correct3 = sum(r["truth"] in r[p + "rank"].split("|")[:3] for r in data)
        print(
            tag,
            total,
            sum(total),
            "unsupported,refusals,ranking errors,top3",
            wrong,
            refused,
            400 - sum(total) - wrong - refused,
            correct3,
            "passes",
            min(total) >= 95,
        )
    # Diagnostic ceilings cannot choose a deployment policy.
    for j in (1, 2, 3):
        print(
            "candidate supported top",
            j,
            group(data, lambda r: int(r["truth"] in r["candidate_rank"].split("|")[:j]))[:3],
        )
    print(
        "candidate exact before operation ranking errors",
        group(data, lambda r: int((r["truth"] == "unknown") == (r["candidate_pick"] == "unknown"))),
    )
    print(
        "same wrong decision under all five graphs",
        group(
            data,
            lambda r: int(len({r[a + "_pick"] for a in arms}) == 1 and r["truth"] != r["stock_pick"]),
        ),
    )
    for a, b in [
        ("candidate", "stock"),
        ("candidate", "prior"),
        ("prior", "stock"),
        ("candidate", "shuffled"),
        ("raw", "stock"),
        ("raw", "prior"),
    ]:
        d = [x - y for x, y in zip(s[a], s[b])]
        print(
            a,
            "vs",
            b,
            "fixed/lost",
            d.count(1),
            d.count(-1),
            "delta pp",
            sum(d) / 4,
            "95% interval",
            interval(d),
        )
    print("Zero wrong sources across 128 named questions, 5 arms")


def attribution():
    for metric in ("correct", "missing margin", "operation margin"):
        a = [r for r in rows("effects.csv") if r["metric"] == metric]
        assert len(a) == 31 and math.isclose(sum(float(r["share_pct"]) for r in a), 100)
    old = read(B / "final.csv")
    edits = rows("changes.csv")
    assert [r["id"] for r in edits] == [
        r["case"]
        for hit in (True, False)
        for r in old
        if (r["truth"] == r["stock"]) == hit and (r["truth"] == r["stronger"]) != hit
    ]
    assert len(edits) == 41
    for r in edits:
        assert (
            abs(
                sum(float(r["correctness_" + k]) for k in ("L4", "L5", "L6", "Scale", "Bias"))
                - (1 if r["status"] == "fixed" else -1)
            )
            < 1e-6
        )
    cells = rows("cells.csv")
    assert len(cells) == 32 and int(cells[0]["total"]) == 229 and int(cells[-1]["total"]) == 240
    print("Factorial attribution, 15 regressions and 26 gains checked")


class Negative(unittest.TestCase):
    def test_mutations(self):
        d = rows("reserved.csv")[200]
        for key, value in [
            ("source", "A" if d["expected"] == "B" else "B"),
            ("rank", "add|add"),
            ("pick", "invalid"),
            ("missing", "nan"),
            ("missing", "0.0" if d["candidate_pick"] == "unknown" else "1.0"),
        ]:
            with self.subTest(field=key, value=value), self.assertRaises(AssertionError):
                hits(dict(d, **{"candidate_" + key: value}), "candidate_")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    check_search()
    check_final()
    attribution()
    unittest.main()
