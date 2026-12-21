"""Paired diagnostic. No pooled pass across categories, profiles or repeated templates."""
from pathlib import Path
from collections import Counter
import statistics as st, math,json,csv
def run(dir):
    data=json.loads((dir/'outcomes.json').read_text())
    cat=[x for x in data if x['bank']=='catalog']
    raw=[x for x in data if x['bank']!='catalog' and x['path']=='raw']
    isolated={(x['bank'],x['index']):x for x in data if x['path']=='isolated'}
    main=[isolated.get((x['bank'],x['index']),x) for x in raw]
    assert len(main)==len(raw)==3520 and len(isolated)==1044 and len(cat)==93
    assert len({(x['bank'],x['index']) for x in main})==3520
    def score(rows):
        return [sum(r['correct'] for r in rows if r['group']==k) for k in range(4)]
    def size(rows):
        return [sum(x['group']==k for x in rows) for k in range(4)]
    def paired(rows):
        return [sum(r['previous']==b and r['correct']==c for r in rows) for b,c in [(True,True),(False,True),(True,False),(False,False)]]
    def counts(rows,key):
        return sum(bool(r[key]) for r in rows)
    print('Raw',score(raw),size(raw),'wrong',counts(raw,'wrong'),'unresolved references',counts(raw,'missingSource'))
    print('With existing isolation',score(main),size(main),'wrong',counts(main,'wrong'),'unique inputs',len(set(x['text'] for x in raw)))
    groups={k:[r for r in main if r['bank']==k] for k in dict.fromkeys(x['bank'] for x in main)}
    for k,g in groups.items():
        print(k,score(g),size(g),'total',counts(g,'correct'),'paired',paired(g),'unwanted',counts(g,'unwanted'))
    past=[r for r in main if r['previous'] is not None]
    print('Earlier score available',len(past),paired(past))
    for g in range(4):
        rows=[x for x in main if x['group']==g]
        print('Category',g,paired(rows),'states',Counter(x['disposition'] for x in rows),
              'noncalculator dispatches',sum(bool(x['trace']) and x['disposition']!='calculate' for x in rows),
              'incorrect calculations',sum(x['disposition']=='calculate' and not x['correct'] for x in rows),
              'ask intentional',sum(x['bound']=='ask' for x in rows))
    def p(a,f):return sorted(a)[math.ceil(len(a)*f)-1]
    def describe(rows,k):
        a=[x[k] for x in rows]
        return [round(st.median(a),2),round(p(a,.95),2)]
    print('component ms',describe(main,'ms'))
    for profile in ['nano','mini','vision']:
        rows=[x for x in cat if x['profile']==profile]
        print(profile,'real exact',counts(rows,'liveExact'),'real replies',counts(rows,'liveReply'),'first ms',describe(rows,'liveTime'),'component ms',describe(rows,'ms'))
        for c in ['social','chat','tool']:
            a=[x for x in rows if x['category']==c]
            print(c,len(a),*[counts(a,k) for k in ['liveReply','callOk','routeOk','unwanted','wrong']])
    print('Profile parity',sum(len({x['opFinal'] for x in cat if (x['mode'],x['text'])==(r['mode'],r['text'])})==1 for r in cat[:31]))
    print('Catalog liveExact liveReply callOk routeOk unwanted wrong',*[counts(cat,k) for k in ['liveExact','liveReply','callOk','routeOk','unwanted','wrong']])
    for r in cat[:31]:
        if not r['routeOk'] or r['category']=='tool': print(r['mode'],r['text'],r['pick'],r['opFinal'],r['disposition'],r['routeOk'])
    print('Live reply misses',[(x['profile'],x['mode'],x['text']) for x in cat if not x['liveReply']])
    print('wrong',counts(data,'wrong'))
    records=[]
    for r in main:
        records.append([r[k] for k in ['bank','index','group','op','baseline','pick','bound','opFinal','disposition','value','actual','source','sourceFinal','wrong','correct','unwanted']])
    with (dir/'results.csv').open('w',encoding='utf8',newline='') as out:
        w=csv.writer(out,lineterminator='\n')
        w.writerow('bank id group key prior nomination bound action disposition expected observed source selected wrong correct unwanted'.split());w.writerows(records)
    with (dir/'catalog.csv').open('w',encoding='utf8',newline='') as out:
        w=csv.writer(out,lineterminator='\n')
        columns='profile mode category text expected liveExact liveReply liveTime pick bound disposition routeOk callOk wrong unwanted'.split()
        w.writerow(columns)
        for x in cat:w.writerow([x.get(k,'') for k in columns])
if __name__=='__main__':run(Path.cwd())
