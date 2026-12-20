"""Score final operations, cost and scope without recording intermediate text."""

from pathlib import Path
import json, csv, sys, statistics, hashlib


def measure(log, keys, complete=True):
    lines = Path(log + ".log").read_text(encoding="utf-8-sig").splitlines()
    assert hashlib.sha256(Path(keys + ".json").read_bytes()).hexdigest() in lines[0]
    bank = json.loads(Path(keys + "-keys.json").read_text(encoding="utf8"))
    records = [json.loads(line[6:]) for line in lines if line.startswith("Trial ")]
    if complete and log == "pilot" and not any(line.startswith("Done ") for line in lines):
        # A session time jump interrupted case 13. Exclude the entire last
        # stratum. Repeated runs must bind to the same frozen question digest.
        again = Path("missing.log").read_text(encoding="utf-8-sig").splitlines()
        assert lines[0].split()[2:] == again[0].split()[2:]
        records = [r for r in records if r["i"] < 12]
        assert len(records) == 108
        repeat = [json.loads(t[6:]) for t in again if t.startswith("Trial ")]
        assert len(repeat) == 36 and all(t["i"] >= 12 for t in repeat)
        records += repeat
        lines = again
    if complete:
        assert any(line.startswith("Done ") for line in lines)
    print(len(records), "trials, min free", min(r["low"] for r in records))
    grouped = {}
    matrix = []
    for t in records:
        r = bank[t["i"]]
        d = t["draft"] or {}
        v = t["result"]
        arm = t.get("arm") or str(t["cap"]) + ("b" + str(t["bias"]) if t["bias"] else "")
        op = t["pick"]
        y = op == r["key"]
        row = dict(
            arm=arm,
            case=r["id"],
            group=r["group"],
            op=op,
            truth=r["key"],
            source=t["source"],
            wrong=int(t["source"] != r["source"]),
            correct=int(y and r["source"] == t["source"]),
            invalid=int(op == "invalid"),
            false_abstain=int(op == "unknown" and not y),
            false_answer=int(r["key"] == "unknown" and op not in ("unknown", "invalid")),
            prompt=d.get("prompt", 0) + v["prompt"],
            cache=v["cache"],
            prefill=round(d.get("prefill", 0) + v["prefill"], 2),
            draft=d.get("tokens", 0),
            limit=int(d.get("hit", False)),
            tokens=v["tokens"],
            decode=round(d.get("decode", 0) + v["decode"], 2),
            first=round(v.get("first") or 0),
            total=round(t["elapsed"]),
            low=t["low"],
        )
        g = grouped.setdefault(arm, {})
        assert r["id"] not in g
        g[r["id"]] = row
        matrix.append(row)
    if complete:
        with open(log + ".csv", "w", newline="", encoding="utf8") as f:
            w = csv.DictWriter(f, fieldnames=matrix[0].keys())
            w.writeheader()
            w.writerows(matrix)
    for name, g in grouped.items():
        if complete:
            assert len(g) == len(bank)
        data = list(g.values())
        agg = lambda k: sum(d[k] for d in data)
        med = lambda k: round(statistics.median(d[k] for d in data))
        flips = (
            [
                sum(
                    v["correct"] == x and grouped["0"][k]["correct"] != x
                    for k, v in g.items()
                    if k in grouped["0"]
                )
                for x in [1, 0]
            ]
            if "0" in grouped
            else []
        )
        print(
            name,
            len(data),
            [sum(d["correct"] for d in data if d["group"] == i) for i in range(4)],
            agg("correct"),
            "wrong/invalid/abst/guess",
            *[agg(k) for k in ("wrong", "invalid", "false_abstain", "false_answer")],
            "med prompt/cache/prefill/draft/final/first/total",
            *[med(k) for k in ("prompt", "cache", "prefill", "draft", "tokens", "first", "total")],
            "limits",
            agg("limit"),
            "fixed/broken",
            flips,
            "ms/hit",
            round(agg("total") / agg("correct")) if agg("correct") else None
        )
    return grouped


if __name__ == "__main__":
    measure(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else sys.argv[1], "--partial" not in sys.argv)
