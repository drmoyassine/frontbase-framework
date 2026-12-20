"""Learn independent acceptance scores. Query labels and record identifiers never enter MiniLM."""

from pairs import (
    np,
    guard,
    sys,
    old,
    dev,
    refs,
    n,
    ops,
    bank_hash,
    read,
    lib,
    work,
    blind,
    query,
    allowed,
)
from combine import branches, blended
from measure import lexical
from sweep import table
from retrieve1 import unit
import gc

support = refs + dev[:800]
N = len(support)
frozen = read(old / "frozen.json")


def vectors(tag):
    src = np.load(old / "cache/dev-stock.npy", mmap_mode="r")
    if tag == "fit":
        return src[:N]
    if tag == "tune":
        return src[N:]
    if tag == "prior":
        return np.load(old / "corrected/cache/trial-stock.npy", mmap_mode="r")[n:]
    return np.load(work / (tag + "-stock.npy"), mmap_mode="r")


def load_pairs(tag, q):
    mask = allowed(q)
    with np.load(work / (tag + ".npz")) as a:
        assert str(a["stamp"]) == bank_hash(q) and int(a["count"]) == int(mask.sum())
        x = a["features"]
        ms = a["ms"]
    assert len(x) == len(ms) == int(mask.sum()) and np.isfinite(x).all()
    loc = mask.cumsum().reshape(mask.shape) - 1
    return x, np.where(mask, loc, -1), np.where(mask, ms[loc], 0)


def similarity(x, nfit):
    z = unit(x - x[:nfit].mean(0))
    return z @ z[:nfit].T


def original(tag, u, v, q):
    z = np.concatenate([u[:n], v])
    p = branches(q, z, lexical(q), refs, frozen["params"])
    r = blended(q, p, frozen["mix"])
    if tag in ("tune", "prior"):
        path = old / ("development-stock.csv" if tag == "tune" else "corrected/results.csv")
        saved = table(path)[-len(q) :]
        prefix = "stock_" if tag == "prior" else ""
        for b, a in zip(saved, r, strict=True):
            assert b[prefix + "rank"].split("|") == a["rank"] and b[prefix + "pick"] == a["pick"]
    a, b, cut = frozen["mix"]
    assert b == 1 and cut == 0.44
    return np.column_stack([(1 - a) * p[0][:, :-1] + a * p[1][:, :-1], p[3]])


def solve(k, y, m, reg):
    guard()
    t = k + 0.3 * k * k
    return t[m:] @ np.linalg.solve(t[:m] + reg * np.eye(m, dtype=np.float32), y)


def compare(tag):
    guard()
    q = query(tag)
    s = blind(support)
    u, v = vectors("fit"), vectors(tag)
    scores = {"base": original(tag, u, v, q)}
    guard()
    tr, loc, a = load_pairs("fit", s)
    te, positions, times = load_pairs(tag, q)
    gold = np.array([ops.index(r["key"]) for r in support])
    assert len(gold) == N and (loc[np.arange(N), gold] >= 0).all()
    legal = allowed(q)
    for name in ["control", "pair", "aligned", "mixed"]:
        scores[name] = np.zeros((len(q), len(ops)), dtype=np.float32)
    for j, name in enumerate(ops):
        # The operation heads distinguish correct actions on answerable support only.
        # The missing-data head has both positives and negatives from all fit examples.
        train = np.flatnonzero((loc[:, j] >= 0) & ((gold != len(ops) - 1) | (j == len(ops) - 1)))
        test = np.flatnonzero(legal[:, j])
        m = len(train)
        assert m > 40 and len(test)
        x = np.concatenate([tr[loc[train, j]], te[positions[test, j]]]).astype(np.float32)
        z = np.concatenate([u[train], v[test]])
        target = (gold[train] == j).astype(np.float32)
        shift = target.mean()

        def sim(features):
            return similarity(features, m)

        def mean(arr, ids):
            return sum(sim(arr[:, k]) for k in ids) / len(ids)

        # The same positive and negative examples, with no candidate text, form the control.
        control = mean(z, [0, 1, 2, 3, 4, 5, 6, 7])
        pair = mean(x, [0, 1, 2, 3, 4, 5])
        aligned = (
            2 * sim(x[:, 1])
            + sim(x[:, 1] - x[:, 2])
            + sim(x[:, 2] - x[:, 3])
            + sim(x[:, 4])
            + sim(x[:, 5])
        ) / 6
        for setting, k in [
            ("control", control),
            ("pair", pair),
            ("aligned", aligned),
            ("mixed", (pair + control) * 0.5),
        ]:
            scores[setting][test, j] = shift + solve(k, target - shift, m, 0.22)
        del control, pair, aligned, x, z, k
        gc.collect()
    for s0 in scores.values():
        assert s0.shape == legal.shape and np.isfinite(s0).all()
    np.savez(work / (tag + "-scores.npz"), stamp=bank_hash(q), times=times, **scores)
    print(tag, "scored", len(q), "minimum free MiB", lib.low, flush=True)


if __name__ == "__main__":
    compare(sys.argv[1])
