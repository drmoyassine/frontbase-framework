"""Isolate recently solved examples and require agreement with the requested goal."""

from policy import classify
from retrieve1 import read, mask, refsets, np, guard, lib
from score import write, counts
from replay import load
import re, sys
from difflib import SequenceMatcher


def parts(row):
    return [re.findall(r"[a-z]+", part) for part in re.split(r"[.?!]+", mask(row["q"])) if part.strip()]


def alignment(a, b):
    left, right = parts(a), parts(b)
    if len(left) != len(right):
        return 0.0
    return min(
        SequenceMatcher(None, x, y, autojunk=False).ratio() for x, y in zip(left, right, strict=True)
    )


def affinity(k, n, size):
    # Cosine similarities to recent examples, excluding reference material.
    related = (k["nums"] + k["position"] + k["words"]) / 3.0
    goal = (k["goal"] + k["delta"] + k["words"]) / 3.0
    return np.minimum(related, goal)[n:, n - size :]


def compare(name):
    keys = read(name + "-keys.json")
    questions = read(name + ".json")
    support = refsets + [read("cards.json")]
    original = classify(support, questions)[0]
    if name == "transfer":
        assert [v["pick"] for v in original] == [r["split"] for r in load("transfer-result")]
    # Mirror the four folds from the pre-existing reuse test.
    result = []
    for domain in range(4):
        guard()
        indices = list(range(domain, len(questions), 4))
        known = [i - domain + (domain + 1) % 4 for i in indices]
        assert not set(known) & set(indices)
        recent = [keys[i] for i in known]
        queries = [questions[i] for i in indices]
        with_recent, _, _, k = classify(support + [recent], queries)
        n = sum(map(len, support)) + len(recent)
        match = affinity(k, n, len(recent))
        del k
        for i, a, b, sim in zip(indices, queries, with_recent, match, strict=True):
            assert mask(a["q"]) == mask(keys[i]["q"])
            # Require each clause to align. One shared premise can hide a different goal.
            sim = np.minimum(sim, [alignment(a, r) for r in recent])
            ranked = sorted(
                (j for j, r in enumerate(recent) if r["labels"].keys() == a["labels"].keys()),
                key=lambda j: -sim[j],
            )
            j = ranked[0]
            # Negative control with the closest wording family deliberately absent.
            alt = next(jj for jj in ranked if known[jj] // 4 != i // 4)
            result.append(
                dict(
                    i=i,
                    source=a["source"],
                    expected=keys[i]["source"],
                    group=keys[i]["group"],
                    truth=keys[i]["key"],
                    cold=original[i]["pick"],
                    pooled=b["pick"],
                    nearest=known[j],
                    choice=recent[j]["key"],
                    sim=float(sim[j]),
                    unseen=known[alt],
                    other=recent[alt]["key"],
                    other_sim=float(sim[alt]),
                )
            )
    return sorted(result, key=lambda r: r["i"])


def choose(data, cut):
    return [r["choice"] if r["sim"] >= cut else r["cold"] for r in data]


def report(name):
    data = compare(name)
    print(name, len(data), "minimum free", lib.low)
    for arm in ("cold", "pooled", "choice"):
        print(arm, counts(data, [r[arm] for r in data]))
    if name == "transfer":
        for cut in (0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6):
            print(
                cut,
                counts(data, choose(data, cut)),
                counts(data, [r["other"] if r["other_sim"] >= cut else r["cold"] for r in data]),
                sum(r["other_sim"] >= cut for r in data),
            )
    write(name + "-match", data)


if __name__ == "__main__":
    report(sys.argv[1])
