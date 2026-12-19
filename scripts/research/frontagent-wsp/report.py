"""Pair test results only after the qualifying predictions are sealed."""
from check import *
from routing2 import routed
import csv
def collect():
    plan=load('lock.json','c4351c22e19fe1d0c891e216be80adb45275e752eac298c2412e12c22d5aa1ba')
    assert digest('directions.npy')==plan['directions']
    assert all(digest(f)==d for f,d in plan['workflow'].items())
    bank=labeled();notes=load('blind-ranks.json')
    assert notes['low']>=2304 and plan['holdout']==digest('blind.json')
    methods={};timing={};details={};routes={}
    for tag in ['stock','balance']:
        picks,timing[tag]=measurements(tag+'-hold-matched.log',bank)
        methods[tag]=picks
    for key in ['stock','center',plan['primary'][0],plan['secondary'][0]]:
        rows=notes['tables'][key]
        assert len(rows)==400 and all(set(x['labels'])=={p[0] for p in row} and len(x['labels'])==len(row) and all(math.isfinite(v) for k,v in row) for x,row in zip(bank,rows))
        methods['router/'+key]=[r[0][0] for r in rows]
    for variant in ('primary','secondary'):
        key,gap,policy=plan[variant]
        rows=notes['tables'][key]
        for tag in ('stock','balance'):
            labels=methods[tag]
            out=[routed(o,k,gap,policy) for o,k in zip(rows,labels,strict=True)]
            methods[variant+'/'+tag]=out
            routes[variant+'/'+tag]=sum(x!=y for x,y in zip(labels,out))
    for name,p in methods.items():
        labels=scores(bank,p)
        assert all(pick in row['labels'] for pick,row in zip(p,bank))
        details[name]=dict(scores=labels,passed=min(labels[:4])>=95,unnecessary_abstentions=p[:300].count('unknown'),guesses=100-labels[3],versus_stock=characterize(bank,methods['stock'],p))
        print(name,labels,'false abstentions',details[name]['unnecessary_abstentions'],'guesses',details[name]['guesses'])
    diffs={key:characterize(bank,methods[key+'/stock'],methods[key+'/balance']) for key in ['primary','secondary']}
    def cost(tag):
        trials=[json.loads(l[6:]) for l in Path(tag+'-hold-matched.log').read_text(encoding='utf-8-sig').splitlines() if l.startswith('Trial ')]
        ratio=lambda k,n:round(1000*sum(r[n] for r in trials)/sum(r[k] for r in trials),3)
        return dict(prefill_tps=ratio('prefill','prompt'),decode_tps=ratio('decode','tokens'),seconds_per_correct=round(sum(r['elapsed'] for r in trials)/1000/details[tag]['scores'][-1],3))
    for name,t in timing.items():
        t.update(cost(name))
    print('timing',timing)
    summary=dict(matched=details,conditional=diffs,changed=routes,wrong_source=0,timing=timing,rank_min_free=notes['low'])
    Path('summary.json').write_text(json.dumps(summary,indent=2))
    with open('paired.csv','w',encoding='utf8',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['case','type','question','scoped_row','expected','expected_value',*methods])
        for i,row in enumerate(bank):
            writer.writerow([row['id'],['single','compound','record','missing'][row['group']],row['text'],row['source'],row['key'],row['value'],*[p[i] for p in methods.values()]])
if __name__=='__main__':collect()
