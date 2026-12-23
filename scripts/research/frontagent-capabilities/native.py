# Sprint 3C. Local CPU tests. No tools on this transport. Persist final outputs only.
from pathlib import Path
import os,sys,json,time,hashlib
from engine import serve,sha,chat,stock,pin,available
from extended import stream
lab=Path(os.environ['Q_LAB'])
horizon=lab/'horizon.gguf'
models={'stock':(stock,pin),'horizon':(horizon,'003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f')}
budgets={'direct':(-1,64),'bounded':(512,1024),'deep':(1024,1536),'short':(96,192)}
def bench(bank,name,arms):
    path,checksum=models[name]
    tasks=json.loads((lab/(bank+'.json')).read_text(encoding='utf-8-sig'))
    assert sha(path)==checksum and len({t['id'] for t in tasks})==len(tasks)
    out=lab/(bank+'-'+name+'.jsonl')
    old={(row['id'],row['arm']):row for row in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    with serve(path,4096) as (req,low):
        chat(req,'Reply with the word ready.',False,-1,8)
        for i,arm in enumerate(arms):
            budget,cap=budgets[arm]
            for item in tasks:
                if arm not in item.get('arms',arms):continue
                key=(item['id'],arm)
                prompt=item['question']+'\nReply with only the answer. No commentary.'
                signature=hashlib.sha256(json.dumps([item,prompt,checksum,budget,cap],sort_keys=True).encode()).hexdigest()
                if key in old:
                    assert old[key]['hash']==signature
                    continue
                r=stream(req,prompt,cap,.6,budget,thinking_on=budget>0)
                assert (r['prompt'] or 0)+cap<=4096
                ok=r['stop']=='stop' and r['answer'].casefold().rstrip('.')==item['expected'].casefold()
                row=dict(id=key[0],arm=arm,model=name,kind=item['kind'],hash=signature,low=low[0],correct=ok,**r)
                with out.open('a',encoding='ascii') as f:f.write(json.dumps(row)+'\n')
                print(key[0],name,arm,int(ok),r['stop'],r['tokens'],r['ms'],low[0],flush=True)
                if r['stop']=='time':raise RuntimeError('timeout')
if __name__=='__main__':bench(sys.argv[1],sys.argv[2],sys.argv[3:])
