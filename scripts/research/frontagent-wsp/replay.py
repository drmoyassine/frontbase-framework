"""Recompute exact choices and the retrospective oracle using only the standard library."""
import csv
from pathlib import Path

def replay(rows):
    assert len(rows)==400 and len({r["case"] for r in rows})==400
    arms=list(rows[0])[6:]
    groups=["single","compound","record","missing"]
    result={}
    for key in [*arms,"oracle"]:
        keys=arms if key=="oracle" else [key]
        result[key]=[sum(any(row[k]==row["expected"] for k in keys) for row in rows if row["type"]==g) for g in groups]
    assert result["oracle"]==[92,69,100,88]
    assert result["primary/balance"]==[53,36,95,43]
    return result

if __name__=="__main__":
    with Path(__file__).with_name("paired.csv").open(encoding="utf8",newline="") as f:
        for name,acc in replay(list(csv.DictReader(f))).items():
            print(name,acc,sum(acc))
