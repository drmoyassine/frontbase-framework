"""Check Q.5 experiment identity, request caps, source isolation and recorded grades offline."""
import collections
import json
import os
import shutil
import subprocess
import statistics
import tempfile
from pathlib import Path
from bench import prepare
from extended import ANCHORS, WINDOWS, jobs, digest

MODELS=('stock','p50','horizon')
FIELDS=set('stop tokens deltas reason_deltas first ms prompt prefill answer_hash model ctx arm cap temp force id source group sig ok terminal free'.split())

def nested(row):
    # A stopped sequence with identical sampling and no forced ending has one
    # observed length. Earlier caps cannot turn an unfinished response into a pass.
    assert row['arm']=='sample'
    return tuple(row['ok'] and row['stop']=='stop' and row['tokens']<=limit for limit in WINDOWS[row['ctx']])

def validate(row,task,metadata):
    assert set(row)==FIELDS
    assert all(row[k]==v for k,v in metadata.items())
    assert row['source']==task['source'] and row['group']==task['group']
    assert (row['reason_deltas']>0)==(row['arm']!='direct')
    assert row['reason_deltas']<=row['deltas']
    assert row['free']>=2550 and row['ms']>=row['prefill']
    if row['first'] is not None:assert row['first']<=row['ms']
    assert row['stop'] in ('cycle','time','length','stop')
    if row['stop'] in ('stop','length'):
        assert 0<row['tokens']<=row['cap'] and row['prompt']+row['cap']<=row['ctx']
        if row['stop']=='length':assert row['tokens']==row['cap']
    if row['stop']!='stop':
        assert not row['ok'] and not row['terminal'] and row['answer_hash']==digest('')
    if row['stop']=='time':assert row['ms']>=180000
    if row['ok']:assert row['terminal'] and row['first'] is not None
    if task['group'] not in ('one','two'):assert row['terminal']==row['ok']
    if row['answer_hash']==digest(task['expected']):assert row['ok']
    assert len(row['answer_hash'])==64
    int(row['answer_hash'],16)

def report(rows):
    by=collections.defaultdict(list)
    for r in rows:
        if r['id'] not in ANCHORS:continue
        by[r['ctx'],r['model'],r['arm']].append(r)
    for k,g in by.items():
        exact=sum(r['ok'] for r in g)
        term=sum(r['terminal'] for r in g)
        stops=collections.Counter(r['stop'] for r in g)
        passing=[sum(cell) for cell in zip(*(nested(r) for r in g))] if k[2]=='sample' else '-'
        print(*k,'n',len(g),'exact',exact,'expanded',term,'median_ms',round(statistics.median(r['ms'] for r in g)),
              dict(stops),'nested exact',passing)
    expanded=[r for r in rows if r['model']=='horizon' and r['arm']=='reserve' and r['ctx']==4096 and not r['id'].startswith('field-')]
    for variant in ('original','named'):
        result={r['id']:r for r in expanded if not r['id'].startswith('named-')}
        if variant=='named':
            for r in expanded:
                if r['id'].startswith('named-'):result[r['id'][6:]]=r
        print(variant,'Horizon bounded',len(result),'exact',sum(r['ok'] for r in result.values()),
              'expanded',sum(r['terminal'] for r in result.values()),
              'median ms',round(statistics.median(r['ms'] for r in result.values())))
        for group in ('one','two','missing','record'):
            part=[r for r in result.values() if r['group']==group]
            print(group,sum(r['ok'] for r in part),'/',len(part),'missed',[r['id'] for r in part if not r['ok']])
    for model,arm in [*( (m,'direct') for m in MODELS ),('horizon','reserve')]:
        for prefix in ('c','named-c','field-c','field-f'):
            part=[r for r in rows if r['arm']==arm and r['model']==model and r['group']=='record' and r['id'].startswith(prefix)]
            if part:
                print(model,arm,prefix,len(part),sum(r['ok'] for r in part),'exact',
                      [r['id'] for r in part if not r['ok']], 'median_ms',round(statistics.median(r['ms'] for r in part)))
    for group in sorted(set(r['group'] for r in rows)):
        part=[r for r in rows if r['group']==group]
        print(group,sum(r['ok'] for r in part),'/',len(part),'repeated observations')
    print('saved observations',len(rows),'scoped',sum(bool(r['source']) for r in rows),
          'lowest recorded free MiB',min(r['free'] for r in rows))
    print('largest completed response',max((r['tokens'] for r in rows if r['stop']=='stop'),default=0))

def inspect(rows,complete=True):
    seen=set()
    for row in rows:
        assert row['sig'] not in seen and row['model'] in MODELS
        seen.add(row['sig'])
        task,job,_=next(jobs(f"{row['model']}:{row['ctx']}:{row['id']}:{row['arm']}"))
        validate(row,task,job)
    if complete:
        for ctx in WINDOWS:
            for model in MODELS:
                assert any(r['model']==model and r['ctx']==ctx for r in rows)
                for item in ANCHORS:
                    series=[r for r in rows if r['model']==model and r['id']==item and r['arm']=='sample']
                    if not any(r['ctx']==ctx for r in series):
                        prev=[r for r in series if r['ctx']<ctx]
                        assert len(prev)>=2 and all(r['stop'] in ('time','cycle') for r in prev[-2:])
        assert sum(r['arm']=='reserve' and r['id'] in ANCHORS for r in rows)==12
        assert sum(r['arm']=='greedy' for r in rows)==4
        required={j['sig'] for _,j,_ in jobs('horizon:4096:pairs:reserve')}
        assert len(required)==21 and required<=seen
        fields={j['sig'] for _,j,_ in jobs('horizon:4096:fields:reserve+direct')}
        assert len(fields)==16 and fields<=seen
        lookups={j['sig'] for m in MODELS for _,j,_ in jobs(m+':4096:lookups:direct')}
        assert len(lookups)==48 and lookups<=seen
        assert next(jobs('horizon:4096:c07:sample'))[1]['sig'] in seen
        assert all(r['ctx']==4096 for r in rows if r['arm']!='sample')
        for m in MODELS[1:]:
            for item in ANCHORS:
                kept=[r for r in rows if r['model']==m and r['arm']=='sample' and r['ctx']>=8192 and r['id']==item]
                print(m,item,'windows',len(kept),'distinct outcomes',
                      len({(r['stop'],r['tokens'],r['answer_hash']) for r in kept}))
    report(rows)

def main():
    if not __debug__:raise RuntimeError('Enable assertions')
    here=Path(__file__).resolve().parent
    before=Path.cwd()
    os.environ.setdefault('SOURCE_ROOT',str(here.parents[2]))
    rows=list(map(json.loads,(here/'extended.jsonl').read_text().splitlines()))
    with tempfile.TemporaryDirectory(prefix='qwen-extended-') as tmp:
        for name in ['edits.json','fixtures.mjs','label.mjs','fields.mjs']:
            shutil.copyfile(here/name,Path(tmp)/name)
        try:
            os.chdir(tmp)
            prepare()
            subprocess.run(["node","label.mjs"],check=True)
            subprocess.run(['node','fields.mjs'],check=True)
            inspect(rows)
        finally:
            os.chdir(before)
if __name__=='__main__':main()
