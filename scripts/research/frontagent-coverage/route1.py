"""Blind paired trials. Every discordant decision, plus one audit row per template."""

import json, hashlib
from pathlib import Path
from score import read


def eligibility(r):
    return r["no_cards"] != r["split"]


def audit(i):
    return i % 4 == (i // 4) % 4


def subset():
    questions = read("transfer.json")
    ranks = read("transfer-final.json")
    assert len(questions) == len(ranks) == 400
    ids = [i for i, row in enumerate(ranks) if eligibility(row) or audit(i)]
    print("discordant", sum(map(eligibility, ranks)), "paired", len(ids))
    # The decoder receives no reference scores, keys or question identifiers.
    output = [dict(rank=ranks[i]["rank"], source=questions[i]["source"]) for i in ids]
    for tag, data in [
        ("paired", [questions[i] for i in ids]),
        ("paired-pred", output),
        ("paired-ids", ids),
    ]:
        blob = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
        Path(tag + ".json").write_bytes(blob)
        print(tag, hashlib.sha256(blob).hexdigest())


if __name__ == "__main__":
    subset()
