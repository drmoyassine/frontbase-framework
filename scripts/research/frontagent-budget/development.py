from retrieve import features, recipes, kernels, rank, scores
import numpy as np, json

dev = json.load(open("valid.json"))
partitions = [dev[k] for k in ("probe", "tune", "validation", "exam", "confirm", "contrasts")]


def combined(a):
    return tuple(np.concatenate(y) for y in zip(*a))


def evaluate():
    stats = {}
    parts = [features(d) for d in partitions]
    for i, q in enumerate(partitions):
        s = [r for j, p in enumerate(partitions) if i != j for r in p]
        a = combined([p for j, p in enumerate(parts) if i != j])
        b = parts[i]
        for name, k, reg in recipes(kernels(a, b)):
            out = rank(s, q, k, reg)
            right = scores(q, [v[0][0] for v in out])
            stats[name] = stats.get(name, np.zeros(4, dtype=int)) + right
    for name, y in stats.items():
        print(name, y, sum(y))


if __name__ == "__main__":
    evaluate()
