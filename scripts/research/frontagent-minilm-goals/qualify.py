"""Fresh comparison. Verify the graph, then the frozen answers. Donors excluded."""

import json, sys, gc
from pathlib import Path
from combine import (
    branches,
    blended,
    lexical_parts,
    blind,
    dev,
    lib,
    np,
    refs,
    cache,
    read,
    save,
    guard,
    digest,
    table,
)
from encode_goals import n, encode, get_graph, clean, stock_sha
from measure import extract, predict, lexical, scores


def load(name):
    p = Path(name + ".json")
    assert digest(p.read_bytes()) == read("frozen.json")["hashes"][name]
    return read(p)


def as_rows(q, p, keys, cut):
    assert blind(keys) == q
    data = []
    for r, t, v in zip(q, p, keys, strict=True):
        assert r["source"] == v["source"] and t["pick"] in r["labels"]
        assert set(t["rank"]) == set(r["labels"]) - {"unknown"}
        assert t["pick"] == ("unknown" if t["missing"] >= cut else t["rank"][0])
        data.append(
            dict(
                case=v["id"],
                group=v["group"],
                source=r["source"],
                expected=v["source"],
                truth=v["key"],
                legal="|".join(r["labels"]),
                pick=t["pick"],
                rank="|".join(t["rank"]),
                missing=t["missing"],
            )
        )
    return data


def run(tag):
    lock = read("frozen.json")
    q = load("trial")
    clean(q)
    assert len(q) == 400
    if tag == "baseline":
        z, ms = extract(get_graph(), blind(refs) + q)
        p = predict(q, z[0], lexical(q))
        meta = dict(
            sha=stock_sha,
            changes={},
            spec={},
            free=lib.low,
            median_ms=round(float(np.median(ms[n:])), 4),
        )
    else:
        extra = blind(dev) if tag == "edited" else []
        spec = {} if tag == "stock" else dict(lock["edit"], shuffle=tag == "shuffled")
        states, meta = encode(blind(refs) + q + extra, spec)
        assert all(meta[k] == v for k, v in lock["graphs"][tag].items())
        z = states[: n + len(q)]
        np.save(cache / ("trial-" + tag + ".npy"), z)
        if extra:
            # Check all pre-screened choices against the real modified ONNX model.
            a = np.concatenate([states[:n], states[n + len(q) :]])
            old = table("development-edited.csv")
            parts = branches(extra, a, lexical_parts(extra), refs, lock["params"])
            check = blended(extra, parts, lock["mix"])
            assert all(
                x["pick"] == y["pick"] and "|".join(x["rank"]) == y["rank"]
                for x, y in zip(check, old, strict=True)
            )
            print("exact development predictions and rankings", len(check))
            del parts, a
            gc.collect()
        parts = branches(q, z, lexical_parts(q), refs, lock["params"])
        p = blended(q, parts, lock["mix"])
    guard()
    truth = load("trial-keys")
    data = as_rows(q, p, truth, 0.44 if tag == "baseline" else lock["mix"][2])
    save(cache / ("trial-" + tag + ".csv"), data)
    meta["free"] = lib.low
    (cache / ("trial-" + tag + ".json")).write_text(json.dumps(meta))
    print(tag, scores(truth, p), meta, flush=True)


def pack():
    tags = ["baseline", "stock", "edited", "shuffled"]
    records = {t: table(cache / ("trial-" + t + ".csv")) for t in tags}
    rows = []
    for i, r in enumerate(records["baseline"]):
        f = {k: r[k] for k in ["case", "group", "expected", "truth", "legal"]}
        for t, data in records.items():
            assert all(data[i][k] == f[k] for k in ("case", "group", "expected", "truth", "legal"))
            f.update({t + "_" + k: data[i][k] for k in ["source", "pick", "rank", "missing"]})
        rows.append(f)
    save("results.csv", rows)
    save("graphs.csv", [dict(tag=t, **read(cache / ("trial-" + t + ".json"))) for t in tags])
    assert digest((lib.p / "mini.onnx").read_bytes()) == stock_sha


if __name__ == "__main__":
    if sys.argv[1] == "pack":
        pack()
    else:
        run(sys.argv[1])
