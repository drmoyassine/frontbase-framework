"""Collect the frozen transfer test. No model access, no raw prose."""

from score import read, write
from route1 import eligibility, audit
from pathlib import Path
import json, hashlib


def collect():
    lines = Path("paired.log").read_text(encoding="utf-8-sig").splitlines()
    assert any(x.startswith("Done ") for x in lines)
    for file in ["paired", "paired-pred"]:
        assert hashlib.sha256(Path(file + ".json").read_bytes()).hexdigest() in lines[0]
    keys = read("transfer-keys.json")
    x = read("transfer.json")
    pred = read("transfer-final.json")
    sub = read("paired-ids.json")
    assert [i for i, r in enumerate(pred) if eligibility(r) or audit(i)] == sub
    assert [x[i] for i in sub] == read("paired.json")
    assert [dict(rank=pred[i]["rank"], source=pred[i]["source"]) for i in sub] == read("paired-pred.json")
    calls = []
    picks = {}
    for line in lines:
        if not line.startswith("Trial "):
            continue
        v = json.loads(line[6:])
        i = sub[v["i"]]
        arm = v["task"]
        assert v["source"] == keys[i]["source"] == pred[i]["source"]
        assert arm in ("short", "wide") and (i, arm) not in picks
        assert v["pick"] in list(x[i]["labels"]) + ["invalid"]
        if arm == "short":
            assert v["pick"] in pred[i]["rank"][:3] + ["invalid", "unknown"]
        assert v["low"] >= 2304
        calls.append(dict(original=i, **v))
        picks[i, arm] = v["pick"]
    assert len(calls) == 2 * len(sub)
    write("transfer-timing", calls)
    rows = []
    for i, (r, q, k) in enumerate(zip(pred, x, keys, strict=True)):
        assert i == r["i"] and r["source"] == q["source"] == k["source"] and q["q"] == k["q"]
        assert set(r["rank"]) == set(q["labels"]) - {"unknown"}
        assert r["split"] == ("unknown" if r["p"] >= 0.44 else r["rank"][0])
        row = dict(case=k["id"], group=k["group"], truth=k["key"], expected=k["source"], **r)
        row.update(rank="|".join(r["rank"]), routed=int(eligibility(r)), audit=int(audit(i)))
        for arm in ("short", "wide"):
            pick = picks.get((i, arm), "")
            row["mini_" + arm] = pick
            row[arm] = pick if eligibility(r) else r["split"]
            row["guard_" + arm] = (
                pick
                if eligibility(r)
                and (pick == "invalid" or (r["split"] != "unknown" and pick != "unknown"))
                else r["split"]
            )
        rows.append(row)
    write("transfer-result", rows)
    for name in ("trial", "second"):
        keys = read(name + "-keys.json")
        ranks = read(name + "-final.json")
        write(
            name + "-policy",
            [
                dict(
                    case=r["id"],
                    group=r["group"],
                    truth=r["key"],
                    expected=r["source"],
                    **{**p, "rank": "|".join(p["rank"])}
                )
                for r, p in zip(keys, ranks, strict=True)
            ],
        )


if __name__ == "__main__":
    collect()
