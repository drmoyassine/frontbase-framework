"""Screen possible fixed changes to the final normalizer and hidden-state geometry."""

from measure import bank, blind, np, lexical, predict, display, n, refs, guard, lib, scores
import csv


def geometry(s, kind):
    # Never derive edits from evaluation embeddings. Axes use reference dispersion
    # and the span of reference class means. No optimizer or backpropagation.
    assert len(s) == n
    x = s.astype(np.float64)
    x -= x.mean(0)
    labels = np.array([r["key"] for r in refs])
    dominant = kind == "missing"
    if dominant:
        labels = np.where(labels == "unknown", "missing", "complete")
    x = x[:, 3:] if dominant else x
    centroids = np.stack([x[labels == c].mean(0) for c in np.unique(labels)])
    var = x.var((0, 1))
    strength = np.mean(centroids**2, (0, 1)) / (var + 1e-8)
    return x, centroids, var, strength


def transform(s, kind, amount, shuffle=False):
    x, c, var, strength = geometry(s, kind)
    seed = np.random.default_rng(703)
    if kind in ("scale", "spread", "missing"):
        value = 1 / np.sqrt(var + np.median(var) * 0.05) if kind == "spread" else np.sqrt(strength)
        value = value / np.median(value)
        diag = np.clip(value**amount, 0.15, 6.0)
        if shuffle:
            diag = seed.permutation(diag)
        return diag.astype(np.float32)
    # Project off dominant directions or reinforce contrast directions.
    a = x.reshape(-1, 384)
    cov = a.T @ a / len(a)
    if kind == "remove":
        w, b = np.linalg.eigh(cov)
        basis = b[:, -int(amount) :]
        weight = -0.9
    else:
        axes = c.reshape(-1, 384)
        if kind == "decorrelate":
            axes = np.linalg.solve(cov + np.eye(384) * np.trace(cov) / 384.0, axes.T).T
        _, _, b = np.linalg.svd(axes, full_matrices=False)
        basis = b[:12].T
        weight = amount
    if shuffle:
        basis = seed.permutation(basis, axis=0)
    return (np.eye(384) + weight * (basis @ basis.T)).astype(np.float32)


def apply(x, w):
    return x * w if w.ndim == 1 else x @ w


def screen():
    keys = bank("challenge")
    q = blind(keys)
    k = lexical(q)
    arr = np.load("trace.npy", mmap_mode="r")
    x = arr[0]
    rows = []

    def record(name, z):
        p = predict(q, z, k)
        display(name, keys, p)
        y = scores(keys, p)
        rows.append([name, *y, sum(y), sum(r["key"] == v["rank"][0] for r, v in zip(keys, p))])

    for j, z in enumerate(arr):
        record("layer" + str((j + 5) % 6), z)
    for kind in ("scale", "missing", "spread", "remove", "project", "decorrelate"):
        values = {
            "remove": (1, 4, 12, 24),
            "scale": (0.5, 1, 2, -1),
            "missing": (0.4, 0.8, 1.2),
            "spread": (0.5, 1, 2, -1),
        }.get(kind, (-0.5, 1, 2, 4))
        for f in values:
            guard()
            w = transform(x[:n], kind, f)
            record(kind + str(f), apply(x, w))
    with open("screen.csv", "w", newline="", encoding="utf8") as f:
        out = csv.writer(f)
        out.writerow("edit single compound record missing total top1".split())
        out.writerows(rows)
    print("free", lib.low)


if __name__ == "__main__":
    screen()
