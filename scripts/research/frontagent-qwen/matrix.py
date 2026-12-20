"""Run the Q.5 screen, resuming by input digest. Never load two models at once."""
import json
from pathlib import Path
from extended import ANCHORS,WINDOWS,run

MODELS=('stock','p50','horizon')
def rows():
    f=Path('extended.jsonl')
    return list(map(json.loads,f.read_text().splitlines())) if f.is_file() else []

def arm(model,ctx,cases):
    # Retire very slow cases after two consecutive watchdog exits in the same configuration.
    previous=rows()
    blocked=set()
    for item in cases:
        last=[r for r in previous if r['model']==model and r['arm']=='sample' and r['ctx']<ctx and r['id']==item]
        if len(last)>=2 and all(r['stop'] in ('cycle','time') for r in last[-2:]):
            blocked.add(item)
            print('resource stop',model,ctx,item,flush=True)
    return [item for item in cases if item not in blocked]

def matrix():
    from rebuild import build
    build()
    for m in MODELS:
        run(f'{m}:4096:anchor:sample+reserve')
    for w in list(WINDOWS)[1:]:
        for m in MODELS:
            keep=arm(m,w,ANCHORS)
            if keep:run(f"{m}:{w}:{'+'.join(keep)}:sample")
if __name__=='__main__':matrix()
