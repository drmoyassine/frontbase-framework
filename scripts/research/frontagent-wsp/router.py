"""Isolated WSP exploration on pinned all-MiniLM-L6-v2 INT8. Never mutates
application files. All retrieval indexes are experiment-local, per variant."""
from weights import guard,free
import weights,sys,json,os,hashlib,time
sys.path.insert(0,'.deps')
import onnxruntime as ort,tokenizers,onnx,numpy as np
from onnx import numpy_helper as nh
from score import scores
from pathlib import Path
root=Path('../frontagent-suite/models')
model=(root/'mini.onnx').read_bytes()
assert hashlib.sha256(model).hexdigest()=='afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'
tok=tokenizers.Tokenizer.from_file(str(root/'mini.tokenizer.json'));tok.no_padding();tok.no_truncation()
data=json.load(open('valid.json'))
cat=data['catalog']
NAMES=['add','subtract','multiply','divide','multiply then add','multiply then subtract','add then multiply','subtract then divide','add twice','multiply twice','subtract twice','add then divide','unknown']
assert list(cat)==['n+n','n-n','n*n','n/n','n*n+n','n*n-n','(n+n)*n','(n-n)/n','n+n+n','n*n*n','n-n-n','(n+n)/n','UNKNOWN']
desc=[(k,y) for k,group in zip(NAMES,cat.values()) for y in group]
def unit(x):
    return x/np.maximum(np.linalg.norm(x,axis=-1,keepdims=True),1e-10)
def edit(shift=None,gain=None,layer=5):
    g=onnx.load_from_string(model)
    name='encoder.layer.%d.output.LayerNorm.'%layer
    n=0
    for w in g.graph.initializer:
        if w.name not in (name+'weight',name+'bias'):continue
        arr=nh.to_array(w).copy()
        if gain is not None:arr*=gain
        if w.name.endswith('bias') and shift is not None:arr-=shift
        w.CopyFrom(nh.from_array(arr,w.name));n+=1
    assert n==2;onnx.checker.check_model(g)
    return g.SerializeToString()
def run(blob,texts,trace=False):
    guard();options=ort.SessionOptions();options.intra_op_num_threads=options.inter_op_num_threads=1
    if trace:
        g=onnx.load_from_string(blob)
        for i in range(5):
            name=f'/encoder/layer.{i}/output/LayerNorm/Add_1_output_0'
            g.graph.output.append(onnx.helper.make_tensor_value_info(name,onnx.TensorProto.FLOAT,[1,'seq',384]))
        blob=g.SerializeToString()
    rt=ort.InferenceSession(blob,options,providers=['CPUExecutionProvider'])
    out=[];cost=[]
    for text in texts:
        guard();before=time.perf_counter()
        x=np.array([tok.encode(text).ids],np.int64)
        assert x.shape[1]<=128
        h=rt.run(None,{'input_ids':x,'attention_mask':np.ones_like(x),'token_type_ids':np.zeros_like(x)})
        out.append([z[0].mean(0) for z in h]);cost.append((time.perf_counter()-before)*1000)
    del rt
    return np.array(out),cost
def geometry(d):
    # Desc only, no benchmark questions. Lower the common component and
    # prioritize channels separating operation prototypes vs paraphrase noise.
    centers=np.array([d[[k==label for k,_ in desc]].mean(0) for label in NAMES])
    within=(d-np.array([centers[NAMES.index(k)] for k,_ in desc])).var(0)
    ratio=np.sqrt((centers.var(0)+.0001)/(within+.0001))
    return d.mean(0),np.clip(ratio/np.median(ratio),.5,2)
def preds(z,records,names,strategy='max'):
    v=unit(z);ref=v[:len(names)];q=v[len(names):];mat=q@ref.T
    votes=np.stack([(mat[:,np.equal(names,k)].max(1) if strategy=='max' else mat[:,np.equal(names,k)].mean(1)) for k in NAMES],axis=1)
    rows=[]
    for x,rec in zip(votes,records):
        o=sorted(rec['labels'],key=lambda k:-x[NAMES.index(k)])
        rows.append([[k,round(float(x[NAMES.index(k)]),6)] for k in o])
    return rows
def report(name,rows,bank):
    pred=[o[0][0] for o in rows]
    hit2=sum(r['key'] in [k for k,v in o[:2]] for o,r in zip(rows,bank))
    hit3=sum(r['key'] in [k for k,v in o[:3]] for o,r in zip(rows,bank))
    print(name,scores(bank,pred),'top2/3',hit2,hit3,flush=True)
def trial():
    bank=data['tune'];n=len(desc);names=[k for k,v in desc];texts=[x for k,x in desc]+[r['norm'] for r in bank]
    z,ms=run(model,texts,True);results={}
    def test(name,x,method='max'):
        rows=preds(x,bank,names,method); report(name,rows,bank);results[name]=rows
    for i in range(6):
        test('L'+str(i),z[:,i+1 if i<5 else 0])
    x=z[:,0];mu,g=geometry(x[:n])
    rng=np.random.default_rng(903)
    for tag,gain,shift in [('center',None,mu),('half',None,.5*mu),('diagonal',g,None),('shuffled',rng.permutation(g),None),('both',g,mu*g),('attenuate',1/g,None)]:
        blob=edit(shift,gain)
        xx,cost=run(blob,texts)
        target=x*(gain if gain is not None else 1)-(shift if shift is not None else 0)
        print('max pool delta',float(abs(xx[:,0]-target).max()))
        assert np.allclose(xx[:,0],target,atol=.00005)
        test(tag,xx[:,0]);test(tag+'_avg',xx[:,0],'mean')
    test('mean',x,'mean')
    Path('router-tune.json').write_text(json.dumps(results))
    print('free sampled',weights.low)
if __name__=='__main__':trial()
