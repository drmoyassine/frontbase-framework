"""Isolated matched GGUF interventions. All writes go to new files."""
from engine import stock,pin,native,sha,available
from pathlib import Path
import numpy as np, os, json, struct, hashlib, ctypes as c
def layout(f):
    assert f.read(4)==b'GGUF'
    version,nt,nm=struct.unpack('<IQQ',f.read(20))
    assert version==3 and nt<2000
    def word(n=4):return int.from_bytes(f.read(n),'little')
    def string():return f.read(word(8)).decode(errors='replace')
    def skip(t):
        if t==8:f.seek(word(8),1)
        elif t==9:
            elem,count=word(),word(8)
            for _ in range(count):skip(elem)
        else:f.seek([1,1,2,2,4,4,4,1,0,0,8,8,8][t],1)
    for _ in range(nm):
        name=string()
        t=word()
        if name=='general.alignment':assert word()==32
        elif name in ('qwen35.ssm.group_count','qwen35.ssm.time_step_rank'):assert t==4 and word()==16
        else:skip(t)
    data={}
    for i in range(nt):
        name=string()
        dims=[word(8) for j in range(word())]
        pos=f.tell()
        data[name]=(dims,word(),word(8),pos)
    return data,(f.tell()+31)//32*32
def block(data,n,typ):
    assert data[n][1]==typ
    return data[n][2]
hashbytes=lambda b:hashlib.sha256(b).hexdigest()
def bf(w):return (w.astype(np.uint32)<<16).view(np.float32)
def read_base():
    assert sha(stock)==pin
    with stock.open('rb') as f:return layout(f)
def vectors(data,offset):
    result={}
    source={12:'9d4defc1eb81850001cd0c92c99caa7155e39c763a50a84d71b80d634a6da021',
        13:'13f858129e2070b8205419299d39591a2148f2d573f6664ea8e9b19086b26b13',
        14:'f7e51e8a5df7606167533f0fa946478a8920499de060b56b85d9f0bf7f4bcc20'}
    for layer in (12,13,14):
        p=Path('bf%d.bin'%layer)
        assert sha(p)==source[layer]
        w=np.fromfile(p,'<f4')
        name=f'blk.{layer}.ssm_a'
        start=offset+block(data,name,0)
        assert data[name][0]==[16]
        with stock.open('rb') as f:
            f.seek(start)
            actual=np.frombuffer(f.read(64),'<f4').copy()
        expected=-np.exp(w)
        # Equal key and value head counts, including repeated values. Check in storage order.
        order=np.arange(16)
        print(layer,'mapping',order,'max_error',float(np.max(abs(actual[order]-expected))))
        assert len(set(order))==16 and np.allclose(actual[order],expected,rtol=2e-6,atol=1e-8)
        result[layer]=(name,actual,order)
    return result

def codec():
    if os.name=='nt':os.add_dll_directory(str(native.resolve()))
    lib=c.CDLL(str((native/('ggml-base.dll' if os.name=='nt' else 'libggml-base.so')).resolve()))
    def call(fn,a,b):
        fn.argtypes=[c.c_void_p,c.c_void_p,c.c_int64]
        fn.restype=None
        fn(a.ctypes.data,b.ctypes.data,3584*1024)
        return b
    def unpack(x):
        assert len(x)==2064384
        return call(lib.dequantize_row_q4_K,np.frombuffer(x,'u1'),np.empty(3670016,'<f4'))
    def pack(x):
        assert x.size==3670016 and x.dtype==np.float32 and x.flags.c_contiguous
        return call(lib.quantize_row_q4_K_ref,x,np.empty(2064384,'u1')).tobytes()
    return pack,unpack
def tensors():
    entries=json.loads(Path('manifest.json').read_text())['tensors']
    assert sha('edit.npz')=='e92a92aafd1f1068b4fd94aa0fbe081ba3ddea2047ee7bcac7161d861be299e7'
    assert sha('manifest.json')=='83185c1db46e3dafb34af645f8c5ce033c09cc99d4512b9e1b8e3aba9d269225'
    archive=np.load('edit.npz',allow_pickle=False)
    for i,t in enumerate(entries):
        layer=[15,19][i]
        assert t['name']==f'model.language_model.layers.{layer}.mlp.down_proj.weight'
        raw=Path(f'bf{layer}.bin').read_bytes()
        assert hashbytes(raw)==t['base_sha256']
        restored=np.frombuffer(raw,'<u2').copy()
        restored[archive[f't{i}_idx']]=archive[f't{i}_val']
        changed=restored.tobytes()
        assert hashbytes(changed)==t['edited_sha256']
        yield f'blk.{layer}.ffn_down.weight',raw,changed
