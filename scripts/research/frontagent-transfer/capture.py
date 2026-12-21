"""Keep only synthetic test outputs and contract/timing fields from the application logs."""
import json,sys,os
from pathlib import Path
def save(dir):
    rows=[]
    for name in ['nano','mini','vision']:
        lines=(dir/(name+'.log')).read_text(encoding='utf-8-sig').splitlines()
        measured=[json.loads(s) for s in lines if s.startswith('{"id":')]
        assert len(measured)==31 and all(x['id']==name for x in measured)
        low=int(next(s.split()[-1] for s in lines if s.startswith('Minimum observed free MiB')))
        for item in measured:
            fields='id typed system1 mode category q expected args exact rawToolSyntax calls denied text updates threads context firstTextMs totalMs error direct calculated freeMiB'.split()
            data={k:item[k] for k in fields if k in item}
            data['passes']=[{k:v for k,v in p.items() if k in ['timings','tools','proposals']} for p in item['passes']]
            data['minAvailable']=low
            rows.append(data)
    (dir/'live.jsonl').write_bytes(''.join(json.dumps(x,separators=(',',':'))+'\n' for x in rows).encode())
if __name__=='__main__':save(Path.cwd())
