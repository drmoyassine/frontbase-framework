"""Model-free verification of the selected rules, scores, scope and example transfers."""

from pathlib import Path
import csv, hashlib, json, math, statistics, unittest, random
from collections import defaultdict

root = Path(__file__).resolve().parent


def read(name):
    return json.loads((root / name).read_text())


def rows(name):
    with (root / name).open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


lock = read("lock.json")
nomination = read("nomination.json")
arms = ["original3", "steps3", "steps0", "same3", "same0", "paired3", "paired0", "nominated"]


def verify_search():
    opt = rows("refined.csv")
    for paired, key in [("0", "unpaired"), ("1", "verifier")]:
        options = [r for r in opt if r["paired"] == paired]
        best = max(options, key=lambda r: (int(r["worst"]), int(r["total"]), -int(r["lost"])))
        assert json.loads(best["rule"]) == lock[key]
    for name in ["refined.csv", "initial.csv", "sufficiency.csv", "components-grid.csv"]:
        for r in rows(name):
            counts = [int(r[k]) for k in ("single", "compound", "named", "missing")]
            assert min(counts) == int(r["worst"]) and sum(counts) == int(r["total"]) == 559 + int(
                r["fixed"]
            ) - int(r["lost"])
    assert lock["unpaired"] == ["base", 0, "new1.0", 0.5, 0.5, 0.44]
    assert lock["verifier"] == ["mixed", 0.25, "new1.0", 0.5, 0.5, 0.41]
    assert lock["ablation"] == lock["verifier"][:-1] + [0.44]
    assert lock["model"] == "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
    choice = max(
        rows("nominations.csv"), key=lambda r: (int(r["worst"]), int(r["coverage"]), -float(r["alpha"]))
    )
    assert float(choice["alpha"]) == nomination["alpha"]
    assert nomination["parent"] == hashlib.sha256((root / "lock.json").read_text().encode()).hexdigest()


def evidence():
    items = [
        json.loads(line) for line in (root / "questions.jsonl").read_text(encoding="utf8").splitlines()
    ]
    bank = {r["id"]: r for r in items}
    assert len(bank) == len(items) == 960
    return bank


def load(tag):
    bank = evidence()
    data = rows(tag + "-results.csv")
    nominated = rows(tag + "-nominated.csv")
    scores = defaultdict(dict)
    for s in rows(tag + "-scores.csv"):
        assert s["operation"] not in scores[s["case"]]
        scores[s["case"]][s["operation"]] = {
            k: float(s[k]) for k in ["stage1", "steps", "paired", "encoder_ms"]
        }
    assert (
        len(data)
        == len({r["case"] for r in data})
        == len(nominated)
        == len(scores)
        == (160 if tag == "confirm" else 400)
    )
    assert sum(bool(r["source"]) for r in data) == (52 if tag == "confirm" else 132)
    for i, (r, u) in enumerate(zip(data, nominated, strict=True)):
        assert u["case"] == r["case"] and u["source"] == r["source"]
        assert int(r["group"]) == i * 4 // len(data)
        item = bank[r["case"]]
        assert item["key"] == r["truth"] and item["source"] == r["expected"]
        assert set(item["labels"]) == set(scores[r["case"]])
        if item["source"]:
            request, *records = item["text"].splitlines()
            hits = [record for record in records if record.startswith(item["source"] + " ")]
            assert len(hits) == 1 and hits[0].split(": ", 1)[1] + ". " + request == item["q"]
        else:
            assert item["text"] == item["q"]
        r["nominated"] = u["pick"]
        r["new"] = u["rank"]
    return data, scores


def check(r, s):
    assert r["source"] == r["expected"] and r["source"] in ["", "A", "B"]
    assert all(math.isfinite(n) for d in s.values() for n in d.values())
    assert all(d["encoder_ms"] > 0 for d in s.values())
    rank = r["rank"].split("|")
    new = r["new"].split("|")
    assert len(rank) == len(new) == len(s) - 1 and len(s) in (5, 9)
    assert set(rank) == set(new) == set(s) - {"unknown"} and r["truth"] in s
    assert (r["truth"] == "unknown") == (int(r["group"]) == 3)
    alpha = nomination["alpha"]
    assert rank == sorted(rank, key=lambda c: -s[c]["stage1"])
    assert new == sorted(rank, key=lambda c: -(alpha * s[c]["steps"] + (1 - alpha) * s[c]["stage1"]))
    for arm in arms:
        eligible = new[:3] if arm == "nominated" else rank[:3] if arm.endswith("3") else rank
        if arm == "original3":
            guess = "unknown" if s["unknown"]["stage1"] >= 0.44 else rank[0]
        else:
            rule = lock[
                (
                    "unpaired"
                    if arm.startswith("steps")
                    else "ablation" if arm.startswith("same") else "verifier"
                )
            ]
            _, mix, _, w, beta, cut = rule
            score = lambda k: (1 - mix) * s[k]["steps"] + mix * s[k]["paired"]
            top = max(eligible, key=score)
            absent = (
                (1 - w) * s["unknown"]["steps"] + w * s["unknown"]["paired"] - beta * (score(top) - 0.5)
            )
            guess = "unknown" if absent >= cut else top
        assert guess == r[arm], (r["case"], arm, guess, r[arm])


