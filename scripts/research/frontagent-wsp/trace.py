"""Transient FP32 diagnostic on the small development bank. The operator probe
is conditioned on emitting the first operand. All choices use the same prefix.
No chain of thought, keys or previous answers are supplied to the forward pass.
"""
from weights import *
import tokenizers,time,re,weights
from score import scores
np.seterr(over='ignore')
tok=tokenizers.Tokenizer.from_file('stock.tokenizer.json')
tok.no_truncation();tok.no_padding()
encode=lambda text:tok.encode(text,add_special_tokens=False).ids
one=lambda text:encode(text)[0]
ops=['add','subtract','multiply','divide']
OP=[one(c) for c in '+-*/']
def prepare(bank):
    qs=[];nums=[]
    for r in bank:
        text='<|startoftext|>'+''.join('<|im_start|>'+v['role']+'\n'+v['content']+'<|im_end|>\n' for v in r['messages'])+'<|im_start|>assistant\n'
        num=re.search(r'\d+',r['q']).group()
        assert len(encode(num))==1
        qs.append(encode(text)+[one(num)]);nums.append(one(num))
    ids=np.zeros((len(qs),max(map(len,qs))),np.int32)
    for i,q in enumerate(qs):ids[i,:len(q)]=q
    return ids,np.array([len(q)-1 for q in qs]),nums
def rms(x,w):
    return x*(1/np.sqrt((x*x).mean(axis=-1,keepdims=True)+1e-5))*w
def fwd(x,i,w):
    b,n,h=x.shape
    def linear(x,k):
        return (x.reshape(-1,h if x.shape[-1]==h else x.shape[-1])@w(k).T).reshape(b,n,-1)
    a=rms(x,w('operator_norm'))
    if i in (2,5,8,10,12,14):
        angle=np.outer(np.arange(n),1e6**(-np.arange(32)/32)).astype('f')
        c=np.cos(angle);s=np.sin(angle)
        def heads(m):
            return linear(a,'self_attn.'+m+'_proj').reshape(b,n,-1,64).transpose(0,2,1,3)
        def rot(m):
            p=rms(heads(m),w('self_attn.'+m+'_layernorm'))
            l,r=np.split(p,2,-1)
            return np.concatenate([l*c-r*s,r*c+l*s],axis=3)
        q=rot('q');k=rot('k').repeat(2,1);v=heads('v').repeat(2,1)
        logits=q@k.transpose(0,1,3,2)*.125+np.triu(np.full((n,n),-1e9,dtype='f'),1)
        probs=np.exp(logits-logits.max(axis=-1,keepdims=True))
        y=((probs/probs.sum(axis=-1,keepdims=True))@v).transpose(0,2,1,3).reshape(b,n,h)
        x=x+linear(y,'self_attn.out_proj')
    else:
        u,c,v=np.split(linear(a,'conv.in_proj'),3,-1)
        taps=w('conv.conv')[:,0,:].T
        z=u*v
        out=z*taps[2];out[:,1:]+=z[:,:-1]*taps[1];out[:,2:]+=z[:,:-2]*taps[0]
        x=x+linear(c*out,'conv.out_proj')
    a=rms(x,w('ffn_norm'))
    p=linear(a,'feed_forward.w1');p/=1+np.exp(-p)
    p*=linear(a,'feed_forward.w3')
    return x+linear(p,'feed_forward.w2')
def run(bank,tag,donor,alpha,which=lambda k:True,source=None,patch=None,from_i=0,cache=False):
    start=time.time()
    ids,L,nums=prepare(bank)
    ix=np.arange(len(bank))
    index=(ix[:,None],np.stack([L-1,L],1))
    def get(k,sl=slice(None)):
        x=s.get(k,sl)
        if not alpha or not which(k):return x
        y=donor.get(k,sl)
        return y if alpha==1 else x+(y-x)*alpha
    prefix='model.embed_tokens.weight'
    x=get(prefix,ids) if from_i==0 else source[from_i].copy()
    head=get(prefix,np.array([*OP,one('UNKNOWN'),*nums]))
    v=get('model.embedding_norm.weight')
    states={};probes=[]
    def snapshot(i):
        if cache:states[i]=x.copy()
        z=rms(x[index],v)@head.T
        probes.append(np.concatenate([(z[ix,0,5+ix]-z[ix,0,4])[:,None],z[:,1,:4]],1))
    snapshot(from_i)
    for i in range(from_i,16):
        guard()
        if patch is not None and i==from_i:x[index]=patch[i][index]
        x=fwd(x,i,lambda k:get('model.layers.'+str(i)+'.'+k+'.weight'))
        snapshot(i+1)
    z=probes[-1]
    assert np.isfinite(z).all()
    pred=[ops[np.argmax(o)] if p>0 else 'unknown' for p,*o in z]
    print(tag,scores(bank,pred),'seconds',round(time.time()-start,2),'low',weights.low,flush=True)
    return states,np.array(probes),dict(name=tag,pred=pred,proxy=scores(bank,pred),logits=np.round(probes,4).tolist())
if __name__=='__main__':
    bank=[r for r in json.load(open('data.json'))['probe'] if len(r['labels'])==5]
    donor=File('original')
    print('prefix',prepare(bank)[1], 'ops',OP,flush=True)
    start=time.time()
    result=[]
    def log(*args,**kwargs):
        states,z,row=run(bank,*args,**kwargs)
        result.append(row);Path('probe-stats.json').write_text(json.dumps(result));return states
    base=log('stock',donor,0,cache=True)
    alt=log('koar',donor,1,cache=True)
    for point in [8,12,15]:
        for label,patch in [('self',base),('transfer',alt)]:
            log(label+str(point),donor,0,source=base,patch=patch,from_i=point)
    del alt
    for a in [-.5,.25,.5]:log('interpolation'+str(a),donor,a)
    for part in ['self_attn','conv.','feed_forward','norm']:
        log(part,donor,1,lambda k:part in k)
    print('total',time.time()-start)
