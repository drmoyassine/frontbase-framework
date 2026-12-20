"""Combine the operand and goal scores without changing source permissions."""

import json
from tune_goals import (
    outputs,
    kernels,
    refs,
    blind,
    dev,
    base_dev,
    cache,
    read,
    save,
    table,
    lexical_parts,
    decide,
    norm_gain,
    lib,
    np,
    guard,
    metrics,
    rankkey,
)
from encode_goals import digest, graph
from measure import unit
from pathlib import Path


def branches(q, z, k, support, params):
    N = len(support)
    v = kernels(z, k, N)
    old = outputs(v, support, "old", "supported", 0.35, 0)
    target = outputs(v, support, *params["rank"])
    align = outputs(v, support, *params["gate"])

    # Preserve the lexical and position scores in a second sufficiency estimate.
    def sim(x):
        a = unit(x - x[:N].mean(0))
        return a @ a[:N].T

    from ranking import ridge

    K = (2 * v["lex"] + v["nums"] + sim(z[:, 4]) + sim(z[:, 5])) / 5
    stable = ridge(K + 0.3 * K * K, support, "gate")
    return old, target, stable, align


def blended(q, parts, choice):
    old, target, stable, align = parts
    a, b, cut = choice
    return decide(q, (1 - a) * old + a * target, (1 - b) * stable + b * align, cut)


def tune():
    guard()
    broad = table("edits.csv")
    params = read(cache / "selector.json")
    q = blind(dev)
    base = base_dev()
    k = lexical_parts(q)
    best = {}
    for row in broad:
        if row["tag"] == "stock" and not json.loads(row["setting"])["strength"]:
            continue
        best.setdefault(row["tag"], row)
    trials = [("stock", dict(att=0, mode="joint", strength=0))]
    trials.extend((tag, json.loads(t["setting"])) for tag, t in best.items())
    records = []
    for tag, spec in trials:
        z = np.load(cache / ("dev-" + tag + ".npy"), mmap_mode="r") * norm_gain(
            spec["mode"], spec["strength"], False
        )
        parts = branches(q, z, k, refs, params)
        for a in (0.125, 0.25, 0.5):
            for b in (0.125, 0.25, 0.5, 0.75, 1):
                for c in (0.38, 0.40, 0.42, 0.44, 0.46, 0.48):
                    p = blended(q, parts, (a, b, c))
                    m = metrics(dev, p, base)
                    m.pop("hits")
                    records.append(
                        dict(
                            tag=tag,
                            spec=json.dumps(spec, sort_keys=True),
                            mix=json.dumps([a, b, c]),
                            **m
                        )
                    )
        guard()
    # Require the same mixture for the exact stock-vs-edit comparison.
    records.sort(key=rankkey, reverse=True)
    save("combined.csv", records)
    control = next(t for t in records if t["spec"] == json.dumps(trials[0][1], sort_keys=True))
    candidates = [t for t in records if t["mix"] == control["mix"] and t["spec"] != control["spec"]]
    assert len(candidates) == 3
    winner = candidates[0]
    print("stock", control, "best edit", winner, "best unrestricted", records[0], flush=True)
    mix = json.loads(winner["mix"])
    for tag, r in [("stock", control), ("edited", winner)]:
        spec = json.loads(r["spec"])
        z = np.load(cache / ("dev-" + r["tag"] + ".npy"), mmap_mode="r") * norm_gain(
            spec["mode"], spec["strength"], False
        )
        d = blended(q, branches(q, z, k, refs, params), mix)
        save(
            "development-" + tag + ".csv",
            [
                dict(
                    case=t["id"],
                    group=t["group"],
                    truth=t["key"],
                    original=o,
                    source=u["source"],
                    expected=t["source"],
                    legal="|".join(u["labels"]),
                    pick=p["pick"],
                    rank="|".join(p["rank"]),
                    missing=p["missing"],
                )
                for t, o, u, p in zip(dev, base, q, d, strict=True)
            ],
        )
    print("min RAM", lib.low)
    return dict(
        params=params, mix=mix, edit=json.loads(winner["spec"]), first=json.loads(broad[0]["setting"])
    )


def lock(result):
    assert (
        digest(Path("trial.json").read_bytes())
        == "ee6c305b1e112438150b8aad251a3a84f87ccfa2bdb48f42d85c85263aa0e4d4"
    )
    hashes = {
        p: digest(Path(p + ".json").read_bytes()) for p in ("trial", "trial-keys", "donor", "donor-keys")
    }
    result["hashes"] = hashes
    result["graphs"] = {}
    for tag, spec in [
        ("stock", {}),
        ("edited", result["edit"]),
        ("shuffled", dict(result["edit"], shuffle=True)),
    ]:
        g, changed = graph(**spec)
        result["graphs"][tag] = dict(sha=digest(g.SerializeToString()), changes=changed)
        del g
    assert len(set(r["sha"] for r in result["graphs"].values())) == 3
    dest = Path("frozen.json")
    if dest.exists():
        assert read(dest) == result
    else:
        dest.write_text(json.dumps(result, indent=2) + chr(10))
    print(result)


if __name__ == "__main__":
    lock(tune())
