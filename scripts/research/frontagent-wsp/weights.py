import os,json,ctypes,math,sys,hashlib
os.environ['OPENBLAS_NUM_THREADS']='4'
import numpy as np
from pathlib import Path
def free():
    if os.name=='nt':
        buf=(ctypes.c_uint64*8)()
        buf[0]=64
        assert ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(buf))
        return buf[2]//1048576
    return os.sysconf('SC_AVPHYS_PAGES')*os.sysconf('SC_PAGE_SIZE')//1048576
def guard():
    global low
    low=min(low,free())
    if low<2304: raise RuntimeError('Physical RAM floor')
low=free()
class File:
    def __init__(self,tag):
        self.f=Path(tag+'.model.safetensors')
        with self.f.open('rb') as f:
            self.data=json.loads(f.read(int.from_bytes(f.read(8),'little')))
            self.start=f.tell()
        self.data.pop('__metadata__',None)
    def get(self,key,sl=slice(None)):
        t=self.data[key]
        arr=np.memmap(self.f,dtype='<u2',mode='r',offset=self.start+t['data_offsets'][0],shape=tuple(t['shape']))[sl]
        if t['dtype']=='BF16':return (arr.astype('uint32')<<16).view('float32')
        assert t['dtype']=='F16'
        return arr.view('float16').astype('float32')
s=File('stock') if Path('stock.model.safetensors').exists() else None
t=File('thinking') if Path('thinking.model.safetensors').exists() else None
def calc():
    assert s.data.keys()==t.data.keys()
    tok=[json.load(open(n+'.tokenizer.json',encoding='utf8')) for n in ('stock','thinking')]
    print('tokenizer fields differing',[k for k in set(tok[0])|set(tok[1]) if tok[0].get(k)!=tok[1].get(k)])
    assert tok[0]['model']['vocab']==tok[1]['model']['vocab']
    print('Added',[(x['content'],x['id']) for x in tok[1]['added_tokens'] if x not in tok[0]['added_tokens']][:5])
    del tok
    res={}
    for k in sorted(s.data):
        guard()
        sh=s.data[k]['shape']
        assert t.data[k]['shape']==sh
        stats=np.zeros(4)
        for i in range(0,sh[0],512):
            sl=slice(i,i+512)
            x=s.get(k,sl).ravel();y=t.get(k,sl).ravel();d=x-y
            stats+=np.array([x@x,y@y,x@y,d@d])
        a,b,c,delta=stats
        res[k]=dict(n=math.prod(sh),a=a,b=b,c=c,d=delta,rel=math.sqrt(delta/a),cos=c/math.sqrt(a*b))
    Path('p4.json').write_text(json.dumps(res,indent=1))
    print(len(res),sum(r['n'] for r in res.values()),'parameters',low,'MiB')
    for group in ['model.','embed_tokens','conv.','self_attn','feed_forward','norm']+['layers.'+str(i)+'.' for i in range(16)]:
        a,b,c,d=[sum(r[key] for k,r in res.items() if group in k) for key in 'abcd']
        print(group, round(math.sqrt(d/a),6),round(c/math.sqrt(a*b),6))
if __name__=='__main__':calc()
