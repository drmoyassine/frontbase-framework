"""Cross-check retained decisions against regenerated inputs and scoped actions."""

from pathlib import Path
import json
from replay import load


def check(bank):
    questions = json.loads(Path(bank + "-keys.json").read_text(encoding="utf8"))
    scopes = json.loads(Path(bank + "-scope.json").read_text(encoding="utf8"))
    assert len(questions) == len(scopes) == len(set(q["id"] for q in questions))
    byid = {r["id"]: (r, source) for r, source in zip(questions, scopes, strict=True)}
    for r, source in byid.values():
        assert r["source"] == source
    if bank == "challenge":
        for row in load("decisions"):
            r, source = byid[row["case"]]
            assert (
                source == row["source"] and r["key"] == row["truth"] and r["group"] == int(row["group"])
            )
            assert all(
                row[k] in r["labels"]
                for k in ("base", "memory", "calibrated", "second", "0", "16", "cue")
            )
        for row in load("requests"):
            r, source = byid[row["case"]]
            assert source == row["source"] and row["pick"] in r["labels"]
    else:
        for row in load(bank):
            r, source = byid[row["case"]]
            assert (
                r["group"] == int(row["group"]) and source == row["source"] and row["op"] in r["labels"]
            )
            assert r["key"] == row["truth"]
        for row, r in zip(load(bank + "-retrieval"), questions, strict=True):
            assert all(row[k] in r["labels"] for k in ("base", "memory", "calibrated", "second"))
    print(bank, len(questions), "scopes and decisions checked")


if __name__ == "__main__":
    for name in ("pilot", "refine", "challenge"):
        check(name)
