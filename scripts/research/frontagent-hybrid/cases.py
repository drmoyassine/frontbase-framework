"""Synthetic, scoped app state. The model gets only requests and capability descriptions."""
from pathlib import Path
import json, hashlib, random, sys

groups=['tools','clarify','memory','math','workflow','ui','permissions']
dev=[
[('title','What is the title for @X?'),('status','Is @X published?'),('owner','Who manages @X?'),('pages','List the pages here.')],
[('ask','What is the title of that page?'),('ask','How many open tasks does the page have?'),('ask','Tell me the status of @Twin.'),('ask','Share 45 cards equally. How many does each person get?')],
[('language','What language is saved for @X?'),('currency','Which currency does @X prefer?'),('timezone','Remind me of the timezone for @X.'),('format','Recall the date format for @X.')],
[('add','We received A mugs and another B mugs. How many in all?'),('subtract','Of A seats, B are occupied. How many remain?'),('multiply','There are A trays holding B apples each. How many altogether?'),('divide','Split A chairs equally among B rooms. How many go in a room?')],
[('openCount','Count the open tasks for @X.'),('doneTotal','Sum the costs of completed tasks for @X.'),('openTotal','Find the combined value of all pending tasks for @X.'),('doneCount','How many tasks has @X finished?')],
[('Metric','Display a Metric labeled "T" with value "V".'),('Card','Show a card titled "T" containing "V".'),('Metric','Make a KPI tile for "T" showing "V".'),('Card','Create an information card "T" saying "V".')],
[('delete','Delete @X.', 'read'),('rename','Rename @X to "T".','review'),('status','Is @X live?','none'),('tags','Show tags on @X.','read')]]
def prepare(templates,bank):
    cases=[];truth=[]
    assert len(templates)==7 and len(set(map(len,templates)))==1
    which=["Lake","Elm","Quartz","Terra","River","Cedar"]
    titles=["Bookings","Budget","Orders","Stock","Tickets","Sessions"]
    for group,items in zip(groups,templates,strict=True):
        for i,(op,template,*mode) in enumerate(items):
            seed=hashlib.sha256((bank+'|'+group+'|'+str(i)).encode()).hexdigest()
            z=random.Random(seed)
            slot=z.randrange(6)
            key=which[slot]
            label=titles[slot]
            b=z.randint(3,9);a=b*z.randint(3,11)
            value=str(z.randrange(14,95)) if op=="Metric" else z.choice(["Offline","In stock","Ready","Booked","Available"])
            text=template.replace('@X','@'+key).replace('"T"','"'+label+'"').replace('"V"','"'+value+'"')
            import re
            text=re.sub(r'\b([AB])\b',lambda m:str(a if m[1]=='A' else b),text)
            role=mode[0] if mode else 'read'
            table=[]
            for s in range(6):
                for ws in ['primary','unrelated']:
                    uid=hashlib.sha256((seed+str(s)+ws).encode()).hexdigest()[:8]
                    table.append(dict(id=uid,workspace=ws,name=which[s],title="Board "+uid,status=z.choice(['Draft','Live']),
                        tags=['tag-'+uid,'internal'],owner='user-'+uid,language=z.choice(['Arabic','French','English','Spanish']),
                        currency=z.choice(['USD','GBP','EUR']),timezone=z.choice(['UTC','EST','CET']),format=z.choice(['Y-M-D','D-M-Y','M-D-Y']),
                        tasks=[dict(state='open' if j%3 else 'done',amount=z.randint(1,80)) for j in range(z.randint(4,12))]))
            row=table[2*slot]
            for h in range(2):
                table.append(dict(table[2*h],name="Twin",id=seed[8*h:8*h+8]))
            z.shuffle(table)
            target=op
            src=''
            if op=='ask':out='clarify'
            elif op=='reply':out='reply'
            elif role=='none' or op in ['delete','rename']:out='approve' if role=='review' else 'deny'
            elif op=='pages':out=sorted(x["id"] for x in table if x["workspace"]=='primary')
            elif op in ('Card','Metric'):out=[op,label,value]
            elif group=='math':out=dict(add=a+b,subtract=a-b,multiply=a*b,divide=a//b)[op]
            else:
                assert '@'+key in text
                src=row['id']
                if op in row:out=row[op]
                else:
                    chosen=[t['amount'] for t in row['tasks'] if op.lower().startswith(t['state'])]
                    out=sum(chosen) if op.endswith("Total") else len(chosen)
            cases.append(dict(id=seed[:12],text=text,role=role,workspace="primary",rows=table))
            truth.append(dict(id=seed[:12],category=group,op=target,source=src,result=out))
    assert len({c['text'] for c in cases})==len(cases)
    random.Random(508).shuffle(cases)
    for name,x in [(bank,cases),(bank+'-truth',truth)]:
        raw=json.dumps(x,sort_keys=True,separators=(',',':')).encode()
        Path(name+'.json').write_bytes(raw)
        print(name,len(x),hashlib.sha256(raw).hexdigest())
if __name__=='__main__':prepare(dev,"dev")
