import sys, json, hashlib, statistics, collections
from pathlib import Path
from trial import grade, jobs, tasks, settings, pin, score
def lines(name):
    return list(map(json.loads,Path(name).read_text(encoding='utf8').splitlines())) if Path(name).exists() else []
def screen():
    q={q['id']:q for q in tasks('screen')}
    for r in lines('screen-4096-stock.jsonl'):
        task=q[r['id']]
        assert r['source']==task['source'] and r['group']==task['group']
        assert r['sig']==hashlib.sha256(json.dumps([task,pin,4096,r['arm'],settings(r['arm'])],sort_keys=True).encode()).hexdigest()
        assert score(r,task)==r['ok']
        yield dict(r,model='stock',bank='initial',ctx=4096,terminal=grade(task,r)[1])
def trials():
    by={'brief':'paired','force':'paired','short':'repeat','p50':'paper','stockmath':'mathoff'}
    cache={}
    for r in lines('results.jsonl'):
        name={'check':'tweak','freshD':'strategy'}.get(r['bank'],by[r['arm']])
        key=f"{r['model']}:{r['ctx']}:{name}"
        if key not in cache and r['bank']=='public' and not Path('gsm8k.raw').is_file():
            index=json.loads(Path('sample.json').read_text())
            from trial import config as settings_for
            qmap={q['id']:q for q in index['questions']}
            cache[key]={sig:(qmap[item['id']],settings_for(item['arm']),item) for sig,item in index['jobs'].items()}
        if key not in cache:cache[key]={j['sig']:(q,config,j) for _,_,q,config,j in jobs(key)}
        q,config,j=cache[key][r['sig']]
        assert all(r[k]==j[k] for k in j)
        assert (r['ok'],r['terminal'])==grade(q,r)
        assert r['thought']==config[0] and r['tokens']<=config[2]
        yield r
def aggregate(data):
    groups=collections.defaultdict(list)
    sig=set()
    for r in data:
        assert r['sig'] not in sig
        sig.add(r['sig'])
        assert r['prompt']+r['tokens']<=r['ctx']
        groups[(r['bank'],r['ctx'],r['model'],r['arm'])].append(r)
    for k,g in groups.items():
        cats={}
        for a in g:
            row=cats.setdefault(a['group'],[0,0])
            row[0]+=int(a['terminal'])
            row[1]+=1
        print(*k,len(g),sum(r['ok'] for r in g),sum(r['terminal'] for r in g),sum(r['stop']=='length' for r in g),
              round(statistics.median(r['ms'] for r in g)),min(r['free'] for r in g),
              ' '.join('%s:%d/%d'%(key,*cats[key]) for key in sorted(cats)))
    print('decisions',len(sig))
if __name__=='__main__':aggregate([*screen(),*trials()])
