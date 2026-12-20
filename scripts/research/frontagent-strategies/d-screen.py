"""Pilot choices, with separate keys. Inference gets no expected answer."""
from pathlib import Path
import json
import random
root=Path(__file__).resolve().parent
def write(bank,rows,seed):
    rng=random.Random(seed)
    inputs=[]
    keys={}
    for i,(kind,question,right,b,c,d,*other) in enumerate(rows):
        uid=bank+str(i).zfill(2)
        options=[right,b,c,d]
        rng.shuffle(options)
        assert len(set(options))==4
        inputs.append(dict(id=uid,kind=kind,text=question,options=options))
        keys[uid]=dict(expected=right,source=other[0] if other else '')
    (root/(bank+'.json')).write_text(json.dumps(inputs),encoding='utf8')
    (root/(bank+'-key.json')).write_text(json.dumps(keys),encoding='utf8')

rows=[
 ('sequence','A camera must be charged before calibration and calibrated before recording. It is charged. What action is next?', 'calibrate','charge','record','erase'),
 ('sequence','A floor must be washed, dried, then sealed. Washing and drying are done. Which step is next?', 'seal','wash','dry','wait'),
 ('analysis','At Maple, which resource has the larger shortfall relative to demand?\nA Maples: hinges need 21 and have 17, clips need 17 and have 16\nB Maple: hinges need 28 and have 26, clips need 19 and have 11', 'clips','hinges','same shortage','neither','B'),
 ('analysis','Which repair fits both conditions? Deadline 5 days and maximum cost 90. Quick takes 2 days for 100. Normal takes 4 days for 80. Slow takes 7 days for 60.', 'Normal','Quick','Slow','none'),
 ('deduction','Every green pass grants entry. Avery was admitted. What can be concluded about the color of the pass?', 'unknown','green','red','no pass'),
 ('deduction','An inspection is required for all rented vans. The white vehicle is a rented van. Which fact follows?', 'inspection required','inspection complete','rental ended','no inspection'),
 ('diagnosis','Why did the dispatch pause? The only log says dispatch paused. No error or cause is recorded.', 'cause unknown','disk full','bad address','no stock'),
 ('diagnosis','What is the earliest demonstrated cause? A tray jam stopped the feeder, which caused the line to halt. No evidence explains the jam.', 'tray jam','feeder stopped','operator mistake','poor maintenance'),
 ('inquiry','Deliver boxes by Friday. The address is known. The courier requires the address and parcel count. What should you ask?', 'how many boxes','what address','what deadline','no question'),
 ('inquiry','Translate this note to French. The note is attached and legible. Is any clarification essential?', 'none','which language','which file','which country'),
 ('divergent','Choose two genuinely different ways to reduce queue time without adding staff.', 'appointments and self checkout','appointments and bookings','hire staff and use shifts','recruit and hire'),
 ('divergent','Choose two distinct offline ways to distribute a notice without using a screen.', 'poster and spoken announcement','email and SMS','poster and printed poster','TV and tablet'),
 ('convergent','Pick the least expensive room for at least 30 people. Pine seats 24 at 15 credits, Elm seats 40 at 28, Oak seats 30 at 24.', 'Oak','Pine','Elm','no room'),
 ('convergent','Pick the fastest route without a toll. Blue takes 9 minutes with a toll. Red takes 12 minutes free. Yellow takes 16 minutes free.', 'Red','Blue','Yellow','tied'),
 ('analogy','A key opens a lock. Which item plays the same role as a key when entering an account?', 'password','screen','account','door'),
 ('analogy','A library catalog points to books. Which part of a cookbook points to recipes?', 'index','spoon','cover','ingredient'),
]
if __name__=='__main__':write('pilotD',rows,381)
