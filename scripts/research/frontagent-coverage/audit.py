"""Check experiment isolation from the generated fixtures without loading weights."""

import hashlib, re, os
from pathlib import Path
from score import read
from replay import load


def main():
    prior = Path(os.getenv("PREVIOUS_LAB", "../sprint30b"))
    support = read(prior / "valid.json")
    names = ["probe", "tune", "validation", "exam", "confirm", "contrasts"]
    rows = (
        sum([support[k] for k in names], [])
        + read(prior / "hold.json")
        + read(prior / "challenge-keys.json")
    )
    assert len(rows) == 1136

    def mask(r):
        return re.sub(r"\d+", "some", r["q"].lower())

    seen = set(map(mask, rows))
    assert len(read("cards.json")) == 176
    seen.update(map(mask, read("cards.json")))
    assert (
        hashlib.sha256(Path("transfer.json").read_bytes()).hexdigest()
        == "231b23d762bc40d54a5a5212399d0b2e826ee36a2d60c8fe1734214848a85470"
    )
    for name in ["trial", "second", "transfer", "checkset"]:
        keys = read(name + "-keys.json")
        blind = read(name + ".json")
        results = load(name + ("-match" if name == "checkset" else "-result"))
        for k, b, r in zip(keys, blind, results, strict=True):
            assert mask(b) not in seen
            seen.add(mask(b))
            assert b == {f: k[f] for f in ["q", "labels", "source"]}
            assert k["key"] == r["truth"] and k["source"] == r["expected"] == r["source"]
            assert k["group"] == int(r["group"])
            if name != "checkset":
                assert k["id"] == r["case"]
                assert set(b["labels"]) == set(r["rank"].split("|")) | {"unknown"}
            else:
                assert all(r[op] in b["labels"] for op in ("cold", "pooled", "other", "choice"))
        print(
            name,
            len(keys),
            "isolated",
            sum(bool(r["source"]) for r in keys),
            "actions",
            sum(len(r["labels"]) for r in keys),
        )
    keys = read("transfer-keys.json")
    for i, r in enumerate(load("reuse")):
        if r["partner"]:
            a, b = mask(keys[i]), mask(keys[int(r["partner"])])
            assert a != b and a.partition(".")[0] == b.partition(".")[0]


if __name__ == "__main__":
    main()
