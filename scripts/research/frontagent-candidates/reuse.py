"""Estimate how often familiar examples can help. No values or sources transfer."""

from pairs import np, guard, read, ops, lib, query
from judge_candidates import checked
from verify import vectors
from ranking import kernels
from measure import lexical
from sweep import table, save
import hashlib


def compare():
    guard()
    lock = read("lock.json")
    params = lock["catalog"]
    q = checked("test", lock)
    examples = checked("examples", lock)
    assert q == query("test") and examples == query("examples")
    labels = checked("examples-keys", lock)
    held = sorted(
        range(len(examples)),
        key=lambda i: hashlib.sha256((str(params["seed"]) + "-" + str(i)).encode()).hexdigest(),
    )
    X = vectors("examples")
    V = vectors("test")
    data = table("test-results.csv")
    rows = []
    for fold, active in enumerate([held[:50], held[50:], list(range(100))]):
        # Refit all centerings and word features using only the active examples.
        train = [examples[j] for j in active]
        k = len(train)
        matrix = kernels(np.concatenate([X[active], V]), lexical(q, train), k)
        match = (
            matrix["body"] + matrix["lex"] + 2 * matrix["goal"] + matrix["cross"] + matrix["delta"]
        ) / 6
        order = np.argmax(match[k:], 1)
        words = np.argmax(matrix["lex"][k:], 1)
        goals = np.argmax(matrix["goal"][k:], 1)
        for i, item in enumerate(q):
            j = active[order[i]]
            assert j in active
            value = float(match[i + k, order[i]])
            example = labels[j]["key"]
            assert example in ops and data[i]["source"] == item["source"]
            ranked = data[i]["rank"].split("|")
            agree = bool(words[i] == goals[i] == order[i])
            row = dict(
                i=i,
                fold=fold,
                source=item["source"],
                neighbor=j,
                lex=active[words[i]],
                goal=active[goals[i]],
                score=value,
                suggestion=example,
            )
            for width in [3, 0]:
                valid = example in [*(ranked[:width] if width else ranked), "unknown"]
                keep = data[i]["steps" + str(width)]
                for mode in ["nearest", "threshold", "agreement"]:
                    use = valid and (mode == "nearest" or value >= params["threshold"])
                    if mode == "agreement":
                        use = use and agree
                    row[mode + str(width)] = example if use else keep
            rows.append(row)
    save("reuse.csv", rows)
    print("cases", len(rows), "min free MiB", lib.low)


if __name__ == "__main__":
    compare()
