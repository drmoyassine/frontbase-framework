"""Run from the framework root. One process tree at a time, no external services."""
import os, sys, time, subprocess as sp, shutil, json, re, datetime
from pathlib import Path
from engine import available
lab=Path(os.environ['Q_LAB'])
root=Path(os.environ['SOURCE_ROOT'])
assert root.resolve()==Path.cwd() and lab.resolve()==Path(__file__).parent
node=shutil.which('node')
python=sys.executable
models={'nano':4000,'mini':4000,'vision':4200,'qwen':5100,'bounded':4600}
wanted=sys.argv[1:] or list(models)
assert len(set(wanted))==len(wanted) and set(wanted)<=set(models)
assert not (lab/'stop').exists()
freeze=json.loads((lab/'frozen.json').read_text())
total=2000+freeze['regression']
def report(*msg):
    text=' '.join(map(str,[datetime.datetime.now().isoformat(timespec='seconds'),*msg]))
    print(text,flush=True)
    with (lab/'progress.log').open('a') as f:f.write(text+'\n')
def count(id):
    f=lab/(id+'.jsonl')
    if not f.exists():return 0
    with f.open('rb') as h:return sum(1 for row in h if row.strip())
def launch(id):
    n=count(id)
    report('Starting',id,n,available())
    flags=sp.CREATE_NO_WINDOW if os.name=='nt' else 0
    sp.run([node,str(lab/'freeze.mjs')],check=True,creationflags=flags)
    if id=='bounded':
        import hashlib
        assert hashlib.sha256((lab/'native.tasks').read_bytes()).hexdigest()==freeze['native']
        args=[python,'-B','-u',str(root/'scripts/research/frontagent-routing/bounded.py'),'frozen']
    else:
        args=[node,'--expose-gc','--import',(lab/'start.mjs').as_uri(),'scripts/test-frontagent-profiles.mjs',os.environ['B_MODELS'],'--catalog','--system1',id]
    log=lab/(id+'.log')
    minfree=available()
    with log.open('ab') as f:
        mark=f.tell()
        child=sp.Popen(args,cwd=lab if id=='bounded' else root,stdout=f,stderr=sp.STDOUT,creationflags=flags)
        while child.poll() is None:
            minfree=min(minfree,available())
            time.sleep(.2)
    changed=count(id)
    report('Exit',id,child.returncode,changed,'minMiB',minfree)
    if child.returncode:
        with log.open('rb') as f:
            f.seek(mark)
            data=f.read().decode(errors='replace')
        if re.search('low RAM|memory guard|Insufficient free RAM|Insufficient headroom|No stable headroom|RAM guard|Exit, min free 2[0-5][0-9][0-9]',data):
            report('Memory pause',id)
            return False
        raise RuntimeError(data[-1300:])
    assert changed==target(id)
    return True
def target(id):return 111 if id=='bounded' else total
def main():
    import msvcrt
    # Automatically releases even after a supervisor exits abnormally.
    lock=(lab/'serial.lock').open('a+b')
    lock.seek(0)
    msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
    q=[i for i in wanted if count(i)<target(i)]
    while q:
        stable={k:0 for k in q}
        for i in range(7200):
            if (lab/'stop').exists():return
            free=available()
            eligible=[]
            for k in q:
                stable[k]=stable[k]+1 if free>=models[k]+64 else 0
                if stable[k]>=8:eligible.append(k)
            if eligible:break
            if i%120==0:report('Waiting',q,free)
            time.sleep(1)
        if not eligible:raise RuntimeError('No headroom for two hours')
        id=eligible[0]
        q.remove(id)
        if not launch(id):
            q.append(id)
            time.sleep(25)
    report('Complete',wanted)
if __name__=='__main__':main()
