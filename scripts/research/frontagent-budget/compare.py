"""Compare decisions only after freezing the browser and MiniLM results."""

import json, sys, csv


def compare(name):
    refs = list(csv.DictReader(open(name + "-retrieval.csv")))
    keys = json.load(open(name + "-keys.json", encoding="utf8"))
    assert len(keys) == len(refs)
    generated = {}
    for row in csv.DictReader(open(name + ".csv")):
        assert int(row["wrong"]) == 0
        generated.setdefault(row["arm"], {})[row["case"]] = row["op"]

    def totals(pred):
        return [
            sum(x["key"] == v for x, v in zip(keys, pred, strict=True) if x["group"] == i)
            for i in range(4)
        ]

    for method in ["base", "memory", "calibrated"]:
        y = totals([o[method] for o in refs])
        print(method, y, sum(y))
    for arm in generated:
        full = [generated[arm][r["id"]] for r in keys]
        print(arm, totals(full), sum(totals(full)))
        for margin in (0.05, 0.1, 0.2):
            picks = [
                v if float(o["margin"]) < margin and v == o["second"] else o["memory"]
                for v, o in zip(full, refs)
            ]
            y = totals(picks)
            print("top2", margin, "routed", sum(float(o["margin"]) < margin for o in refs), y, sum(y))


if __name__ == "__main__":
    compare(sys.argv[1])
