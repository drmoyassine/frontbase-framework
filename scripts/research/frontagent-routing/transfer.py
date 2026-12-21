"""Repeat a sample of actual pending requests with a single warm native model."""
from pathlib import Path
from engine import serve,sha,chat
from extended import stream
import json
def run():
    model=Path('horizon.gguf')
    assert sha(model)=='003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f'
    tasks=json.loads(Path('transfer.tasks').read_text())
    assert len(tasks)==4 and len(set(t['id'] for t in tasks))==4
    with serve(model,4096) as (req,low), Path('transfer.jsonl').open('x') as out:
        chat(req,'Reply with the single word ready.',False,-1,10)
        for task in tasks:
            assert task['split']=='handoff' and not task['source'] and len(task['prompt'])<512
            result=stream(req,task['prompt'],1024,.6,512)
            assert result['tokens']+result['prompt']<=4096
            out.write(json.dumps(dict(id=task['id'],task=task,result=result,free=low[0]))+'\n')
            out.flush()
            print(task['id'][:8],result['ms'],result['stop'],low[0],flush=True)
if __name__=='__main__':run()