def impact(a,b,change):
    delta=b-a
    which=change!=0
    norm=np.linalg.norm
    return {'retained':int(np.count_nonzero(delta[which])),'touched':int(which.sum()),
            'other':int(np.count_nonzero(delta[~which])),
            'cos':float(np.dot(delta,change)/(norm(delta)*norm(change))),
            'ratio':float(norm(delta)/norm(change)),'error':float(norm(delta-change)/norm(change))}
def emit(data,base,label,replace):
    # Rebuild offsets so precision can be varied for just the two targets.
    with stock.open('rb') as f:
        header=bytearray(f.read(base))
        listing=sorted(data,key=lambda k:data[k][2])
        delta=0
        for name in listing:
            _,typ,off,pos=data[name]
            if name in replace:typ=replace[name][0]
            struct.pack_into('<IQ',header,pos,typ,off+delta)
            if name in replace and typ==30:delta+=7340032-2064384
        path=Path(label+'.gguf')
        assert not path.exists()
        with path.open('xb') as out:
            out.write(header)
            for i,name in enumerate(listing):
                size=(data[listing[i+1]][2] if i+1<len(listing) else stock.stat().st_size-base)-data[name][2]
                if name in replace:
                    assert size in (64,2064384)
                    out.write(replace[name][1])
                    f.seek(size,1)
                else:
                    while size:
                        chunk=f.read(min(size,1048576))
                        assert chunk
                        out.write(chunk)
                        size-=len(chunk)
        assert path.stat().st_size==stock.stat().st_size+delta
    with path.open('rb') as f,stock.open('rb') as src:
        table,off=layout(f)
        assert off==base
        for name in listing:
            orig=data[name]
            if name in replace:
                typ,desired=replace[name]
                f.seek(base+block(table,name,typ))
                assert f.read(len(desired))==desired
            else:
                assert orig[:2]==table[name][:2]
        # Compare unchanged regions, including all other weights.
        old=new=base
        for name in sorted(replace,key=lambda k:data[k][2])+[None]:
            end=base+data[name][2] if name else stock.stat().st_size
            f.seek(new)
            src.seek(old)
            while old<end:
                chunk=src.read(min(1048576,end-old))
                assert chunk and f.read(len(chunk))==chunk
                old+=len(chunk)
                new+=len(chunk)
            if name:
                old+=64 if data[name][1]==0 else 2064384
                new+=len(replace[name][1])
        assert new==path.stat().st_size
    return sha(path)
def make():
    assert available()>3350
    data,offset=read_base()
    pack,unpack=codec()
    models={name:{} for name in ('matched','p50','sham','direct','bfbase','bfedit','horizon')}
    metrics={'hash':{},'weights':{},'heads':[]}
    for name,original,edited in tensors():
        assert available()>2940
        with stock.open('rb') as f:
            f.seek(offset+block(data,name,12))
            current=f.read(2064384)
        a,b=bf(np.frombuffer(original,'<u2')),bf(np.frombuffer(edited,'<u2'))
        delta=b-a
        assert abs(float(np.corrcoef(a,unpack(current))[0,1]))>.96
        pair=pack(a),pack(b)
        masks=(delta!=0).reshape(-1,256).any(axis=1)
        def hybrid(x):
            parts=np.frombuffer(current,'u1').copy().reshape(-1,144)
            parts[masks]=np.frombuffer(pack(x),'u1').reshape(-1,144)[masks]
            return parts.tobytes()
        low=hybrid(unpack(current)),hybrid(unpack(current)+delta)
        metrics['weights'][name]={'bfBase':hashbytes(original),'bfEdit':hashbytes(edited),
          'matched':impact(unpack(pair[0]),unpack(pair[1]),delta),'direct':impact(unpack(low[0]),unpack(low[1]),delta),
          'stockToDirect':impact(unpack(current),unpack(low[1]),delta),'blocks':int(masks.sum())}
        print(name,metrics['weights'][name]['matched'],flush=True)
        for k,r in zip(['matched','p50','sham','direct','bfbase','bfedit'],[*pair,*low,original,edited]):
            models[k][name]=(30 if k.startswith('bf') else 12,r)
        del a,b,delta
    for layer,(name,w,order) in vectors(data,offset).items():
        before=w.copy()
        for idx in {12:[12],13:[4],14:[7,9]}[layer]:
            pos=int(order[idx])
            w[pos]*=4096
            metrics['heads'].append([name,pos,float(before[pos]),float(w[pos])])
        models['horizon'][name]=(0,w.tobytes())
    assert len(metrics['heads'])==4
    for label,r in models.items():
        assert available()>2880
        metrics['hash'][label]=emit(data,offset,label,r)
        print(label,metrics['hash'][label][:12],available(),flush=True)
    assert sha(stock)==pin
    Path('edits.json').write_text(json.dumps(metrics,indent=2)+'\n')
if __name__=='__main__':make()
