"""A second round interpolates between the two best distinct attention edits and stock."""

from sweep import np, lib, guard, table, save, read, sys, development, encode, configs, gc
from score_grid import order


def neighbors(rows):
    best = []
    for r in sorted(rows, key=order, reverse=True):
        a = [float(r["L" + str(j)]) for j in (4, 5, 6)]
        if any(a) and a not in best:
            best.append(a)
    a, b = best[:2]
    return {"shrink": [k / 2 for k in a], "blend": [(k + j) / 2 for k, j in zip(a, b)]}


def tune():
    from score_grid import score, validate, norm_vector, lexical, blind, stats, assessment

    keys = development()
    q = blind(keys)
    k = lexical(q)
    rows = table("first.csv")

    def bits(name, scale):
        return np.array(
            list(next(r["hits"] for r in rows if r["tag"] == name and float(r["scale"]) == scale)),
            dtype=int,
        )

    stock = bits("stock", 0)
    prior = bits("prior", 1)
    coeffs = dict(configs, **neighbors(rows))
    tags = list(dict.fromkeys(r["tag"] for r in rows))[:3] + ["shrink", "blend"]
    for tag in tags:
        a = read("cache/" + tag + ".json")
        assert a["coeff"] == coeffs[tag]
        raw = np.load("cache/" + tag + ".npy", mmap_mode="r")
        center = next((float(r["scale"]) for r in rows if r["tag"] == tag), 0.5)
        scales = sorted(
            {max(0, center + d) for d in (-0.1875, -0.125, -0.0625, 0.0625, 0.125, 0.1875)}
            if tag in configs
            else {0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1.0, 1.25}
        )
        for scale in scales:
            if any(r["tag"] == tag and float(r["scale"]) == scale for r in rows):
                continue
            guard()
            p = score(q, raw * norm_vector(scale), k)
            validate(keys, q, p)
            y = stats(keys, p)
            rows.append(
                dict(
                    tag=tag,
                    scale=scale,
                    **{f"L{j+4}": v for j, v in enumerate(a["coeff"])},
                    **assessment(keys, y, stock, prior),
                    hits="".join(map(str, y)),
                )
            )
        print(tag, lib.low, flush=True)
        del raw
        gc.collect()
    rows.sort(key=order, reverse=True)
    save("search.csv", rows)
    print(len(rows), "candidates")
    for r in rows[:5]:
        print({k: v for k, v in r.items() if k != "hits"})


if __name__ == "__main__":
    name = sys.argv[1]
    if name == "tune":
        tune()
    else:
        encode(name, neighbors(table("first.csv"))[name], False)
