# Sprint 3F. Faster model-first route with one independently derived calculator result.
import json, time, sys, hashlib
from native import lab, model, pin, serve, sha, chat, deadline
from paired import here, verifier
from proposal import prompt, proposal

def trial(banks):
    assert sha(model)==pin
    fingerprint=sha(here/'fast.mjs')+sha(here/'verify.mjs')
    with verifier('fast.mjs') as assess, serve(model,4096) as (req,low):
        chat(req,'Say ready.',False,-1,8)
        for name in banks:
            assert name in ['pilot','final','missing','fresh','transfer']
            jobs=json.loads((lab/(name+'.json')).read_text())
            with (lab/(name+'-fast.jsonl')).open('x') as f:
                for job in jobs:
                    assert set(job)=={'id','query'}
                    key,q=job['id'],job['query']
                    signature=hashlib.sha256(json.dumps([prompt(q,'v2'),fingerprint,pin,deadline]).encode()).hexdigest()
                    start=time.monotonic()
                    def elapsed():
                        return int((time.monotonic()-start)*1000+0.999)
                    result=proposal(req,q,'v2',deadline)
                    first=elapsed()
                    assert result['answer'] in ['PLUS','MINUS','OTHER']
                    assert result['prompt']+12+128<=4096 and result['prompt']<=3072
                    decision=assess(query=q,elapsed=first,proposal=result)
                    total=elapsed()
                    if total>=deadline:decision={'action':'defer'}
                    # Paired tool-only comparator on the same query, excluding model time.
                    t=time.monotonic_ns()
                    tool=assess(query=q,elapsed=0)
                    us=(time.monotonic_ns()-t)//1000
                    data=dict(id=key,signature=signature,proposal=result,first=first,total=total,
                              result=decision,tool=tool,toolUs=us,low=low[0])
                    print(key,result['answer'],decision['action'],total,low[0],flush=True)
                    f.write(json.dumps(data)+'\n')
                    f.flush()

if __name__=='__main__':trial(sys.argv[1:])
