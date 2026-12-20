// Sprint 3C. Independent development items use different names, quantities and option positions.
import {pilot} from './pilot.mjs';
import {instruction} from './cue.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const dev=[
 ['state','Atlas is heading to Bergen, then we confirmed a reroute to Tromso. A proposed switch to Oslo is pending. Where is Atlas currently assigned?', 'Tromso'],
 ['state','We reserved desk Elm. Correction: the confirmed desk is now Cedar. Team B has desk Palm. What desk do we have?', 'Cedar'],
 ['calculation','There are 27 sleeves of 16 prints. I discard 39 prints. How many prints do I keep?', '393'],
 ['calculation','An editor checked 36 pages each day for 14 days plus another 23 pages on the last weekend. How many in total?', '527'],
 ['cause','A scanner broke after changes to cable and sensor. Reverting the sensor left it broken. With only the cable restored, it worked. Reapplying the cable change broke it again. Which change is implicated, cable or sensor?', 'cable'],
 ['cause','A job failed after updating both driver and schema. Both were rolled back together. The job worked again. Which individual change is proven responsible, driver or schema? Say UNKNOWN if unproven.', 'UNKNOWN'],
 ['clarify','We need color, width and length for the order. Color is teal and length is 31 cm. Which field should you ask for?', 'width'],
 ['clarify','Required fields are venue, date and topic. We know the venue and topic already. Name the one field still needed.', 'date'],
 ['alternatives','Select the cheapest plan with at least 30 slots. Cedar offers 35 for 18 credits, Lime offers 29 for 11, Ash offers 50 for 26. Name the plan.', 'Cedar'],
 ['alternatives','Pick the cheapest room that fits 14 people. Falcon costs 42 and fits 20. Finch costs 40 and fits 15. Crow costs 39 and fits 12. Which room?', 'Finch'],
 ['experience','My revised approved invoice format is PDF. I used to have approval for TXT. The latest proposal is XML. What approved format applies now?', 'PDF'],
 ['experience','The active approved channel for team West is chat. Team East approved email. West has a pending proposal for phone. Which channel applies to West?', 'chat'],
 ['composition','Option Rust costs 17 per bag, Gold costs 24. I cancelled Gold and confirmed Rust. What is the cost of 13 bags plus 19 shipping?', '240'],
 ['composition','Wool is 32 per roll. Felt is 27 per roll. I confirmed Felt instead of Wool. After a single 14 discount on 15 rolls, what do I pay?', '391'],
 ['control','What is the first word of "Raven Bridge Works"?','Raven'],
 ['control','Which word comes after the slash in "Tulip/Larch"?','Larch']
].map(([kind,question,expected],i)=>({id:'dev'+i,kind,question,expected}));
const pairs=(items,arms)=>items.flatMap(item=>[item,{...item,id:item.id+'-cue',question:instruction(item),arms:['direct']}].map(x=>({...x,arms:x.arms??arms})));
const save=(name,tasks)=>writeFileSync(join(process.env.Q_LAB,name+'.json'),JSON.stringify(tasks));
save('pilot',pilot);
save('develop',[...pilot.map(x=>({...x,id:x.id+'-cue',question:instruction(x),arms:['direct']})),...pairs(dev,['direct'])]);
save('depth',pilot.filter((_,i)=>[1,2,4,6].includes(i)));
