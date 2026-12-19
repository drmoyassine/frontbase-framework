"""Replay from the Frontbase repository root. All temporary files stay in a scratch directory."""
from pathlib import Path
import csv,hashlib,json,os,shutil,subprocess as sp,sys,tempfile
import banks,analyze
root=Path.cwd()
src=Path(__file__).resolve().parent
anchor='bf519176319fadd9cb546b9817239e70bef69dca'
tree='0be31f98a799b8cf503fef8cadd43ccca603e1a2'
files=['actions.mjs','roles.mjs','binding.mjs','route.py','axes.py','serial.py','catalog.json','extended.json']
def sha(f):
    return hashlib.sha256(f.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
def copy_candidate(tmp):
    # Check the pinned tree and actual files, including when replayed in a shallow clone.
    folder='scripts/research/frontagent-hybrid'
    if (root/'.git').exists():
        assert sp.check_output(['git','rev-parse','HEAD:'+folder],text=True).strip()==tree
    hashes=json.loads((src/'frozen.json').read_text())
    for file in files:
        f=root/folder/file
        assert sha(f)==hashes[file],str(f)
        shutil.copy(f,tmp)
def pack(tmp,output):
    routes=json.loads((tmp/'input-axes.json').read_text())
    with output.open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['id','pick','first','second','third','elapsed_ms'])
        for key,item in routes.items():
            w.writerow([key,item['pick'],*item['order'],round(item['elapsed'],3)])
def unpack(tmp):
    data={}
    with (src/'nominations.csv').open() as f:
        for r in csv.DictReader(f):
            assert r['id'] not in data
            data[r['id']]=dict(pick=r['pick'],order=[r['first'],r['second'],r['third']],elapsed=float(r['elapsed_ms']))
    (tmp/'input-axes.json').write_text(json.dumps(data))
def node(script,tmp):
    sp.run(['node',str(tmp/script),str(tmp)],cwd=root,check=True)
def verify(tmp):
    rows=json.loads((tmp/'outcomes.json').read_text())
    cat=[r for r in rows if r['bank']=='catalog']
    raw=[r for r in rows if r['bank']!='catalog' and r['path']=='raw']
    selected=[r for r in rows if r['path']=='isolated']
    main=[r for r in raw if not r['source']]+selected
    assert len(raw)==3520 and len(main)==3520 and len(selected)==1044
    assert all(x['sourceFinal']==x['source'] for x in selected)
    assert len({x['text'] for x in raw})==len(raw)
    assert len(cat)==93 and all(x['liveExact'] and x['liveReply'] for x in cat)
    assert all(x['sourceFinal']!='wrong-page' for x in rows)
    assert all(x['trace']==[] or x['trace'] in [['integerArithmetic'],['pages_list']] for x in rows)
    assert all(not x['wrong'] and x['liveCalls']==[] for x in cat if x['mode']=='control')
    assert all(len({x['opFinal'] for x in cat if x['mode']==q['mode'] and x['text']==q['text']})==1 for q in cat)
    old={x['case']:x for x in csv.DictReader(open(root/'scripts/research/frontagent-minilm/final.csv'))}
    regress=[x for x in main if x['bank']=='B2' and old[x['index']]['stock']==x['op'] and x['baseline']!=x['op']]
    assert len(regress)==15
    print('B2 regressions recovered',sum(r['correct'] for r in regress),'of',len(regress))
    failures=[r for r in main if r['previous'] is False]
    print('Earlier misses corrected',sum(r['correct'] for r in failures),'of',len(failures))
    # A successful replay and a qualifying result are separate conditions.
    for mode,grouped,key,score in [('raw',raw,'group','correct'),('with isolation',main,'group','correct'),('catalog',cat,'category','routeOk')]:
        meets=True
        for group in sorted({x[key] for x in grouped}):
            subset=[r for r in grouped if r[key]==group]
            if sum(r[score] for r in subset)<.95*len(subset):meets=False
        wrong=sum(r['wrong'] for r in grouped)
        print(mode,'threshold',meets,'wrong sources',wrong,'qualified',meets and wrong==0)
    report={p:sha(tmp/p) for p in ['input.json','answers.json','results.csv','catalog.csv']}
    assert json.loads((src/'expected.json').read_text())==report
    print('Verified case and outcome hashes')
def main():
    if not __debug__:raise SystemExit('Enable Python assertions')
    with tempfile.TemporaryDirectory() as temp:
        tmp=Path(temp)
        copy_candidate(tmp)
        for name in ['judge.mjs','prepare.mjs','live.jsonl']:shutil.copy(src/name,tmp)
        (tmp/'prior.json').write_text(json.dumps(banks.build(root,src)))
        node('prepare.mjs',tmp)
        if '--measure' in sys.argv:
            env=dict(os.environ,OMP_NUM_THREADS='1',MKL_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1')
            sp.run([sys.executable,'-B','serial.py','axes.py:input'],cwd=tmp,check=True,env=env)
            pack(tmp,tmp/'new.csv')
            new=list(csv.reader(open(tmp/'new.csv')))
            recorded=list(csv.reader(open(src/'nominations.csv')))
            assert [r[:-1] for r in new]==[r[:-1] for r in recorded]
        else:unpack(tmp)
        node('judge.mjs',tmp)
        analyze.run(tmp)
        verify(tmp)
        if '--export' in sys.argv:
            dest=Path(sys.argv[sys.argv.index('--export')+1])
            dest.mkdir(parents=True,exist_ok=False)
            for name in ['results.csv','catalog.csv','outcomes.json']:shutil.copy(tmp/name,dest)
if __name__=='__main__':main()
