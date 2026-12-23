# Sprint 3D. One native model, one slot, verified 4K and six threads.
import hashlib, json, math, os, sys, time
from pathlib import Path
from engine import serve, sha, chat, stock, pin
from extended import stream

root = Path(__file__).resolve().parent
lab = Path(os.environ["Q_LAB"])
models = {"stock": (stock, pin), "horizon": (lab / "horizon.gguf", "003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f")}
suffix = "\nGive only the final value. If information is missing or ambiguous, reply ASK."
def direct(req, prompt):
    # Estimate certainty in the final text, never in a hidden reasoning stream.
    start = time.monotonic()
    res = req("/v1/chat/completions", {
        "messages":[{"role":"user","content":prompt}], "max_tokens":64,
        "temperature":0.6, "seed":37, "cache_prompt":False,
        "chat_template_kwargs":{"enable_thinking":False}, "reasoning_budget_tokens":-1,
        "top_k":20, "top_p":0.95, "presence_penalty":1.5,
        "logprobs":True, "top_logprobs":1
    })
    elapsed = round((time.monotonic()-start)*1000)
    c = res["choices"][0]
    assert not c["message"].get("reasoning_content")
    text = (c["message"].get("content") or "").strip()
    assert "<think>" not in text and "</think>" not in text
    t = res["timings"]
    assert t.get("cache_n",0)==0
    probs = [v["logprob"] for v in c["logprobs"]["content"] if v["token"].strip()]
    assert probs and all(math.isfinite(z) and z<=1e-5 for z in probs)
    return dict(answer=text if c["finish_reason"]=="stop" else "", stop=c["finish_reason"],
                confidence=round(math.exp(sum(probs)/len(probs)),6), scored=len(probs),
                ms=elapsed, prompt=t["prompt_n"], tokens=t["predicted_n"], prefill=round(t["prompt_ms"]))

def main(bank, model, *arms):
    path, digest=models[model]
    assert sha(path)==digest
    inputs=json.loads((lab/(bank+".json")).read_text(encoding="utf8"))
    assert len(inputs)==len({x["id"] for x in inputs})
    out=lab/(bank+"-"+model+".jsonl")
    done={(x["id"],x["arm"]):x for x in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    with serve(path,4096) as (req,low):
        chat(req,"Say ready.",False,-1,8)
        for arm in arms:
            assert arm in ["direct","bounded"]
            for x in inputs:
                if arm=="bounded" and not x["paired"]: continue
                prompt=x["prompt"]+suffix
                sig=hashlib.sha256(json.dumps([prompt,arm,digest]).encode()).hexdigest()
                key=(x["id"],arm)
                if key in done:
                    assert done[key]["signature"]==sig
                    continue
                m=direct(req,prompt) if arm=="direct" else stream(req,prompt,1024,0.6,512)
                assert (m["prompt"] or 0)+(1024 if arm=="bounded" else 64)<=4096
                row=dict(bank=bank,model=model,arm=arm,id=x["id"],signature=sig,free=low[0],**m)
                with out.open("a",encoding="ascii") as f:
                    f.write(json.dumps(row)+"\n")
                print(bank,model,arm,x["id"],m["stop"],m["ms"],m.get("confidence"),low[0],flush=True)
                if m["stop"]=="time":raise RuntimeError("timeout")
if __name__=="__main__":main(*sys.argv[1:])
