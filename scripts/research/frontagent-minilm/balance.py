"""Post-hoc sensitivity only. Swap the represented templates, with all weights frozen."""

from confirm import read, write, np, guard, lib, lexical, predict, n, refs, mask
from regress import load


def check():
    q = read("fresh.json")
    keys = read("fresh-keys.json")
    labels = [dict(i=i, source=r["source"]) for i, r in enumerate(q)]
    for tag in ["stock", read("selection.json")["edit"], "shuffled"]:
        x = np.load(tag + "-final.npy", mmap_mode="r")
        first = load("reuse", tag)[: len(q)]
        for d in range(4):
            guard()
            test = list(range(d, len(q), 4))
            learn = [i - d + (d + 1) % 4 for i in test if i // 4 % 2 == 1]
            support = refs + [keys[i] for i in learn]
            queries = [q[i] for i in test]
            assert not {mask(r["q"]) for r in support} & {mask(r["q"]) for r in queries}
            z = np.concatenate([x[:n], x[np.array(learn + test) + n]])
            k = lexical(queries, support)
            p = predict(queries, z, k, support)
            for i, r in zip(test, p, strict=True):
                assert first[i]["mode"] == "half" and r["pick"] in q[i]["labels"]
                both = [first[i]["pick"], r["pick"]]
                labels[i][tag + "_represented"] = both[i // 4 % 2]
                labels[i][tag + "_omitted"] = both[1 - i // 4 % 2]
        print("reversed", tag, lib.low, flush=True)
    write(".", "balanced", labels)


if __name__ == "__main__":
    check()
