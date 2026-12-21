"""Measure step-aware nomination independently of candidate-text verification."""

from pairs import np, read, digest, dev, sys, guard, lib
from select_rules import all_views, evaluate
from assess import truth, metrics
from sweep import save, table
from pathlib import Path
import json


def shortlist(A, m, alpha):
    scores = alpha * A["quantity0.75"] + (1 - alpha) * A["base"]
    return np.argsort(-np.where(m[:, :-1], scores, -np.inf), kind="stable")


def freeze():
    q, A, G, m, r = all_views("tune")
    lock = read("lock.json")
    y, g = truth(dev[800:])
    rows = []
    for alpha in [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]:
        rank = shortlist(A, m, alpha)
        if not alpha:
            assert np.array_equal(rank, r)
        hits = (rank[:, :3] == y[:, None]).any(1)
        correct = [int((hits & (g == j)).sum()) for j in range(3)]
        p = evaluate(A, G, rank, m, lock["verifier"], 3)[0]
        rows.append(
            dict(
                alpha=alpha,
                single=correct[0],
                compound=correct[1],
                named=correct[2],
                worst=min(correct),
                coverage=sum(correct),
                correct=int((p == y).sum()),
            )
        )
    # Choose scope by coverage, using the fewest ranking changes in ties.
    rows.sort(key=lambda x: (x["worst"], x["coverage"], -x["alpha"]), reverse=True)
    save("nominations.csv", rows)
    data = dict(
        alpha=rows[0]["alpha"],
        parent=digest(Path("lock.json").read_text().encode()),
        inputs={k: digest(Path(k + ".json").read_bytes()) for k in ["confirm", "confirm-keys"]},
    )
    p = Path("nomination.json")
    if p.exists():
        assert read(p) == data
    else:
        p.write_text(json.dumps(data, indent=2) + "\n")
    print(rows[0], data)


def run(tag):
    cfg = read("nomination.json")
    assert cfg["parent"] == digest(Path("lock.json").read_text().encode())
    lock = read("lock.json")
    q, A, G, m, r = all_views(tag)
    candidate = shortlist(A, m, cfg["alpha"])
    base = evaluate(A, G, r, m, ["base", 1, "base", 1, 0, 0.44], 3)[0]
    old = evaluate(A, G, r, m, lock["verifier"], 3)[0]
    new = evaluate(A, G, candidate, m, lock["verifier"], 3)[0]
    truthRows = table(tag + "-results.csv")
    from pairs import ops

    rows = []
    for i, row in enumerate(truthRows):
        assert row["source"] == q[i]["source"] and ops[old[i]] == row["paired3"]
        ranking = [ops[j] for j in candidate[i] if m[i, j]]
        rows.append(
            dict(case=row["case"], source=row["source"], rank="|".join(ranking), pick=ops[new[i]])
        )
    save(tag + "-nominated.csv", rows)
    y = np.array([ops.index(row["truth"]) for row in truthRows])
    g = np.array([int(row["group"]) for row in truthRows])
    print(tag, "nominated", metrics(y, g, new, base), "vs frozen", metrics(y, g, new, old))
    guard()
    print("minimum free", lib.low)


if __name__ == "__main__":
    if sys.argv[1] == "freeze":
        freeze()
    else:
        run(sys.argv[1])
