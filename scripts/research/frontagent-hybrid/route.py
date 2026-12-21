"""MiniLM all-MiniLM-L6-v2 quantized CPU retrieval, no access to labels."""
import sys, os, time, json, re, hashlib
from pathlib import Path
if os.getenv('B_DEPS'):sys.path.insert(0,os.environ['B_DEPS'])
import numpy as np, onnxruntime as ort
from tokenizers import Tokenizer
args=sys.argv[1:];sys.argv=sys.argv[:1]
from serial import free
bank,mode=args
data=json.loads(Path(bank+'.json').read_text())
catalog=json.loads(Path("catalog.json" if mode=="initial" else "extended.json").read_text())
root=Path(os.environ['B_MODELS'])
before=free()
assert before>=2650, "RAM guard"
for f,h in [('mini.onnx','afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'),('mini.tokenizer.json','da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0')]:
    assert hashlib.sha256((root/f).read_bytes()).hexdigest()==h
tok=Tokenizer.from_file(str(root/'mini.tokenizer.json'))
tok.no_padding()
opt=ort.SessionOptions();opt.intra_op_num_threads=1;opt.inter_op_num_threads=1
net=ort.InferenceSession(str(root/'mini.onnx'),sess_options=opt,providers=['CPUExecutionProvider'])
def embed(s):
    ids=np.array([tok.encode(s).ids],dtype=np.int64)
    values=[ids,np.ones_like(ids),np.zeros_like(ids)]
    batch=dict(zip(['input_ids','attention_mask','token_type_ids'],values))
    v=net.run(None,{i.name:batch[i.name] for i in net.get_inputs()})[0][0].mean(0)
    return v/np.linalg.norm(v),ids.size
refs={op:np.stack([embed(s)[0] for s in arr]) for op,arr in catalog.items()}
out={};low=free()
for item in data:
    low=min(low,free())
    assert low>=2160,'RAM guard'
    t=time.perf_counter()
    s=re.sub(r'@\w+','page',re.sub('"[^"]*"','',item['text']))
    v,n=embed(s)
    def rank(op):
        sims=refs[op]@v
        return float(sims.max()) if mode=='initial' else float(.92*sims.max()+.08*sims.mean())
    scores={o:round(rank(o),5) for o in refs}
    order=sorted(scores,key=scores.get,reverse=True)
    out[item['id']]=dict(order=order[:3],scores=[scores[o] for o in order[:3]],tokens=n,ms=round(1000*(time.perf_counter()-t),2))
print(bank,mode,len(data),'minimum free',low,'median ms',np.median([x['ms'] for x in out.values()]))
Path(bank+'-'+mode+'-routes.json').write_text(json.dumps(out,indent=1)+'\n')
