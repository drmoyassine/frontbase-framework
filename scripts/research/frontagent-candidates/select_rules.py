"""Tune only on the development split and keep a comparison without candidate text."""

from assess import metrics, rankkey, truth
from calibrate import views
from pairs import np, guard, work, dev, ops, bank_hash, lib, sys, old, read, digest, stock_sha
from sweep import save, table
from pathlib import Path
import json


def all_views(tag):
    q, A, G, m, r = views(tag)
    with np.load(work / (tag + "-alignment.npz")) as a:
        assert str(a["stamp"]) == bank_hash(q)
        G.update({k: a[k] for k in a.files if k != "stamp"})
    return q, A, G, m, r


def evaluate(A, G, r, m, rule, width):
    # The maximum is over only the candidate operations being compared.
    # Unknown competes separately and is always eligible.
    permit = m[:, :-1].copy()
    if width:
        short = np.zeros_like(permit)
        np.put_along_axis(short, r[:, :width], True, axis=1)
        permit &= short
    assert permit.any(1).all() and m[:, -1].all()
    key, amount, gate, w, beta, cut = rule
    a = (1 - amount) * A["quantity0.75"] + amount * A[key]
    scores = np.where(permit, a, -np.inf)
    missing = (1 - w) * G["check_semantic"] + w * G[gate] - beta * (scores.max(1) - 0.5)
    best = np.argmax(scores, axis=1)
    pick = np.where(missing >= cut, len(ops) - 1, best)
    return pick, missing, scores


def original(A, G, r, m):
    return evaluate(A, G, r, m, ["base", 1, "base", 1, 0, 0.44], 3)[0]


def screen():
    q, A, G, m, r = all_views("tune")
    guard()
    y, g = truth(dev[800:])
    base = original(A, G, r, m)
    # Test variation of the goal check and the influence of the best legal candidate.
    rows = []
    for gate in G:
        for w in ([0] if gate == "check_semantic" else [0.5, 1]):
            for beta in [-0.25, 0, 0.25, 0.5, 1]:
                for cut in [0.32, 0.35, 0.38, 0.41, 0.44, 0.47, 0.50, 0.53]:
                    rule = ["base", 0, gate, w, beta, cut]
                    p = evaluate(A, G, r, m, rule, 3)[0]
                    rows.append(dict(rule=json.dumps(rule), **metrics(y, g, p, base)))
    rows.sort(key=rankkey, reverse=True)
    print("gate", rows[0])
    save("sufficiency.csv", rows)
    search = []
    # Cross paired and unpaired rankings with each gate. This tests whether
    # candidate text helps on a single decision instead of forcing its use on both.
    for text_gate in [False, True]:
        options = [
            x for x in rows if (json.loads(x["rule"])[2] in ("pair", "mixed", "aligned")) == text_gate
        ]
        top = json.loads(options[0]["rule"])
        for method in ("base", "control", "languageSteps", "pair", "mixed", "aligned"):
            for amt in [0, 0.12, 0.25, 0.5]:
                for beta in sorted(set([top[4], 0, 0.25, 0.50])):
                    for delta in [-0.03, 0, 0.03]:
                        spec = [
                            method if amt else "base",
                            amt,
                            *top[2:4],
                            beta,
                            round(top[-1] + delta, 2),
                        ]
                        p = evaluate(A, G, r, m, spec, 3)[0]
                        paired = text_gate or (amt > 0 and method in ("pair", "mixed", "aligned"))
                        search.append(
                            dict(paired=int(paired), rule=json.dumps(spec), **metrics(y, g, p, base))
                        )
    search = list({x["rule"]: x for x in search}.values())
    search.sort(key=rankkey, reverse=True)
    save("refined.csv", search)
    for tag in [0, 1]:
        best = next(a for a in search if a["paired"] == tag)
        print("best", best)
        for width in [3, 0]:
            p = evaluate(A, G, r, m, json.loads(best["rule"]), width)[0]
            print(width, metrics(y, g, p, base))
    print("min free", lib.low)


def freeze():
    rows = table("refined.csv")
    primary = next(r for r in rows if r["paired"] == "1")
    control = next(r for r in rows if r["paired"] == "0")
    lock = {
        "verifier": json.loads(primary["rule"]),
        "unpaired": json.loads(control["rule"]),
        "model": stock_sha,
        "ablation": ["mixed", 0.25, "new1.0", 0.5, 0.5, 0.44],
        "catalog": {"seed": 38591, "threshold": 0.55, "consensus": ["matched", "text", "goal"]},
        "basis": read(old / "frozen.json")["mix"],
        "inputs": {
            s: digest(Path(s + ".json").read_bytes())
            for s in ["test", "test-keys", "examples", "examples-keys"]
        },
    }
    path = Path("lock.json")
    if path.exists():
        assert read(path) == lock
    else:
        path.write_text(json.dumps(lock, indent=2) + "\n")
    print(lock)


if __name__ == "__main__":
    if sys.argv[1] == "freeze":
        freeze()
    else:
        screen()
