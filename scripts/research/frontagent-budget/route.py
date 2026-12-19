"""Freeze the ambiguous subset before scoring. Keep every arithmetic option."""

from pathlib import Path
import csv, json, hashlib, sys


def route(bank):
    questions = json.load(open(bank + ".json", encoding="utf8"))
    retrieval = list(csv.DictReader(open(bank + "-retrieval.csv")))
    blind = []
    idx = []
    for i, (r, q) in enumerate(zip(retrieval, questions, strict=True)):
        assert int(r["i"]) == i
        if float(r["margin"]) < 0.1:
            assert set(q) == {"text", "q", "labels"}
            blind.append(q)
            idx.append(i)
    data = json.dumps(blind, separators=(",", ":"), ensure_ascii=False).encode()
    Path("ambiguous.json").write_bytes(data)
    Path("indices.json").write_text(json.dumps(idx))
    print(len(idx), "routed", hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    route("challenge")
