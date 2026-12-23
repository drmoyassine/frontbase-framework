# Sprint 3F. Compare the very same first pass before and after at most one repair.
import contextlib, subprocess, shutil, hashlib, time, re, sys, json
from pathlib import Path
from native import lab, model, pin, sha, serve, stream, suffix, chat, deadline
from proposal import proposal, prompt

here=Path(__file__).parent
version='v2'
@contextlib.contextmanager
def verifier(module='verify.mjs'):
    proc=subprocess.Popen([shutil.which('node'),here/module],stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE,text=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    try:
        def ask(**data):
            proc.stdin.write(json.dumps(data)+'\n')
            proc.stdin.flush()
            return json.loads(proc.stdout.readline())
        assert ask(query='',elapsed=0)['action']=='ask'
        yield ask
    finally:
        proc.stdin.close()
        proc.wait(timeout=10)
        proc.stdout.close()

def run(name):
    assert name in ('pilot','fresh','transfer') and sha(model)==pin
    items=json.loads((lab/(name+'.json')).read_text(encoding='utf8'))
    assert all(set(row)=={'id','query'} and len(row['query'])<300 for row in items)
    output=lab/(name+'-paired.jsonl')
    done={r['id']:r for r in map(json.loads,output.read_text().splitlines())} if output.exists() else {}
    fingerprint=sha(here/'verify.mjs')
    with verifier() as decide, serve(model,4096) as (req,low):
        chat(req,'Say ready.',False,-1,8)
        for item in items:
            key,q=item['id'],item['query']
            prompts=[q+suffix,prompt(q,version)]
            signature=hashlib.sha256(json.dumps([prompts,pin,fingerprint,deadline]).encode()).hexdigest()
            if key in done:
                assert done[key]['signature']==signature
                continue
            start=time.monotonic()
            def ms():
                return int((time.monotonic()-start)*1000+0.999)
            primary=stream(req,prompts[0],1024,.6,512,deadline/1000,True)
            first=ms()
            if not re.fullmatch(r'\d{1,16}\.?|ASK',primary['answer']):
                primary['answer']='[invalid]' if primary['answer'] else ''
            check=None
            at=ms()
            result=decide(query=q,elapsed=at,primary=primary)
            second=None
            if result['action']=='retry':
                left=deadline-ms()
                if left>=1500:
                    check=proposal(req,q,version,left)
                    second=ms()
                    result=decide(query=q,elapsed=second,primary=primary,check=check)
                else:
                    result={'action':'defer','reason':'budget'}
            total=ms()
            if total>=deadline:
                result={'action':'defer','reason':'deadline'}
            assert result['action']!='retry'
            for obs in [primary,check]:
                if obs and obs['stop']=='stop':
                    assert obs['prompt']<=3072 and obs['prompt']+obs['tokens']+128<=4096
            row=dict(id=key,signature=signature,verifier=fingerprint,primary=primary,check=check,
                first=first,at=at,second=second,total=total,result=result,low=low[0])
            with output.open('a',encoding='ascii') as f:
                f.write(json.dumps(row)+'\n')
            print(key,primary['answer'],check and check['answer'],result,total,low[0],flush=True)
if __name__=='__main__':run(sys.argv[1])
