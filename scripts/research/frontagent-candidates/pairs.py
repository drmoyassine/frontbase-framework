"""One independent MiniLM text pair per legal candidate, including missing information."""

import os, sys, time, json, re
from pathlib import Path

old = Path(os.environ["GOAL_LAB"])
sys.path.insert(0, str(old))
from encode_goals import (
    read,
    dev,
    refs,
    np,
    lib,
    guard,
    digest,
    stock_sha,
    tok_sha,
    blind,
    split,
    encode,
    n,
)
from retrieve1 import names
from measure import clean

# Earlier lab imports prepend other research directories. Keep this sprint first.
sys.path.insert(0, str(Path(__file__).resolve().parent))
ops = names + ["unknown"]
phrases = [
    "combine both amounts to find the total",
    "take the difference between the first and second amounts",
    "multiply the number of groups by the amount in each",
    "divide the first amount by the second to find the share or rate",
    "multiply the first two numbers and include an extra amount",
    "multiply the first two numbers and deduct the last amount",
    "combine the two amounts and multiply by the number of groups",
    "subtract the second amount and share the remainder equally",
    "combine all three amounts to find the total",
    "multiply the three factors for equal groups within groups",
    "deduct both amounts from the initial quantity",
    "combine the first two amounts and divide the total into equal parts",
    "the question requires other information that is missing from the facts",
]
assert len(phrases) == len(ops) == 13 and n == 912
prior = read(old / "corrected/trial-keys.json")
assert len(dev) == 1760 and len(prior) == 400
work = Path("cache")
work.mkdir(exist_ok=True)


def query(tag):
    if tag == "fit":
        return blind(refs + dev[:800])
    if tag == "tune":
        return blind(dev[800:])
    if tag == "prior":
        return blind(prior)
    assert tag in ("test", "examples", "confirm")
    x = read(tag + ".json")
    clean(x)
    return x


def allowed(q):
    return np.array([[op in r["labels"] for op in ops] for r in q], bool)


def bank_hash(q):
    raw = json.dumps(
        [
            [(r["source"], r["q"], sorted(r["labels"].items())) for r in q],
            ops,
            phrases,
            stock_sha,
            tok_sha,
        ]
    )
    return digest(raw.encode())


def cache_pairs(tag):
    q = query(tag)
    assert all(set(r) == {"q", "labels", "source"} for r in q)
    guard()
    tok = lib.p / "mini.tokenizer.json"
    model = lib.p / "mini.onnx"
    assert digest(tok.read_bytes()) == tok_sha and digest(model.read_bytes()) == stock_sha
    tokenizer = lib.tokenizers.Tokenizer.from_file(str(tok))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    z = lib.ort.SessionOptions()
    z.intra_op_num_threads = z.inter_op_num_threads = 1
    rt = lib.ort.InferenceSession(str(model), z, providers=["CPUExecutionProvider"])
    mask = allowed(q)
    assert mask[:, -1].all() and mask.sum() == sum(len(r["labels"]) for r in q)
    target = work / (tag + ".npz")
    stamp = bank_hash(q)
    features = np.zeros((mask.sum(), 6, 384), np.float16)
    timings = np.zeros(mask.sum())
    begin = 0
    if target.exists():
        with np.load(target) as a:
            assert str(a["stamp"]) == stamp
            begin = int(a["count"])
            features[:begin] = a["features"]
            timings[:begin] = a["ms"]

    def save(count):
        tmp = work / (tag + "-partial.npz")
        np.savez(tmp, stamp=stamp, count=count, features=features[:count], ms=timings[:count])
        tmp.replace(target)
        print(
            tag,
            count,
            "of",
            len(features),
            "min free",
            lib.low,
            "ms/pair",
            round(float(np.median(timings[:count])), 2),
            flush=True,
        )

    for pos, (i, j) in enumerate(zip(*np.where(mask))):
        if pos < begin:
            continue
        if pos % 16 == 0:
            guard()
        start = time.perf_counter()
        text = re.sub(r"\d+", "7", q[i]["q"].lower())
        a, b = split(text)
        t = tokenizer.encode(text, phrases[j])
        ids = np.array([t.ids], dtype=np.int64)
        assert ids.shape[1] < 128
        h = rt.run(
            None,
            dict(
                input_ids=ids,
                attention_mask=np.ones_like(ids),
                token_type_ids=np.array([t.type_ids], dtype=np.int64),
            ),
        )[0][0]
        edge = t.type_ids.index(1)
        start_goal = (
            next((k for k, (s, e) in enumerate(t.offsets[: edge - 1]) if s >= len(a) and e > s), 1)
            if a != b
            else 1
        )
        num = [k for k, (s, e) in enumerate(t.offsets[: edge - 1]) if text[s:e] == "7"]
        assert len(num) in (2, 3)
        goal = h[start_goal : edge - 1]
        premise = h[1:start_goal] if start_goal > 1 else h[1 : edge - 1]
        assert len(goal) and len(premise)
        features[pos] = np.stack(
            [
                h[0],
                h[edge:-1].mean(0),
                goal.mean(0),
                premise.mean(0),
                h[num].mean(0),
                h[num[0]] - h[num[-1]],
            ]
        )
        timings[pos] = (time.perf_counter() - start) * 1000
        if (pos + 1) % 1800 == 0:
            save(pos + 1)
    assert np.isfinite(features).all() and (timings > 0).all()
    save(len(features))


def first(tag):
    q = query(tag)
    z, meta = encode(q, {})
    assert meta["sha"] == stock_sha
    np.save(work / (tag + "-stock.npy"), z)
    (work / (tag + "-stock.json")).write_text(json.dumps(meta))
    print(tag, meta, flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "first":
        first(sys.argv[2])
    else:
        cache_pairs(sys.argv[1])
