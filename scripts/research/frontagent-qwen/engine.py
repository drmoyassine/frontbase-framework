"""Isolated CPU server, one model, 6 threads, memory guard. Never log hidden text."""
import time,os,sys,json,socket,secrets,subprocess as sp,threading,contextlib,hashlib,urllib.request as http,re,ctypes
from pathlib import Path
if not __debug__:raise RuntimeError('Re-enable validation before running the benchmark')
def available():
    if os.name!='nt':
        return os.sysconf('SC_AVPHYS_PAGES')*os.sysconf('SC_PAGE_SIZE')//1048576
    v=(ctypes.c_uint64*8)()
    v[0]=64
    assert ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(v))
    return v[2]//1048576
def sha(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
stock=Path(os.getenv('Q_STOCK','Qwen3.5-0.8B-Q4_K_M.gguf'))
pin='bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517'
native=Path(os.getenv('Q_NATIVE','.'))
def wait_ready(ctx):
    needed=max(3550+ctx//45,4600)
    healthy=0
    for i in range(240):
        m=available()
        healthy=healthy+1 if m>=needed else 0
        if healthy>=8:return
        if i%30==0:print('Waiting',m,'MiB free, need',needed,flush=True)
        time.sleep(1)
    raise RuntimeError('No stable headroom')
@contextlib.contextmanager
def serve(model,ctx):
    wait_ready(ctx)
    assert ctx in (4096,8192,16384,32768,65536)
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    api=secrets.token_hex(32)
    cmd=[str(native/('llama-server.exe' if os.name=='nt' else 'llama-server')),'-m',str(model),'--host','127.0.0.1','--port',str(port),'--no-webui','--api-key',api,'-t','6','-tb','6','-np','1','-ngl','0','-c',str(ctx),'-b','256','-ub','128','--cache-ram','0','--no-context-shift','--reasoning-format','deepseek']
    proc=sp.Popen(cmd,stdout=sp.PIPE,stderr=sp.STDOUT,creationflags=getattr(sp,'CREATE_NO_WINDOW',0))
    minimum=[available()]
    info=[]
    done=threading.Event()
    def read():
        for l in proc.stdout:
            line=l.decode(errors='replace')
            if re.search('n_threads|n_ctx_slot|build = |build:|model size|KV buffer size',line):
                info.append(line.replace(api,'*'))
    def watchdog():
        while not done.wait(.08):
            minimum[0]=min(minimum[0],available())
            if minimum[0]<2550:
                if proc.poll() is None:proc.kill()
                return
    threading.Thread(target=read,daemon=True).start()
    threading.Thread(target=watchdog,daemon=True).start()
    def request(path,body=None,consume=None):
        assert proc.poll() is None and available()>2550,'RAM guard or server exit'
        url='http://127.0.0.1:'+str(port)+path
        req=http.Request(url,None if body is None else json.dumps(body).encode(),headers={'Authorization':'Bearer '+api,'Content-Type':'application/json'})
        with http.build_opener(http.ProxyHandler({})).open(req,timeout=220) as r:
            return consume(r) if consume else json.load(r)
    try:
        for _ in range(160):
            try:
                props=request('/props')
                break
            except OSError:time.sleep(.2)
        else:raise RuntimeError('CPU server unavailable')
        assert props['default_generation_settings']['n_ctx']==ctx
        assert re.search(r'n_threads\s*=\s*6\b',''.join(info)),info
        print('Loaded',model.name,ctx,'free',available(),'threads 6',flush=True)
        yield request,minimum
    finally:
        done.set()
        if proc.poll() is None:proc.kill()
        proc.wait(timeout=10)
        proc.stdout.close()
        print('Exit, min free',minimum[0],flush=True)
def chat(req,text,think,budget,limit,seed=37,temp=0):
    messages=[{'role':'user','content':text}]
    body={'messages':messages,'max_tokens':limit,'temperature':temp,'seed':seed,'cache_prompt':False,'chat_template_kwargs':{'enable_thinking':think},'reasoning_budget_tokens':budget,'top_k':20,'top_p':.95,'presence_penalty':1.5 if temp else 0}
    start=time.monotonic()
    r=req('/v1/chat/completions',body)
    ms=round((time.monotonic()-start)*1000)
    c=r['choices'][0]
    msg=c['message']
    ans=(msg.get('content') or '').strip()
    internal=msg.get('reasoning_content') or ''
    t=r['timings']
    assert '<think>' not in ans and '</think>' not in ans
    return dict(answer=ans,thought=bool(internal),thought_chars=len(internal),stop=c['finish_reason'],tokens=t['predicted_n'],prompt=t['prompt_n']+t.get('cache_n',0),cache=t.get('cache_n',0),prefill=round(t['prompt_ms']),decode=round(t['predicted_ms']),ms=ms)
if __name__=='__main__':
    assert sha(stock)==pin
    with serve(stock,4096) as (req,low):
        for t,b in ((False,-1),(True,32),(True,-1)):
            r=chat(req,'A courier carries 12 parcels for 4 hours. What distance in miles? Reply with just a number or UNKNOWN if insufficient information.',t,b,80)
            print(t,b,{k:v for k,v in r.items() if k!='answer'},r['answer'] if re.fullmatch(r'[\d.]+|UNKNOWN',r['answer']) else 'no valid response',flush=True)
