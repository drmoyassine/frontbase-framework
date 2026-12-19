"""Q.5 reserve control. Run from a scratch directory with Q.5 modules on PYTHONPATH."""
from pathlib import Path
from engine import serve,sha,chat
from extended import stream
import json,sys
def run():
    model=Path('horizon.gguf')
    assert sha(model)=='003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f'
    tasks=json.loads(Path('native.tasks').read_text(encoding='utf-8-sig'))
    calc='--calculator' in sys.argv
    out=Path('calculator.jsonl' if calc else 'bounded.jsonl')
    prior={x['id']:x for x in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    with serve(model,4096) as (req,low):
        chat(req,'Reply with the single word ready.',False,-1,10)
        for item in tasks:
            if item['split'] not in sys.argv[1:]:continue
            if calc:
                if item['source']:continue
                prompt=item['prompt'].split('\n')[0]+'\nWrite a single arithmetic expression using all input quantities once each. Use digits, parentheses and + - * / only. Do not evaluate it.'
                item=dict(item,prompt=prompt)
            if item['id'] in prior:
                assert prior[item['id']]['task']==item
                continue
            result=stream(req,item['prompt'],1024,.6,512)
            assert (result['prompt'] or 0)+(result['tokens'] or 0)<4096
            row=dict(id=item['id'],task=item,result=result,free=low[0])
            with out.open('a') as f:f.write(json.dumps(row)+'\n')
            print(item['id'],result['ms'],result['tokens'],result['stop'],low[0],flush=True)
if __name__=='__main__':run()
