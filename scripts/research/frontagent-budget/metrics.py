import csv
from statistics import median


def pct(data):
    return sorted(data)[-max(1, (len(data) + 19) // 20)]


def grouped(fname, arms):
    data = list(csv.DictReader(open(fname + ".csv")))
    for name in arms:
        sub = [r for r in data if r["arm"] == name]
        print(
            name,
            len(sub),
            "prompt prefill draft generated kv first total p95",
            *[
                median(float(r[k]) for r in sub)
                for k in ["prompt", "prefill", "draft", "tokens", "cache", "first", "total"]
            ],
            pct([int(r["total"]) for r in sub]),
            "sum",
            sum(int(r["total"]) for r in sub)
        )


if __name__ == "__main__":
    grouped("pilot", ["0", "0b-2", "0b2", "16", "32", "64", "128", "256", "500"])
    grouped("refine", ["0", "0b-2", "16", "cue"])
    grouped("requests", ["0", "16", "cue"])
