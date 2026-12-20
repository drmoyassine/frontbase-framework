"""Diagnostic only. Score actual Horizon outputs and matched counterfactuals, using stock MiniLM."""
from pathlib import Path
from hashlib import sha256
import os, time, json, re, subprocess, ctypes
here = Path(__file__).resolve().parent
model = Path(os.environ['B_MODELS'])
minimum = 10**6
def free():
    global minimum
    b = (ctypes.c_uint64 * 8)()
    b[0] = 64
    assert ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(b))
    free_mb = b[2] // 1048576
    minimum = min(minimum, free_mb)
    if free_mb < 2600:
        raise RuntimeError('RAM guard')
    return free_mb

data = json.loads(subprocess.check_output(['node', str(here/'signals.mjs'), '--json']))
assert len(data)==100
assert free()>=2900
import numpy as np, tokenizers, onnxruntime as ort
opt = ort.SessionOptions()
opt.intra_op_num_threads = 6
opt.inter_op_num_threads = 1
opt.add_session_config_entry("session.intra_op.allow_spinning","0")
p = model/'mini.onnx'
tok = model/'mini.tokenizer.json'
assert sha256(p.read_bytes()).hexdigest()=='afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'
assert sha256(tok.read_bytes()).hexdigest()=='da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0'
tokenizer = tokenizers.Tokenizer.from_file(str(tok))
tokenizer.no_padding()
tokenizer.no_truncation()
rt = ort.InferenceSession(str(p), opt, providers=['CPUExecutionProvider'])
def encode(text):
    free()
    ids = np.array([tokenizer.encode(text).ids], np.int64)
    assert ids.shape[1] <= 128
    value = rt.run(None,{'input_ids':ids,'attention_mask':np.ones_like(ids),'token_type_ids':np.zeros_like(ids)})[0][0].mean(axis=0)
    return value / np.linalg.norm(value)

# A fixed contrast, no fit and no answer-dependent threshold.
axis = encode('True. The proposed arithmetic answer is correct.') - encode('False. The proposed arithmetic answer is incorrect.')
def verdict(q, answer):
    return float(encode(q+' Proposed answer: '+answer+'. Is this true or false?') @ axis)

# Distinguish *goal* from exact number. Probe two alternatives with no numeric answer.
shared = encode('Find each equal share of the remaining or combined total per group.')
total = encode('Find the total quantity for all of the items, without dividing.')
results=[]
for i,x in enumerate(data):
    q=x['q']
    gold=x['expected']
    foil=str(int(gold)+(-1 if i%2 else 1))
    raw=x['answer']
    item=dict(id=x['id'],true=verdict(q,gold),false=verdict(q,foil),
              actual=verdict(q,raw) if re.fullmatch('[0-9]+',raw) else None,correct=raw==gold)
    # Fixed comparison restricted to total and equal-share task families.
    if i%10 in [0,1,2,4,5,7,9]:
        item.update(target_share=i%10 in [1,5,9],pred_share=bool(encode(q) @ (shared-total)>0))
    results.append(item)
real=[x for x in results if x['actual'] is not None]
goals=[x for x in results if 'pred_share' in x]
report=dict(n=len(results),wins=sum(x['true']>x['false'] for x in results),ties=sum(x['true']==x['false'] for x in results),
    true_accepted=sum(x['true']>0 for x in results),false_rejected=sum(x['false']<=0 for x in results),
    scalar=len(real),right=sum(x['correct'] for x in real),
    right_rejected=sum(x['actual']<=0 and x['correct'] for x in real),
    wrong_rejected=sum(x['actual']<=0 and not x['correct'] for x in real),
    total_vs_share=len(goals),goal_matches=sum(x['target_share']==x['pred_share'] for x in goals),
    true_share=sum(x['target_share'] and x['pred_share'] for x in goals),
    minimumMiB=minimum,engine=ort.__version__)
print(json.dumps(report))
if '--save' in os.sys.argv:
    (here/'verdict.json').write_text(json.dumps({'report':report,'scores':results},indent=1)+'\n')
