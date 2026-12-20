"""Frozen reference lookup, no weight updates. Run from an isolated lab."""

from pathlib import Path
import csv, json, os, sys, re

base = Path(os.getenv("PREVIOUS_LAB", "../sprint30b"))
sys.path.insert(1, str(base.resolve()))
import retrieve as lib
from retrieve import np, guard, unit, features, kernels

names = [
    "add",
    "subtract",
    "multiply",
    "divide",
    "multiply then add",
    "multiply then subtract",
    "add then multiply",
    "subtract then divide",
    "add twice",
    "multiply twice",
    "subtract twice",
    "add then divide",
]
ops = ["+", "-", "*", "/", "*+", "*-", "+*", "-/", "++", "**", "--", "+/"]


def read(p):
    return json.loads(Path(p).read_text(encoding="utf8"))


def save(p, t):
    with open(p, "w", encoding="utf8", newline="") as f:
        out = csv.DictWriter(f, fieldnames=t[0].keys())
        out.writeheader()
        out.writerows(t)


prior = read(base / "valid.json")
refsets = [prior[k] for k in ["probe", "tune", "validation", "exam", "confirm", "contrasts"]] + [
    read(base / "hold.json"),
    read(base / "challenge-keys.json"),
]


def combine(items):
    return tuple(np.concatenate(x, axis=0) for x in zip(*items, strict=True))


def mask(q):
    return re.sub(r"\d+", "some", q.lower())


def words(rows):
    # Relative position and repeated terms. No arithmetic or missing-information rules.
    import hashlib

    mat = np.zeros((len(rows), 8192), np.float32)
    for j, r in enumerate(rows):
        tokens = re.findall(r"[a-z]+|[.,?!]|\d+", r["q"].lower())
        inds = [i for i, s in enumerate(tokens) if s.isdecimal()]
        t = ["#" if s.isdecimal() else s for s in tokens]
        sequence = []
        for k, i in enumerate(inds):
            for offset in (-3, -2, -1, 1, 2, 3):
                if not 0 <= i + offset < len(t):
                    continue
                tok = t[i + offset]
                sequence.append(f"{k}:{offset}:{tok}")
                if t.count(tok) > 1:
                    sequence.append(f"shared:{k}:{offset}")
        for k, tok in enumerate(t):
            if tok != "#":
                sequence.append(("pre" if k < inds[0] else "end" if k > inds[-1] else "mid") + tok)
                if len(tok) > 3:
                    sequence.append("stem:" + tok[:4])
        for term in sequence:
            mat[j, int(hashlib.sha1(term.encode()).hexdigest()[:7], 16) % mat.shape[1]] += 1
    return unit(mat)


def make_kernel(s, q, refs, queries):
    k = kernels(refs, queries)
    v = (k["nums"] + 2 * k["words"] + k["around"] + k["end"]) / 5
    k["prior"] = v + 0.3 * v * v
    w = words(s + q)
    k["position"] = w @ w[: len(s)].T
    return k


def view(k, fields):
    if fields == "prior":
        return k["prior"]
    x = sum(k[f] for f in fields.split()) / len(fields.split())
    return x + 0.3 * x * x


def lookup(s, q, kernel, reg=0.08):
    # Columns are support examples. The scoring labels are never read here.
    guard()
    n = len(s)
    a = np.linalg.solve(kernel[:n] + reg * np.eye(n), kernel[n:].T).T
    keys = np.array([r["key"] for r in s])
    return a @ np.equal(keys[:, None], np.array(names + ["unknown"])[None, :]), a


def gate(s, a, kind):
    y = np.array([int(r["key"] == "unknown") for r in s])
    if kind == "flat":
        return a @ y
    if kind == "signed":
        return 0.5 + 0.5 * (a @ (2 * y - 1))
    if kind == "prior":
        return y.mean() + a @ (y - y.mean())
    raise ValueError(kind)


def supported(s, q, kernel, style="all"):
    # Estimate operation scores separately on answerable references.
    n = len(s)
    ok = np.array([r["key"] != "unknown" for r in s])
    kept = [r for r, flag in zip(s, ok) if flag]
    sub = kernel[np.r_[ok, np.ones(len(q), bool)]][:, ok]
    pred, _ = lookup(kept, q, sub)
    if style == "all":
        return pred[:, :-1]
    rank = np.zeros((len(q), len(names)))
    for count in (1, 2):
        which = np.array([len(ops[names.index(r["key"])]) == count for r in kept])
        rows = [r for r, m in zip(kept, which) if m]
        z, _ = lookup(rows, q, sub[np.r_[which, np.ones(len(q), bool)]][:, which])
        cols = [i for i, v in enumerate(ops) if len(v) == count]
        rank[:, cols] = z[:, cols]
    return rank


def decide(q, pred, missing=None, threshold=0.5):
    out = []
    for i, (r, values) in enumerate(zip(q, pred, strict=True)):
        legal = [k for k in names if k in r["labels"]]
        best = sorted(legal, key=lambda k: -values[names.index(k)])
        score = values[-1] - values[names.index(best[0])] if missing is None else missing[i]
        decline = score > 0 if missing is None else score >= threshold
        out.append(dict(pick="unknown" if decline else best[0], rank=best, missing=float(score)))
    return out


def stats(q, out, verbose=True):
    truth = [r["key"] for r in q]
    total = lib.scores(q, [p["pick"] for p in out])
    coverage = [
        sum(r["key"] in p["rank"][:t] for r, p in zip(q, out) if r["key"] != "unknown") for t in (1, 2, 3)
    ]
    if verbose:
        print(total, sum(total), coverage)
    return total, coverage


def old():
    sets = [features(s) for s in refsets]
    return sets


if __name__ == "__main__":
    sets = old()
    s = sum(refsets[:-1], [])
    q = refsets[-1]
    k = make_kernel(s, q, combine(sets[:-1]), sets[-1])
    for fields in [
        "prior",
        "nums",
        "around",
        "words",
        "mean end",
        "position",
        "position nums words around end",
        "nums around end",
        "position words nums",
    ]:
        v = view(k, fields)
        z, a = lookup(s, q, v)
        print(fields, "coupled", end=" ")
        stats(q, decide(q, z))
        pred = supported(s, q, v, "split")
        print("split", end=" ")
        stats(q, decide(q, pred, gate(s, a, "signed"), 0.4))
    print("minimum sampled", lib.low)
