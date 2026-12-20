"""Stock-only edits. Use prompt-end residuals to avoid a global gain for UNKNOWN.
No donor, parameter fitting or gradient updates. Equal and opposite label shifts.
"""
from edits import *
import export
def calibrate():
    # Geometry from unlabelled T examples. Select tokens by candidate set only.
    bank=[r for r in json.load(open('data.json'))['tune'] if len(r['labels'])==5]
    a,z,_=run(bank,'stock-geometry',None,0,cache=True)
    ids,L,_=prepare(bank)
    states=a[16][np.arange(len(bank)),L-1]
    sym=a[16][np.arange(len(bank)),L]
    ln=s.get('model.embedding_norm.weight')
    x=rms(states,ln); y=rms(sym,ln)
    del a
    print('UNK differential',z[-1,:,0].round(2))
    # Separate generic answer prefix versus the operator position.
    dual=np.linalg.pinv(np.stack([x.mean(0),y.mean(0)])).T
    v,u=dual
    # Compare natural operator odds after the forced number.
    logits=z[-1,:,1:];bias=logits.mean(0);bias-=bias.mean()
    print('logit offsets',bias)
    # Observe if label-free centering improves decisions with identical operand.
    def accuracy(log):
        return sum(ops[p]==r['key'] for p,r in zip(log.argmax(1),bank) if r['key']!='unknown')
    print('conditional operators',[(b,accuracy(logits-b*bias)) for b in (0,.25,.5,.75,1)])
    g,tensors=read(stock);cell=tensors['token_embd.weight']
    for tag,shift,mult in [('balance',-2,.75),('un15',-1.5,0),('operator',0,.75)]:
        with copy(tag) as f:
            if shift:qchange(f,cell,one('UNKNOWN'),(v*shift)[None,:])
            if mult:
                for token,db in zip(OP,bias):
                    qchange(f,cell,token,(-mult*db*u)[None,:])
    print('free lower sample',weights.low)
if __name__=='__main__':calibrate()
