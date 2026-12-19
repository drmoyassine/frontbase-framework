"""Follow-up interventions. Do not transfer scoring rules or answer keys to inference."""
from trial import tasks, grade, pin, Path, json, stock, sha, serve, chat, hashlib, sys

def options(phase,group):
    if phase=='reserved':
        return (True,256,512,.6,None)
    if phase=='examples':
        return (False,-1,64,0,None)
    if phase=='extended':
        return (True,-1,512,.6,None)
    if phase=='recall':
        return (False,-1,64,0,None)
    if phase=='syntax':
        # No hints about status names, arithmetic operations, or which facts are missing.
        grammar='root ::= [a-zA-Z]+ ' if group=='record' else 'root ::= "-"? [0-9]+ | "UNKNOWN"'
        return (False,-1,16,0,grammar)
    raise ValueError(phase)
def schedule(phase,offline=False):
    if phase=='reserved':
        return json.loads(Path('sample.json').read_text())['questions'] if offline else tasks('public')
    if phase=='examples':
        prefix=('Answer precisely. If the facts do not determine the answer, reply UNKNOWN.\n'
            'Q: A train travels for 3 hours. What is its speed?\nA: UNKNOWN\n'
            'Q: I have five bags of seven coins each. I give away eight coins. How many are left?\nA: 27\n'
            'Q: Previous black, current white. What color was used before?\nA: black\n')
        return [dict(q,prompt=prefix+'Q: '+q['prompt'].split('\n')[0]+'\nA:') for q in tasks('screen')]
    if phase=='extended':
        if offline:return json.loads(Path('sample.json').read_text())['questions'][::2]
        return tasks('public')[::2]
    return tasks('screen' if phase=='syntax' else 'freshD')
def signature(phase,q,model,ctx,offline=False):
    sha_prompt=q['prompt'] if offline and phase in ('extended','reserved') else hashlib.sha256(q['prompt'].encode()).hexdigest()
    key=[phase,model,ctx,q['id'],q['group'],q['source'],sha_prompt,options(phase,q['group'])]
    return hashlib.sha256(json.dumps(key).encode()).hexdigest()
def run(model,ctx,phases):
    path=stock if model=='stock' else Path(model+'.gguf')
    assert sha(path)==(pin if model=='stock' else json.loads(Path('edits.json').read_text())['hash'][model])
    out=Path('adapt.jsonl')
    saved={r['sig'] for r in map(json.loads,out.read_text(encoding='utf8').splitlines())} if out.exists() else set()
    jobs=[(p,q,signature(p,q,model,ctx)) for p in phases.split('+') for q in schedule(p)]
    todo=[j for j in jobs if j[2] not in saved]
    if not todo:return
    with serve(path,ctx) as (req,low):
        chat(req,'Reply with the single word ready.',False,-1,10)
        for i,(phase,q,sig) in enumerate(todo):
            think,budget,limit,temp,grammar=options(phase,q['group'])
            def ask(url,body):
                if grammar:body['grammar']=grammar
                return req(url,body)
            r=chat(ask,q['prompt'],think,budget,limit,temp=temp)
            assert r['thought']==think and r['prompt']+r['tokens']<=ctx
            if r['stop']!='stop':r['answer']=''
            exact,terminal=grade(q,r)
            r.update(sig=sig,arm=phase,model=model,ctx=ctx,id=q['id'],group=q['group'],source=q['source'],
                     free=low[0],ok=exact,terminal=terminal,bank='adapt')
            with out.open('a',encoding='utf8') as f:f.write(json.dumps(r)+'\n')
            if (i+1)%8==0 or i+1==len(todo) or phase in ('extended','reserved'):print(model,ctx,phase,i+1,len(todo),low[0],flush=True)
if __name__=='__main__':
    for spec in sys.argv[1:]:
        model,ctx,phases=spec.split(':')
        run(model,int(ctx),phases)