def interval(deltas):
    # Group domains and all the alternative goals from each premise together.
    parents = [*range(9), *range(25, 33), *range(50, 58)]
    clusters = defaultdict(int)
    for i, v in enumerate(deltas):
        p = i // 4
        if p >= 75:
            p = parents[p - 75]
        if p in (59, 61, 63, 65):
            p -= 1
        clusters[p] += v
    assert len(clusters) == 71
    rng = random.Random(305)
    groups = defaultdict(list)
    for k, v in clusters.items():
        groups[(k // 25, k in parents, k in (58, 60, 62, 64))].append(v)
    draws = sorted(sum(sum(rng.choices(g, k=len(g))) for g in groups.values()) / 4 for _ in range(10000))
    return draws[249], draws[9749]


def bank(tag):
    data, scores = load(tag)
    for r in data:
        check(r, scores[r["case"]])
    print(tag)
    for f in ("rank", "new"):
        print(
            f,
            [
                sum(r["truth"] in r[f].split("|")[:3] for r in data if int(r["group"]) == i)
                for i in range(3)
            ],
        )
    for arm in arms:
        h = [int(r[arm] == r["truth"]) for r in data]
        d = [v - int(r["original3"] == r["truth"]) for v, r in zip(h, data)]
        group = [sum(v for r, v in zip(data, h) if int(r["group"]) == g) for g in range(4)]
        reject = sum(r[arm] == "unknown" and r["truth"] != "unknown" for r in data)
        print(
            arm,
            group,
            sum(h),
            "fixed/broke",
            d.count(1),
            d.count(-1),
            "false refusals",
            reject,
            "pass",
            min(group) * 400 >= 95 * len(data),
        )
        if tag == "test" and arm in ["steps3", "paired3"]:
            print("paired 95% interval", interval(d))
    # Mutually exclusive order for supported examples. An omitted operation fails before
    # ranking. A correct first rank may still be lost at the sufficiency check.
    for arm in ("steps3", "paired3", "nominated"):
        loss = defaultdict(int)
        for r in data:
            if r["truth"] == "unknown":
                continue
            eligible = r["new" if arm == "nominated" else "rank"].split("|")[:3]
            cells = scores[r["case"]]
            mix = 0 if arm == "steps3" else 0.25
            first = max(eligible, key=lambda k: (1 - mix) * cells[k]["steps"] + mix * cells[k]["paired"])
            if r["truth"] not in eligible:
                loss["omitted"] += 1
            elif first != r["truth"]:
                loss["misranked"] += 1
            elif r[arm] == "unknown":
                loss["declined"] += 1
        assert sum(loss.values()) == sum(r[arm] != r["truth"] != "unknown" for r in data)
        print(arm, "supported failures", dict(loss))
    if tag == "test":
        for key in ["steps3", "same3", "paired3"]:
            print(
                "cases with two correct answers",
                key,
                sum(
                    all(row[key] == row["truth"] for row in (data[j * 4 + d], data[300 + i * 4 + d]))
                    for i, j in enumerate([*range(9), *range(25, 33), *range(50, 58)])
                    for d in range(4)
                ),
                sum(
                    all(row[key] == row["truth"] for row in (data[j * 4 + d], data[j * 4 + d + 4]))
                    for j in [58, 60, 62, 64]
                    for d in range(4)
                ),
            )
        print(
            "median ms for three pair encodings",
            statistics.median(
                sum(scores[r["case"]][op]["encoder_ms"] for op in r["rank"].split("|")[:3]) for r in data
            ),
        )
    return data


def examples(data):
    params = lock["catalog"]
    assert params["consensus"] == ["matched", "text", "goal"]
    seed = str(params["seed"])
    held = sorted(range(100), key=lambda i: hashlib.sha256((seed + "-" + str(i)).encode()).hexdigest())
    buckets = defaultdict(list)
    seen = set()
    for x in rows("reuse.csv"):
        f, i, j = int(x["fold"]), int(x["i"]), int(x["neighbor"])
        assert 0 <= f < 3 and 0 <= i < 400 and (f, i) not in seen
        seen.add((f, i))
        r = data[i]
        active = (held[:50], held[50:], range(100))[f]
        assert all(int(x[k]) in active for k in ("neighbor", "lex", "goal"))
        assert x["source"] == r["source"] and x["suggestion"] == data[j * 4]["truth"]
        assert math.isfinite(float(x["score"]))
        kind = "all" if f == 2 else "covered" if i // 4 in active else "missing"
        for w in ["3", "0"]:
            old = r["steps" + w]
            legal = r["rank"].split("|")[: int(w) or None] + ["unknown"]
            for policy in ["nearest", "threshold", "agreement"]:
                take = x["suggestion"] in legal
                if policy != "nearest":
                    take &= float(x["score"]) >= params["threshold"]
                if policy == "agreement":
                    take &= x["neighbor"] == x["lex"] == x["goal"]
                pick = x[policy + w]
                assert pick == (x["suggestion"] if take else old)
                buckets[(policy + w, kind)].append((i, pick == r["truth"], old == r["truth"], take))
    assert len(seen) == 1200
    for k, items in sorted(buckets.items()):
        assert len(items) == len(set(i for i, *_ in items)) == 400
        print(
            *k,
            "correct",
            sum(a for _, a, _, _ in items),
            "harm",
            sum(b and not a for _, a, b, _ in items),
            "incorrect transfers",
            sum(t and not a for _, a, _, t in items)
        )


class Mutations(unittest.TestCase):
    def test_changes(self):
        r, s = load("test")
        a = r[200]
        for key, value in [
            ("source", "A" if a["source"] == "B" else "B"),
            ("source", ""),
            ("rank", "add|add"),
            ("truth", "other"),
            ("steps3", "invalid"),
            ("new", ""),
            ("nominated", "invalid"),
        ]:
            with self.subTest(key=key, value=value), self.assertRaises(AssertionError):
                check(dict(a, **{key: value}), s[a["case"]])
        bad = s[a["case"]]
        bad["unknown"]["paired"] = float("nan")
        with self.assertRaises(AssertionError):
            check(a, bad)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    verify_search()
    bank("prior")
    examples(bank("test"))
    bank("confirm")
    unittest.main()
