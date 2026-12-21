"""Real ONNX runs on an independent bank followed by a controlled reuse diagnostic."""

from measure import (
    read,
    clean,
    lexical,
    predict,
    refs,
    n,
    np,
    guard,
    Path,
    lib,
    view,
    gate,
    lookup,
    decide,
    words,
    mask,
    unit,
    digest,
    extract,
    display,
    sys,
)
from iterate import variants
from edit import edit
import csv, json, gc


def write(folder, name, rows):
    folder = Path(folder)
    folder.mkdir(exist_ok=True)
    with (folder / (name + ".csv")).open("w", encoding="utf8", newline="") as out:
        w = csv.DictWriter(out, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


def confirm(tag, config):
    lock = read("selection.json")
    assert digest(Path("fresh.json").read_bytes()) == lock["fresh"]
    q = read("fresh.json")
    k = lexical(q)
    g, changes = edit(**config)
    graph = digest(g.SerializeToString())
    if tag != "shuffled":
        assert graph == read(Path("dev") / (tag + ".json"))["sha256"]
    z, ms = extract(g, refs + q)
    del g
    x = z[0]
    p = predict(q, x, k)
    rows = [
        dict(
            i=i,
            source=r["source"],
            pick=v["pick"],
            rank="|".join(v["rank"]),
            missing=v["missing"],
            ms=round(ms[n + i], 4),
        )
        for i, (r, v) in enumerate(zip(q, p, strict=True))
    ]
    write("final", tag, rows)
    meta = dict(variant=tag, config=config, sha256=graph, changes=changes, min_free=lib.low)
    Path("final", tag + ".json").write_text(json.dumps(meta), encoding="utf8")
    np.save(tag + "-final.npy", x)


def reuse(tag):
    # The additional examples are released only after all primary decisions are locked.
    assert all(Path("final", t + ".csv").exists() for t in tags)
    q = read("fresh.json")
    keys = read("fresh-keys.json")
    x = np.load(tag + "-final.npy", mmap_mode="r")
    all_rows = []
    for mode in ("half", "all"):
        result = []
        for d in range(4):
            guard()
            test = list(range(d, len(keys), 4))
            learn = [j - d + (d + 1) % 4 for j in test if mode == "all" or (j // 4) % 2 == 0]
            assert not set(learn) & set(test)
            support = refs + [keys[i] for i in learn]
            queries = [q[i] for i in test]
            assert not {mask(r["q"]) for r in support} & {mask(r["q"]) for r in queries}
            z = np.concatenate([x[:n], x[np.array(learn + test) + n]])
            k = lexical(queries, support)
            picks = predict(queries, z, k, support)
            for i, p in zip(test, picks, strict=True):
                result.append(
                    dict(
                        i=i,
                        mode=mode,
                        source=q[i]["source"],
                        pick=p["pick"],
                        rank="|".join(p["rank"]),
                        missing=p["missing"],
                    )
                )
        result.sort(key=lambda r: r["i"])
        display(mode + " " + tag, keys, result)
        all_rows.extend(result)
    write("reuse", tag, all_rows)


if __name__ == "__main__":
    lock = read("selection.json")
    assert variants[lock["edit"]] == lock["config"]
    tags = {"stock": {}, lock["edit"]: lock["config"], "shuffled": dict(lock["config"], shuffle=True)}
    for tag, config in tags.items():
        confirm(tag, config)
        gc.collect()
    for tag in tags:
        with Path("final", tag + ".csv").open(encoding="utf8") as f:
            display(tag, read("fresh-keys.json"), list(csv.DictReader(f)))
    for tag in tags:
        reuse(tag)
    print("minimum sampled free MiB", lib.low)
