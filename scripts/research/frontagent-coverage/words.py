from score import read, write
from pathlib import Path
import json


def measures():
    items = [
        json.loads(x[6:])
        for x in Path("word.log").read_text(encoding="utf-8-sig").splitlines()
        if x.startswith("Trial ")
    ]
    assert len(items) == 32
    keys = read("trial-keys.json")
    for arm in ["word3", "wordAll"]:
        data = sorted([r for r in items if r["task"] == arm], key=lambda x: x["i"])
        assert all(
            row["source"] == k["source"] and row["i"] == i
            for i, (row, k) in enumerate(zip(data, keys, strict=True))
        )
        print(
            arm,
            sum(k["key"] == r["pick"] for k, r in zip(keys, data)),
            sum(r["pick"] == "unknown" for r in data),
        )
    write("word-timing", items)


if __name__ == "__main__":
    measures()
