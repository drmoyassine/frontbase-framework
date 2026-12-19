"""Replay all choices and guard checks without a model or third-party packages."""

import csv
from pathlib import Path
from collections import Counter
from statistics import median
from score import counts, show
from route1 import audit


def load(name):
    with Path(__file__).with_name(name + ".csv").open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def scope(rows):
    assert all(r["expected"] == r["source"] for r in rows)
    print("sources", Counter(r["source"] for r in rows))


def measure(rows, arm):
    y = counts(rows, [r[arm] for r in rows])
    abstain = sum(r[arm] == "unknown" != r["truth"] for r in rows)
    guess = sum(r[arm] not in ("invalid", "unknown") and r["truth"] == "unknown" for r in rows)
    fixed = sum(r[arm] == r["truth"] != r["split"] for r in rows)
    lost = sum(r["split"] == r["truth"] != r[arm] for r in rows)
    print(arm, y, sum(y), "false abstentions/guesses", abstain, guess, "fixed/broken", fixed, lost)


def latency(calls):
    for arm in sorted(set(r["task"] for r in calls)):
        x = [r for r in calls if r["task"] == arm]
        print(
            arm,
            len(x),
            "invalid",
            sum(r["pick"] == "invalid" for r in x),
            "ms",
            *[median(float(r[k]) for r in x) for k in ["prefill", "first", "total"]],
            "p95",
            sorted(int(r["total"]) for r in x)[int((len(x) - 1) * 0.95)],
            "free",
            min(int(r["low"]) for r in x)
        )


def browser_checks():
    count = 0
    for log, source, arms in [
        ("trial", "trial", ["gate", "two", "three", "full"]),
        ("second", "second", ["full", "short", "wide", "gap"]),
        ("probe", "trial", ["binary"]),
        ("tune", "second", ["binary"]),
        ("word", "trial", ["wordAll", "word3"]),
    ]:
        calls = load(log + "-timing")
        rows = load(source + "-result")
        scope(rows)
        assert len(rows) == (16 if source == "trial" else 48)
        assert len(calls) == len(rows) * len(arms)
        assert len(set((r["i"], r["task"]) for r in calls)) == len(calls)
        for r in calls:
            i = int(r["i"])
            arm = r["task"]
            assert arm in arms and 0 <= i < len(rows) and r["source"] == rows[i]["expected"]
            assert int(r["low"]) >= 2304 and int(r["prompt"]) + int(r["tokens"]) + int(r["cache"]) <= 4096
            if arm in ("binary", "gate"):
                assert r["pick"] in ("Yes", "No")
            elif arm == "gap":
                assert r["pick"] in ("Complete", "Missing")
            else:
                rank = rows[i]["rank"].split("|")
                width = {"two": 2, "three": 3, "short": 3, "word3": 3}.get(arm, len(rank))
                assert r["pick"] in rank[:width] + ["unknown", "invalid"]
            if log == source:
                assert r["pick"] == rows[i][arm]
        print(log)
        latency(calls)
        count += len(calls)
        if log == source:
            show(
                rows,
                ["baseline", "coupled", "split"]
                + (["binary"] if source == "trial" else ["separate"])
                + [arm for arm in arms if arm not in ("gate", "gap")],
            )
            k = load(source + "-policy")
            assert [(v["case"], v["truth"]) for v in k] == [(v["case"], v["truth"]) for v in rows]
            scope(k)
            show(k, ["baseline", "coupled", "no_cards", "split"])
        if log in ("tune", "probe"):
            print(
                "binary accuracy",
                sum((r["pick"] == "No") == (rows[int(r["i"])]["truth"] == "unknown") for r in calls),
            )
    return count


