from weights import *
sys.path.insert(0,'.deps')
import gguf,shutil
stock=Path('../frontagent-suite/models/lfm350.gguf')
think=Path('koar.gguf')
def read(p):
    x=gguf.GGUFReader(str(p))
    return x,{z.name:z for z in x.tensors}
def check():
    for fn,src in [(stock,s),(think,t)]:
        gg,b=read(fn)
        print(fn,'template',hashlib.sha256(gg.fields['tokenizer.chat_template'].contents().encode()).hexdigest())
        for g,k in [('token_embd_norm','embedding_norm'),('blk.4.shortconv.conv','layers.4.conv.conv'),('blk.15.ffn_norm','layers.15.ffn_norm'),('blk.2.attn_output','layers.2.self_attn.out_proj'),('token_embd','embed_tokens')]:
            ar=b[g+'.weight']
            x=gguf.dequantize(ar.data[:256],ar.tensor_type).ravel()
            print(g,[round(float(np.linalg.norm(x-a.get('model.'+k+'.weight',slice(0,256)).ravel())/np.linalg.norm(x)),5) for a in [s,t]])
        del gg,b
def transplant(tag,select):
    guard()
    ga,a=read(stock);gb,b=read(think);assert a.keys()==b.keys()
    target=Path(tag+'.gguf');assert not target.exists()
    shutil.copyfile(stock,target)
    count=0
    with target.open('r+b') as out:
        for k,x in a.items():
            y=b[k]
            assert x.tensor_type==y.tensor_type and x.data.shape==y.data.shape,k
            if select(k):
                out.seek(x.data_offset);out.write(y.data.tobytes());count+=x.n_elements
    print(tag,count,hashlib.sha256(target.read_bytes()).hexdigest())
if __name__=='__main__':
    check()
    transplant('late',lambda k:k.startswith('blk.') and int(k.split('.')[1])>=12)
    transplant('early',lambda k:k.startswith('blk.') and int(k.split('.')[1])<4)
