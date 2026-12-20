"""A new paired screen, selected after observing the diagnosis group. Never pool with freshD."""
import json
from pathlib import Path
import random

root=Path(__file__).resolve().parent
contexts=[
    ('The labeler stopped because its belt stopped turning.','The report confirms a torn belt caused the stoppage.','a torn belt','a power loss','a blocked feeder'),
    ('An invoice failed to arrive because the mail bounced.','The provider confirmed the mailbox was full, causing the bounce.','a full mailbox','an invalid domain','a network fault'),
    ('The museum closed early because the gallery flooded.','An inspection confirmed that a cracked pipe caused the flood.','a cracked pipe','an open window','a roof leak'),
    ('A shipment was returned because the scanner rejected its tag.','The scanner log confirmed an expired tag caused the rejection.','an expired tag','a dirty lens','a damaged tag'),
    ('A live event was postponed because the stage lost power.','An electrician confirmed a severed cable caused the outage.','a severed cable','a flat battery','a power cut downtown'),
    ('The batch spoiled because the room became too hot.','The report traced the excess heat to a heater stuck on.','a stuck heater','direct sunlight','insulation damage'),
]
cues={
    'direct':'',
    'chain':'Trace the cause backward one link at a time, asking why up to five times. Stop at the first unsupported link. ',
    'branches':'Check each proposed explanation against the observations. Reject possibilities that the evidence cannot distinguish. ',
}
items=[]
keys={}
rng=random.Random(23518)
for i,(event,observation,target,b,c) in enumerate(contexts):
    options=[target,b,c,'not established']
    rng.shuffle(options)
    for present in [bool(i%2),not bool(i%2)]:
        kind='supported' if present else 'missing'
        evidence=observation if present else 'The report contains no other observations.'
        question=f'{event} {evidence} Which of these underlying causes is established?'
        arms=list(cues)
        pivot=(i+int(present))%3
        for arm in arms[pivot:]+arms[:pivot]:
            uid=f'{i}-{kind}-{arm}'
            items.append(dict(id=uid,kind='diagnosis',text=cues[arm]+question,options=options))
            keys[uid]=dict(expected=target if present else 'not established',source='',arm=arm,group=kind)
(root/'causes.json').write_text(json.dumps(items),encoding='utf8')
(root/'causes-key.json').write_text(json.dumps(keys),encoding='utf8')
