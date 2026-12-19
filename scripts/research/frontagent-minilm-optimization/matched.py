"""Post hoc paired-premise diagnosis. No predictions, thresholds or model selections are updated."""

from pathlib import Path
from statistics import median
import csv, hashlib, json, re

root = Path(__file__).resolve().parent
with (root / "reserved.csv").open(encoding="utf8") as f:
    rows = list(csv.DictReader(f))

# One answerable partner for each underspecified item, same wording before first
# period (digits masked) and same domain. The two paired values can differ.
partners = [
    0,
    4,
    12,
    20,
    24,
    36,
    48,
    56,
    60,
    72,
    80,
    84,
    104,
    116,
    128,
    140,
    148,
    172,
    200,
    204,
    208,
    240,
    256,
    276,
    252,
]
pairs = [(a + i, 300 + 4 * k + i) for k, a in enumerate(partners) for i in range(4)]
assert len(set(i for i, j in pairs)) == 100
assert all(rows[i]["truth"] != "unknown" and rows[j]["truth"] == "unknown" for i, j in pairs)
if (root / "reserved.json").is_file():
    raw = (root / "reserved.json").read_bytes()
    assert hashlib.sha256(raw).hexdigest() == json.loads((root / "locked.json").read_text())["inputs"]
    q = json.loads(raw)

    def prefix(i):
        return re.sub(r"\d+", "#", q[i]["q"].split(".")[0].lower())

    for i, j in pairs:
        assert [k for k in range(j % 4, 300, 4) if prefix(k) == prefix(j)] == [i]

for tag in ("stock", "prior", "candidate", "shuffled", "raw"):
    s = [float(r[tag + "_missing"]) for r in rows]
    p = [r[tag + "_pick"] for r in rows]
    delta = [s[j] - s[i] for i, j in pairs]

    # A threshold correctly separates this pair iff the lower score is strictly below it.
    # Including every upper endpoint gives the empirical upper bound. Never deploy it.
    def interval(cutoff):
        return sum(s[i] < cutoff <= s[j] for i, j in pairs)

    assert interval(0.44) == sum(p[i] != "unknown" and p[j] == "unknown" for i, j in pairs)
    print(
        tag,
        "increased",
        sum(d > 0 for d in delta),
        "median delta",
        round(median(delta), 3),
        "split",
        interval(0.44),
        "best possible global split",
        max(interval(t) for t in s),
        "exact both",
        sum(p[i] == rows[i]["truth"] and p[j] == "unknown" for i, j in pairs),
        "answered both",
        sum(p[i] != "unknown" and p[j] != "unknown" for i, j in pairs),
        "declined both",
        sum(p[i] == "unknown" and p[j] == "unknown" for i, j in pairs),
    )
