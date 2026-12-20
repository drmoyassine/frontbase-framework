"""Choose the weakest-category floor first across the prior regression banks."""

from focus import augmented
from retrieve1 import read, decide, lookup, gate, view, np, supported, refsets, lib

gates = [
    "prior",
    "goal ask delta",
    "goal delta position words nums",
    "goal facts slot ask words position",
    "position words nums",
    "slot goal unit words position around nums",
]
operations = [
    "prior",
    "position words nums",
    "slot unit goal ask position",
    "position words nums slot unit priorword",
    "slot goal unit words position around nums",
]


def sweep(refs, bank):
    s = sum(refs, [])
    k, ms = augmented(refs, bank)
    g = {}
    r = {}
    for name in sorted(set(gates + operations)):
        v = view(k, name)
        z, a = lookup(s, bank, v)
        if name in gates:
            for style in ("signed", "prior"):
                g[name, style] = gate(s, a, style)
        if name in operations:
            for style in ("coupled", "split"):
                op = z[:, :-1] if style == "coupled" else supported(s, bank, v, "split")
                r[name, style] = decide(bank, op, np.zeros(len(bank)))
    return bank, g, r


def optimize(sets):
    candidates = []
    for gv, gs in sets[0][1]:
        for ov, ost in sets[0][2]:
            for cut in (0.32, 0.36, 0.4, 0.44, 0.48, 0.52):
                exact = []
                for q, g, r in sets:
                    pick = [
                        ("unknown" if val >= cut else p["pick"]) for p, val in zip(r[ov, ost], g[gv, gs])
                    ]
                    y = lib.scores(q, pick)
                    exact.append([round(4 * x / len(q), 4) for x in y])
                candidates.append(
                    (min(min(v) for v in exact), np.mean(exact), gv, gs, ov, ost, cut, exact)
                )
    for c in sorted(candidates, reverse=True)[:4]:
        print(c)


if __name__ == "__main__":
    for c in ([], [read("cards.json")]):
        optimize([sweep(refsets[:-1] + c, refsets[-1]), sweep(refsets + c, read("second-keys.json"))])
