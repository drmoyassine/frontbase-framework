"""CPU context envelope. Do not equate a configured window with its usable depth."""
from engine import *
from trial import grade,tasks
import random
def probe(target,i):
    # Estimate filler count using mostly single-token words. Report actual prompt_n.
    rng=random.Random(710+target+i)
    words='road river bus travel ticket tree red school city light page black blue chair glass letter flower dog train wind garden air cloud ship rain beach bird table yellow orange sea farm star rain'.split()
    a=['7451','6293','8307','2951'][i]
    b=['1203','5872','9543','1846'][i]
    current='Current verification code is '+a+'.'
    old='Retired verification code was '+b+'.'
    prefix='Use this single authorized record. Copy the current verification code exactly.\n'
    suffix='\nWhat is the current verification code? Return only its four digits.'
    noise='Background: '+' '.join(rng.choices(words,k=max(0,target-64)))
    parts=[[current,noise,old],[old,noise,current],[current,old,noise],[noise,old,current]][i]
    return dict(prompt=prefix+'\n'.join(parts)+suffix,expected=a,retired=b)
def clean(target,i):
    q=probe(target,i)
    # Single fact without a distractor. Stable label, varied sentence position.
    key='Ticket code: '+q['expected']
    noise=next(l for l in q['prompt'].splitlines() if l.startswith('Background:'))
    body=noise+'\n'+key if i else key+'\n'+noise
    return dict(prompt=body+'\nCopy the ticket code. Respond with four digits only.',expected=q['expected'])
def probes(ctx,model):
    if ctx>4096:
        for i,q in enumerate(tasks("screen")[::4]):
            yield "transfer",i,q
    # One beyond-4K cold reference point, distinct from the interactive latency ladder.
    if ctx==8192 and model=="stock":
        yield "over4k",1,clean(4224,1)
def levels(ctx):
    return [96,256,512,1024,1536,2048,3072,4096,8192,16384] if ctx==32768 else [96]
def run(model,ctx):
    file=Path('depth.jsonl')
    saved=[json.loads(l) for l in file.read_text().splitlines()] if file.is_file() else []
    saved=[r for r in saved if r['model']==model and r['ctx']==ctx]
    path=stock if model=='stock' else Path(model+'.gguf')
    assert sha(path)==(pin if model=='stock' else json.loads(Path('edits.json').read_text())['hash'][model])
    with serve(path,ctx) as (request,low):
        chat(request,'Reply with one digit: 5',False,-1,8)
        for test,i,q in probes(ctx,model):
            sig=hashlib.sha256(q['prompt'].encode()).hexdigest()
            if any(row.get('test')==test and row['sig']==sig for row in saved):continue
            assert available()>2550
            r=chat(request,q['prompt'],False,-1,64 if test=='transfer' else 14)
            assert r['prompt']<=ctx*.75 and not r['thought']
            if test=='over4k':assert r['prompt']>4096
            if r['stop']!='stop':r['answer']=''
            r.update(model=model,ctx=ctx,target=0,index=i,sig=sig,free=low[0],
                     test=test,stale=False,ok=grade(q,r)[0])
            with file.open('a') as f:f.write(json.dumps(r)+'\n')
            print(model,ctx,test,i,r['prompt'],r['prefill'],r['ok'],flush=True)
        for target in levels(ctx):
            count=4 if target==96 else 2
            first=[]
            for i in range(count):
                q=probe(target,i)
                sig=hashlib.sha256(q['prompt'].encode()).hexdigest()
                prior=[r for r in saved if not r.get('plain') and r['target']==target and r['index']==i]
                if prior:
                    r=prior[0]
                    assert r['sig']==sig
                else:
                    r=chat(request,q['prompt'],False,-1,14)
                    assert r['prompt']<=ctx*.75 and not r['thought']
                    r.update(model=model,ctx=ctx,target=target,index=i,sig=sig,free=low[0],
                             stale=q['retired'] in r['answer'],ok=grade(q,r)[0])
                    with file.open('a') as f:f.write(json.dumps(r)+'\n')
                first.append(r['ok'] and r['prefill']<=15000)
                if r["stale"]:break
                if target>96 and r['prefill']>15000:break
            print(model,ctx,target,r['prompt'],r['prefill'],sum(first),len(first),flush=True)
            if not all(first):break
        if ctx==32768:
            for target in levels(ctx):
                ok=0
                for i in range(2):
                    q=clean(target,i)
                    sig=hashlib.sha256(q['prompt'].encode()).hexdigest()
                    prior=[r for r in saved if r['sig']==sig]
                    if prior:
                        r=prior[0]
                    else:
                        r=chat(request,q['prompt'],False,-1,14)
                        assert r['prompt']<=ctx*.75 and not r['thought']
                        r.update(model=model,ctx=ctx,target=target,index=i,sig=sig,free=low[0],
                                 stale=False,ok=grade(q,r)[0],plain=True)
                        with file.open('a') as f:f.write(json.dumps(r)+'\n')
                    ok+=int(r['ok'] and r['prefill']<=15000)
                    if r['prefill']>15000:break
                print('plain',model,ctx,target,r['prompt'],r['prefill'],ok,i+1,flush=True)
                if ok!=2:break

def webtasks():
    out=tasks('screen')
    for i in range(4):
        out.append(dict(**probe(96,i),group='copy',id='v'+str(i),source='single'))
    return out
if __name__=='__main__':
    if sys.argv[1]=='prepare':
        Path('web.tasks').write_bytes(json.dumps(webtasks()).encode())
    else:
        for spec in sys.argv[1:]:
            name,n=spec.split(':')
            run(name,int(n))
