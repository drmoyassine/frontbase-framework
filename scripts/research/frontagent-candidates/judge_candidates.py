"""Record candidate-level decisions. Reveal answer keys only after freezing predictions."""

from pairs import np, read, sys, ops, prior, digest, blind, work, guard, lib, stock_sha
from pathlib import Path
from select_rules import all_views, evaluate
from sweep import save
from assess import truth, metrics


def checked(name, lock):
    p = Path(name + ".json")
    assert digest(p.read_bytes()) == lock["inputs"][name]
    return read(p)


def compare(tag):
    assert tag in ("test", "prior", "confirm")
    lock = read("lock.json")
    assert lock["model"] == stock_sha
    q, A, G, m, r = all_views(tag)
    ids = read("nomination.json") if tag == "confirm" else lock
    if tag != "prior":
        assert q == checked(tag, ids)
    rules = {
        "original": ["base", 1, "base", 1, 0, 0.44],
        "steps": lock["unpaired"],
        "same": lock["ablation"],
        "paired": lock["verifier"],
    }
    selections = {}
    for name, rule in rules.items():
        for w in ([3] if name == "original" else [3, 0]):
            key = name + str(w)
            p, g, s = evaluate(A, G, r, m, rule, w)
            selections[key] = p
            if w == 3:
                # Alter every excluded score. It must have no influence on a top-three decision.
                keep = np.zeros_like(m[:, :-1])
                np.put_along_axis(keep, r[:, :3], True, axis=1)
                alt = {k: np.where(keep, v, 1e4) for k, v in A.items()}
                pp, gg, ss = evaluate(alt, G, r, m, rule, w)
                assert np.array_equal(pp, p) and np.allclose(gg, g) and np.array_equal(ss, s)
    assert len(q) == (160 if tag == "confirm" else 400)
    guard()
    evidence = prior if tag == "prior" else checked(tag + "-keys", ids)
    assert blind(evidence) == q
    y, groups = truth(evidence)
    for k, p in selections.items():
        print(tag, k, metrics(y, groups, p, selections["original3"]))
    rows = []
    candidates = []
    with np.load(work / (tag + "-scores.npz")) as f:
        times = f["times"]
    for i, row in enumerate(q):
        a = evidence[i]
        legal = [j for j in r[i] if m[i, j]]
        rank = "|".join(ops[j] for j in legal)
        assert row["source"] == a["source"]
        result = dict(
            case=a["id"],
            group=int(a["group"]),
            source=row["source"],
            expected=a["source"],
            truth=a["key"],
            rank=rank,
            **{k: ops[p[i]] for k, p in selections.items()}
        )
        rows.append(result)
        for j in legal + [12]:
            assert ops[j] in row["labels"]

            # One row per legal candidate. Missing-data columns are evaluated before any confidence adjustment.
            def value(k):
                if j == 12:
                    return float(G[k][i])
                return float(A[k][i, j])

            candidates.append(
                dict(
                    case=a["id"],
                    operation=ops[j],
                    encoder_ms=round(float(times[i, j]), 6),
                    stage1=value("base"),
                    steps=float(A["quantity0.75"][i, j] if j != 12 else G["check_semantic"][i]),
                    paired=float(A["mixed"][i, j] if j != 12 else G["new1.0"][i]),
                )
            )
    save(tag + "-results.csv", rows)
    save(tag + "-scores.csv", candidates)
    print("min free MiB", lib.low)


if __name__ == "__main__":
    compare(sys.argv[1])
