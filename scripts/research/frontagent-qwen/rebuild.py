"""Recreate only the two derivatives needed by Q.5 from pinned Q.2/Q.4 inputs."""
import json
from pathlib import Path
import numpy as np
from weights import read_base, codec, tensors, vectors, emit, bf
from engine import sha,available,pin,stock

def build():
    assert available()>3400
    manifest=json.loads(Path('edits.json').read_text())
    data,offset=read_base()
    pack,_=codec()
    mit={}
    for name,original,edited in tensors():
        mit[name]=(12,pack(bf(np.frombuffer(edited,'<u2'))))
    horizon={}
    for layer,(name,entry,order) in vectors(data,offset).items():
        for index in {12:[12],13:[4],14:[7,9]}[layer]:
            entry[order[index]]*=4096
        horizon[name]=(0,entry.tobytes())
    for key,changes in [('p50',mit),('horizon',horizon)]:
        assert available()>3000
        path=Path(key+'.gguf')
        result=sha(path) if path.exists() else emit(data,offset,key,changes)
        assert result==manifest['hash'][key]
        print(key,result)
    assert sha(stock)==pin
if __name__=='__main__':build()
