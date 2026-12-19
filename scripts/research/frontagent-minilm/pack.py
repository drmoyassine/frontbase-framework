"""Retain decisions and provenance only. No model weights or private states."""

import csv, json, statistics
from pathlib import Path
from measure import read, bank
from regress import load
from confirm import write


def collect():
    lock = read("selection.json")
    full = []
    for folder, banks, tags in [
        ("dev", ["challenge"], sorted(p.stem for p in Path("dev").glob("*.json"))),
        ("regress", ["transfer", "checkset"], lock["shortlist"]),
        ("final", ["fresh"], ["stock", lock["edit"], "shuffled"]),
    ]:
        keys = sum([bank(b) for b in banks], [])
        details = [
            {
                "case": k["id"],
                "group": k["group"],
                "expected": k["source"],
                "truth": k["key"],
                "legal": "|".join(k["labels"]),
            }
            for k in keys
        ]
        for tag in tags:
            meta = read(Path(folder) / (tag + ".json"))
            rows = load(folder, tag)
            assert meta["min_free"] >= 2304 and meta["variant"] == tag
            for i, (d, r) in enumerate(zip(details, rows, strict=True)):
                assert int(r["i"]) == i and r["source"] == d["expected"]
                assert r["pick"] == (
                    "unknown" if float(r["missing"]) >= 0.44 else r["rank"].split("|")[0]
                )
                assert set(r["rank"].split("|")) == set(d["legal"].split("|")) - {"unknown"}
                d[tag] = r["pick"]
                if folder == "final":
                    for field in ("source", "rank", "missing", "ms"):
                        d[tag + "_" + field] = r[field]
            full.append(
                dict(
                    stage=folder,
                    graph=tag,
                    sha256=meta["sha256"],
                    edit=json.dumps(meta["config"], sort_keys=True),
                    tensors=len(meta["changes"]),
                    coordinates=sum(meta["changes"].values()),
                    free=meta["min_free"],
                    median_ms=statistics.median(float(r["ms"]) for r in rows),
                )
            )
            if folder == "final":
                extra = load("reuse", tag)
                assert len(extra) == 2 * len(keys)
                for j, r in enumerate(extra):
                    i = j % len(keys)
                    assert int(r["i"]) == i and r["source"] == details[i]["expected"]
                    assert r["mode"] == ("all" if j >= len(keys) else "half")
                    assert r["pick"] == (
                        "unknown" if float(r["missing"]) >= 0.44 else r["rank"].split("|")[0]
                    )
                    details[i][tag + "_" + r["mode"]] = r["pick"]
        write(".", folder, details)
    write(".", "runs", full)


if __name__ == "__main__":
    collect()
