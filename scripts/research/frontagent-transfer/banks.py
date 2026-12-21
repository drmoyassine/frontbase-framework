"""Read only the synthetic archives. Validate old case IDs, categories, labels and prior decisions."""
from pathlib import Path
import json,csv
def build(root,base):
    root=root/'scripts'/'research'
    def table(name):
        return list(csv.DictReader(open(root/('frontagent-'+name+'.csv'),encoding='utf-8-sig')))
    def load(path):
        return [json.loads(s) for s in path.read_text(encoding='utf8').splitlines()]
    rows=[]
    for i,x in enumerate(table('wsp/paired')):
        rows.append(['Aplus',x['case'],i//100,x['question'],x['expected'],int(x['expected_value']) if x['expected_value'] else None,x['scoped_row'],x['stock']])
    original=load(base/'legacy.jsonl')
    for tag,filename,field in [('B','budget/decisions','calibrated'),('B1','coverage/transfer-result','guard_short'),
           ('B1c','coverage/checkset-match','cold'),('B2','minilm/final','stronger'),('B3','minilm-optimization/reserved','candidate_pick')]:
        for i,(case,r) in enumerate(zip([x for x in original if x[0]==tag],table(filename),strict=True)):
            assert case[1]==r.get('case',case[1]) and case[2]==int(r['group'])
            assert case[4]==r['truth'] and case[6]==r.get('expected_source',r.get('expected',''))
            rows.append(case+[r[field]])
    data={x['id']:x for x in load(root/'frontagent-candidates/questions.jsonl')}
    for tag,filename,field in [('B4','minilm-goals/corrected/results','stock_pick'),
        ('B5','candidates/test-results','steps3'),('B5c','candidates/confirm-results','steps3')]:
        for r in table(filename):
            x=data[r['case']]
            assert x['key']==r['truth'] and x['source']==r['expected']
            rows.append([tag,x['id'],int(r['group']),x['text'],x['key'],x['value'],x['source'],r[field]])
    assert len(rows)==3120,len(rows)
    return rows
if __name__=='__main__':
    import os
    Path('prior.json').write_text(json.dumps(build(Path(os.environ['SOURCE_ROOT']),Path.cwd())))
