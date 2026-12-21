"""Account for every case. Eligibility, menu and routing are blind to truth."""

import csv, json, hashlib, statistics
from pathlib import Path


def aggregate(picks):
    for name in ("base", "memory", "calibrated", "0", "16", "cue"):
        score = [
            sum(
                row[name] == row["truth"] and row["source"] == row["expected_source"]
                for row in picks
                if int(row["group"]) == i
            )
            for i in range(4)
        ]
        abst = sum(r[name] == "unknown" and r["truth"] != "unknown" for r in picks)
        guess = sum(r[name] != "unknown" and r["truth"] == "unknown" for r in picks)
        wrong = sum(r["source"] != r["expected_source"] for r in picks)
        assert wrong == 0
        print(
            name,
            score,
            sum(score),
            "abstain/guess/wrong",
            abst,
            guess,
            wrong,
            "pass",
            min(score) >= 95 and wrong == 0,
        )
        if name in ("0", "16", "cue"):
            fixes = sum(r[name] == r["truth"] != r["memory"] for r in picks)
            breaks = sum(r["memory"] == r["truth"] != r[name] for r in picks)
            print("changes", fixes, breaks)


def score():
    data = json.load(open("challenge-keys.json", encoding="utf8"))
    inp = json.load(open("challenge.json", encoding="utf8"))
    sources = json.load(open("challenge-scope.json"))
    assert len(sources) == len(data) == 400
    retrieved = list(csv.DictReader(open("challenge-retrieval.csv")))
    subset = json.load(open("indices.json"))
    assert subset == [i for i, r in enumerate(retrieved) if float(r["margin"]) < 0.1]
    assert [inp[i] for i in subset] == json.load(open("ambiguous.json", encoding="utf8"))
    lines = Path("ambiguous.log").read_text(encoding="utf-8-sig").splitlines()
    assert any(line.startswith("Done ") for line in lines)
    assert hashlib.sha256(Path("ambiguous.json").read_bytes()).hexdigest() in lines[0]
    generated = {}
    events = []
    for line in lines:
        if not line.startswith("Trial "):
            continue
        t = json.loads(line[6:])
        i = subset[t["i"]]
        arm = t["arm"]
        assert (arm, t["cap"]) in (("0", 0), ("16", 16), ("cue", 0)) and not t["bias"]
        assert (
            t["source"] == data[i]["source"]
            and t["pick"] in inp[i]["labels"]
            and (i, arm) not in generated
        )
        generated[i, arm] = t
        d, v = t["draft"] or {}, t["result"]
        events.append(
            dict(
                case=data[i]["id"],
                arm=arm,
                source=t["source"],
                pick=t["pick"],
                prompt=d.get("prompt", 0) + v["prompt"],
                cache=v["cache"],
                draft=d.get("tokens", 0),
                tokens=v["tokens"],
                first=round(v["first"]),
                total=round(t["elapsed"]),
                prefill=round(d.get("prefill", 0) + v["prefill"]),
                decode=round(d.get("decode", 0) + v["decode"]),
                low=t["low"],
            )
        )
    assert len(generated) == 3 * len(subset)
    out = []
    for i, (q, r) in enumerate(zip(data, retrieved, strict=True)):
        assert q["q"] == inp[i]["q"] and str(i) == r["i"]
        row = dict(
            case=q["id"],
            group=q["group"],
            truth=q["key"],
            expected_source=q["source"],
            source=sources[i],
            **r
        )
        # Record scope is checked by validate.mjs on every row. Retain original
        # observed row for generated answers and audited scope on retrieval.
        for arm in ("0", "16", "cue"):
            v = generated.get((i, arm))
            if v:
                row["source"] = v["source"]
            row[arm] = r["second"] if v and v["pick"] == r["second"] else r["memory"]
        out.append(row)
    for name, rows in [("decisions", out), ("requests", events)]:
        with open(name + ".csv", "w", newline="", encoding="utf8") as f:
            w = csv.DictWriter(f, fieldnames=rows[0].keys())
            w.writeheader()
            w.writerows(rows)
    aggregate(out)
    for arm in ("0", "16", "cue"):
        z = [r for r in events if r["arm"] == arm]
        print(
            len(z),
            "requests",
            arm,
            "medians",
            *[
                statistics.median(r[k] for r in z)
                for k in ["prompt", "cache", "draft", "tokens", "first", "total"]
            ],
            "total ms",
            sum(r["total"] for r in z)
        )


if __name__ == "__main__":
    score()
