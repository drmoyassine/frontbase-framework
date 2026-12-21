"""3.0B.2 post-hoc analysis. Run from the same trusted lab as confirm.py."""

from measure import (
    Path,
    onnx,
    refs,
    lib,
    extract,
    digest,
    read,
    n,
    lexical,
    guard,
    get_graph,
    unit,
    lookup,
    view,
    gate,
    decide,
)
from retrieve1 import names
from edit import edit
import csv, gc

root = Path("attribution")
config = read("selection.json")


def arrays():
    g, changes = edit(**config["config"])
    assert digest(g.SerializeToString()) == read("final/stronger.json")["sha256"]
    assert len(changes) == 5
    keys = [
        next(
            node
            for node in g.graph.node
            if node.name == f"/encoder/layer.{i}/attention/output/dense/MatMul_quant"
        ).input[1]
        for i in [3, 4, 5]
    ]
    keys += ["encoder.layer.5.output.LayerNorm.weight", "encoder.layer.5.output.LayerNorm.bias"]
    assert set(keys) == set(changes)
    return [next(t for t in g.graph.initializer if t.name == name) for name in keys]


def with_outputs(values, mask):
    g = get_graph()
    assert digest(g.SerializeToString()) == read("final/stock.json")["sha256"]
    for j in range(3):
        if mask & (1 << j):
            t = values[j]
            next(v for v in g.graph.initializer if v.name == t.name).CopyFrom(t)
    assert g.graph.node[-3].op_type == "Div"
    z = g.graph.node[-3].output[0]
    # Output LayerNorm is affine after the shared Div, with no dependent encoder layers.
    # Fork precisely those two operations, before averaging and the index rebuild.
    for v in values[3:]:
        t = g.graph.initializer.add()
        t.CopyFrom(v)
        t.name += "_edited"
    for k in (1, 2, 3):
        a = values[3].name + ("_edited" if k & 1 else "")
        b = values[4].name + ("_edited" if k & 2 else "")
        tmp = "scaled" + str(k)
        out = "output" + str(k)
        g.graph.node.append(onnx.helper.make_node("Mul", [z, a], [tmp]))
        g.graph.node.append(onnx.helper.make_node("Add", [tmp, b], [out]))
        g.graph.output.append(
            onnx.helper.make_tensor_value_info(out, onnx.TensorProto.FLOAT, [1, "seq", 384])
        )
    return g


def classify(q, z, k):
    y = unit(z - z[:n].mean(0))

    def sim(i):
        return y[:, i] @ y[:n, i].T

    features = dict(k, nums=(sim(0) + sim(1) + sim(2)) / 3, goal=sim(3), delta=sim(4))
    ops, _ = lookup(refs, q, view(features, "position words nums"))
    _, weights = lookup(refs, q, view(features, "goal delta position words nums"))
    pred = decide(q, ops, gate(refs, weights, "prior"), 0.44)
    return [
        dict(
            i=i,
            source=q[i]["source"],
            pick=p["pick"],
            rank="|".join(p["rank"]),
            missing=p["missing"],
            **{k: float(x[j]) for j, k in enumerate(names) if k in q[i]["labels"]},
        )
        for i, (x, p) in enumerate(zip(ops, pred))
    ]


def run():
    root.mkdir(exist_ok=True)
    assert digest(Path("fresh.json").read_bytes()) == config["fresh"]
    q = read("fresh.json")
    assert len(q) == 400
    k = lexical(q)
    values = arrays()
    for att in (0, 7, 1, 2, 4, 3, 5, 6):
        guard()
        print("attention subset", att, flush=True)
        g = with_outputs(values, att)
        states, _ = extract(g, refs + q)
        del g
        for option, z in enumerate(states):
            m = att + 8 * option
            data = classify(q, z, k)
            if m in (0, 31):
                arm = "stock" if not m else "stronger"
                with open("final/" + arm + ".csv", encoding="utf8") as f:
                    truth = list(csv.DictReader(f))
                assert all(
                    all(r[t] == s[t] for t in ("pick", "rank", "source"))
                    for r, s in zip(data, truth, strict=True)
                )
                delta = max(abs(float(r["missing"]) - float(s["missing"])) for r, s in zip(data, truth))
                print(arm, "all decisions and ranks matched; max gate error", delta, flush=True)
                assert delta < 1e-4
            with (root / f"cell{m}.csv").open("w", encoding="utf8", newline="") as f:
                w = csv.DictWriter(f, fieldnames=["i", "source", "pick", "rank", "missing", *names])
                w.writeheader()
                w.writerows(data)
        del z, states
        gc.collect()
        print("complete", att, lib.low, flush=True)


if __name__ == "__main__":
    run()
