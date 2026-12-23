# Sprint 3D. Same engine, sampling and rubric. Only change the generation budget.
from native import lab,models,stream,serve,sha,chat,suffix
import hashlib,json,sys

def run(bank):
    path,digest=models["horizon"]
    assert sha(path)==digest
    cases=json.loads((lab/("cost-"+bank+".json")).read_text(encoding="utf8"))
    out=lab/("cost-"+bank+".jsonl")
    done={r["id"]:r for r in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    with serve(path,4096) as (req,low):
        chat(req,"Say ready.",False,-1,8)
        for x in cases:
            prompt=x["prompt"]+suffix
            sig=hashlib.sha256(json.dumps([prompt,"compact",digest]).encode()).hexdigest()
            if x["id"] in done:
                assert done[x["id"]]["signature"]==sig
                continue
            res=stream(req,prompt,384,.6,192)
            assert (res["prompt"] or 0)+384<=4096
            row=dict(id=x["id"],arm="compact",model="horizon",signature=sig,free=low[0],**res)
            with out.open("a",encoding="ascii") as f:f.write(json.dumps(row)+"\n")
            print(row["id"],row["stop"],row["ms"],row["free"],flush=True)
            if res["stop"]=="time":raise RuntimeError("timeout")
if __name__=="__main__":run(sys.argv[1])
