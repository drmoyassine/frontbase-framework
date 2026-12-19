"""Development only. Keep the prior selector, the same 912 references and the 0.44 gate."""

from sweep import (
    np,
    n,
    refs,
    lib,
    sys,
    table,
    save,
    read,
    blind,
    validate,
    norm_vector,
    guard,
    development,
    stats,
    B,
    gc,
)
from measure import lexical, unit, view, decide
from retrieve1 import names


def score(q, z, k):
    # Same ridge coefficients as lookup. Solve against 13 labels, not 1,360 RHSs.
    guard()
    y = unit(z - z[:n].mean(0))

    def sim(i):
        return y[:, i] @ y[:n, i].T

    v = dict(k, nums=(sim(0) + sim(1) + sim(2)) / 3, goal=sim(3), delta=sim(4))

    def lookup(fields, target):
        kernel = view(v, fields)
        return kernel[n:] @ np.linalg.solve(kernel[:n] + 0.08 * np.eye(n), target)

    labels = np.array([r["key"] for r in refs])
    known = lookup("position words nums", labels[:, None] == np.array(names + ["unknown"])[None, :])
    missing = (labels == "unknown").astype(float)
    prob = missing.mean() + lookup("goal delta position words nums", missing - missing.mean())
    return decide(q, known, prob, 0.44)


def safety(y, stock, prior):
    lost = (stock == 1) & (prior == 0)
    fixes = (stock == 0) & (prior == 1)
    keep = (stock == 1) & (prior == 1)
    assert lost[-400:].sum() == 15 and fixes[-400:].sum() == 26
    return dict(
        recovered=int(y[-400:][lost[-400:]].sum()),
        retained=int(y[-400:][fixes[-400:]].sum()),
        new_errors=int((1 - y[keep]).sum()),
        breaks=int((1 - y[stock == 1]).sum()),
    )


def assessment(keys, y, stock, prior):
    split = [0, 400, 800, 960, 1360]
    banks = np.stack([y[a:b].reshape(4, -1).sum(1) for a, b in zip(split, split[1:])])
    four = banks.sum(0)
    cost = safety(y, stock, prior)
    # Penalize lost stock hits AND penalize damaging examples correct under both.
    utility = int(y.sum()) - cost["breaks"] - cost["new_errors"]
    return dict(
        total=int(y.sum()),
        single=int(four[0]),
        compound=int(four[1]),
        record=int(four[2]),
        missing=int(four[3]),
        worst=int(four.min()),
        weakest_pct=float((banks / [[1], [1], [0.4], [1]]).min()),
        utility=utility,
        **cost,
    )


def order(row):
    return (int(row["utility"]), int(row["worst"]), int(row["total"]), -int(row["breaks"]), row["tag"])


def run(tags, filename):
    keys = development()
    q = blind(keys)
    k = lexical(q)
    rows = []
    stock = None
    prior = None
    for tag in tags:
        a = read("cache/" + tag + ".json")
        raw = np.load("cache/" + tag + ".npy", mmap_mode="r")
        scales = [0, 0.25, 0.5, 0.75, 1, 1.25]
        for scale in scales:
            guard()
            state = raw * norm_vector(scale)
            p = score(q, state, k)
            validate(keys, q, p)
            y = stats(keys, p)
            if (tag, scale) in [("stock", 0), ("prior", 1)]:
                old = "stock" if tag == "stock" else "stronger"
                data = sum([table(B / f"{d}/{old}.csv") for d in ("dev", "regress", "final")], [])
                assert all(
                    d["pick"] == o["pick"] and "|".join(d["rank"]) == o["rank"]
                    for d, o in zip(p, data, strict=True)
                )
                assert max(abs(d["missing"] - float(o["missing"])) for d, o in zip(p, data)) < 1e-4
                if tag == "stock":
                    stock = y
                else:
                    prior = y
            rows.append(
                (dict(tag=tag, scale=scale, **{f"L{j+4}": v for j, v in enumerate(a["coeff"])}), y)
            )
        print(tag, "totals", [sum(y) for r, y in rows if r["tag"] == tag], lib.low, flush=True)
        del raw, state
        gc.collect()
    result = [
        dict(row, **assessment(keys, y, stock, prior), hits="".join(map(str, y))) for row, y in rows
    ]
    result.sort(key=order, reverse=True)
    save(filename, result)
    print("best", [{k: v for k, v in r.items() if k != "hits"} for r in result[:2]], flush=True)


if __name__ == "__main__":
    from sweep import configs

    run(sys.argv[2:] or list(configs), sys.argv[1])
