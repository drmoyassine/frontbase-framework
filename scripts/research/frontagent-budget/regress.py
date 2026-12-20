from transfer import partitions, combined, frozen
from retrieve import features, scores
import json, csv
from development import dev

q = dev["validation"]
s = [d for d in partitions if d is not q]
d = json.load(open("hold.json"))
z = frozen(sum(s, []) + d, q, combined([features(a) for a in s + [d]]))
print("leave validation out", scores(q, [o[0][0] for o in z]))
for i in (18, 24):
    print(q[i]["q"], q[i]["key"], z[i])
with open("validation.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["case", "expected", "pick", "source"])
    for i, (row, o) in enumerate(zip(q, z, strict=True)):
        w.writerow([row["id"] + str(1 + i % 20), row["key"], o[0][0], row["source"]])
