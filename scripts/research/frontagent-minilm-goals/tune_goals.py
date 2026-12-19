"""Refine rank and abstention jointly on old banks, then change the actual MiniLM weights."""

import ast, json, sys
from encode_goals import read, norm_gain
from ranking import (
    blind,
    dev,
    np,
    cache,
    base_dev,
    metrics,
    rankkey,
    lexical_parts,
    kernels,
    outputs,
    decide,
    save,
    table,
    guard,
    lib,
    refs,
    n,
    names,
)


def legal_scores(q, x):
    return np.where(
        np.asarray([[op in r["labels"] for op in names] for r in q]), x[:, : len(names)], -np.inf
    )


def centered(q, x, s, beta):
    # Condition the sufficiency score on operation support. Strong support lowers abstention.
    return s - beta * (legal_scores(q, x).max(1) - 0.5)


def model(z, k, q, params, support=refs):
    v = kernels(z, k, len(support))
    x = outputs(v, support, *params["rank"])
    g = outputs(v, support, *params["gate"])
    s = centered(q, x, g, params["beta"])
    return decide(q, x, s, params["cut"])


def order(row):
    return rankkey(row) + (row["setting"],)


def refine():
    q = blind(dev)
    labels = np.array([r["key"] for r in dev])
    base = base_dev()
    correct = labels == np.array(base)
    groups = np.stack([np.array([r["group"] == i for r in dev]) for i in range(4)])
    k = lexical_parts(q)
    v = kernels(np.load(cache / "dev-stock.npy", mmap_mode="r"), k, n)
    heads = table("head-screen.csv")
    ranks = sorted([r for r in heads if r["mode"] == "rank"], key=lambda r: -int(r["score"]))
    # Compare the control with views that explicitly condition on the goal.
    keep = []
    for r in ranks:
        spec = ast.literal_eval(r["spec"])
        if spec[0] not in {s[0] for s in keep} or len(keep) < 4:
            keep.append(spec)
    gates = [ast.literal_eval(s) for s in sorted(set(r["spec"] for r in heads if r["mode"] == "gate"))]
    allg = [outputs(v, refs, *g) for g in gates]
    combos = []
    for op in keep:
        x = outputs(v, refs, *op)
        legal = legal_scores(q, x)
        best = np.array(names)[legal.argmax(1)] == labels
        for g, raw in zip(gates, allg):
            for beta in (0, 0.25, 0.5, 1):
                s = centered(q, x, raw, beta)
                trials = []
                for cutoff in (0.3, 0.35, 0.38, 0.4, 0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.55, 0.6):
                    wins = np.where(s >= cutoff, labels == "unknown", best)
                    by = groups @ wins.astype(int)
                    setting = dict(rank=op, gate=g, beta=beta, cut=cutoff)
                    trials.append(
                        dict(
                            setting=json.dumps(setting, separators=(",", ":")),
                            worst=min(by),
                            total=sum(by),
                            lost=int(np.sum(correct & ~wins)),
                            single=by[0],
                            compound=by[1],
                            record=by[2],
                            missing=by[3],
                        )
                    )
                combos.append(max(trials, key=order))
    combos.sort(key=order, reverse=True)
    save("joint-refine.csv", combos)
    choice = next(r for r in combos if json.loads(r["setting"])["rank"][0] not in ("old", "evidence"))
    print("best unrestricted", combos[0], flush=True)
    print("best goal-conditioned", choice, flush=True)
    setting = json.loads(choice["setting"])
    (cache / "selector.json").write_text(json.dumps(setting, indent=2))
    p = model(np.load(cache / "dev-stock.npy", mmap_mode="r"), k, q, setting)
    assert metrics(dev, p, base)["total"] == choice["total"]


def run(tag, steps, stage):
    q = blind(dev)
    k = lexical_parts(q)
    settings = read(cache / "selector.json")
    raw = np.load(cache / f"dev-{tag}.npy", mmap_mode="r")
    att = read(cache / f"dev-{tag}.json")["spec"]["att"]
    base = base_dev()
    rows = []
    for mode, strength in steps:
        guard()
        gain = norm_gain(mode, strength, False)
        p = model(raw * gain, k, q, settings)
        m = metrics(dev, p, base)
        spec = {"att": att, "mode": mode, "strength": strength}
        row = dict(setting=json.dumps(spec, separators=(",", ":")), tag=tag, stage=stage, **m)
        rows.append(row)
    rows.sort(key=order, reverse=True)
    save(cache / (stage + "-" + tag + ".csv"), rows)
    print("winner", tag, {k: v for k, v in rows[0].items() if k != "hits"}, "free", lib.low, flush=True)


def grid():
    return sum([table(cache / f"wide-{tag}.csv") for tag in ("stock", "amplify", "suppress")], [])


def local():
    a = sorted(grid(), key=order, reverse=True)
    for tag in ["stock", "amplify", "suppress"]:
        top = next(row for row in a if row["tag"] == tag and json.loads(row["setting"])["strength"] != 0)
        spec = json.loads(top["setting"])
        steps = [(spec["mode"], spec["strength"] + d) for d in (-0.12, -0.06, 0.06, 0.12)]
        run(tag, steps, "local")
    result = a + sum([table(cache / f"local-{tag}.csv") for tag in ("stock", "amplify", "suppress")], [])
    result.sort(key=order, reverse=True)
    save("edits.csv", result)
    print("final", {k: v for k, v in result[0].items() if k != "hits"})


if __name__ == "__main__":
    tag = sys.argv[1]
    if tag == "refine":
        refine()
    elif tag == "local":
        local()
    else:
        run(
            tag,
            [("joint", 0)]
            + [
                (mode, t)
                for mode in ("joint", "contrast", "independent", "operation")
                for t in (-0.25, 0.25, 0.5)
            ],
            "wide",
        )
