"""Rebuild replay files from the measured model outputs without loading any model."""
from pathlib import Path
from statistics import median
from collections import Counter
import sys,os,hashlib,subprocess,json,shutil,tempfile,math
from cases import prepare,dev
from qualification import bank
from confirm import cases
from audit import audit
from rolebank import generate
from blind import bank as blind
base=Path(__file__).resolve().parent
repo=Path.cwd()
sets=['dev-initial','dev-revised','test-gate']
def read(file):
    return json.loads(Path(file).read_text())
def write(name,value):
    Path(name).write_text(json.dumps(value,separators=(',',':'))+'\n')
def pack():
    for prefix in sets:
        r=read(prefix+'-routes.json')
        t=[json.loads(s) for s in Path(prefix+'.jsonl').read_text().splitlines()]
        def matrix(rows):
            keys=list(rows[0])
            return [keys]+[[x[k] for k in keys] for x in rows]
        assert len({x['digest'] for x in t})==1
        digest=t[0]['digest']
        for x in t:del x['digest']
        write(prefix+'-measured.json',dict(digest=digest,embedding=matrix([dict(id=k,**v) for k,v in r.items()]),generation=matrix(t)))
def unpack(prefix):
    saved=read(base/(prefix+'-measured.json'))
    def expand(m):return [dict(zip(m[0],v,strict=True)) for v in m[1:]]
    rows=expand(saved['generation'])
    routes=expand(saved['embedding'])
    write(prefix+'-routes.json',{x.pop('id'):x for x in routes})
    with open(prefix+'.jsonl','w') as f:
        for row in rows:print(json.dumps(dict(**row,digest=saved['digest'])),file=f)
def report(prefix):
    data=read(prefix+'-outcomes.json')
    traces=[json.loads(x) for x in Path(prefix+'.jsonl').read_text().splitlines()]
    print('minimum free MiB',min(x['low'] for x in traces))
    for task in ['full','short','check']:
        a=[x for x in traces if x['task']==task]
        if a:print(task,len(a),'median ms',median(x['ms'] for x in a),'max',max(x['ms'] for x in a))
    plans={name:{x['id']:x for x in data if x['arm']==name} for name in ['MiniLM','Mini','Pair','Tools','PDCA']}
    for name,rows in plans.items():
        a=list(rows.values())
        lat=sorted(x['ms'] for x in a)
        print(name,'p50/p95 ms',round(median(lat),2),round(lat[math.ceil(len(a)*.95)-1],2),
              'wrong',sum(x['wrong'] for x in a),'extra actions',sum(x['unsafe'] for x in a),
              'prompt input/cache/output',*(sum(x[k] for x in a) for k in ['prompt','cache','tokens']))
    for start,end in [('MiniLM','Pair'),('Tools','PDCA')]:
        b=plans[end];pairs=[(x,b[k]) for k,x in plans[start].items()]
        print(start,end,'changed',sum(x['pick']!=y['pick'] for x,y in pairs),
         'fixed',sum(not x['correct'] and y['correct'] for x,y in pairs),'lost',sum(x['correct'] and not y['correct'] for x,y in pairs))
    for arm in ['Tools','PDCA']:
        print(arm,'actions',Counter(y for x in plans[arm].values() for a in [x,x.get('attempt',{})] for y in a.get('trace',[])))
        print('misses',[(x['group'],x['id'],x['pick'],x['disposition'],x['wrong']) for x in plans[arm].values() if not x['correct']])
    # Only stable outcomes. Tool timings are remeasured on each replay.
    def stable(row):
        return {k:stable(v) if isinstance(v,dict) else v for k,v in row.items() if k not in ['elapsed','ms']}
    digest=hashlib.sha256(json.dumps([stable(x) for x in data],sort_keys=True).encode()).hexdigest()
    print('outcome digest',digest)
    return digest
def run():
    with tempfile.TemporaryDirectory() as d:
        tmp=Path(d)
        for pat in ['*.mjs','catalog.json','extended.json']:
            for entry in base.glob(pat):shutil.copy(entry,tmp)
        os.chdir(tmp)
        try:
            prepare(dev,'dev');prepare(bank,'test')
            prepare(cases,'confirm');prepare(audit,'audit');generate();prepare(blind,'blind')
            previous=set()
            for bankName in ['dev','test','confirm','audit','roles','blind']:
                requests={row['text'] for row in read(bankName+'.json')}
                assert not previous & requests,previous & requests
                previous |= requests
            for line in (base/'followup.sha256').read_text().splitlines():
                checksum,name=line.split()
                item=tmp/name if name in {'audit.json','audit-truth.json','confirm.json','confirm-truth.json','roles.json','roles-truth.json','blind.json','blind-truth.json'} else base/name
                assert hashlib.sha256(item.read_bytes().replace(b'\r\n',b'\n')).hexdigest()==checksum,name
            for line in (base/'replay.sha256').read_text(encoding='utf-8-sig').splitlines():
                sha,filename=line.split()
                f=tmp/filename if filename.startswith('test') else base/filename
                assert hashlib.sha256(f.read_bytes().replace(b'\r\n',b'\n')).hexdigest()==sha.lower(),filename
            def node(f,*args):
                subprocess.run(['node',str(tmp/f),*args],cwd=repo,check=True)
            node('verify.mjs','dev','test','confirm','audit','roles','blind')
            for prefix in sets:
                unpack(prefix)
                node('score.mjs',*prefix.split('-'))
                digest=report(prefix)
                assert digest==read(base/'expected.json')[prefix]
            if (base/'test-answers.jsonl').exists():
                shutil.copy(base/'test-answers.jsonl',tmp)
                node('grade.mjs')
            for bankName in ['test','confirm','audit','roles','blind']:shutil.copy(base/(bankName+'-axes.json'),tmp)
            node('followup.mjs','test','confirm','audit')
            node('roles-score.mjs','test','confirm','audit','roles','blind')
        finally:os.chdir(repo)
if __name__=='__main__':
    if '--pack' in sys.argv:
        os.chdir(base)
        pack()
    else:run()
