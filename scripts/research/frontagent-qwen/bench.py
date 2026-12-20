"""Paired Qwen screen. Only final responses and counters survive a call."""
import hashlib,sys,json,os,subprocess as sp
from pathlib import Path
from engine import serve,chat,stock,pin,sha
def prepare():
    root=Path(os.environ.get('SOURCE_ROOT','.')).resolve()/'scripts/research/frontagent-strategies'
    import shutil
    for script in ('screen.py','d-screen.py','d-fresh.py'):
        shutil.copyfile(root/script,Path(script))
        sp.run([sys.executable,'-B',script],check=True)
    sp.run(['node','fixtures.mjs'],check=True)
def score(r,q):
    out=r['answer'].strip().strip(chr(96)).rstrip('.').strip()
    return bool(r['stop']=='stop' and out.casefold()==q['expected'].casefold())
def settings(arm):
    return (arm!='off',-1 if arm in ('off','on') else int(arm),256)
def run(model,bank,ctx,arms):
    tasks=json.loads(Path(bank+'.tasks').read_text(encoding='utf8'))
    path=stock if model=='stock' else Path(model+'.gguf')
    checksum=sha(path)
    assert checksum==(pin if model=='stock' else json.loads(Path('edits.json').read_text())['hash'][model])
    out=Path(f'{bank}-{ctx}-{model}.jsonl')
    existing=[json.loads(l) for l in out.read_text().splitlines()] if out.exists() else []
    pending=[]
    for i,q in enumerate(tasks):
        j=i%len(arms)
        for arm in arms[j:]+arms[:j]:
            sig=hashlib.sha256(json.dumps([q,checksum,ctx,arm,settings(arm)],sort_keys=True).encode()).hexdigest()
            match=[x for x in existing if (x['id'],x['arm'])==(q['id'],arm)]
            if match:
                assert len(match)==1 and match[0]['sig']==sig
            else:pending.append((q,arm,sig))
    if not pending:return
    with serve(path,ctx) as (ask,minimum):
        chat(ask,'Reply with the single word ready.',False,-1,10)
        for i,(q,arm,sig) in enumerate(pending):
            r=chat(ask,q['prompt'],*settings(arm))
            assert r['prompt']+r['tokens']<=ctx
            assert r['thought']==(arm!='off'),(arm,q['id'],r['tokens'])
            r.update(id=q['id'],arm=arm,group=q['group'],ok=score(r,q),source=q['source'],sig=sig,free=minimum[0])
            if r['stop']!='stop':r['answer']=''
            with out.open('a',encoding='utf8') as f:f.write(json.dumps(r)+'\n')
            if (i+1)%8==0:print(model,bank,ctx,i+1,len(pending),minimum[0],flush=True)
if __name__=='__main__':
    if sys.argv[1]=='prepare':prepare()
    else:
        for job in sys.argv[1:]:
            model,bank,ctx,*arms=job.split(':')
            run(model,bank,int(ctx),arms)
