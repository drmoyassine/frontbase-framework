"""Replay selections and locked comparison using only Python's standard library."""

import csv, hashlib, json, math, random, unittest
from pathlib import Path

root = Path(__file__).resolve().parent


def rows(f, folder=root):
    with (folder / f).open(encoding="utf8") as stream:
        return list(csv.DictReader(stream))


def order(r):
    return int(r["worst"]), int(r["total"]), -int(r["lost"])


lock = json.loads((root / "frozen.json").read_text())
tags = ["baseline", "stock", "edited", "shuffled"]
pairs = [*range(9), *range(25, 33), *range(50, 58)]
extras = [58, 60, 62]


def interval(d):
    # Preserve each 4-domain premise and every question sharing it, stratified by type.
    rng = random.Random(8304)
    t = [sum(d[j : j + 4]) for j in range(0, 400, 4)]
    blocks = [[t[j] + t[75 + i] for i, j in enumerate(pairs) if j // 25 == k] for k in range(3)]
    blocks.append([t[j] + t[j + 1] for j in extras])
    blocks.extend(
        [
            [t[i] for i in range(k * 25, (k + 1) * 25) if i not in pairs and not 58 <= i <= 63]
            for k in range(3)
        ]
    )
    assert sum(map(len, blocks)) == 72 and sum(map(sum, blocks)) == sum(d)
    draws = sorted(sum(sum(rng.choices(b, k=len(b))) for b in blocks) / 4 for _ in range(10000))
    return draws[249], draws[9749]


def check(r, tag):
    p = tag + "_" if tag else ""
    assert r["expected"] in ("A", "B", "") and r[p + "source"] == r["expected"]
    legal = r["legal"].split("|")
    ranking = r[p + "rank"].split("|")
    assert len(set(legal)) == len(legal) and r["truth"] in legal and "unknown" in legal
    assert set(ranking) == set(legal) - {"unknown"} and len(ranking) == len(legal) - 1
    missing = float(r[p + "missing"])
    cut = 0.44 if tag == "baseline" else lock["mix"][2]
    assert math.isfinite(missing) and r[p + "pick"] == ("unknown" if missing >= cut else ranking[0])
    return int(r[p + "pick"] == r["truth"])


def verify_grid():
    grid = rows("edits.csv")
    assert len(grid) == len({r["setting"] for r in grid}) == 51
    base = rows("development-stock.csv")
    assert len(base) == 1760
    for r in grid:
        y = r["hits"]
        assert len(y) == len(base) and set(y) == {"0", "1"}
        counts = [sum(int(v) for b, v in zip(base, y) if int(b["group"]) == g) for g in range(4)]
        assert counts == [int(r[k]) for k in ["single", "compound", "record", "missing"]]
        assert sum(counts) == int(r["total"]) and min(counts) == int(r["worst"])
        assert sum(v == "0" and b["original"] == b["truth"] for b, v in zip(base, y)) == int(r["lost"])
    assert json.loads(max(grid, key=order)["setting"]) == lock["first"]
    mixes = rows("combined.csv")
    assert len(mixes) == 360
    stock = lambda r: not any(json.loads(r["spec"])[k] for k in ("att", "strength"))
    top = max(filter(stock, mixes), key=order)
    edit = max((r for r in mixes if not stock(r) and r["mix"] == top["mix"]), key=order)
    assert json.loads(top["mix"]) == lock["mix"] and json.loads(edit["spec"]) == lock["edit"]
    for tag, r in [("stock", top), ("edited", edit)]:
        data = rows("development-" + tag + ".csv")
        assert len(data) == len(base)
        assert all(
            d["case"] == b["case"] and d["truth"] == b["truth"] and d["expected"] == b["expected"]
            for d, b in zip(data, base)
        )
        hit = [check(d, "") for d in data]
        assert sum(hit) == int(r["total"])
        assert sum(d["original"] == d["truth"] and not ok for d, ok in zip(data, hit)) == int(r["lost"])
    print("Development selection verified", len(grid), "weight settings", len(mixes), "blends")


def comparison(data, folder=root):
    graphs = rows("graphs.csv", folder)
    assert [g["tag"] for g in graphs] == tags and len({g["sha"] for g in graphs}) == 3
    for g in graphs:
        assert (
            int(g["free"]) >= 2304
            and g["sha"] == lock["graphs"][g["tag"] if g["tag"] != "baseline" else "stock"]["sha"]
        )
    assert len(data) == 400 and sum(bool(r["expected"]) for r in data) == 132
    for i, r in enumerate(data):
        assert r["case"] == f"trial-{i//100}-{i%100//4}-{i%4}" and int(r["group"]) == i // 100
    y = {}
    for tag in tags:
        p = tag + "_pick"
        y[tag] = h = [check(r, tag) for r in data]
        by = [sum(h[i : i + 100]) for i in range(0, 400, 100)]
        dual = [(4 * j + d, 300 + 4 * k + d) for k, j in enumerate(pairs) for d in range(4)]
        diff = [(4 * j + d, 4 * j + d + 4) for j in extras for d in range(4)]
        top = [sum(r["truth"] in r[tag + "_rank"].split("|")[:k] for r in data[:300]) for k in (1, 3)]
        # Diagnostic only. Even perfect sufficiency checks cannot rescue a wrong first rank.
        print(
            tag,
            "first vs top three per supported category",
            [
                [
                    sum(row["truth"] in row[tag + "_rank"].split("|")[:k] for row in data[j : j + 100])
                    for k in (1, 3)
                ]
                for j in (0, 100, 200)
            ],
        )
        refused = [r for r in data[:300] if r[p] == "unknown"]
        rescue = sum(r[tag + "_rank"].split("|")[0] == r["truth"] for r in refused)
        wrong = sum(r[p] not in ("unknown", r["truth"]) for r in data[:300])
        guesses = sum(r[p] != "unknown" for r in data[300:])
        assert wrong + len(refused) + guesses == len(data) - sum(h)
        print(
            tag,
            "wrong operation / declined with right rank / declined with wrong rank / unsupported guess",
            wrong,
            rescue,
            len(refused) - rescue,
            guesses,
        )
        print(
            tag,
            by,
            sum(h),
            "qualifies",
            min(by) >= 95,
            "top1/3",
            top,
            "refused",
            sum(r[p] == "unknown" for r in data[:300]),
            "separated",
            sum(data[i][p] != "unknown" == data[j][p] for i, j in dual),
            "paired exact",
            sum(h[i] * h[j] for i, j in dual),
            "operation switch",
            sum(h[i] * h[j] for i, j in diff),
        )
    for a, b in [
        ("stock", "baseline"),
        ("edited", "baseline"),
        ("edited", "stock"),
        ("edited", "shuffled"),
    ]:
        d = [x - y0 for x, y0 in zip(y[a], y[b])]
        print(
            a,
            "vs",
            b,
            "fixed/lost",
            d.count(1),
            d.count(-1),
            "points",
            sum(d) / 4,
            "interval",
            interval(d),
        )


def memory(tag, data, folder=root):
    a = rows("memory-" + tag + ".csv", folder)
    assert len(a) == 3600
    screen = rows("reuse-screen-" + tag + ".csv")
    assert len(screen) == 70
    assert all(int(x["score"]) == int(x["fixed"]) - 5 * int(x["harm"]) for x in screen)
    rule = max(screen, key=lambda x: (int(x["score"]), -int(x["harm"]), int(x["fixed"])))
    assert rule == screen[0]
    print("memory", tag, rule)
    keys = sorted(range(100), key=lambda i: hashlib.sha256(("8312-" + str(i)).encode()).hexdigest())
    seen = set()
    for x in a:
        i, f, nb = map(int, (x["i"], x["fold"], x["neighbor"]))
        assert (i, f, x["policy"]) not in seen
        seen.add((i, f, x["policy"]))
        available = (keys[:50], sorted(keys[50:]), list(range(100)))[f]
        assert nb in available and int(x["covered"]) == int(i // 4 in available)
        assert x["source"] == data[i]["expected"]
        # The donor has the same operation as each corresponding template.
        assert x["label"] == data[nb * 4]["truth"]
        take = x["label"] in data[i]["legal"].split("|")
        if x["policy"] == "guarded":
            take = (
                take
                and float(x["similarity"]) >= float(rule["threshold"])
                and float(x["margin"]) >= float(rule["margin"])
            )
        assert take == bool(int(x["take"]))
        assert x["pick"] == (x["label"] if take else data[i][tag + "_pick"])
    for policy in ["facts", "matched", "guarded"]:
        for kind in ["represented", "absent", "full"]:
            selected = [
                x
                for x in a
                if x["policy"] == policy
                and (
                    (x["fold"] == "2")
                    if kind == "full"
                    else x["fold"] != "2" and (x["covered"] == "1") == (kind == "represented")
                )
            ]
            assert len(selected) == len(set(x["i"] for x in selected)) == 400
            selected.sort(key=lambda r: int(r["i"]))
            h = [int(r["truth"] == x["pick"]) for r, x in zip(data, selected)]
            d = [v - int(r["truth"] == r[tag + "_pick"]) for v, r in zip(h, data)]
            print(
                policy,
                kind,
                [sum(h[i : i + 100]) for i in range(0, 400, 100)],
                sum(h),
                "fix/loss",
                d.count(1),
                d.count(-1),
                "taken",
                sum(int(x["take"]) for x in selected),
                "incorrect transfers",
                sum(int(x["take"]) * (1 - v) for x, v in zip(selected, h)),
            )


class Negative(unittest.TestCase):
    def test_mutations(self):
        r = rows("results.csv")[200]
        for k, v in [
            ("source", "B" if r["expected"] == "A" else "A"),
            ("source", ""),
            ("rank", "add|add"),
            ("pick", "other"),
            ("missing", "nan"),
            ("missing", "0" if r["edited_pick"] == "unknown" else "1"),
        ]:
            with self.subTest(key=k, value=v), self.assertRaises(AssertionError):
                check(dict(r, **{"edited_" + k: v}), "edited")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    verify_grid()
    data = rows("results.csv")
    comparison(data)
    for tag in ["stock", "edited"]:
        memory(tag, data)
    corrected = root / "corrected"
    revised = json.loads((corrected / "frozen.json").read_text())
    assert (
        revised["hashes"]["trial"] == "828e5cf680388751955ced404c6b2e84a3fcffb61d097866b237c9b36b2d42c2"
    )
    assert (
        revised["hashes"]["donor"] == "fb2e4e05f4febfe485f81bd9c715a9f78e269aa71a2066f6932292b55599856b"
    )
    assert dict(revised, hashes=lock["hashes"]) == lock
    repeat = rows("results.csv", corrected)
    changed = set(range(340, 344))
    for i, (a, b) in enumerate(zip(data, repeat, strict=True)):
        if i not in changed:
            assert a == b, i
            continue
        for k in ["case", "truth", "expected", "group"]:
            assert a[k] == b[k]
        # choices() permutes the same legal operations when question wording changes.
        assert sorted(a["legal"].split("|")) == sorted(b["legal"].split("|"))
    for tag in ["stock", "edited"]:
        screen = "reuse-screen-" + tag + ".csv"
        if (corrected / screen).exists():
            assert rows(screen, corrected) == rows(screen)
    print("Corrected bank, unchanged settings and the same 396 unaffected decisions per arm")
    comparison(repeat, corrected)
    for tag in ["stock", "edited"]:
        memory(tag, repeat, corrected)
    unittest.main()
