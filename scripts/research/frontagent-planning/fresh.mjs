// Authored for B.8, never used as prompt demonstrations. Keep keys out of the browser.
import {writeFileSync} from 'node:fs';
import {name} from './plan.mjs';

const rows=[];
function add(group,text,operators,value,source=''){
    rows.push({id:'f'+rows.length,text,group,op:name(operators),value,source});
}
const singles=[
 ['A raft brought 34 crates. A barge delivered another 17. How many crates arrived?','+',51],
 ['The first archive stores 72 films and the second 19. Count all films.','+',91],
 ['Two classes have 36 and 29 pupils respectively. What is the combined enrollment?','+',65],
 ['I hiked 23 miles on Monday and 15 on Wednesday. How far in total?','+',38],
 ['My credit was 62 tokens before a deposit of 14 tokens. What is my new balance?','+',76],
 ['The print shop made 134 posters and rejected 28. How many passed?','-',106],
 ['From 86 reserved cabins, 15 bookings were cancelled. How many are still booked?','-',71],
 ['A parcel was 97 grams before losing 16 grams of packaging. What is its unpacked mass?','-',81],
 ['Out of 48 lanterns, 11 failed to light. How many lit?','-',37],
 ['Of the 112 guests invited, 25 could not attend. How many attended?','-',87],
 ['Mount 12 lights on each of 8 trusses. How many lights do I need?','*',96],
 ['Each badge costs 17 credits. How many credits for 5 badges?','*',85],
 ['A pond is 23 meters wide by 11 meters long. Find its rectangular area.','*',253],
 ['A tap pours 13 liters a minute for 6 minutes. What volume did it dispense?','*',78],
 ['There are 9 bundles containing 21 reeds apiece. Give the reed count.','*',189],
 ['Seat 98 participants equally at 7 tables. How many at each table?','/',14],
 ['A roll of 96 meters is cut into 8 identical strips. Find the length of one strip.','/',12],
 ['A crew earns 144 tokens for 12 identical shifts. What is the rate per shift?','/',12],
 ['Package 154 cartridges in sets of 11. How many full sets?','/',14],
 ['There are 84 pears shared evenly by 6 siblings. How many does each receive?','/',14],
];
for(const args of singles)add(0,...args);
const multi=[
 ['A cafe fills 8 shelves with 14 flasks per shelf and displays another 9 near the door. How many on display?','*+',121],
 ['Charge 26 credits a day for 5 days plus a single fee of 18. What is the entire charge?','*+',148],
 ['A courier makes 15 trips with 8 bags per trip and delivers 7 additional bags. How many bags?','*+',127],
 ['A lab fills 9 racks with 13 vials apiece. Then 21 vials break. How many are intact?','*-',96],
 ['Tickets cost 19 credits each. I buy 6 tickets with a total rebate of 16 credits. How much do I pay?','*-',98],
 ['A farmer picks 24 plums a day for 4 days then sells 33 plums. How many remain?','*-',63],
 ['Every box contains 16 blue tokens and 11 red tokens. Count all tokens in 5 boxes.','+*',135],
 ['Per session a class runs 7 laps and walks 4 laps. How many laps over 9 sessions?','+*',99],
 ['One batch needs 38 grams of salt and 12 grams of sugar. What mass do 6 batches require?','+*',300],
 ['A pot has 92 coins. Keep 20 and split the remainder equally among 8 winners. How many each?','-/',9],
 ['From 177 sheets discard 9 damaged ones. Share the usable sheets equally among 12 people. What does each get?','-/',14],
 ['Reserve part of a shipment of 155 bolts by setting aside 23. Pack the rest evenly into 11 cartons. How many bolts per carton?','-/',12],
 ['Teams scored 36, 11 and 27 points. What is the combined score?','++',74],
 ['First 41 travelers boarded, then 17 more, then another 8. How many boarded?','++',66],
 ['Load 7 cases, each holding 9 trays of 4 rolls. Give the total rolls.','**',252],
 ['A cuboid has dimensions 12 by 5 by 3 meters. Find its volume in cubic meters.','**',180],
 ['A wallet contained 123 credits. I spent 38 on supplies and 16 on lunch. What remains?','--',69],
 ['From 94 saplings we lost 15 to cold and then 17 to drought. How many survived?','--',62],
 ['Combine 44 and 28 liters. Divide the mixture into 9 equal tanks. How many liters per tank?','+/',8],
 ['The store got 37 silver and 47 gold clasps. Divide them all evenly among 7 desks. How many per desk?','+/',12],
];
for(const args of multi)add(1,...args);
// Similar names, reversed rows, coincident answers and identical distractor quantities.
for(const [i,[ask,data,other,op,value]] of [
 ['How many seals at Ash?', '12 adults and 8 pups','18 adults and 2 pups','+',20],
 ['How many rooms does Bay have?', '17 suites and 34 singles','34 suites and 12 singles','+',51],
 ['Total enrollment at Kin?', '43 juniors plus 39 seniors','39 juniors plus 43 seniors','+',82],
 ['Combined number of jobs at Elm?', '63 paid and 15 unpaid jobs','15 paid and 13 unpaid jobs','+',78],
 ['Count all jars at Fox.', '19 large jars and 7 small jars','19 large jars and 8 small jars','+',26],
 ['How many umbrellas remain at Fir?', '47 umbrellas, 19 sold','47 umbrellas, 21 sold','-',28],
 ['How many seats are free at Rio?', '83 seats, 54 occupied','92 seats, 63 occupied','-',29],
 ['What is left at Fen?', '156 units, 73 dispatched','156 units, 71 dispatched','-',83],
 ['How many plates survived at Oak?', '44 plates, 18 broken','44 plates, 12 broken','-',26],
 ['How many bulbs are on at Art?', '26 bulbs, 11 switched off','36 bulbs, 11 switched off','-',15],
 ['Total buttons at Sun?', '13 cards of 8 buttons','8 cards of 13 buttons','*',104],
 ['Count the bottles at Lea.', '9 crates with 6 bottles each','9 crates with 11 bottles each','*',54],
 ['How many chairs at Rey?', '23 rows with 8 chairs each','23 rows with 5 chairs each','*',184],
 ['What is the total cost at Glen?', '12 tickets at 19 credits apiece','19 tickets at 11 credits apiece','*',228],
 ['How many spoons at Pen?', '15 packs of 8 spoons','15 packs of 9 spoons','*',120],
 ['How many per drawer at Red?', '78 keys distributed evenly across 6 drawers','91 keys distributed evenly across 7 drawers','/',13],
 ['What is the price per tray at Ore?', '112 credits for 8 identical trays','112 credits for 7 identical trays','/',14],
 ['How many pages per file at Brae?', '156 pages split equally into 12 files','108 pages split equally into 12 files','/',13],
 ['How many per pile at Ten?', '128 discs in 8 equal piles','128 discs in 4 equal piles','/',16],
 ['How many per team at Star?', '90 players on 5 equal teams','90 players on 6 equal teams','/',18],
].entries()){
    const label=ask.match(/\b[A-Z][a-z]+(?=[?.]| have)/)[0];
    const target=i%4===1||i%4===2?'A':'B';
    const lines=[ask,...['A','B'].map(id=>id===target?id+' '+label+': '+data:id+' '+label+'ton: '+other)];
    add(2,lines.join('\n'),op,value,target);
}
for(const question of [
    'The library bought 14 shelves. How many books can they hold?',
    'A van traveled for 6 hours. How many miles did it cover?',
    'I sold 37 tickets. How much money did I earn?',
    'The bottles have equal capacity. There are 12 of them. How many liters do they hold?',
    'We started with 92 samples and discarded some. How many remain?',
    'The event has 81 guests. The number of tables is unknown. How many guests per table?',
    'A blanket is 7 feet wide. What is its area?',
    'There were 28 apples in the blue bin. Count the apples in the yellow bin.',
    'From 42 units I kept an unspecified portion and divided the rest between 3 people. How many per person?',
    'During 9 shifts our station processed 63 applications. How many credits did we collect?',
    'Our stage has 7 rows with 13 seats each. How many seats are occupied?',
    'I bought 8 jars and 6 bottles. What was the total price?',
    'A train carried 114 passengers for 3 hours. How many kilometers did it travel?',
    'I have 34 envelopes and 17 stamps. How many letters were mailed?',
    'The tank holds 93 liters. After 7 minutes of pumping, how much is still inside?',
    'A book has 24 chapters and 360 pages. How many words are there?',
    'We sold 11 large cakes and 19 small cakes. What was the total revenue?',
    'A ship carried 32 boxes of 17 toys each. How much did the cargo weigh?',
    'Three runners finished 16, 22 and 19 laps. How many meters did they cover together?',
    'A store offers 7 desks at 24 credits each plus a delivery fee of 10. What is the sales tax?',
])add(3,question,'?',null);
for(const [file,contents] of [['fresh',rows.map(({id,text})=>({id,text}))],['fresh-key',rows]]){
    writeFileSync(new URL(file+'.json',import.meta.url),JSON.stringify(contents));
}
