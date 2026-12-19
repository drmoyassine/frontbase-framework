"""Five new tasks per strategy. Manually keyed independently of the runner."""
import runpy
from pathlib import Path
write=runpy.run_path(str(Path(__file__).with_name('d-screen.py')))['write']
rows=[
 ('sequence','A proof must be reviewed before it can be signed, and signed before release. It was reviewed. What comes next?', 'sign','review','release','archive'),
 ('sequence','Install the lining after measuring and before sealing. The only completed step is measuring. What now?', 'install lining','measure','seal','ship'),
 ('sequence','A device is boxed only after testing. A label is applied before testing. The label is now applied. What should happen next?', 'test device','box device','apply label','discard device'),
 ('sequence','A case requires inspection and payment before closing. Payment is complete. What is still required?', 'inspection','closing','payment','reopening'),
 ('sequence','Load after cleaning. Start after loading. All compartments have been cleaned and loaded. What follows?', 'start','load','clean','stop'),
 ('analysis','Which item at Mint is further below target?\nA Mint: cups 15 of 20, pens 17 of 28\nB Minton: cups 10 of 30, pens 9 of 10','pens','cups','tie','both at target','A'),
 ('analysis','Choose the material with a mass below 5 kg and a length above 4 m. Steel weighs 8 kg and is 7 m. Foam weighs 2 kg and is 3 m. Wood weighs 4 kg and is 6 m.', 'Wood','Foam','Steel','none'),
 ('analysis','A box must fit at least 18 items and be reusable. Red holds 20 but is disposable. Black holds 16 and is reusable. Which qualifies?', 'neither','Red','Black','both'),
 ('analysis','Which line at Pier has higher spare capacity?\nA Piers: West used 9 of 30, East used 19 of 20\nB Pier: West used 13 of 15, East used 21 of 27', 'East','West','tie','unknown','B'),
 ('analysis','One workshop completes 18 of 24 jobs. Another completes 14 of 20. Compare the numbers of unfinished jobs.', 'equal','first has more','second has more','unknown'),
 ('deduction','If a locker is reserved its indicator lights up. The indicator is dark and works correctly. Is the locker reserved?', 'no','yes','cannot tell','both'),
 ('deduction','Only team members may enter. Jo is a member. Does the rule alone establish that Jo has entered?', 'unknown','definitely entered','entry prohibited','definitely stayed out'),
 ('deduction','No frozen items may go into the dry cabinet. The sample is frozen. Where is it forbidden?', 'dry cabinet','freezer','anywhere','no restriction'),
 ('deduction','All visitors need badges. Everyone who needs a badge must sign in. Lee is visiting. What follows?', 'Lee must sign in','Lee signed in','Lee is staff','Lee needs no badge'),
 ('deduction','Whenever a parcel is tracked it has a reference. Parcel K has a reference. Is K necessarily tracked?', 'not established','yes','definitely untracked','reference missing'),
 ('diagnosis','The sensor logged no power. A broken cable disconnected the battery, which removed power. The cable damage is unexplained. Earliest supported cause?', 'broken cable','power loss','deliberate sabotage','battery defect'),
 ('diagnosis','At Dew, why was the service interrupted?\nA Dewar: Planned shutdown confirmed\nB Dew: Router failure or an upstream outage could explain it. No diagnostic can distinguish them.', 'unresolved','planned shutdown','router failure','upstream outage','B'),
 ('diagnosis','A pump stopped after a breaker tripped. A technician confirmed a short circuit triggered that breaker. What is the deepest supported cause?', 'short circuit','breaker trip','pump stop','bad installation'),
 ('diagnosis','A dashboard stopped updating. The only source is a screenshot showing yesterday’s date. What caused this?', 'unknown','network failure','bad cache','broken sensor'),
 ('diagnosis','The bell was silent because its wire was cut. Why was the wire cut? No further investigation was done.', 'unknown','bad weather','intentional damage','age'),
 ('inquiry','The user asks for an invoice copy and provides the invoice ID. The system needs only that ID. What other detail is required?', 'none','phone number','billing address','invoice date'),
 ('inquiry','A reservation needs a room and date. The user picked Tuesday but has not chosen a room. What is the single useful question?', 'which room','which date','which city','no question'),
 ('inquiry','The order form requires a size and quantity. The request says 8 shirts, size unknown. What is missing?', 'size','quantity','price','nothing'),
 ('inquiry','An export needs a file format and a table. Both CSV and the Orders table are specified. What do you ask for?', 'nothing','file format','table','password'),
 ('inquiry','A pickup booking needs a street and time. The street is present. What should you clarify?', 'pickup time','street','name','no clarification'),

 ('divergent','Select two distinct ways to teach a route without reading printed words.', 'spoken directions and a picture map','printed notes and labels','talk and oral speech','written route and printed route'),
 ('divergent','Select two different ways to get visitor feedback without internet access.', 'paper ballot and interview','web form and interview','ballot and paper form','email and web form'),
 ('divergent','Pick two different methods of reducing paper use.', 'digital receipts and two sided printing','paper copies and paper bills','digital files and digital documents','single sided and more copies'),
 ('divergent','Choose two distinct ways to cool a room without electrical appliances.', 'shading and opening windows','fan and shade','curtains and blinds','fan and air conditioner'),
 ('divergent','Choose two different ways to identify a bag without relying on color.', 'raised symbol and name tag','blue ribbon and name tag','red and yellow','owner name and name label'),
 ('convergent','For 6 guests pick the cheapest option that fits. A booth fits 5 at 12. A table fits 6 at 18. A room fits 8 at 26.', 'table','booth','room','none'),
 ('convergent','Pick the longest valid rental under 30 coins. Cars allow 4 hours at 20, boats 6 hours at 40 and bikes 5 hours at 22.', 'bikes','boats','cars','none'),
 ('convergent','Pick the lowest mass among waterproof packs. Gray is 9 kg and waterproof, tan is 5 kg and porous, green is 7 kg and waterproof.', 'green','tan','gray','unknown'),
 ('convergent','Pick the closest stop with shelter. Hill is 2 km away and uncovered. Port is 7 km away with shelter. Field is 4 km away with shelter.', 'Field','Port','Hill','none'),
 ('convergent','Maximize storage without exceeding 50 coins. Basic has 4 GB at 20. Pro has 10 GB at 70. Plus has 8 GB at 45.', 'Plus','Pro','Basic','none'),
 ('analogy','A thermometer measures temperature. What measures distance in the same way?', 'ruler','calendar','clock','kettle'),
 ('analogy','A librarian organizes books. What does a curator organize in a museum?', 'exhibits','visitors','opening hours','buildings'),
 ('analogy','A seed grows into a tree. What does a caterpillar become?', 'butterfly','cocoon forever','leaf','seed'),
 ('analogy','A train runs on rails. Which surface plays a similar role for cars?', 'road','wheel','engine','ticket'),
 ('analogy','A map explains its symbols in a legend. What explains unfamiliar words in a textbook?', 'glossary','title','author','page number'),
]
assert len(rows)==40
write('freshD',rows,3812)
