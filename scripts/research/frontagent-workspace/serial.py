"""Serial, low-memory Chrome qualification. Use a private LAB4 directory."""
import os, sys, time, subprocess as sp, shutil
from pathlib import Path
from engine import available

lab=Path(os.environ["LAB4"]).resolve()
here=Path(__file__).resolve().parent
def horizon():
    from weights import read_base,vectors,emit
    os.chdir(lab.parent/"sprint30q5")
    data,offset=read_base()
    replace={}
    for layer,(name,w,order) in vectors(data,offset).items():
        for idx in {12:[12],13:[4],14:[7,9]}[layer]:
            w[int(order[idx])]*=4096
        replace[name]=(0,w.tobytes())
    os.chdir(lab)
    if emit(data,offset,'horizon',replace)!='003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f':
        raise ValueError('Unexpected research baseline')
def wait_for_ram(model):
    floor=dict(nano=4000,mini=4000,vision=4200,qwen=5100)[model]
    good=0
    n=0
    while good<3:
        mib=available()
        good=good+1 if mib>=floor else 0
        if n%20==0:print('RAM',mib,'need',floor,model,flush=True)
        n+=1
        time.sleep(2 if good else 4)
if __name__=='__main__':
    phase,*models=sys.argv[1:]
    if phase=='prepare':
        horizon()
        sys.exit()
    assert phase in ['pilot','candidate','final','product'] and models
    out=lab/phase
    out.mkdir(exist_ok=True)
    for model in models:
        wait_for_ram(model)
        if phase=='product':
            os.environ['FB_QWEN_FILE']=os.environ['Q_STOCK']
        if model=='qwen' and not Path(os.environ['FB_QWEN_FILE']).exists():
            sp.run([sys.executable,'-B',__file__,'prepare'],check=True)
        print('Running',phase,model,available(),flush=True)
        log=out/(model+'.log')
        with log.open('a',encoding='utf-8') as f:
            rc=sp.call([shutil.which('node'),'--expose-gc','--import',(here/'instrument.mjs').as_uri(),
                'scripts/test-frontagent-profiles.mjs',os.environ['B_MODELS'],'--catalog','--system1',model],
                stdout=f,stderr=sp.STDOUT,env={**os.environ,'PHASE4':phase})
        print('Exited',rc,model,available(),flush=True)
        if rc:
            print('\n'.join(line[:200] for line in log.read_text(encoding='utf-8',errors='replace').splitlines()[-18:]))
            sys.exit(rc)
