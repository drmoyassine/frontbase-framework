"""Separate status from aggregation, with matching grants and a second blind cohort."""
import json,re,time,sys
from pathlib import Path
bank=sys.argv[1]
sys.argv=[sys.argv[0],bank,'axes']
from route import data,embed,free,np,out

# Example utterances for canonical operations plus lexical evidence. No answer keys.
features={
'open':('open|pending|outstanding|unfinished|incomplete|unresolved|remaining|active|yet to|not done|not completed|not finished|still to|left to|unpaid|backlog',
        ['items not yet completed','pending work remains open','unfinished activity']),
'done':('done|closed|completed|finished|resolved|complete|delivered|settled|paid',
        ['work that has been completed','finished and closed items','jobs already done']),
'Count':('count|number|many|tally|quantity|amount of tasks',
         ['number of items','count of tasks','how many jobs are there']),
'Total':('worth|price|costs?|values?|bill|sum|charges?|fees?|amounts?|money|spend|expenses?|much|revenue|dollars?|budget|payments?|balances?',
         ['what is the total cost','sum of values','total worth or price of jobs']),
'add':('plus|sum|another|more|extra|gained|gain|deposited|additional|combined|added|together|both',
      ['We had 9 of one kind and 3 of a different kind. How many together?', 'We started with 9, then another 3 arrived. How many now?', 'Combine two amounts of 9 and 3.']),
'subtract':('minus|difference|reduce|remove|remaining|left|remain|lost|returned|cancelled|taken|used|sold|spent|gave|away|decrease|fewer|less',
      ['Reduce 9 by 3', 'What is the difference between 9 and 3?', 'There were 9 and I gave back 3. How many are left?', 'We lost 3 from the original 9. How many do we still have?']),
'multiply':('times|apiece|each|rows|packs|contain|containing|product|multiply|of \\d+ each',
      ['9 teams with 3 members in each. How many people in total?', 'One ticket costs 9, how much for 3 tickets?', '9 per object for 3 objects. What is the total?']),
'divide':('split|equally|evenly|identical|price for one|per person|divide|divided|distribute|uniformly|equal|one unit|unit price|one costs|how \\w+ is one|per \\w+\\?|share',
      ['Split 9 into 3 equal groups. How much in each group?', '9 coins purchased 3 units. How much for a single unit?', 'What is 9 divided by 3?'])}
protos={k:np.stack([embed(s)[0] for s in v[1]]) for k,v in features.items()}
def score(keys,s):
    q=embed(s)[0]
    result={}
    for key in keys:
        hits=list(re.finditer(r'\b(?:'+features[key][0]+r')\b',s))
        weights=sum(1+0.45*hit.group().count(' ') for hit in hits)
        if key=='multiply' and 'per ' in s and 'per ' not in re.split(r'[.?!]',s.strip('?!'))[-1]:weights+=1
        if key=='divide' and re.search(r'\bper \w+\??$',s):weights+=1
        result[key]=round(float((protos[key]@q).max())+0.34*min(weights,2.5),4)
    return sorted(result,key=result.get,reverse=True),result
def choose(text,order):
    op=order[0]
    s=re.sub(r'@\w+','',text.lower())
    if len(re.findall(r'"[^"]+"',s))==2 and '@' not in text:
        ui=[x for x in order if x in ('Card','Metric')]
        if ui:return ui[0],{}
    if '@' in text and 'status' in order and re.search(r'\b(live|draft|publication|published|unpublished)\b',s) and not re.search(r'\b(title|owner|rename|tags)\b',s):
        return 'status',{}
    if op in ['openCount','doneCount','openTotal','doneTotal'] and '@' in text:
        state,scores=score(['open','done'],s)
        agg,totals=score(['Count','Total'],s)
        return state[0]+agg[0],dict(**scores,**totals)
    if len(re.findall(r'\b\d+\b',s))==2 and '"' not in text and '@' not in text and set(order)&{'add','subtract','multiply','divide'}:
        choices,values=score(['add','subtract','multiply','divide'],re.sub(r'\d+',lambda m: '9' if m.start()==re.search(r'\d+',s).start() else '3',s))
        return choices[0],values
    return op,{}
low=free()
for x in data:
    low=min(free(),low)
    assert low>2200,'RAM guard'
    t=time.perf_counter()
    r=out[x['id']]
    r['pick'],r['features']=choose(x['text'],r['order'])
    r['elapsed']=r['ms']+round((time.perf_counter()-t)*1000,2)
print('minimum available',low)
Path(bank+'-axes.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
