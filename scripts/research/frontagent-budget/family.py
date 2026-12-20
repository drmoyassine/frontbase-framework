"""Paired memory controls only. Held-family and held-domain scores are not fresh."""

from transfer import partitions, combined, frozen
from retrieve import features, scores
from pathlib import Path
import json, numpy as np


def main():
    s = sum(partitions, [])
    a = combined([features(d) for d in partitions])
    q = json.load(open("hold.json"))
    b = features(q)
    # The old generator cycles operations. Shuffle template indices before
    # splitting so that an operation is not systematically excluded.
    fold = np.random.default_rng(337).permutation(25) % 4
    for t in ("family", "domain", "one"):
        guesses = [None] * len(q)
        for j in range(4):
            # Domain positive control can see siblings. Family control excludes
            # every sibling (including related record templates) from lookup.
            idx = np.array(
                [
                    (fold[int(r["id"].split("-")[1])] if t == "family" else int(r["id"].split("-")[2]))
                    == j
                    for r in q
                ]
            )
            fit = ~idx if t != "one" else np.array([int(r["id"].split("-")[2]) == (j + 1) % 4 for r in q])
            assert not np.any(fit & idx)
            train = [r for r, f in zip(q, fit) if f]
            test = [r for r, f in zip(q, idx) if f]
            ref = combined([a, tuple(x[fit] for x in b)])
            z = frozen(s + train, test, ref, tuple(x[idx] for x in b))
            for i, row in zip(np.flatnonzero(idx), z, strict=True):
                guesses[i] = row[0][0]
        print(t, scores(q, guesses))
        Path(t + ".csv").write_text(
            "case,pick\n" + "".join(r["id"] + "," + g + "\n" for r, g in zip(q, guesses)), encoding="utf8"
        )


if __name__ == "__main__":
    main()
