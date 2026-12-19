"""Historical checker diagnostic. Run on all unresolved or illegal proposals."""

from replay import load
from statistics import median
from pathlib import Path
import hashlib, csv, json


def supplement():
    lines = Path("pending.log").read_text(encoding="utf-8-sig").splitlines()
    assert any(x.startswith("Done ") for x in lines)
    assert hashlib.sha256(Path("pending.json").read_bytes()).hexdigest() in lines[0]
    inputs = json.load(open("pending.json", encoding="utf8"))
    ids = json.load(open("pending-ids.json"))
    q = json.load(open("challenge.json", encoding="utf8"))
    assert [q[i] for i in ids] == inputs
    events = []
    decisions = load("decisions")
    for line in lines:
        if not line.startswith("Trial "):
            continue
        t = json.loads(line[6:])
        d = t["draft"] or {}
        v = t["result"]
        assert t["pick"] in inputs[t["i"]]["labels"]
        events.append(
            dict(
                case=decisions[ids[t["i"]]]["case"],
                arm=t["arm"],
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
    with open("supplement.csv", "w", newline="", encoding="utf8") as f:
        w = csv.DictWriter(f, fieldnames=events[0].keys())
        w.writeheader()
        w.writerows(events)


def check():
    decisions = load("decisions")
    choices = [r for r in load("control") if r["bank"] == "challenge"]
    assert len(choices) == len(decisions) == 400
    pending = []
    correct = [0] * 4
    for i, (c, d) in enumerate(zip(choices, decisions, strict=True)):
        assert c["source"] == d["expected_source"] and int(c["i"]) == i
        if c["pick"] in ("invalid", "unresolved"):
            pending.append(d)
        if c["pick"] == d["truth"]:
            correct[int(d["group"])] += 1
    print(
        "checker",
        correct,
        "unresolved",
        len(pending),
        "invalid",
        sum(c["pick"] == "invalid" for c in choices),
    )
    samples = load("requests") + load("supplement")
    by = {(r["case"], r["arm"]): r for r in samples}
    assert (
        len(samples)
        == len(by)
        == 3 * len(set(d["case"] for d in pending) | {r["case"] for r in load("requests")})
    )
    for arm in ("0", "cue", "16"):
        y = [0] * 4
        dur = []
        fixed = broken = 0
        for d in pending:
            r = by[d["case"], arm]
            assert d["expected_source"] == r["source"] and int(r["low"]) >= 2304
            old = by[d["case"], "0"]["pick"]
            y[int(d["group"])] += int(r["pick"] == d["truth"])
            fixed += old != d["truth"] == r["pick"]
            broken += old == d["truth"] != r["pick"]
            dur.append(int(r["total"]))
        print(arm, y, sum(y), "median ms", median(dur), "fixed/broken", fixed, broken)
    print("memory", sum(d["memory"] == d["truth"] for d in pending))


if __name__ == "__main__":
    import sys

    if "--collect" in sys.argv:
        supplement()
    check()
