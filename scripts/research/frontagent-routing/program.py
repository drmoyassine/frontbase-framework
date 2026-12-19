"""Constrained arithmetic proposal from Horizon. Does not load the scoring keys."""
from pathlib import Path
from engine import serve,sha,chat
from extended import stream
import json,sys,re

def request_task(question,mode):
    mapping={word:str(i) for i,word in enumerate('zero one two three four five six seven eight nine ten'.split())}
    normalized=re.sub(r'\b(?:'+'|'.join(mapping)+r')\b',lambda m:mapping[m[0].lower()],question,flags=re.I)
    nums=re.findall(r'\b\d+\b',normalized)
    if len(nums)!=3:raise ValueError('requires three integers')
    a,b,c=nums
    options=[f'{a}+{b}+{c}',f'{a}-{b}-{c}',f'{a}*{b}*{c}',f'({a}+{b})*{c}',f'({a}-{b})*{c}',
        f'({a}+{b})/{c}',f'({a}-{b})/{c}',f'{a}*{b}+{c}',f'{a}*{b}-{c}',f'{a}*{b}/{c}',f'{a}/{b}+{c}',f'{a}/{b}-{c}',f'({b}-{a})/{c}','UNKNOWN']
    prompt=normalized+'\nTranslate the problem into one arithmetic expression. Use all three numbers once. Do not solve. If data is missing, output UNKNOWN.'
    if mode=='guided':
        prompt='For equal groups multiply. For a remainder subtract before dividing into shares. Add extras after multiplying.\n'+prompt
    if mode=='example':
        prompt='Turn a word problem into a calculation. Use digits and operators only.\\nQuestion: There are 2 baskets of 6 apples; 3 apples are eaten. How many are left?\\nExpression: 2*6-3\\nQuestion: '+normalized+'\\nExpression:'
    return prompt,options
def run():
    model=Path('horizon.gguf')
    assert sha(model)=='003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f'
    tasks=json.loads(Path('native.tasks').read_text(encoding='utf-8-sig'))
    mode=sys.argv[1]
    assert mode in ('grammar','guided','example')
    out=Path(mode+'.jsonl')
    prior={x['id']:x for x in map(json.loads,out.read_text().splitlines())} if out.exists() else {}
    with serve(model,4096) as (req,low):
        chat(req,'Reply with the single word ready.',False,-1,10)
        for item in tasks:
            if item['source'] or item['split'] not in sys.argv[2:]:continue
            q=item['prompt'].split('\n')[0]
            prompt,options=request_task(q,mode)
            task=dict(item,prompt=prompt,question=q)
            if item['id'] in prior:
                assert prior[item['id']]['task']==task
                continue
            def constrained(path,body,consume):
                body['grammar']='root ::= '+' | '.join(map(json.dumps,options))
                return req(path,body,consume)
            result=stream(constrained,prompt,32,0,thinking_on=False)
            assert result['answer'] in options
            row=dict(id=item['id'],task=task,result=result,free=low[0])
            with out.open('a') as f:f.write(json.dumps(row)+'\n')
            print(item['id'],result['answer'],result['ms'],result['tokens'],low[0],flush=True)
if __name__=='__main__':run()
