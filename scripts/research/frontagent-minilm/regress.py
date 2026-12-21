"""Compare complete edited ONNX runs on two prior development banks."""

from iterate import variants, evaluate, bank
from pathlib import Path
import csv, json, sys


def load(folder, tag):
    with (Path(folder) / (tag + ".csv")).open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def summary(keys, data):
    assert len(keys) == len(data)
    assert all(k["source"] == d["source"] and d["pick"] in k["labels"] for k, d in zip(keys, data))
    return [sum(k["key"] == d["pick"] for k, d in zip(keys, data) if k["group"] == j) for j in range(4)]


def select(tags):
    ranks = []
    for tag in tags:
        first = summary(bank("challenge"), load("dev", tag))
        more = load("regress", tag)
        b = summary(bank("transfer"), more[:400])
        c = summary(bank("checkset"), more[400:])
        h = [json.loads((Path(d) / (tag + ".json")).read_text()) for d in ("dev", "regress")]
        assert h[0]["sha256"] == h[1]["sha256"]
        bad = 240 - first[-1] - b[-1] - c[-1]
        score = min(min(first), min(b), min(c) * 2.5)
        rank = (score, sum(first + b + c), -bad, -sum(h[0]["changes"].values()), tag)
        ranks.append(rank)
        print(tag, first, b, c, rank, flush=True)
    best = max(row for row in ranks if row[-1] != "stock")[-1]
    locked = dict(
        eligible=max(ranks)[-1],
        edit=best,
        shortlist=tags,
        config=variants[best],
        fresh="79afa25d3f6d435c0ab03ec9f646627e63c26da0a58f9919bcf08b1af414020b",
    )
    print(locked)
    Path("selection.json").write_text(json.dumps(locked, indent=2), encoding="utf8")


if __name__ == "__main__":
    tags = sys.argv[1:]
    for tag in tags:
        evaluate(tag, variants[tag], bank("transfer") + bank("checkset"), "regress")
    select(tags)
