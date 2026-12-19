"""Diagnostic after blind qualification. Only the operation label can be transferred."""

import sys, json, hashlib
from pathlib import Path
from qualify import load, read, cache, n, np, encode, save, table, lib, guard
from encode_goals import dev, blind, norm_gain
from ranking import kernels
from measure import lexical


def subsets(seed):
    # Two complementary halves of the example catalog.
    key = lambda i: hashlib.sha256((str(seed) + "-" + str(i)).encode()).hexdigest()
    a = sorted(range(100), key=key)[:50]
    b = sorted(set(range(100)) - set(a))
    assert len(b) == len(a) == 50
    return (a, b)


def similarity(train, q, xt, xq):
    # No labels, source strings, case IDs or grouping variables enter similarity.
    guard()
    assert all(set(r) == {"q", "source", "labels"} for r in train + q)
    v = kernels(np.concatenate([xt, xq]), lexical(q, train), len(train))
    cut = lambda key: v[key][len(train) :]
    return dict(
        facts=cut("body"),
        text=cut("lex"),
        matched=(cut("body") + cut("lex") + 2 * cut("goal") + cut("cross") + cut("delta")) / 6,
    )


def top(matrix, allowed):
    assert matrix.shape[1] == len(allowed)
    a = matrix
    rank = np.argsort(-a, axis=1, kind="stable")[:, :2]
    i = np.arange(len(rank))
    return np.array(allowed)[rank[:, 0]], a[i, rank[:, 0]], a[i, rank[:, 0]] - a[i, rank[:, 1]]


def calibrate(tag, states, keys):
    # Tune on the old final 400. Each domain plays donor once and the next domain is the query.
    base = table("development-" + tag + ".csv")[-400:]
    entries = []
    for d in range(4):
        s = np.arange(d, 400, 4)
        test = np.arange((d + 1) % 4, 400, 4)
        train = blind([keys[i] for i in s])
        q = blind([keys[i] for i in test])
        for seed in (70, 71):
            for active in subsets(seed):
                sims = similarity([train[i] for i in active], q, states[s[active]], states[test])
                for mode, m in sims.items():
                    hits, vals, margins = top(m, active)
                    for ix, (j, val, margin) in enumerate(zip(hits, vals, margins)):
                        y = keys[test[ix]]["key"]
                        p = keys[s[j]]["key"]
                        entries.append(
                            (
                                mode,
                                float(val),
                                float(margin),
                                base[test[ix]]["pick"] == y,
                                p == y,
                                p in q[ix]["labels"],
                            )
                        )
    results = []
    for mode in ("matched", "text"):
        for threshold in (0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95):
            for margin in (0, 0.04, 0.08, 0.12, 0.16):
                take = [
                    (old, new)
                    for m, v, delta, old, new, legal in entries
                    if m == mode and legal and v >= threshold and delta >= margin
                ]
                fixed = sum(not old and new for old, new in take)
                harm = sum(old and not new for old, new in take)
                results.append(
                    dict(
                        tag=tag,
                        mode=mode,
                        threshold=threshold,
                        margin=margin,
                        taken=len(take),
                        fixed=fixed,
                        harm=harm,
                        score=fixed - 5 * harm,
                    )
                )
    results.sort(key=lambda r: (r["score"], -r["harm"], r["fixed"]), reverse=True)
    return results


def diagnostic(tag):
    assert Path("results.csv").exists()
    lock = read("frozen.json")
    spec = lock["edit"] if tag == "edited" else {}
    wide = table("edits.csv")
    key = next(r["tag"] for r in wide if json.loads(r["setting"]) == spec) if spec else "stock"
    z = np.load(cache / ("dev-" + key + ".npy"), mmap_mode="r")[-400:] * norm_gain(
        spec.get("mode", "joint"), spec.get("strength", 0), False
    )
    options = calibrate(tag, z, dev[-400:])
    save("reuse-screen-" + tag + ".csv", options)
    active = options[0]
    print(tag, "selected", active, flush=True)
    # Separate donor encoding starts after the threshold and similarity are fixed.
    donor = load("donor")
    keys = load("donor-keys")
    assert donor == blind(keys) and len(donor) == 100
    t, meta = encode(donor, spec)
    assert meta["sha"] == lock["graphs"][tag]["sha"]
    q = load("trial")
    states = np.load(cache / ("trial-" + tag + ".npy"), mmap_mode="r")[n:]
    base = table("results.csv")
    rows = []
    for fold, available in enumerate((*subsets(8312), list(range(100)))):
        # Fit centering and lexical features on visible donors only.
        values = similarity([donor[i] for i in available], q, t[available], states)
        for policy in ["facts", "matched", "guarded"]:
            mode = active["mode"] if policy == "guarded" else policy
            hit, val, margin = top(values[mode], available)
            for i, (j, v, diff) in enumerate(zip(hit, val, margin)):
                old = base[i][tag + "_pick"]
                label = keys[j]["key"]
                ok = label in q[i]["labels"] and (
                    policy != "guarded" or (v >= active["threshold"] and diff >= active["margin"])
                )
                pick = label if ok else old
                # Evaluation metadata is recorded only after the operation is chosen.
                assert q[i]["source"] == base[i]["expected"] and pick in q[i]["labels"]
                rows.append(
                    dict(
                        i=i,
                        fold=fold,
                        policy=policy,
                        covered=int(i // 4 in available),
                        neighbor=int(j),
                        label=label,
                        similarity=round(float(v), 8),
                        margin=round(float(diff), 8),
                        take=int(ok),
                        pick=pick,
                        source=q[i]["source"],
                    )
                )
    save("memory-" + tag + ".csv", rows)
    print(tag, "completed", len(rows), "min free", lib.low, flush=True)


if __name__ == "__main__":
    diagnostic(sys.argv[1])
