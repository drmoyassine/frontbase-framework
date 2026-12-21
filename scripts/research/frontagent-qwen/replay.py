"""Offline checks for the archived FrontAgent CPU screen. No inference or downloads."""
import collections, hashlib, json, os, shutil, subprocess, tempfile
from pathlib import Path
from bench import prepare
from trial import grade
from check import lines, screen, trials, aggregate
from depth import clean, probe, probes, levels, webtasks
from adapt import schedule, signature

def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()

def more():
    for r in lines('adapt.jsonl'):
        q=next(q for q in schedule(r['arm'],offline=True) if q['id']==r['id'])
        assert r['sig']==signature(r['arm'],q,r['model'],r['ctx'],offline=True)
        assert r['source']==q['source'] and r['group']==q['group']
        assert r['thought']==(r['arm'] in ['extended','reserved'])
        assert (r['ok'],r['terminal'])==grade(q,r)
        yield r

def browser():
    qmap={q['id']:q for q in webtasks()}
    for r in lines('browser.jsonl'):
        assert r['threads']==6 and not r['thought']
        q=qmap[r['id']]
        assert r['group']==q['group'] and r['source']==q['source']
        assert r['sig']==digest(json.dumps([q['prompt'],r['model'],r['ctx'],r['id']],ensure_ascii=False,separators=(',',':')))
        ok,term=grade(q,r)
        yield dict(r,bank='browser',arm='copy' if q['group']=='copy' else 'brief',ok=ok,terminal=term)

def depth():
    seen=set()
    groups=collections.defaultdict(list)
    for r in lines('depth.jsonl'):
        m,c,t,i=r['model'],r['ctx'],r['target'],r['index']
        key=r.get('test','plain' if r.get('plain') else 'competing')
        k=m,c,key,t,i
        assert k not in seen
        seen.add(k)
        if t:
            assert t in levels(c)
            q=(clean if key=='plain' else probe)(t,i)
        else:
            q=next(q for test,j,q in probes(c,m) if test==key and i==j)
        assert digest(q['prompt'])==r['sig']
        assert r['stale']==('retired' in q and q['retired'] in r['answer'])
        assert not r['thought'] and r['prompt']<=c*.75 and grade(q,r)[0]==r['ok']
        groups[k[:-1]].append(r)
        yield dict(r,bank='depth',source=q.get('source',''))
    for k,rows in groups.items():
        print(*k,'n',len(rows),'ok',sum(r['ok'] for r in rows),'retired',sum(r['stale'] for r in rows),
              'input',max(r['prompt'] for r in rows),'prefill',max(r['prefill'] for r in rows),'free',min(r['free'] for r in rows))

def changes():
    meta=json.loads(Path('edits.json').read_text())
    assert len(set(meta['hash'].values()))==7
    assert [(a,b) for a,b,x,y in meta['heads']]==[('blk.12.ssm_a',12),('blk.13.ssm_a',4),('blk.14.ssm_a',7),('blk.14.ssm_a',9)]
    assert all(x*4096==y and x<0 for _,_,x,y in meta['heads'])
    for method in ['matched','direct','stockToDirect']:
        stats=[sum(w[method][k] for w in meta['weights'].values()) for k in ['retained','touched','other']]
        assert stats[1]==130188
        print(method,*stats)

