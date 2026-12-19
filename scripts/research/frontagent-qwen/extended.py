"""Q.5. Only final-answer grades, IDs and counters leave the inference process."""
from pathlib import Path
import json,time,sys,hashlib
from engine import stock,pin,available,sha,serve,chat
from trial import tasks,grade

WINDOWS={4096:(512,1024,2048),8192:(2048,4096,6144),16384:(4096,8192,12288),
         32768:(8192,16384,24576),65536:(16384,32768,49152)}
ANCHORS=('c00','c06','c09','c13')
def repeated(text):
    if len(text)<512:return False
    for width in range(8,min(512,len(text)//4)+1):
        n=max(4,512//width)
        if len(text)>=width*n and text[-width*n:]==text[-width:]*n:return True
    return False

def stream(req,prompt,cap,temp,force=-1,timeout=180,thinking_on=True):
    start=time.monotonic()
    body={'messages':[{'role':'user','content':prompt}],'stream':True,'stream_options':{'include_usage':True},
          'temperature':temp,'max_tokens':cap,'seed':37,'cache_prompt':False,
          'chat_template_kwargs':{'enable_thinking':thinking_on},'reasoning_budget_tokens':force,
          'top_k':20,'top_p':.95,'presence_penalty':1.5 if temp else 0}
    def read(response):
        chunks=thinking=0
        first=None
        answer=''
        tail=''
        t={}
        usage={}
        finish=None
        for line in response:
            if not line.startswith(b'data:'):continue
            if line[5:].strip()==b'[DONE]':break
            packet=json.loads(line[5:])
            t=packet.get('timings') or t
            usage=packet.get('usage') or usage
            for choice in packet.get('choices',[]):
                d=choice['delta']
                a=d.get('content') or ''
                b=d.get('reasoning_content') or ''
                if a and not answer:first=round(1000*(time.monotonic()-start))
                chunks+=int(bool(a or b))
                thinking+=int(bool(b))
                tail=(tail+b+a)[-2048:]
                answer+=a
                finish=choice.get('finish_reason') or finish
            if finish is None:
                if chunks and chunks%32==0 and repeated(tail):finish='cycle'
                elif time.monotonic()-start>timeout:finish='time'
                if finish:break
        assert finish and (thinking>0)==thinking_on and '<think>' not in answer and '</think>' not in answer
        count=t.get('predicted_n',usage.get('completion_tokens'))
        if finish in ('stop','length'):
            assert count and t.get('cache_n',0)==0 and count<=cap
        return dict(answer=answer.strip() if finish=='stop' else '',stop=finish,tokens=count,
            deltas=chunks,reason_deltas=thinking,first=first,ms=round((time.monotonic()-start)*1000),
            prompt=t.get('prompt_n',usage.get('prompt_tokens')),prefill=round(t.get('prompt_ms',0)))
    return req('/v1/chat/completions',body,read)
def digest(x):
    return hashlib.sha256(json.dumps(x,sort_keys=True).encode()).hexdigest()
def questions(bank):
    qs=tasks('screen')
    if bank=='lookups':
        return [q for q in questions('pairs') if q['group']=='record']+questions('fields')
    if bank=='fields' or bank.startswith('field-'):
        items=json.loads(Path('fields.tasks').read_text())
        return items if bank=='fields' else [item for item in items if item['id']==bank]
    if bank=='anchor':return [q for q in qs if q['id'] in ANCHORS]
    if bank=='full':return qs
    if bank=='pairs' or bank.startswith('named-'):
        labelled=json.loads(Path('named.tasks').read_text())
        pairs=[]
        for i,(item,other) in enumerate(zip(qs,labelled,strict=True)):
            if not item['source']:
                assert other==item
                pairs.append(item)
                continue
            assert other['prompt'].endswith(item['prompt']) and other['id']==item['id']
            renamed=dict(other,id='named-'+item['id'])
            pairs.extend([item,renamed] if i%2 else [renamed,item])
        return pairs if bank=='pairs' else [r for r in pairs if r['id']==bank]
    if any(item['id']==bank for item in qs):return [item for item in qs if item['id']==bank]
    if set(bank.split('+'))<=set(ANCHORS):return [q for q in qs if q['id'] in bank.split('+')]
    raise ValueError(bank)
def params(mode,ctx):
    if mode=='direct':return 64,.6,-1
    if mode=='reserve':return 1024,.6,512
    if mode=='greedy':return WINDOWS[ctx][-1],0,-1
    if mode=='sample':return WINDOWS[ctx][-1],.6,-1
    raise ValueError(mode)
def jobs(spec):
    model,w,bank,modes=spec.split(':')
    ctx=int(w)
    weights=pin if model=='stock' else json.loads(Path('edits.json').read_text())['hash'][model]
    for i,q in enumerate(questions(bank)):
        arms=modes.split('+')
        for arm in (arms if i%2==0 else arms[::-1]):
            cap,temp,force=params(arm,ctx)
            job=dict(model=model,ctx=ctx,arm=arm,cap=cap,temp=temp,force=force,id=q['id'],source=q['source'],group=q['group'])
            yield q,dict(**job,sig=digest([q,job,weights])),weights
def run(spec):
    file=Path('extended.jsonl')
    saved={r['sig'] for r in map(json.loads,file.read_text().splitlines())} if file.exists() else set()
    todo=[x for x in jobs(spec) if x[1]['sig'] not in saved]
    if not todo:return
    _,j,w=todo[0]
    path=stock if j['model']=='stock' else Path(j['model']+'.gguf')
    assert sha(path)==w
    with serve(path,j['ctx']) as (req,low):
        chat(req,'Reply with a digit.',False,-1,8)
        for q,j,_ in todo:
            r=stream(req,q['prompt'],j['cap'],j['temp'],j['force'],thinking_on=j['arm']!='direct')
            exact,terminal=grade(q,r)
            r['answer_hash']=digest(r.pop('answer'))
            r.update(**j,ok=exact,terminal=terminal,free=low[0])
            with file.open('a') as f:f.write(json.dumps(r)+'\n')
            print(j['model'],j['ctx'],j['arm'],q['id'],r['stop'],r['tokens'],r['deltas'],r['reason_deltas'],r['ms'],int(exact),int(terminal),low[0],flush=True)
if __name__=='__main__':
    for spec in sys.argv[1:]:run(spec)
