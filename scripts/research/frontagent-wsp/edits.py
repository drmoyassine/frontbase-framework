"""Quantized interventions in copies only. Preserve scales and tensor layouts."""
from trace import *
from export import stock,think,read,gguf,shutil
def recode(raw,target):
    r=raw.copy().reshape(-1,210)
    scales=r[:,192:208].copy().view(np.int8).astype('f')
    d=r[:,208:].copy().view(np.float16).astype('f')
    scale=(d*scales).reshape(-1,16,1)
    q=np.rint(target.reshape(-1,16,16)/np.where(scale==0,1,scale))
    q=(q.clip(-32,31)+32).astype('uint8')
    low=(q&15).reshape(-1,2,2,64)
    high=(q>>4).reshape(-1,2,4,32)
    r[:,:128]=(low[:,:,0]|(low[:,:,1]<<4)).reshape(-1,128)
    r[:,128:192]=(high[:,:,0]|(high[:,:,1]<<2)|(high[:,:,2]<<4)|(high[:,:,3]<<6)).reshape(-1,64)
    return r.reshape(raw.shape)
def unq(tens,sl):
    assert tens.tensor_type.name=='Q6_K'
    return gguf.dequantize(tens.data[sl],tens.tensor_type)
def qchange(f,tens,idx,delta):
    block=tens.data[idx:idx+len(delta)]
    x=unq(tens,slice(idx,idx+len(delta)))
    assert np.allclose(x,gguf.dequantize(recode(block,x),tens.tensor_type))
    out=recode(block,x+delta);dx=gguf.dequantize(out,tens.tensor_type)-x
    print('edit',tens.name,'coordinates',int((dx!=0).sum()),'relative',float(np.linalg.norm(dx)/np.linalg.norm(x)),flush=True)
    f.seek(tens.data_offset+idx*tens.data[0].nbytes);f.write(out.tobytes())
    return dx
def copy(tag):
    p=Path(tag+'.gguf')
    assert not p.exists()
    guard()
    shutil.copyfile(stock,p)
    return p.open('r+b')
def build():
    bank=[r for r in json.load(open('data.json'))['probe'] if len(r['labels'])==5]
    a,_,_=run(bank,'diagnostic',None,0,cache=True)
    ids,L,_=prepare(bank)
    pre=a[16][np.arange(len(bank)),L-1]
    vv=rms(pre,s.get('model.embedding_norm.weight'))
    v=vv.mean(0);v/=v@v
    del a
    g,b=read(stock)
    h,c=read(think)
    cell=b['token_embd.weight']
    for tag,alpha in [('u2',-2.),('u4',-4.)]:
        with copy(tag) as f:
            dx=qchange(f,cell,one('UNKNOWN'),(v*alpha)[None,:])
            print('shift',np.round((vv@dx.T).ravel(),2))
    # Activation-directed channel selection. Exchange the final norm's most
    # influential input channels of the last down projection with the matched donor.
    key='blk.15.ffn_down.weight'
    target=b[key];donor=c[key]
    x=unq(target,slice(None));y=unq(donor,slice(None));delta=y-x
    contrast=np.sqrt((delta**2).mean(1))*np.abs(pre).mean(0)
    ix=contrast.argsort()[-64:]
    rnd=np.random.default_rng(30301).choice(len(x),64,replace=False)
    for tag,picks in [('channels',ix),('sham',rnd)]:
        with copy(tag) as f:
            for i in picks:
                f.seek(target.data_offset+int(i)*x.shape[1]//256*210)
                f.write(donor.data[i].tobytes())
    # Rank-one projection of the observed FP32 delta along the leading left singular vector.
    true=File('original').get('model.layers.15.feed_forward.w2.weight')-s.get('model.layers.15.feed_forward.w2.weight')
    u=np.random.default_rng(30301).standard_normal(len(x)).astype('f')
    for _ in range(16):
        u=true@(true.T@u);u/=np.linalg.norm(u)
    projection=np.outer(u,u@true)
    print('rank1 share',float((projection**2).sum()/(true**2).sum()))
    with copy('rank1') as f:qchange(f,target,0,projection)
    print('minimum sampled free',weights.low)
if __name__=='__main__':build()
