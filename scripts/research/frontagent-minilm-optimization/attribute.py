"""Analyze the 32 combinations of 3.0B.2's five changed ONNX tensors."""

import os, sys, csv, json
from pathlib import Path

os.environ["OPENBLAS_NUM_THREADS"] = "1"
if os.environ.get("B_DEPS"):
    sys.path.insert(0, os.environ["B_DEPS"])
import numpy as np
from math import factorial

root = Path("attribution")
labels = ["L4", "L5", "L6", "Scale", "Bias"]
bits = [1 << i for i in range(5)]


def term(m):
    return "+".join(labels[i] for i, b in enumerate(bits) if m & b) or "Stock"


def read(name):
    with Path(name).open(encoding="utf8") as f:
        return list(csv.DictReader(f))


def write(name, rows):
    with (root / (name + ".csv")).open("w", encoding="utf8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


truth = read("final.csv")
questions = json.load(open("fresh.json", encoding="utf8"))
cases = [read(root / f"cell{m}.csv") for m in range(32)]
assert all(len(t) == 400 for t in cases)
for m, t in enumerate(cases):
    for i, r in enumerate(t):
        assert int(r["i"]) == i and r["source"] == truth[i]["expected"]
        order = r["rank"].split("|")
        assert set(order) == set(truth[i]["legal"].split("|")) - {"unknown"}
        assert order == sorted(order, key=lambda a: -float(r[a]))
        assert r["pick"] == ("unknown" if float(r["missing"]) >= 0.44 else order[0])
        if m in [0, 31]:
            assert r["pick"] == truth[i]["stronger" if m else "stock"]
target = np.array([r["truth"] for r in truth])
pick = np.array([[r["pick"] for r in col] for col in cases]).T
first = np.array([[r["rank"].split("|")[0] for r in col] for col in cases]).T
miss = np.array([[float(r["missing"]) for r in col] for col in cases]).T
y = (pick == target[:, None]).astype(float)
moved = y[:, 0] != y[:, 31]
lost = np.flatnonzero(y[:, 0] > y[:, 31])
saved = np.flatnonzero(y[:, 0] < y[:, 31])
assert (len(lost), len(saved)) == (15, 26)
known = target != "unknown"
op = np.zeros_like(y)
for i in np.flatnonzero(known):
    for j, c in enumerate(cases):
        v = c[i]
        op[i, j] = float(v[target[i]]) - max(float(v[t]) for t in v["rank"].split("|") if t != target[i])
sign = np.where(known, -1, 1)
g = (miss - 0.44) * sign[:, None]
for m in (0, 31):
    assert np.array_equal((g[:, m] > 0) & (~known | (op[:, m] > 0)), y[:, m] == 1)
H = np.array(
    [[np.prod([1 if m & b else -1 for b in bits if b & t]) for t in range(32)] for m in range(32)],
    dtype=float,
)
assert np.allclose(H.T @ H, 32 * np.eye(32))


def summarize(a, title):
    # Within-item sum of squares over a full balanced factorial.
    x = a - a.mean(axis=1, keepdims=True)
    ss = np.sum(x * x)
    contrast = (x @ H) / 32
    shares = np.sum(contrast**2, axis=0) * 32 / ss
    assert np.allclose(contrast @ H.T, x) and abs(shares.sum() - 1) < 1e-9
    order = np.argsort(-shares)
    vals, vecs = np.linalg.eigh(x.T @ x)
    pc = []
    for i in range(3):
        t = vecs[:, -1 - i]
        if np.dot(t, H[:, np.argmax(abs(t @ H))]) < 0:
            t = -t
        mix = (t @ H) ** 2 / 32
        b = np.argsort(-mix)
        pc.append(
            dict(
                metric=title,
                component=i + 1,
                share_pct=100 * vals[-i - 1] / ss,
                alignment=term(b[0]),
                alignment_pct=100 * mix[b[0]],
                next=term(b[1]),
                next_pct=100 * mix[b[1]],
            )
        )
    print(
        title,
        "change",
        np.sum(np.ptp(a, axis=1) > 1e-6),
        "interaction%",
        round(100 * (1 - shares[bits].sum()), 2),
    )
    print("SS", [(term(j), round(100 * shares[j], 3)) for j in order[:8]])
    print("PCA", [(round(p["share_pct"], 2), p["alignment"], round(p["alignment_pct"], 2)) for p in pc])
    return [
        dict(
            metric=title,
            term=term(j),
            order=int(j).bit_count(),
            share_pct=100 * shares[j],
            signed_contrast=2 * contrast[:, j].mean(),
        )
        for j in order
        if j
    ], pc


def shapley(x):
    v = np.zeros((len(x), 5))
    for i, b in enumerate(bits):
        for j in range(32):
            if j & b:
                continue
            k = j.bit_count()
            v[:, i] += factorial(k) * factorial(4 - k) / factorial(5) * (x[:, j + b] - x[:, j])
    assert np.allclose(v.sum(axis=1), x[:, -1] - x[:, 0])
    return v


def minimum_masks(flag):
    return [m for m in range(1, 32) if flag[m] and not any(flag[t] for t in range(1, m) if t & m == t)]


def average_ci(i):
    # Stratified bootstrap of complete template families.
    d = (y @ H[:, i] / 16).reshape(4, 25, 4).mean(2)
    rng = np.random.default_rng(1906)
    a = sum(rng.choice(v, size=(10000, 25)).mean(axis=1) for v in d) * 25
    return list(np.round(np.quantile(a, [0.025, 0.975]), 4))


def analyze():
    effects = []
    pcs = []
    for a, title in [(y, "correct"), (g, "missing margin"), (op[known], "operation margin")]:
        es, ps = summarize(a, title)
        effects += es
        pcs += ps
    write("effects", effects)
    write("pca", pcs)
    sy = shapley(y)
    sg = shapley(g)
    so = shapley(op)
    print("Shapley net/lost/saved", sy.sum(0), sy[lost].sum(0), sy[saved].sum(0))
    result = []
    for j, b in enumerate(bits):
        main = 100 * (y @ H[:, b] / 16).mean()
        i = 31 - b
        low, high = average_ci(b)
        a = dict(
            edit=labels[j],
            mean_pp=round(main, 4),
            low=low,
            high=high,
            alone=int(y[:, b].sum()),
            breaks_alone=int(15 - y[lost, b].sum()),
            restored_if_removed=int(y[lost, i].sum()),
            retained_of_26=int(y[saved, i].sum()),
            new_errors_from_other_214=int(sum((y[:, 31] == 1) & (y[:, 0] == 1) & (y[:, i] == 0))),
            total_after_removal=int(y[:, i].sum()),
            net_shapley=round(sy[:, j].sum(), 5),
        )
        result.append(a)
        print(a)
    write("drop-one", result)
    print(
        "Bias decision flips",
        np.sum(y[:, :16] != y[:, 16:]),
        "max margin deltas",
        np.abs(op[:, :16] - op[:, 16:]).max(),
        np.abs(g[:, :16] - g[:, 16:]).max(),
    )
    changes = []
    for i in list(lost) + list(saved):
        bad = y[i, 0] == 1
        status = "regression" if bad else "fixed"
        endpoint = 31 if bad else 0
        cause = (
            "false refusal"
            if pick[i, endpoint] == "unknown"
            else "unsupported guess" if target[i] == "unknown" else "wrong operation"
        )
        margin = "op" if cause == "wrong operation" else "gate"
        delta = so[i] if margin == "op" else sg[i]
        comb = minimum_masks(y[i] != y[i, 0])
        rev = [term(t) for t in bits if y[i, 31 - t] == y[i, 0]]
        strongest = delta.argmin() if bad else delta.argmax()
        item = dict(
            id=truth[i]["case"],
            index=int(i),
            status=status,
            issue=cause,
            question=questions[i]["q"],
            source=truth[i]["expected"],
            correct=target[i],
            stock=pick[i, 0],
            edited=pick[i, 31],
            stock_first=first[i, 0],
            edited_first=first[i, 31],
            stock_missing=round(miss[i, 0], 6),
            edited_missing=round(miss[i, 31], 6),
            stock_op_gap=round(op[i, 0], 6) if known[i] else "",
            edited_op_gap=round(op[i, 31], 6) if known[i] else "",
            minimal_sets=" / ".join(term(m) for m in comb),
            single_removals_reversing=" / ".join(rev) or "none",
            largest_margin_driver=labels[strongest],
        )
        for a, v in [("correctness", sy[i]), ("gate", sg[i]), ("op", so[i])]:
            for k, name in enumerate(labels):
                item[a + "_" + name] = round(v[k], 7) if known[i] or a != "op" else ""
        if bad:
            print(i, cause, item["minimal_sets"], "undo", rev, "driver", item["largest_margin_driver"])
        changes.append(item)
    write("changes", changes)
    cells = []
    for m in range(32):
        rows = dict(
            mask=m,
            edits=term(m),
            total=int(y[:, m].sum()),
            saved=int(y[saved, m].sum()),
            regressions_fixed=int(y[lost, m].sum()),
            new_errors=int(np.sum((y[:, m] == 0) & (y[:, 0] == 1) & (y[:, 31] == 1))),
            new_fixes=int(np.sum((y[:, m] == 1) & (y[:, 0] == 0) & (y[:, 31] == 0))),
        )
        rows.update(
            dict(
                zip(
                    ["single", "compound", "record", "missing"],
                    y[:, m].reshape(4, 100).sum(1).astype(int),
                )
            )
        )
        cells.append(rows)
    write("cells", cells)
    print("top", sorted(cells[:16], key=lambda a: -a["total"])[:3])


if __name__ == "__main__":
    analyze()
