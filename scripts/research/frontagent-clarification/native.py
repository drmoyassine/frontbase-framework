"""Optional serial decision control. Use the same GGUF and budget as 3A."""
import json,sys
from pathlib import Path
from engine import sha,serve,chat
from extended import stream

def run():
    model=Path("horizon.gguf")
    assert sha(model)=="003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f"
    work=json.loads(Path("native.tasks").read_text(encoding="utf-8-sig"))
    out=Path("native.jsonl")
    done={v["key"]:v for v in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    assert len(work)==6
    with serve(model,4096) as (req,minimum):
        chat(req,"Say ready.",False,-1,10)
        for job in work:
            if job["key"] in done:
                assert done[job["key"]]["prompt"]==job["prompt"]
                continue
            answer=stream(req,job["prompt"],1024,.6,512)
            assert answer["tokens"]+answer["prompt"]<4096
            assert minimum[0]>=2550
            with out.open("a") as f:
                f.write(json.dumps(dict(**job,result=answer,free=minimum[0]))+"\n")
            print(job["key"],answer["ms"],answer["tokens"],answer["stop"],minimum[0],flush=True)
if __name__=="__main__":run()
