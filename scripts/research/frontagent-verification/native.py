# Sprint 3F. One warm CPU server, one clock per request, no persistent reasoning.
import hashlib, json, os, re, sys, time
from pathlib import Path
from engine import chat, serve, sha
from extended import stream

lab = Path(os.environ['Q_LAB'])
model = lab/'horizon.gguf'
pin = '003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f'
suffix = '\nGive only the final value. If information is missing or ambiguous, reply ASK.'
deadline = 25000

def plan(query, version):
    assert version == 'v1'
    return query + '\nCheck independently. Return only the arithmetic expression using the three original numbers, without evaluating it. Use * + - or / . If a quantity is missing, answer ASK.'

def run(name, version):
    assert re.fullmatch('[a-z]+',name) and sha(model)==pin
    items=json.loads((lab/(name+'.json')).read_text(encoding='utf8'))
    assert all(set(item)=={'id','query'} and len(item['query'])<300 for item in items)
    output=lab/(name+'-'+version+'.jsonl')
    done={r['id']:r for r in map(json.loads,output.read_text().splitlines())} if output.exists() else {}
    with serve(model,4096) as (req,low):
        chat(req,'Say ready.',False,-1,8)
        for item in items:
            key,query=item['id'],item['query']
            prompts=[query+suffix,plan(query,version)]
            signature=hashlib.sha256(json.dumps([prompts,pin,deadline]).encode()).hexdigest()
            if key in done:
                assert done[key]['signature']==signature
                continue
            start=time.monotonic()
            def elapsed():
                return int((time.monotonic()-start)*1000+0.999)
            def generate(prompt, thinking):
                left=deadline-elapsed()
                if left<=0:
                    return {'stop':'time','answer':'','ms':0}
                cap=1024 if thinking else 48
                r=stream(req,prompt,cap,.6 if thinking else 0,512 if thinking else -1,left/1000,thinking)
                if elapsed()>deadline:
                    r.update(stop='time',answer='')
                if r['stop']=='stop':
                    assert 0<r['prompt']<=3072 and r['prompt']+cap+128<=4096
                # Store invalid completions as a marker. Do not save explanations.
                if not re.fullmatch(r'[\d\s.+*/()=-]{0,96}|ASK',r['answer']):
                    r['answer']='[invalid]'
                return r
            primary=generate(prompts[0],True)
            # Paired diagnostic. Hide the candidate to avoid anchoring. The verifier
            # compares the two responses. No permission or write can enter this probe.
            check=generate(prompts[1],False) if primary['stop']=='stop' else None
            total=elapsed()
            row=dict(id=key,signature=signature,primary=primary,check=check,total=total,low=low[0])
            with output.open('a',encoding='ascii') as f:
                f.write(json.dumps(row)+'\n')
            print(key,primary['stop'],primary['answer'],check and check['answer'],total,low[0],flush=True)

if __name__=='__main__':
    run(*sys.argv[1:])
