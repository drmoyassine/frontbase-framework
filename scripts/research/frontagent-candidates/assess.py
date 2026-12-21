"""Compare the exact same MiniLM shortlist before and after verification."""

from pairs import np, guard, work, allowed, query, dev, ops, bank_hash, lib
from sweep import save


def inputs(tag):
    q = query(tag)
    with np.load(work / (tag + "-scores.npz")) as d:
        assert str(d["stamp"]) == bank_hash(q)
        scores = {k: d[k] for k in d.files if k not in ["stamp", "times"]}
    mask = allowed(q)
    rank = np.argsort(-np.where(mask[:, :-1], scores["base"][:, :-1], -np.inf), kind="stable")
    return q, scores, mask, rank


def predict(score, mask, rank, width, cut):
    # Never consider an unshortlisted operation. Unknown is always available.
    permit = mask[:, :-1].copy()
    if width:
        active = np.zeros_like(permit)
        np.put_along_axis(active, rank[:, :width], True, axis=1)
        permit &= active
    assert permit.any(1).all() and mask[:, -1].all()
    best = np.argmax(np.where(permit, score[:, :-1], -np.inf), axis=1)
    return np.where(score[:, -1] >= cut, len(ops) - 1, best)


def truth(data):
    return (np.array([ops.index(r["key"]) for r in data]), np.array([int(r["group"]) for r in data]))


def metrics(y, g, p, b):
    h = p == y
    ct = [int(h[g == k].sum()) for k in range(4)]
    return dict(
        single=ct[0],
        compound=ct[1],
        named=ct[2],
        missing=ct[3],
        worst=min(ct),
        total=sum(ct),
        lost=int(((b == y) & ~h).sum()),
        fixed=int(((b != y) & h).sum()),
        refused=int(((p == 12) & (y != 12)).sum()),
    )


def rankkey(r):
    return int(r["worst"]), int(r["total"]), -int(r["lost"])


def initial():
    q, s, m, r = inputs("tune")
    y, g = truth(dev[800:])
    base = predict(s["base"], m, r, 3, 0.44)
    rows = []
    print(
        "coverage",
        [
            [int(((r[:, :3] == y[:, None]).any(1) & (g == c)).sum()), int((g == c).sum())]
            for c in range(3)
        ],
    )
    for key in s:
        for w in (3, 0):
            p = predict(s[key], m, r, w, 0.44)
            item = dict(name=key, width=w, **metrics(y, g, p, base))
            print(item)
            rows.append(item)
    save("initial.csv", rows)
    guard()
    print("min free", lib.low)


if __name__ == "__main__":
    initial()
