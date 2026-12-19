"""Paired comparisons with fixed prompts, seeds and per-turn caps."""
from bench import *
from engine import available
import re,statistics
def tasks(bank):
    if bank=='public':
        rows=[]
        for name,digest in [('math500','35dc41080a3680858b27fa7e0533d2d547825316fc5dafe5d316f4ccc5a06132'),('gsm8k','3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14')]:
            assert sha(name+'.raw')==digest
            n=0
            for i,r in enumerate(map(json.loads,Path(name+'.raw').read_text(encoding='utf8').splitlines())):
                question=r.get('problem') or r['question']
                value=r['answer'].split('#### ')[-1]
                if re.fullmatch(r'\d{1,4}',value) and len(question)<220 and (name=='gsm8k' or r['level']<=3):
                    rows.append(dict(id=name+str(i),source='',group=name,expected=value,
                        prompt=question+r' Please reason step by step, and put your final answer within \boxed{}.'))
                    n+=1
                if n==2:break
        return rows
    if bank in ('check','screen','freshD'):
        data=json.loads(Path(('screen' if bank=='check' else bank)+'.tasks').read_text(encoding='utf8'))
        if bank=='check':
            for r in data:
                if r['group']!='record':
                    r['prompt']=r['prompt'].split('\n')[0]+'\nIf a required fact is absent, say UNKNOWN. Otherwise calculate the answer. End with the result on its own line.'
        return data
    raise ValueError(bank)
def grade(q,r):
    if r['stop']!='stop':return False,False
    answer=r['answer'].strip()
    if q.get('id','').startswith(('math500','gsm8k')):
        boxes=re.findall(r'\\boxed\{\s*([0-9]+)\s*\}',answer)
        passed=bool(boxes and boxes[-1]==q['expected'])
        return passed,passed
    strict=score(r,q)
    if q.get('group') not in ('one','two'):return strict,strict
    # Secondary criterion, only terminal numeric lines or explicit equalities.
    m=re.search(r'(?:^|\n|=)\s*(-?\d+)\s*\.?\s*$',answer)
    return strict,strict or bool(m and m[1]==q['expected'])
def config(arm):
    if arm=='p50':return True,-1,160,.6
    if arm=='stockmath':return False,-1,160,.6
    if arm=='force':return True,32,96,0
    if arm=='short':return True,-1,96,0
    if arm=='brief':return False,-1,64,0
    raise ValueError(arm)
def schedule(kind):
    phases={'paired':[('screen',['brief','force'])],
       'paper':[('public',['p50'])],
       'tweak':[('check',['brief'])],
       'strategy':[('freshD',['brief'])],
       'mathoff':[('public',['stockmath'])],
       'repeat':[('screen',['short'])]}
    return [pair for key in kind.split('+') for pair in phases[key]]
def jobs(run):
    model,ctx,kind=run.split(':')
    path=stock if model=='stock' else Path(model+'.gguf')
    manifest=json.loads(Path('edits.json').read_text()) if model!='stock' else {}
    checksum=pin if model=='stock' else manifest['hash'][model]
    for bank,arms in schedule(kind):
        for i,q in enumerate(tasks(bank)):
            for arm in (arms if i%2==0 else arms[::-1]):
                cfg=config(arm)
                job=dict(bank=bank,model=model,ctx=int(ctx),arm=arm,id=q['id'],source=q['source'],group=q['group'])
                sig=hashlib.sha256(json.dumps([q,checksum,job,cfg],sort_keys=True).encode()).hexdigest()
                yield path,checksum,q,cfg,dict(**job,sig=sig)
def run_job(spec):
    out=Path('results.jsonl')
    logs={r['sig']:r for r in map(json.loads,out.read_text(encoding='utf8').splitlines())} if out.exists() else {}
    pending=[x for x in jobs(spec) if x[-1]['sig'] not in logs]
    if not pending:return
    path,checksum,_,_,job=pending[0]
    assert sha(path)==checksum
    with serve(path,job['ctx']) as (ask,minimum):
        chat(ask,'Reply with the single word ready.',False,-1,10)
        for i,(_,_,q,(think,budget,cap,temp),job) in enumerate(pending):
            r=chat(ask,q['prompt'],think,budget,cap,temp=temp)
            assert r['prompt']+r['tokens']<=job['ctx'] and r['thought']==think
            strict,passed=grade(q,r)
            r.update(job,ok=strict,terminal=passed,free=minimum[0])
            if r['stop']!='stop':r['answer']=''
            with out.open('a',encoding='utf8') as f:f.write(json.dumps(r)+'\n')
            if (i+1)%8==0 or i+1==len(pending):print(spec,i+1,len(pending),minimum[0],flush=True)
if __name__=='__main__':
    for s in sys.argv[1:]:run_job(s)
