import json,math,statistics as st,sys,collections
from pathlib import Path
def scores(bank,pred):
    ok=[r['key']==p for r,p in zip(bank,pred,strict=True)]
    return [sum(x for x,r in zip(ok,bank) if r['group']==k) for k in range(4)]+[sum(ok)]
def read(name,bank):
    lines=Path(name+'.log').read_text(encoding='utf-8-sig').splitlines()
    rows=[json.loads(l[7:]) for l in lines if l.startswith('Result ')]
    assert len(rows)==len(bank) and any(l.startswith('Done ') for l in lines)
    assert all(r['source']==v['source'] for r,v in zip(rows,bank))
    base=[r['selections']['math'] for r in rows]
    picks=[r['pick'] for r in base]
    ranks=[r['revised']['order'] for r in rows]
    hybrid=[r['selections'].get('pair',r['selections']['math'])['pick'] if p[0][1]-p[1][1]<0.05 else p[0][0] for r,p in zip(rows,ranks)]
    print(name,'base',scores(bank,picks),'hybrid',scores(bank,hybrid),'retrieval',scores(bank,[p[0][0] for p in ranks]),'unknown',picks.count('unknown'))
    print({k:round(st.median(r[k] for r in base),2) for k in ['elapsed','first','prompt','tokens','prefill','decode']},'p95',sorted(r['elapsed'] for r in base)[math.ceil(.95*len(base))-1])
    print('tok/s',*[round(sum(r[n] for r in base)*1000/sum(r[k] for r in base),2) for n,k in [('prompt','prefill'),('tokens','decode')]])
    return picks
if __name__=='__main__':
    b=json.load(open('data.json'))['validation']
    pf=[read(m,b) for m in sys.argv[1:]]
    if len(pf)>1: print('discordance',collections.Counter((x==r['key'],y==r['key']) for x,y,r in zip(*pf[:2],b)))
