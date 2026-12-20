"""Check whether goal attributes are supported by the supplied evidence."""

from verify import vectors, guard, np, query, work, support, N, lib, solve, sys, similarity
from pairs import split, bank_hash, blind
from retrieve1 import unit
import re


def attributes(q):
    attrs = []
    for r in q:
        facts, goal = split(r["q"])
        f, g = [re.findall("[a-z]+", a) for a in (facts, goal)]
        # Alignment counts and unmatched terms, without subject or operation dictionaries.
        stem = lambda k: k[:4]
        matched = [word for word in g if stem(word) in set(map(stem, f))]
        different = [word for word in g if word not in matched]
        attrs.append((f, g, matched, different))
    return attrs


def run(tag):
    q = query(tag)
    z = np.concatenate([vectors("fit"), vectors(tag)])
    gap = np.array([r["key"] == "unknown" for r in support], np.float32)
    attrs = attributes(blind(support) + q)

    def kernel(x):
        return similarity(x, N)

    # Encode new words alongside the least aligned MiniLM tokens.
    guard()
    words = lib.lex([" ".join(a[-1]) for a in attrs])
    novelty = kernel(words)
    del words
    facts = unit(z[:, 6])
    goal = unit(z[:, 7])
    goal_subject = unit(z[:, 4])
    semantic = (
        kernel(z[:, 9]) + kernel(z[:, 8] - z[:, 9]) + kernel(goal - facts) + kernel(goal_subject)
    ) / 4
    product = kernel(facts * goal)
    separations = np.stack(
        [
            np.sum(unit(z[:, i]) * unit(z[:, j]), 1)
            for i in [4, 7, 8, 9]
            for j in [0, 1, 2, 3, 6, 10, 11]
        ],
        1,
    )
    profile = np.array(
        [
            [
                len(matched) / max(1, len(g)),
                len(extra),
                len(matched),
                len(f),
                len(g),
                sum(len(w) > 4 for w in extra),
            ]
            for f, g, matched, extra in attrs
        ],
        np.float32,
    )
    d = np.column_stack([separations, profile])
    dist = kernel((d - d[:N].mean(0)) / np.maximum(0.00001, d[:N].std(0)))
    out = {}
    for key, k in [
        ("gap", (semantic * 3 + novelty + product + dist) / 6),
        ("affinity", (semantic * 2 + dist + product) / 4),
        ("new", (semantic + novelty) / 2),
    ]:
        for reg in [0.12, 1.0]:
            guard()
            out[key + str(reg)] = gap.mean() + solve(k, gap - gap.mean(), N, reg)
    np.savez(work / (tag + "-alignment.npz"), stamp=bank_hash(q), **out)
    print(tag, "alignment done, minimum free MiB", lib.low)


if __name__ == "__main__":
    run(sys.argv[1])
