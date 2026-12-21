"""Evidence and goal scoring in separate heads. No answer labels in queries."""

from encode_goals import refs, n, np, blind, dev, lib, cache, guard, contrasts, B, opt
from sweep import table, save
from retrieve1 import names, unit, decide
from measure import lexical


def lexical_parts(q):
    guard()
    return lexical(q)


def sim(x, N):
    x = unit(x - x[:N].mean(0))
    return x @ x[:N].T


def kernels(z, k, N):
    guard()
    # joint quantities, vicinity, joint body and goal, independently encoded view,
    # relation and goal terms that are poorly aligned to the premise
    nums = sum(sim(z[:, i], N) for i in range(3)) / 3
    around = (sim(z[:, 10], N) + sim(z[:, 11], N)) * 0.5
    body = (sim(z[:, 3], N) + sim(z[:, 6], N)) * 0.5
    goal = (sim(z[:, 4], N) + sim(z[:, 7], N)) * 0.5
    delta = (sim(z[:, 5], N) + sim(z[:, 7] - z[:, 6], N)) * 0.5
    focus = (sim(z[:, 9], N) + sim(z[:, 9] - z[:, 8], N)) * 0.5
    return dict(
        lex=(k["position"] + k["words"]) / 2,
        nums=nums,
        around=around,
        body=body,
        goal=goal,
        delta=delta,
        focus=focus,
        cross=goal * body,
    )


# Feature weights in the order above. Original missing-information threshold is a control.
views = {
    "old": (2, 1, 0, 0, 0, 0, 0, 0),
    "joint": (1, 1, 1, 1, 1, 0, 0, 0),
    "semantic": (0, 2, 1, 1, 1, 1, 0, 0),
    "split": (1, 1, 1, 1, 2, 2, 0, 1),
    "goal": (1, 0, 0, 1, 3, 3, 1, 1),
    "align": (1, 0, 0, 1, 2, 1, 3, 1),
    "order": (1, 2, 3, 1, 1, 0, 0, 0),
    "evidence": (1, 2, 2, 2, 0, 0, 0, 0),
}


def ridge(K, support, mode, reg=0.08, weight=0):
    guard()
    N = len(support)
    labels = np.array([r["key"] for r in support])
    m = labels == "unknown"
    if mode == "gate":
        center = m.mean()
        target = m - center
        M = np.eye(N) * reg
        if weight:
            # Contrast verified questions with matching evidence, opposite sufficiency.
            pairs = contrasts(support)
            a, b = np.array(pairs).T
            D = np.zeros((len(a), N))
            D[np.arange(len(a)), a] = -1
            D[np.arange(len(b)), b] = 1
            M -= reg * D.T @ np.linalg.solve(np.eye(len(a)) / weight + D @ D.T, D)
        return center + K[N:] @ np.linalg.solve(K[:N] + M, target)
    known = (labels[:, None] == np.array(names + ["unknown"])[None, :]).astype(float)
    if mode == "rank":
        return K[N:] @ np.linalg.solve(K[:N] + reg * np.eye(N), known)
    assert mode == "supported"
    good = ~m
    return K[N:, good] @ np.linalg.solve(K[:N][good][:, good] + reg * np.eye(good.sum()), known[good])


def outputs(v, support, view, mode, reg, weight):
    w = views[view]
    K = sum(x * factor for factor, x in zip(w, v.values(), strict=True) if factor) / sum(w)
    K += 0.3 * K * K
    return ridge(K, support, mode, reg, weight)


def decisions(q, z, k, settings, support=refs):
    N = len(support)
    assert len(z) == N + len(q)
    assert all(set(r) == {"q", "source", "labels"} for r in q)
    v = kernels(z, k, N)
    rank = outputs(v, support, *settings["rank"])
    gate = outputs(v, support, *settings["gate"])
    return decide(q, rank, gate, settings["threshold"])


def metrics(t, p, base):
    assert len(p) == len(t) == len(base)
    hits = "".join("1" if r["key"] == a["pick"] else "0" for r, a in zip(t, p))
    group = [sum(int(h) for h, r in zip(hits, t) if r["group"] == i) for i in range(4)]
    flips = sum(y == "0" and b == r["key"] for r, b, y in zip(t, base, hits))
    top1 = sum(r["key"] == a["rank"][0] for r, a in zip(t, p))
    refuse = sum(r["key"] != "unknown" and a["pick"] == "unknown" for r, a in zip(t, p))
    return dict(
        single=group[0],
        compound=group[1],
        record=group[2],
        missing=group[3],
        worst=min(group),
        total=sum(group),
        lost=flips,
        top1=top1,
        refused=refuse,
        hits=hits,
    )


def base_dev():
    s = sum(([r["pick"] for r in table(B / d / "stock.csv")] for d in ("dev", "regress", "final")), [])
    s.extend(r["stock_pick"] for r in table(opt / "reserved.csv"))
    assert sum(r["key"] == p for r, p in zip(dev, s, strict=True)) == 1163
    return s


def rankkey(m):
    return (int(m["worst"]), int(m["total"]), -int(m["lost"]))


def screen():
    q = blind(dev)
    k = lexical_parts(q)
    v = kernels(np.load(cache / "dev-stock.npy", mmap_mode="r"), k, n)
    base = base_dev()
    info = []

    def variant(view, mode, reg, penalty=0):
        return [view, mode, reg, penalty]

    ops = [
        variant(view, m, r)
        for view in ("old", "joint", "semantic", "split", "order", "evidence")
        for m in ("rank", "supported")
        for r in (0.08, 0.35)
    ]
    gates = [
        variant(view, "gate", r, w)
        for view in ("split", "goal", "align", "joint", "semantic")
        for r in (0.08, 0.35)
        for w in (0, 4)
    ]
    labels = np.array([r["key"] for r in dev])
    truth = labels == "unknown"
    # Select a short list before crossing heads.
    R = []
    for o in ops:
        a = outputs(v, refs, *o)
        pred = decide(q, a, np.zeros(len(q)), 0.44)
        ok = np.array([p["rank"][0] for p in pred]) == labels
        by = [int(ok[[r["group"] == g for r in dev]].sum()) for g in range(3)]
        R.append((min(by), sum(by), o, a))
        info.append(
            dict(
                mode="rank",
                spec=str(o),
                threshold="",
                score=sum(by),
                first=by[0],
                second=by[1],
                third=by[2],
            )
        )
    print("Operation top 1", [(x[1], x[2]) for x in sorted(R, reverse=True)[:3]], flush=True)
    G = []
    for g in gates:
        s = outputs(v, refs, *g)
        for c in (0.35, 0.4, 0.44, 0.48, 0.52):
            yes = int(np.sum((s < c) & ~truth))
            no = int(np.sum((s >= c) & truth))
            G.append((min(yes, 3 * no), yes + 3 * no, g, c, s))
            info.append(
                dict(
                    mode="gate", spec=str(g), threshold=c, score=yes + no, first=yes, second=no, third=""
                )
            )
    save("head-screen.csv", info)
    records = []
    for _, _, op, a in sorted(R, reverse=True)[:6]:
        for _, _, g, c, s in sorted(G, reverse=True)[:12]:
            p = decide(q, a, s, c)
            m = metrics(dev, p, base)
            records.append(dict(rank=str(op), gate=str(g), threshold=c, **m))
    records.sort(key=rankkey, reverse=True)
    save("joint-screen.csv", records)
    for row in records[:3]:
        print({k: v for k, v in row.items() if k != "hits"}, flush=True)
    print("verified paired references", len(contrasts(refs)), "minimum free MiB", lib.low)


if __name__ == "__main__":
    screen()
