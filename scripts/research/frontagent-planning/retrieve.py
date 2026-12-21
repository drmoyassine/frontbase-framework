"""One CPU thread for MiniLM. Exit before opening the Mini session."""
import sys, os, time, json, hashlib
from pathlib import Path
if os.getenv('B_DEPS'): sys.path.insert(0,os.environ['B_DEPS'])
sys.path.insert(0,str(Path.cwd()/'scripts/research/frontagent-hybrid'))
from serial import free

work=Path(__file__).resolve().parent
root=Path(os.environ['B_MODELS'])
assert free()>=2650, 'RAM guard'
import numpy as np, onnxruntime as ort
from tokenizers import Tokenizer
for f,h in [('mini.onnx','afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'),('mini.tokenizer.json','da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0')]:
    assert hashlib.sha256((root/f).read_bytes()).hexdigest()==h
tok=Tokenizer.from_file(str(root/'mini.tokenizer.json'))
opts=ort.SessionOptions()
opts.intra_op_num_threads=1
opts.inter_op_num_threads=1
model=ort.InferenceSession(str(root/'mini.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
low=free()
def embed(item):
    global low
    low=min(low,free())
    assert low>=2240,'RAM guard'
    ids=np.array([tok.encode(item['query']).ids],dtype=np.int64)
    batch=dict(input_ids=ids,attention_mask=np.ones_like(ids),token_type_ids=np.zeros_like(ids))
    vec=model.run(None,{i.name:batch[i.name] for i in model.get_inputs()})[0][0].mean(0)
    return vec/np.linalg.norm(vec)
data=json.loads((work/'retrieval.json').read_text(encoding='utf8'))
refs=data['ref']
vectors=np.stack([embed(r) for r in refs])
matches={}
for r in data['data']:
    sims=vectors@embed(r)
    order=sorted((i for i,x in enumerate(refs) if x['n']==r['n']),key=lambda i:-sims[i])
    best=order[0]
    matches[r['id']]={**refs[best],'sim':round(float(sims[best]),6)}
print(len(refs),len(matches),'minimum free MiB',low)
(work/'matches.json').write_text(json.dumps(matches),encoding='utf8')
