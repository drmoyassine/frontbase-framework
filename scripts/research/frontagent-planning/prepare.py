"""Recreate the historical input split from the independently replayed B.7 outputs."""
import json, hashlib
from pathlib import Path

root = Path(__file__).resolve().parent
rows = json.loads((root/'reference/outcomes.json').read_text(encoding='utf8'))
raw = [r for r in rows if 'op' in r and r['path']=='raw']
assert len(raw)==3520
for bank, source in [('pilot','A-screen'),('dev','A-tune')]:
    items = [dict(id=r['id'],text=r['text']) for r in raw if r['bank']==source]
    (root/f'{bank}.json').write_text(json.dumps(items),encoding='utf8')
# A deterministic paired transfer sample with 5 per category per later bank.
locked=[]
for group in range(4):
    for source in ('B2','B3','B4','B5'):
        pool = [r for r in raw if r['bank']==source and r['group']==group]
        sample = sorted(pool,key=lambda r: hashlib.sha256(('b8-v1'+r['id']).encode()).digest())[:5]
        locked.extend(dict(id=r['id'],text=r['text']) for r in sample)
assert len(locked)==80
(root/'transfer.json').write_text(json.dumps(locked),encoding='utf8')
print('Transfer SHA256',hashlib.sha256((root/'transfer.json').read_bytes()).hexdigest())
