"""Freeze the two decoders and one primary router on development results.
Build test rankings in an encoder-only process. The test key is read by the scorer later."""
from route3 import *
from check import load
from selection import decoder
def lock():
    dev=data['tune']
    dec=decoder()
    assert dec=='balance'
    table={**load('routing2-tune.json'),**load('routing3-tune.json')}
    top=assess(dev,table,trial(dec,'tune','matched'))[0]
    compare=assess(dev,load('routing3-tune.json'),trial(dec,'tune','matched'))[0]
    assert not Path('lock.json').exists()
    rules=dict(primary=top[0],secondary=compare[0],reference=['stock-0.6-5',.06,'agree'],
               holdout=digest('blind.json'),decoders=[digest(root/'lfm350.gguf'),digest('balance.gguf')],
               directions=digest('directions.npy'),workflow={p.name:digest(p) for p in sorted(Path('.').glob('*.py')) if p.name in ['selection.py','check.py','router.py','routing2.py','route3.py','lock.py']},
               controls=['raw Mini','MiniLM max over descriptions','MiniLM with centered final LayerNorm bias','hybrid','rank12 hybrid'],
               qualification='95 per 100 in every category and no source errors. Paired comparisons by 25 wording families per category.')
    Path('lock.json').write_text(json.dumps(rules,indent=2));print('lock',top,compare,digest('lock.json'),flush=True)
def runblind():
    rules=load('lock.json')
    bank=blind()
    assert len(bank)==400 and all(not set(row)&{'key','source','group','id','value'} for row in bank)
    names,refs=corpus(); assert not set(refs)&{r['norm'] for r in bank}
    z={};costs={}
    for tag in ('stock','center'):
        blob=model_variant(tag) or model
        n=len(desc)
        texts=[v for k,v in desc]+[r['norm'] for r in bank]
        vec,ms=run(blob,texts)
        z[tag]=preds(vec[:,0],bank,names[:n]);costs[tag]=ms[n:]
    for label in ('primary','secondary','reference'):
        tag,alpha,k=rules[label][0].split('-')
        if rules[label][0] in z:continue
        if tag=='proj':
            rows,ms=rank_projection(bank,float(alpha),int(k))
            costs[rules[label][0]]=ms
        else:
            nm,full,last=encode(bank,tag,model_variant(tag))
            rows=neighbors((1-float(alpha))*full+float(alpha)*last,nm,bank,int(k))
        z[rules[label][0]]=rows
    Path('blind-ranks.json').write_text(json.dumps(dict(low=weights.low,tables=z,timings=costs)))
    print('encoder pass done',weights.low,flush=True)
if __name__=='__main__':
    if sys.argv[1]=='freeze':lock()
    elif sys.argv[1]=='predict':runblind()
