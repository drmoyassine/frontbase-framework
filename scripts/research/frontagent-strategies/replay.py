"""Reconstruct the development benchmarks from the Frontbase repository root."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess as sp
import sys
import tempfile

base=Path(__file__).resolve().parent
data=['screen','screen-web','pilotD','freshD','dialogue','visual','causes','browserD']

def run(*args):
    sp.run([str(x) for x in args],check=True)

def verify(folder,name):
    for row in (base/(name+'.sha256')).read_text().splitlines():
        digest,item=row.split()
        # The pilot implementation is retained as baseline.mjs. The extended
        # dispatcher imports it unchanged for the two original conditions.
        if name=='pilotD' and item=='strategies.mjs':
            item='baseline.mjs'
        file=folder/item
        content=file.read_bytes().replace(b'\r\n',b'\n')
        # These generators had one extra final LF when the original bank was frozen.
        if item in ('causes.py','d-screen.py'):
            content+=b'\n'
        assert hashlib.sha256(content).hexdigest()==digest, file

def prepare(tmp):
    for path in [*base.glob('*.mjs'),*base.glob('*.py')]:
        shutil.copy(path,tmp)
    for script in ('screen','d-screen','d-fresh','causes'):
        run(sys.executable,'-B',tmp/(script+'.py'))
    for key in ('','-key'):
        shutil.copy(tmp/f'screen{key}.json',tmp/f'screen-web{key}.json')
        shutil.copy(tmp/f'freshD{key}.json',tmp/f'browserD{key}.json')
    for name in ('screen','pilotD','freshD','causes'):
        verify(tmp,name)
    verify(base,'supplement')
    run('node',tmp/'grade.mjs','screen','check')
    run('node',tmp/'policy.test.mjs')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--export',type=Path)
    parser.add_argument('--measure',action='store_true')
    parser.add_argument('--resume-from',type=Path,help='Copy only trial logs from an interrupted measurement')
    opt=parser.parse_args()
    if opt.resume_from and not opt.measure:
        parser.error('--resume-from requires --measure')
    if not __debug__ or (opt.measure and not opt.export):
        raise SystemExit('Keep assertions enabled. Supply a new --export directory for fresh trials.')
    with tempfile.TemporaryDirectory() as work:
        tmp=Path(work)
        if opt.export:
            opt.export.mkdir()
            tmp=opt.export.resolve()
        prepare(tmp)
        if opt.measure:
            shutil.copy(base.parent/'frontagent-hybrid/launch.mjs',tmp)
            os.environ.update(WSP_MODELS=os.environ['B_MODELS'],GOMAXPROCS='2',RAYON_NUM_THREADS='2')
            # Copy only responses into a new folder. All code and prompts
            # come from this checkout, never the interrupted run.
            expected={'screen':32,'screen-web':32,'pilotD':32,'freshD':160,
                      'dialogue':16,'visual':16,'causes':36,'browserD':80}
            jobs=[('screen','c2'),('screen-web','c2'),('pilotD','direct-cued'),
                  ('freshD','direct-cued-text-guided'),('dialogue','blind'),
                  ('visual','ground'),('causes','text'),('browserD','text-guided')]
            for bank,mode in jobs:
                browser=bank in ('screen-web','browserD')
                if opt.resume_from:
                    file=opt.resume_from/(bank+'.jsonl')
                    if file.exists():
                        logs=list(map(json.loads,file.read_text(encoding='utf8').splitlines()))
                        assert all((r.get('engine') is None if browser else r.get('engine')=='cpp-b13513') for r in logs)
                        assert len(logs)==len({(r['id'],r['phase']) for r in logs})<=expected[bank]
                        (tmp/file.name).write_text(''.join(json.dumps(r)+'\n' for r in logs),encoding='utf8')
                        if len(logs)==expected[bank]:
                            continue
                os.environ['NEEDED']='3650' if browser else '3550' if bank=='visual' else '3130'
                run(sys.executable,'-B',tmp/'quiet.py')
                if browser:
                    run('node','--expose-gc',tmp/'launch.mjs',Path(os.environ['B_MODELS'])/'lfm350.gguf',bank,mode)
                else:
                    run('node',tmp/'native.mjs',bank,mode)
        else:
            verify(base,'records')
            for name in data:
                shutil.copy(base/(name+'.jsonl'),tmp)
            shutil.copy(base/'ratings.json',tmp)
        for name in data:
            rows=list(map(json.loads,(tmp/(name+'.jsonl')).read_text(encoding='utf8').splitlines()))
            assert len(rows)==len({(r['id'],r['phase']) for r in rows}), name
            for r in rows:
                if name in ('screen-web','browserD'):
                    assert 'engine' not in r
                else:
                    assert r['engine']=='cpp-b13513'
                assert r['prompt']+r['cache']<=3072 and r['tokens']>0
        for bank in ('screen','screen-web'):
            print(bank,flush=True)
            run('node',tmp/'grade.mjs',bank,'2')
        def decisions(bank):
            return {(r['id'],r['phase']):r['pick'] for r in map(json.loads,(tmp/(bank+'.jsonl')).read_text().splitlines())}
        a,b=decisions('screen'),decisions('screen-web')
        assert a.keys()==b.keys()
        print('Common choices across engines',sum(a[k]==b[k] for k in a),'of',len(a),flush=True)
        run('node',tmp/'grade-d.mjs','pilotD','direct-cued')
        run('node',tmp/'grade-d.mjs','freshD','direct-cued-text-guided')
        run('node',tmp/'grade-d.mjs','causes','text')
        run('node',tmp/'grade-d.mjs','browserD','text-guided')
        records,web=decisions('freshD'),decisions('browserD')
        print('D browser and native agreement',sum(records[k]==v for k,v in web.items()),'of',len(web),flush=True)
        native={ (r['id'],r['phase']):r for r in map(json.loads,(tmp/'freshD.jsonl').read_text().splitlines()) }
        keys=json.loads((tmp/'freshD-key.json').read_text())
        different=[]
        for r in map(json.loads,(tmp/'browserD.jsonl').read_text().splitlines()):
            other=native[r['id'],r['phase']]
            assert other['hash']==r['hash']
            if r['pick']!=other['pick']:
                key=keys[r['id']]
                different.append((r['id'],r['phase'],key['source'],other['pick']==key['expected'],r['pick']==key['expected']))
        print('Different choices (item, phase, source, native correct, browser correct)',different,flush=True)
        # The graders already enforce row identity. Independently report answer
        # accuracy on only the fixtures that actually have competing records.
        for bank in ('screen','screen-web','pilotD','freshD','browserD'):
            items={q['id']:q for q in json.loads((tmp/(bank+'.json')).read_text())}
            key=json.loads((tmp/(bank+'-key.json')).read_text())
            by_phase={}
            for (qid,phase),pick in decisions(bank).items():
                if not key[qid]['source']:
                    continue
                if phase in ('direct','cued'):
                    pick=items[qid]['options']['ABCD'.index(pick)]
                # C's only sourced arithmetic fixture requires abstention.
                if items[qid]['kind']=='math':
                    assert key[qid]['expected']=='?'
                by_phase.setdefault(phase,[]).append(pick==key[qid]['expected'])
            print('Sourced answers',bank,{p:(sum(v),len(v)) for p,v in by_phase.items()},flush=True)
        run('node',tmp/'audit.mjs')
        run('node',tmp/'supplement.mjs','--score','dialogue',*([] if opt.measure else ['--rate']))
        run('node',tmp/'supplement.mjs','--score','visual')
        print('Replay verified. This exit status only checks reproduction and invariants.')
if __name__=='__main__':
    main()
