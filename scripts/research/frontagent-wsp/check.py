"""Fail-closed paired checks. Use benchmark labels only in the scorer."""
import json,hashlib,math,statistics as st,sys
from pathlib import Path
from score import scores
import numpy as np
def load(path,digest=None):
    raw=Path(path).read_bytes()
    if digest:assert hashlib.sha256(raw).hexdigest()==digest
    return json.loads(raw)
def blind():
    return load('blind.json','a6ce739e6250d6f90d8a37551e85be625bc81835228a94a9adae2071ce2b2530')
def labeled():
    qs=blind()
    keys=load('hold.json','bf3fdc0d22db8556a724193d80465933e42e7bd7ca11a9fce036687572660d59')
    assert len(qs)==len(keys)==400
    for q,k in zip(qs,keys):
        assert not set(q)&{'source','value','key','group','id'}
        assert all(v==k[a] for a,v in q.items())
        assert k['key'] in q['labels']
    return keys
def digest(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def measurements(path,bank):
    logs=Path(path).read_text(encoding='utf-8-sig').splitlines()
    assert sum(l.startswith('Protocol ') for l in logs)==sum(l.startswith('Done ') for l in logs)==1
    end=json.loads(next(l[5:] for l in logs if l.startswith('Done ')))
    finish=[int(l.split()[-1]) for l in logs if l.startswith('Minimum observed free MiB')]
    assert len(finish)==1 and min(end['low'],finish[0])>=2304
    rows=[json.loads(l[6:]) for l in logs if l.startswith('Trial ')]
    if len(bank)==400:assert logs[0].split()[3]==digest('blind.json')
    assert len(rows)==len(bank) and all(i==row['i'] for i,row in enumerate(rows))
    wrong=sum(r['source']!=t['source'] for r,t in zip(rows,bank))
    assert not wrong,'wrong source'
    assert all(r['cache']==0 and r['tokens']>0 and r['prompt']<=3072 and not r['cap'] and r['pick'] in t['labels'] for r,t in zip(rows,bank))
    med={k:round(st.median(r[k] for r in rows),2) for k in ['prompt','tokens','first','elapsed','prefill','decode']}
    med.update(p95=sorted(r['elapsed'] for r in rows)[math.ceil(.95*len(rows))-1],free=min(end['low'],finish[0]),privateMiB=end['privateMiB'])
    picks=[r['pick'] for r in rows]
    return picks,med
def characterize(bank,base,other):
    report={}
    for g in range(5):
        idx=[i for i,v in enumerate(bank) if v['group']==g or g==4]
        x=np.array([base[i]==bank[i]['key'] for i in idx],int)
        y=np.array([other[i]==bank[i]['key'] for i in idx],int)
        n=len(idx);fixed=int(sum(y>x));lost=int(sum(x>y));m=fixed+lost
        p=min(1,2*sum(math.comb(m,i) for i in range(min(fixed,lost)+1))/(2**m))
        diff=(y-x).reshape(-1,4).mean(1)
        rng=np.random.default_rng(33278)
        d=rng.choice(diff,(5000,len(diff))).mean(1)
        rate=float(y.mean())
        z=1.96
        center=(rate+z*z/(2*n))/(1+z*z/n)
        width=z*math.sqrt(rate*(1-rate)/n+z*z/(4*n*n))/(1+z*z/n)
        report[['single','compound','records','missing','overall'][g]]=dict(n=n,base=int(x.sum()),correct=int(y.sum()),fixed=fixed,lost=lost,nominal_mcnemar=round(p,6),wilson_nominal=[round(center-width,4),round(center+width,4)],cluster_delta95=np.quantile(d,[.025,.975]).round(4).tolist())
    return report
if __name__=='__main__':
    b=labeled()
    assert len(set(r['q'] for r in b))==400
    print('synthetic blind set',len(b),'named records',sum(bool(r['source']) for r in b))
    for a in sys.argv[1:]:
        x,t=measurements(a,b)
        print(scores(b,x),t)
