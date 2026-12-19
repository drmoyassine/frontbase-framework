import hashlib, json
from pathlib import Path
from score import read, write


def binary(name, log):
    inputs = read(name + ".json")
    lines = Path(log + ".log").read_text(encoding="utf-8-sig").splitlines()
    assert any(x.startswith("Done ") for x in lines)
    assert hashlib.sha256(Path(name + ".json").read_bytes()).hexdigest() in lines[0]
    z = [json.loads(x[6:]) for x in lines if x.startswith("Trial ")]
    assert len(z) == len(inputs)
    for i, v in enumerate(z):
        assert v["i"] == i and v["source"] == inputs[i]["source"] and v["low"] >= 2304
        assert v["task"] == "binary" and v["pick"] in ("Yes", "No")
    write(log + "-timing", z)
    return z


def test(name, log):
    b = binary(name, log)
    q = read(name + "-keys.json")
    prior = read(name + "-pred.json")
    print(name, "without two scores", sum(v["gap"] is None for v in b))
    for m in (0, 0.04, 0.08, 0.12, 0.18, 0.25, 1):
        predictions = []
        for r, p, v in zip(q, prior, b):
            if m == 1:
                miss = v["pick"] == "No"
            else:
                miss = p["p"] + m * (1 if v["pick"] == "No" else -1) >= 0.4
            predictions.append("unknown" if miss else p["rank"][0])
        print(
            m,
            [sum(a == r["key"] for a, r in zip(predictions, q) if r["group"] == g) for g in range(4)],
            sum((r["key"] == "unknown") == (a == "unknown") for a, r in zip(predictions, q)),
        )


if __name__ == "__main__":
    test("trial", "probe")
    test("second", "tune")
