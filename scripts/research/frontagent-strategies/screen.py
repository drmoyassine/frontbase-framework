"""Frozen English development screen. Keys never enter model inputs."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent
items = []
keys = {}

def case(group, text, result, value=None, source='', pair=''):
    uid = f'c{len(items):02}'
    items.append(dict(id=uid, kind='lookup' if group=='record' else 'math', text=text))
    keys[uid] = dict(group=group, expected=result, value=value, source=source, pair=pair)

case('one','A raft brought 34 crates. A barge delivered another 17. How many crates arrived?', '+',51)
case('one','There are 13 cartons with 17 mugs each. How many mugs altogether?', '*',221)
case('one','A courier covers 12 miles per hour for 4 hours. What distance in miles?', '*',48,pair='rate')
case('one','At the fair we sold 54 prints for 9 credits each. What was the revenue?', '*',486,pair='price')
case('two','At the clinic we earned 160 credits per shift for 20 shifts and paid a single fee of 5 credits. What amount remains?', '*-',3195,pair='fee')
case('two','At the clinic we earned 17 credits per shift for 7 shifts and paid a single fee of 9 credits. What amount remains?', '*-',110,pair='fee')
case('two','We stack 14 white and 8 black tiles in each crate. How many tiles in 6 crates?', '+*',132)
case('two','Set aside part of 125 tokens by keeping 20. Split the rest evenly among 7 players. How many each?', '-/',15)
case('missing','A courier carries 12 parcels for 4 hours. What distance in miles?', '?',pair='rate')
case('missing','At the fair we sold 54 prints in 9 minutes. What was the revenue?', '?',pair='price')
case('missing','A store offers 7 desks at 24 credits each plus a delivery fee of 10. What is the sales tax?', '?')
case('missing','How much do the cartons at Juniper weigh in total?\nA June: 15 cartons weighing 2 kilograms each\nB Juniper: 15 cartons containing 2 folders each','?',source='B')
case('record','What is the current status at Rock?\nA Rock: Previous pending, current closed\nB Rocky: Previous closed, current open','closed',source='A')
case('record','What is the current status at Cove?\nA Coventry: Current pending, previous closed\nB Cove: Current open, previous pending','open',source='B')
case('record','What is the previous status at Gold?\nA Golden: Previous closed, current pending\nB Gold: Previous pending, current open','pending',source='B')
case('record','What is the current status at Ash?\nA Ash: Previous open, current pending\nB Ashford: Previous open, current pending','pending',source='A')

assert len(keys)==16
(root/'screen.json').write_text(json.dumps(items),encoding='utf8')
(root/'screen-key.json').write_text(json.dumps(keys),encoding='utf8')
