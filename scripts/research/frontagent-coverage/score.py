"""Only the scorer loads labels. Replay CSVs are independent of both runtimes."""

import csv, json, sys, statistics, hashlib
from pathlib import Path


def read(p):
    return json.loads(Path(p).read_text(encoding="utf8"))


def write(name, rows):
    with open(name + ".csv", "w", newline="", encoding="utf8") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


def counts(data, picks):
    return [
        sum(
            p == r["truth"] and r["source"] == r["expected"]
            for r, p in zip(data, picks, strict=True)
            if int(r["group"]) == g
        )
        for g in range(4)
    ]


def show(data, columns):
    print("wrong-source", sum(r["source"] != r["expected"] for r in data))
    for col in columns:
        y = counts(data, [r[col] for r in data])
        print(
            col,
            y,
            sum(y),
            "false-abstention",
            sum(r["truth"] != "unknown" and r[col] == "unknown" for r in data),
        )
    for k in (1, 2, 3):
        print(
            "coverage",
            k,
            [
                sum(r["truth"] in r["rank"].split("|")[:k] and int(r["group"]) == g for r in data)
                for g in range(3)
            ],
        )


def collect(name, arms):
    keys = read(name + "-keys.json")
    ranking = read(name + "-pred.json")
    inputs = read(name + ".json")
    calls = []
    by = {}
    if arms:
        lines = Path(name + ".log").read_text(encoding="utf-8-sig").splitlines()
        assert any(line.startswith("Done ") for line in lines)
        for data in (inputs, ranking):
            digest = hashlib.sha256(
                json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
            ).hexdigest()
            assert digest in lines[0], (lines[0], digest)
        for line in lines:
            if not line.startswith("Trial "):
                continue
            v = json.loads(line[6:])
            i, task = v["i"], v["task"]
            assert task in arms and (i, task) not in by and v["source"] == keys[i]["source"]
            assert v["low"] >= 2304
            assert v["pick"] in (
                ["Yes", "No", "invalid"]
                if task == "gate"
                else (
                    ["Complete", "Missing", "invalid"]
                    if task == "gap"
                    else list(inputs[i]["labels"]) + ["invalid"]
                )
            )
            calls.append(v)
            by[i, task] = v["pick"]
        assert len(calls) == len(keys) * len(arms)
        write(name + "-timing", calls)
        for task in arms:
            print(task, "ms", statistics.median(v["total"] for v in calls if v["task"] == task))
    rows = []
    for i, (r, p, q) in enumerate(zip(keys, ranking, inputs, strict=True)):
        assert (
            p["source"] == q["source"] == r["source"] and q["q"] == r["q"] and q["labels"] == r["labels"]
        )
        assert set(p["rank"]) == set(q["labels"]) - {"unknown"}
        row = dict(case=r["id"], group=r["group"], truth=r["key"], expected=r["source"], **p)
        row["rank"] = "|".join(p["rank"])
        for arm in arms:
            row[arm] = by[i, arm]
        if "gap" in arms:
            row["separate"] = (
                p["rank"][0]
                if row["gap"] == "Complete"
                else ("unknown" if row["gap"] == "Missing" else "invalid")
            )
        if "gate" in arms:
            row["binary"] = (
                p["rank"][0]
                if row["gate"] == "Yes"
                else ("unknown" if row["gate"] == "No" else "invalid")
            )
        rows.append(row)
    write(name + "-result", rows)
    show(
        rows,
        ["baseline", "coupled", "split"]
        + (["binary"] if "gate" in arms else [])
        + (["separate"] if "gap" in arms else [])
        + [a for a in arms if a not in ("gate", "gap")],
    )
    return rows


if __name__ == "__main__":
    collect(sys.argv[1], sys.argv[2:])
