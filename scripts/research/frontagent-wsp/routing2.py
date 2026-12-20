"""Follow-up with retrieval references limited to disjoint development examples.
MiniLM has no access to correct answers at decision time. The operation menu is
generated from the question using the existing arithmetic executor."""
from router import *
import re
from trial import trial
def question(s):
    p=[t for t in re.split(r'(?<=[.!?])\s+',s) if t]
    return p[-1] if p else s
def neighbors(mat,names,records,top):
    rows=[]
    for i,r in enumerate(records):
        scores={}
        for k in r['labels']:
            v=mat[i,np.equal(names,k)]
            scores[k]=float(np.sort(v)[-top:].mean())
        rows.append(sorted(scores.items(),key=lambda x:-x[1]))
    return rows
def encode(recs,stem='stock',use=None):
    support=sum((data[k] for k in ['probe','exam','confirm','contrasts']),[])
    names=[k for k,_ in desc]+[r['key'] for r in support]
    strings=[v for _,v in desc]+[r['norm'] for r in support]
    n=len(strings)
    strings+=[r['norm'] for r in recs]
    # Prototype frequency, vocabulary and all indexed data stay fixed.
    # Rebuild all references if a new checkpoint is applied.
    texts=strings+list(map(question,strings))
    blob=model if use is None else use
    vectors,ms=run(blob,texts)
    z=unit(vectors[:,0])
    a,b=np.split(z,2)
    print(stem,'corpus',n,'queries',len(recs),'median CPU ms per string',np.median(ms),'mem',weights.low,flush=True)
    return names,a[n:]@a[:n].T,b[n:]@b[:n].T
def grid(recs,mat,name):
    names,alltext,ask=mat
    methods={}
    for alpha in [0,.3,.6]:
        m=alltext*(1-alpha)+ask*alpha
        for t in [1,3,5]:
            label=f'{name}-{alpha:g}-{t}'
            rows=neighbors(m,names,recs,t)
            report(label,rows,recs)
            methods[label]=rows
    return methods
def routed(rank,modelpick,gap,policy):
    # Never drop the model action from the candidate grammar.
    top=rank[0][0]
    margin=rank[0][1]-rank[1][1] if len(rank)>1 else 1
    if margin<gap:return modelpick
    if policy=='protect' and modelpick=='unknown':return modelpick
    if policy=='agree' and modelpick in [p[0] for p in rank[:2]]:return modelpick
    return top
def assess(recs,rankings,decoder):
    scores_by={}
    for name,method in rankings.items():
        for gap in [0,.03,.06,.10,.15]:
            for mode in ('route','protect','agree'):
                pred=[routed(o,k,gap,mode) for o,k in zip(method,decoder,strict=True)]
                s=scores(recs,pred)
                scores_by[(name,gap,mode)]=s
    return sorted(scores_by.items(),key=lambda p:(min(p[1][:4]),p[1][4]),reverse=True)
def model_variant(tag):
    if tag=='stock':return None
    x,_=run(model,[text for _,text in desc])
    mu,gain=geometry(x[:,0])
    if tag=='center':return edit(mu)
    if tag=='half':return edit(.5*mu)
    if tag=='diagonal':return edit(None,gain)
    if tag=='both':return edit(mu*gain,gain)
    if tag=='attenuate':return edit(None,1/gain)
    raise ValueError(tag)
def evaluate(variant):
    recs=data['tune']+data['validation'];dev=data['tune']
    tables={}
    for name in ['stock',variant]:
        mat=encode(recs,name,model_variant(name))
        tables.update(grid(dev,[mat[0],mat[1][:len(dev)],mat[2][:len(dev)]],name))
        np.savez('retrieval-'+name+'.npz',names=mat[0],text=mat[1],ask=mat[2])
    Path('routing2-tune.json').write_text(json.dumps(tables))
    for decoder,mode in [('stock','matched'),('balance','matched'),('stock','brief'),('balance','brief')]:
        print(decoder,mode,assess(dev,tables,trial(decoder,'tune',mode))[:3])
if __name__=='__main__':evaluate(sys.argv[1])