def audit(data,depth_rows):
    counts=collections.Counter(r['bank'] for r in data)
    assert counts['adapt']==206 and counts['browser']==40
    follow=collections.Counter(r['arm'] for r in data if r['bank']=='adapt')
    assert follow==dict(recall=80,syntax=48,extended=6,reserved=8,examples=64)
    for m in ['stock','horizon']:
        cpu={r['id']:r for r in data if r['bank']=='screen' and r['model']==m and r['arm']=='brief'}
        web=[r for r in data if r['bank']=='browser' and r['model']==m and r['arm']=='brief']
        copies=[r for r in data if r['bank']=='browser' and r['model']==m and r['arm']=='copy']
        assert len(web)==16 and len(copies)==4
        print(m,'identical native and browser texts',sum(r['answer']==cpu[r['id']]['answer'] for r in web))
    assert counts['initial']==48 and counts['screen']==256 and counts['check']==16 and counts['public']==20
    for stage,size in [('initial',16),('screen',16),('check',16),('public',4)]:
        cells=collections.Counter((r['model'],r['arm']) for r in data if r['bank']==stage)
        assert set(cells.values())=={size}
    pairs=[('matched','p50'),('sham','direct'),('bfbase','bfedit'),('stock','horizon')]
    for control,edit in pairs:
        query=lambda label:{r['id']:r for r in data if r['model']==label and r['arm']=='force'}
        a,b=query(control),query(edit)
        assert a.keys()==b.keys() and len(a)==16
        for field in ['ok','terminal']:
            gains=[i for i in a if b[i][field] and not a[i][field]]
            losses=[i for i in a if a[i][field] and not b[i][field]]
            print(edit,field,'gained',gains,'lost',losses)
    assert {k for pair in pairs for k in pair}=={r['model'] for r in data if r['bank']=='screen'}
    for model in ('stock','p50','horizon'):
        rows=[r for r in depth_rows if r['model']==model]
        for ctx in (4096,8192,16384,32768):
            copies=[r for r in rows if r['ctx']==ctx and r['target']==96 and not r.get('plain')]
            assert len(copies)==4 or (copies and copies[-1]['stale'])
            assert len([r for r in rows if r['ctx']==ctx and r.get('test')=='transfer'])==(4 if ctx>4096 else 0)
        for plain in [False,True]:
            ladder=[r for r in rows if r['ctx']==32768 and r['target'] and bool(r.get('plain'))==plain]
            passed=[]
            for target in levels(32768):
                group=[r for r in ladder if r['target']==target]
                assert group
                if not all(r['ok'] and r['prefill']<=15000 for r in group):break
                assert len(group)==(4 if target==96 and not plain else 2)
                passed.append(group)
            print(model,'plain' if plain else 'competing','last two positions passing',
                  min(r['prompt'] for r in passed[-1]) if passed else None,
                  'last probe',max(r['prompt'] for r in ladder),max(r['prefill'] for r in group))
    print('copy errors',sum(not r['ok'] for r in depth_rows if r.get('test')!='transfer'))
    print('retired values',sum(r['stale'] for r in depth_rows))

def verify():
    if not __debug__:raise RuntimeError('Re-enable assertions')
    changes()
    prepare()
    subprocess.run(['node','ceiling.mjs'],check=True)
    data=[*screen(),*trials(),*more(),*browser()]
    aggregate(data)
    depth_rows=list(depth())
    rows=[*data,*depth_rows]
    audit(data,depth_rows)
    for r in rows:
        if r['bank']!='browser':assert r['cache']==0
        assert r['free']>=2550 and r['prompt']+r['tokens']<=r['ctx']
        assert not {'reasoning_content','reasoning','thought_text','messages'} & set(r)
        assert '<think>' not in r['answer'] and '</think>' not in r['answer']
        assert r['stop']=='stop' or not r['answer']
    print('all',len(rows),'scoped',sum(bool(r['source'] and r['source']!='single') for r in rows),'min free',min(r['free'] for r in rows))

def replay():
    here=Path(__file__).resolve().parent
    os.environ.setdefault('SOURCE_ROOT',str(here.parents[2]))
    before=Path.cwd()
    with tempfile.TemporaryDirectory(prefix='frontagent-replay-') as temp:
        for f in [here/'fixtures.mjs',here/'ceiling.mjs',here/'sample.json',here/'edits.json',*here.glob('*.jsonl')]:
            shutil.copyfile(f,Path(temp)/f.name)
        try:
            os.chdir(temp)
            verify()
        finally:
            os.chdir(before)
if __name__=='__main__':replay()