def replay():
    trials = browser_checks()
    rows = load("transfer-result")
    calls = load("transfer-timing")
    assert len(rows) == len(set(r["case"] for r in rows)) == 400
    assert Counter(r["group"] for r in rows) == Counter({str(g): 100 for g in range(4)})
    scope(rows)
    latency(calls)
    by = {(int(r["original"]), r["task"]): r for r in calls}
    assert len(calls) == len(by) == 2 * sum(r["audit"] == "1" or r["routed"] == "1" for r in rows)
    for i, r in enumerate(rows):
        rank = r["rank"].split("|")
        assert int(r["i"]) == i and audit(i) == bool(int(r["audit"]))
        assert len(rank) == len(set(rank)) and len(rank) in (4, 8)
        assert r["split"] == ("unknown" if float(r["p"]) >= 0.44 else rank[0])
        routed = r["split"] != r["no_cards"]
        assert routed == bool(int(r["routed"]))
        for arm in ("short", "wide"):
            call = by.get((i, arm))
            pick = r["mini_" + arm]
            assert bool(call) == (routed or audit(i))
            if call:
                assert (
                    call["source"] == r["expected"] and int(call["low"]) >= 2304 and call["pick"] == pick
                )
                assert int(call["prompt"]) + int(call["cache"]) + int(call["tokens"]) <= 4096
                assert pick in (rank if arm == "wide" else rank[:3]) + ["unknown", "invalid"]
            assert r[arm] == (pick if routed else r["split"])
            assert r["guard_" + arm] == (
                pick
                if routed and (pick == "invalid" or "unknown" not in [r["split"], pick])
                else r["split"]
            )
    for arm in ("baseline", "coupled", "no_cards", "split", "short", "wide", "guard_short", "guard_wide"):
        measure(rows, arm)
    show(rows, [])
    print(
        "rank one with perfect answerability",
        counts(rows, ["unknown" if r["truth"] == "unknown" else r["rank"].split("|")[0] for r in rows]),
    )
    print(
        "perfect operation with predicted gate",
        counts(
            rows,
            [
                r["truth"] if (r["split"] == "unknown") == (r["truth"] == "unknown") else "error"
                for r in rows
            ],
        ),
    )
    print(
        "perfect disagreement intervention",
        counts(rows, [r["truth"] if r["routed"] == "1" else r["split"] for r in rows]),
    )
    sub = [r for r in rows if r["audit"] == "1"]
    for arm in ("mini_short", "mini_wide", "split"):
        measure(sub, arm)
    print("encoder ms", median(float(r["ms"]) for r in rows), "trials", trials + len(calls))


def reuse():
    original = load("transfer-result")
    data = load("reuse")
    for i, (a, b) in enumerate(zip(original, data, strict=True)):
        assert int(b["i"]) == i and b["source"] == a["source"]
        assert b["familiar"] in a["rank"].split("|") + ["unknown"]
        if b["opposed"]:
            j = int(b["partner"])
            assert i != j and data[j]["partner"] == str(i) and data[j]["opposed"]
            assert (a["truth"] == "unknown") != (original[j]["truth"] == "unknown")
            assert b["opposed"] in a["rank"].split("|") + ["unknown"]
        else:
            assert not b["partner"]
    for arm in ("familiar", "opposed"):
        sub = [dict(**a, **{arm: b[arm]}) for a, b in zip(original, data, strict=True) if b[arm]]
        print("sensitivity", arm, len(sub), Counter(r["group"] for r in sub))
        measure(sub, "split")
        measure(sub, arm)


def replication():
    for bank, size in [("transfer", 400), ("checkset", 160)]:
        data = load(bank + "-match")
        scope(data)
        assert len(data) == size and all(
            sum(int(r["group"]) == i for r in data) == size // 4 for i in range(4)
        )
        if bank == "transfer":
            assert [r["cold"] for r in data] == [r["split"] for r in load("transfer-result")]
            assert [r["pooled"] for r in data] == [r["familiar"] for r in load("reuse")]
        for i, r in enumerate(data):
            assert i == int(r["i"]) and float(r["sim"]) >= float(r["other_sim"])
            for ix, op, sim, method in [
                ("nearest", "choice", "sim", "qualified"),
                ("unseen", "other", "other_sim", "excluded"),
            ]:
                j = int(r[ix])
                assert j % 4 == (i + 1) % 4 and data[j]["truth"] == r[op]
                if ix == "unseen":
                    assert j // 4 != i // 4
                r[method] = r[op] if float(r[sim]) >= 0.45 else r["cold"]
        for arm in ("cold", "pooled", "choice", "qualified", "excluded"):
            print(bank, arm, counts(data, [r[arm] for r in data]))
        print(
            "used/excluded-control uses",
            *[sum(float(r[key]) >= 0.45 for r in data) for key in ("sim", "other_sim")]
        )
    calls = load("memory-timing")
    latency(calls)
    sample = [r for i, r in enumerate(data) if audit(i)]
    assert len(calls) == len(set((r["original"], r["task"]) for r in calls)) == 80
    for r in calls:
        i = int(r["original"])
        row = data[i]
        assert row == sample[int(r["i"])] and r["task"] in ("solo", "example")
        assert row["source"] == r["source"] and int(r["low"]) >= 2304
        assert int(r["prompt"]) + int(r["cache"]) + int(r["tokens"]) <= 4096
        row[r["task"]] = r["pick"]
    for arm in ["solo", "example"]:
        print(arm, counts(sample, [r[arm] for r in sample]))
    print(
        "examples corrected/broke",
        sum(r["solo"] != r["truth"] == r["example"] for r in sample),
        sum(r["example"] != r["truth"] == r["solo"] for r in sample),
    )


if __name__ == "__main__":
    replay()
    reuse()
    replication()
    print(
        "Total browser trials",
        sum(
            len(load(x + "-timing"))
            for x in ["trial", "second", "probe", "tune", "word", "transfer", "memory"]
        ),
    )
