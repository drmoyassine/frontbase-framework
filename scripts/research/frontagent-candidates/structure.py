"""Learn step compatibility across the existing operations, with a separate missing-evidence score."""

from verify import (
    support,
    N,
    query,
    vectors,
    guard,
    sys,
    np,
    work,
    lib,
    lexical,
    ops,
    solve,
    similarity,
    blind,
)
from pairs import bank_hash
from encode_goals import contrasts
import gc

# Only a decomposition of the fixed calculator grammar. No mappings from English queries to answers.
steps = [(0,), (1,), (2,), (3,), (2, 0), (2, 1), (0, 2), (1, 3), (0, 0), (2, 2), (1, 1), (0, 3)]
assert ["add", "subtract", "multiply", "divide"] == ops[:4]
assert [ops[p] + " twice" if p == q else ops[p] + " then " + ops[q] for p, q in steps[4:]] == ops[4:-1]


def run(tag):
    guard()
    q = query(tag)
    x = np.concatenate((vectors("fit"), vectors(tag)))
    lab = np.array([ops.index(r["key"]) for r in support])
    ok = np.flatnonzero(lab != 12)
    miss = (lab == 12).astype(np.float32)
    fit = lab[ok]
    # Predict each step from the same answerable rows. Share first steps between arities.
    second = np.flatnonzero(fit >= 4)

    def targets(y, w):
        t = (np.array(y)[:, None] == np.arange(w)).astype(np.float32)
        return t - t.mean(0)

    Y = targets(fit, 12)
    U = targets([steps[i][0] for i in fit], 4)
    V = targets([steps[fit[i]][1] for i in second], 4)
    grammar = targets([steps[i][-1] for i in fit], 4)

    def avg(keys):
        k = 0
        for i in keys:
            guard()
            a = x[:, i] if isinstance(i, int) else x[:, i[0]] - x[:, i[1]]
            k = k + similarity(a, N)
        return k / len(keys)

    words = lexical(q, blind(support))
    lex = (words["words"] + words["position"]) * 0.5
    del words
    near = avg([0, 1, 2, 10, 11])
    goal = avg([4, 7, 9, (7, 6)])
    delta = avg([5, (4, 6), (9, 8), 8])
    idx = np.r_[ok, np.arange(N, len(x))]
    b = np.r_[ok[second], np.arange(N, len(x))]
    out = {}
    for kind in ("quantity", "language", "goal"):
        guard()
        if kind == "quantity":
            K = (near * 3 + goal + lex * 2) / 6
        if kind == "language":
            K = (near + lex * 4 + goal) / 6
        if kind == "goal":
            K = (near + goal * 3 + lex * 2) / 6
        base = K[np.ix_(idx, ok)]
        tmp = solve(base, np.column_stack([Y, U, grammar]), len(ok), 0.15)
        v = solve(K[np.ix_(b, ok[second])], V, len(second), 0.15)
        A = tmp[:, :12] + np.eye(12)[fit].mean(0)
        B = np.stack([tmp[:, 12 + p[0]] for p in steps], 1)
        C = np.stack([tmp[:, 16 + p[-1]] for p in steps], 1)
        for i in range(4, 12):
            C[:, i] = 0.5 * (C[:, i] + v[:, steps[i][-1]])
        out[kind] = A
        out[kind + "Steps"] = (B + C) * 0.5
        del base, K
        gc.collect()
    # Same facts may be sufficient for one goal and insufficient for another.
    # Contrast the labels within such pairs using only fit indices.
    pairs = np.array(contrasts(support))
    print(tag, "paired fit contrasts", len(pairs), flush=True)
    for key in ("semantic", "language", "gap"):
        guard()
        if key == "semantic":
            K = (2 * near + goal + delta) * 0.25
        if key == "language":
            K = (near + goal + delta + lex * 3) / 6
        if key == "gap":
            K = (goal + 2 * delta + near * goal + lex) / 5
        K += 0.3 * K * K
        D = np.zeros((len(pairs), N), np.float32)
        D[np.arange(len(pairs)), pairs[:, 0]] = -1
        D[np.arange(len(pairs)), pairs[:, 1]] = 1
        R = np.eye(N, dtype=np.float32)
        R -= D.T @ np.linalg.solve(np.eye(len(pairs), dtype=np.float32) * 0.25 + D @ D.T, D)
        out["check_" + key] = miss.mean() + K[N:] @ np.linalg.solve(K[:N] + 0.35 * R, miss - miss.mean())
        del K, D, R
        gc.collect()
    np.savez(work / (tag + "-steps.npz"), stamp=bank_hash(q), **out)
    guard()
    print("steps done", tag, lib.low, flush=True)


if __name__ == "__main__":
    run(sys.argv[1])
