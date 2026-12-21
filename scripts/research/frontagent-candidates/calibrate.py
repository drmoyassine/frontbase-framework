"""Pick a ranking and an abstention score on development data only."""

from assess import inputs, metrics, rankkey, truth, predict
from pairs import np, guard, lib, work, bank_hash, dev
from sweep import save


def views(tag):
    q, s, m, r = inputs(tag)
    with np.load(work / (tag + "-steps.npz")) as z:
        assert str(z["stamp"]) == bank_hash(q)
        A = {k: v[:, :-1] for k, v in s.items()}
        G = {k: v[:, -1] for k, v in s.items()}
        for k in ["quantity", "language", "goal"]:
            A[k] = z[k]
            A[k + "Steps"] = z[k + "Steps"]
            for t in [0.25, 0.5, 0.75]:
                A[k + str(t)] = A[k] * (1 - t) + t * A[k + "Steps"]
        for k in ["semantic", "language", "gap"]:
            G["check_" + k] = z["check_" + k]
    return q, A, G, m, r


def join(a, g):
    return np.column_stack([a, g])


def screen():
    q, A, G, m, r = views("tune")
    y, g = truth(dev[800:])
    base = predict(join(A["base"], G["base"]), m, r, 3, 0.44)
    records = []
    for op, score in A.items():
        # First measure ranking alone. Missing facts are measured separately.
        p = predict(join(score, G["base"]), m, r, 3, 10)
        hits = [int(((p == y) & (g == k)).sum()) for k in range(3)]
        records.append(
            dict(
                target="operation",
                name=op,
                cut="",
                a=hits[0],
                b=hits[1],
                c=hits[2],
                worst=min(hits),
                score=sum(hits),
            )
        )
    for key, val in G.items():
        for cut in [0.36, 0.39, 0.42, 0.45, 0.48, 0.51, 0.54]:
            hit = int(((val >= cut) & (y == 12)).sum())
            answered = int(((val < cut) & (y != 12)).sum())
            records.append(
                dict(
                    target="sufficiency",
                    name=key,
                    cut=cut,
                    a=answered,
                    b=hit,
                    c="",
                    worst=min((hit * 3), answered),
                    score=hit * 3 + answered,
                )
            )
    save("components.csv", records)
    for target in ["operation", "sufficiency"]:
        best = sorted(
            [d for d in records if d["target"] == target], key=lambda d: d["score"], reverse=True
        )
        print(target, *best[:4], sep="\n")
    rows = []
    for op, a in A.items():
        for name, t in G.items():
            for cut in [0.36, 0.39, 0.42, 0.45, 0.48, 0.51, 0.54]:
                pick = predict(join(a, t), m, r, 3, cut)
                rows.append(dict(op=op, gate=name, cut=cut, **metrics(y, g, pick, base)))
    rows.sort(key=rankkey, reverse=True)
    print("best", rows[0])
    save("components-grid.csv", rows)
    guard()
    print("free", lib.low)


if __name__ == "__main__":
    screen()
