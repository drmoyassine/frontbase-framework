# Sprint 3F. Local generation transport for the existing verification fixtures.
from native import lab,model,pin,serve,sha,stream,chat
import contextlib,sys,json
assert sha(model)==pin
output=sys.stdout
with contextlib.redirect_stdout(sys.stderr),serve(model,4096) as (req,low):
    chat(req,'Say ready.',False,-1,8)
    print('ready',file=output,flush=True)
    for line in sys.stdin:
        payload=json.loads(line)
        messages=payload['messages']
        assert 0<payload['remaining']<=25000
        assert all(m['role'] in ('system','user','assistant') and isinstance(m['content'],str) for m in messages)
        def dispatch(url,body,read):
            return req(url,dict(body,messages=messages,stop=['\n']),read)
        r=stream(dispatch,'',40,0,-1,payload['remaining']/1000,False)
        assert r['stop'] in ('stop','length','time')
        if r['stop']!='time':assert r['prompt']+40+128<=4096
        if r['stop']!='stop' or r['ms']>=payload['remaining']:r['answer']=''
        print(json.dumps(dict(answer=r['answer'],stop=r['stop'],ms=r['ms'],prompt=r['prompt'],tokens=r['tokens'] or 0,low=low[0])),file=output,flush=True)
