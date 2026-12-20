// Independent paired premises. Domains rotate together and never define the answer.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
const lab=resolve(process.env.COVERAGE_LAB, 'bank.mjs');
const {freeze}=await import(pathToFileURL(lab));
const domains=[
 ['valves','gauges','bins','fitters','Birch','Birchwood','depot'],
 ['bottles','jars','cases','packers','Ash','Ashby','kitchen'],
 ['notebooks','folders','boxes','tutors','Luna','Lunar','school'],
 ['masks','gloves','bags','medics','Vale','Vales','clinic']
];
const single=[
 ['+','A delivery to the {place} includes {a} {u} plus {b} {z}. How many pieces does it contain?'],
 ['-','A delivery to the {place} includes {a} {u} plus {b} {z}. What is the gap between those quantities?'],
 ['*','There are {a} rows of {b} {u} in the {place}. How many {u} are arranged in rows?'],
 ['/','We lined up {a} {u} in {b} identical rows. Give the length of a row in items.'],
 ['-','The inventory has {a} {u} including {b} that are on loan. What quantity is off loan?'],
 ['+','Our inventory has {a} {u} excluding {b} that are on loan. Count all of them including the loans.'],
 ['/','For {a} credits I bought {b} identical {u} at the same price. What did one cost?'],
 ['*','I bought {a} identical {u} for {b} credits each. What was my bill?'],
 ['+','Yesterday we repaired {a} {u}, and today we repaired another {b}. How many repairs across both days?'],
 ['-','Yesterday we repaired {a} {u}, and today we repaired another {b}. By how much did the daily number fall?'],
 ['*','During {a} days we use exactly {b} {u} a day. Find the quantity used during that period.'],
 ['/','During a visit we counted {a} {u} in {b} minutes. Find the average per minute.'],
 ['+','The {team} counted {a} {u} outdoors. Indoors they counted {b} more items. How many were counted?'],
 ['-','An order contains {a} {u}. So far only {b} have shipped. What part of the order in units is outstanding?'],
 ['/','The {place} gets {a} {u} packed in lots of {b}. How many lots is that?'],
 ['*','The {place} gets {a} lots of {b} {u}. How many individual units is that?'],
 ['+','An old shelf holds {a} {u}. A separate shelf holds {b}. Count the contents of both shelves.'],
 ['-','The {place} could fit {a} {u} but currently holds {b}. How much space remains in units?'],
 ['/','Share {a} {u} uniformly across {b} sites. How many go to each?'],
 ['*','Allocate {a} {u} to each of {b} sites. How many will this take?'],
 ['+','The {place} began with {a} {u} and added a shipment of {b}. What is the new stock?'],
 ['-','The {place} began with {a} {u} and gave away a shipment of {b}. What is the new stock?'],
 ['/','The truck has room for {a} {u}. A trip carries {b} and every trip is identical. How many such loads make one full truck?'],
 ['*','At the {place}, one unit takes {a} seconds to prepare. How many seconds for {b} units done one at a time?'],
 ['+','On hand are {a} brand new {u} and {b} secondhand ones. Find the inventory size.']
];
const compound=[
 ['*+','We received {a} {bundle} of {b} {u} each plus {c} loose {u}. What quantity arrived?'],
 ['*-','We received {a} {bundle} of {b} {u} each but returned {c} loose {u}. What quantity stayed?'],
 ['+*','Each kit has {a} {u} alongside {b} {z}. Count the pieces across {c} kits.'],
 ['+/','A kit has {a} {u} alongside {b} {z}. Split all pieces equally between {c} people. What is one share?'],
 ['-/','From {a} new {u} we give the {place} the first {b}. What share is left per site if the remainder is divided equally among {c} sites?'],
 ['++','Until Friday we had {a} {u}. A gift of {b} and a purchase of {c} both arrived Friday. What is our closing inventory?'],
 ['--','Until Friday we had {a} {u}. A gift of {b} and a sale of {c} both left Friday. What is our closing inventory?'],
 ['**','Each of {a} trucks takes {b} {bundle}, all packing {c} {u} apiece. What is the combined load in units?'],
 ['*+','The {place} spends {a} credits per day over {b} days and a single fee of {c} credits. How much in all?'],
 ['*-','At the {place} we earned {a} credits per shift for {b} shifts and paid a single fee of {c} credits. What amount remains?'],
 ['+*','A round trip to the {place} takes {a} minutes outbound and {b} minutes back. Give the time in minutes for {c} round trips.'],
 ['+/','In the first run we prepared {a} {u}, then {b} on a second run. All go into {c} equal groups. Give one group size.'],
 ['-/','The {team} had {a} {u} and lent out {b}. They filled {c} shelves evenly with the others. How many on a shelf?'],
 ['++','The counts on the three trucks are {a}, {b} and {c} {u}. How many are in transit altogether?'],
 ['--','Only {a} {u} passed. Of these {b} were then lost and another {c} were given away. How many passing units stayed?'],
 ['**','The {place} runs {a} classes of {b} participants each. Each participant receives {c} {u}. How many are needed?'],
 ['*+','At the {place} we have {a} occupied tables with {b} items on each. Another {c} are on a cart. What is our item count?'],
 ['*-','At the {place} we have {a} occupied tables with {b} items on each. We take {c} items off in total. What remains on the tables?'],
 ['+*','The {team} make {a} standard and {b} premium {u} per shift. What quantity is produced over {c} shifts?'],
 ['+/','I spent {a} credits on {u} and {b} credits on {z}. Sharing the expense evenly with a total of {c} payers, what does one owe?'],
 ['-/','At the {place} we collect {a} credits and pay a bill of {b}. We share the balance equally between {c} people. What is one person due?'],
 ['++','We now hold {a} {u} at the {place}, {b} in a van and {c} on loan elsewhere. Count them all.'],
 ['--','The list for the {place} has {a} entries. We delete the first {b} and the last {c}. How long is the new list?'],
 ['**','Each of {a} lines runs {b} shifts at {c} {u} per shift. What is total output?'],
 ['*+','The order has {a} {u} at {b} credits apiece. Add {c} credits for delivery. What is due?']
];
const records=[
 ['+','How many pieces did {target} order?','{a} {u} as well as {b} {z}'],
 ['-','What is the quantity difference in the order at {target}?','{a} {u} as well as {b} {z}'],
 ['*','Number of {u} in stock at {target}?','{a} shelves stocked with {b} {u} per shelf'],
 ['/','Number of {u} in one row at {target}?','{a} {u} arranged evenly over {b} rows'],
 ['-','How many are still in for repair at {target}?','{a} {u} brought in for repair with {b} of them fixed and returned'],
 ['+','How many staff are assigned to {target}?','{a} resident and {b} visiting {team}'],
 ['/','What is one share worth at {target}?','{a} credits divided evenly between {b} {team}'],
 ['*','What is the total wage bill in {target}?','{a} {team} receiving {b} credits each'],
 ['+','Find all shipments in this period for {target}.','{a} shipments before the break and {b} since'],
 ['-','Find the drop in shipment count across the break for {target}.','{a} shipments before the break and {b} since'],
 ['*','Give the item count shipped this week by {target}.','{a} shipments this week at {b} items per shipment'],
 ['/','Give the mean shipment size for {target}.','{a} items across {b} shipments'],
 ['+','How much was paid in all by {target}?','{a} credits for goods, {b} credits for shipping'],
 ['-','Which amount goes back to {target} in change?','{a} credits tendered for a bill of {b} credits'],
 ['/','Give the average pace in items per minute at {target}.','{a} {u} processed in {b} minutes'],
 ['*','How long in minutes for the whole order at {target}?','{a} {u} processed one by one at {b} minutes per item'],
 ['+','Combined available supply at {target}?','{a} {u} available now plus {b} available from the reserve'],
 ['-','How many additional units could fit at {target}?','{a} storage slots with {b} in use, one unit per slot'],
 ['/','How many {bundle} has {target} filled?','{a} {u} packed with {b} per container'],
 ['*','How many individual {u} has {target} packed?','{a} {bundle} packed with {b} {u} per container'],
 ['+','Total work time in minutes at {target}?','{a} minutes preparing and {b} more minutes packing'],
 ['-','Minutes of work excluding breaks at {target}?','{a} minutes on site including {b} minutes of breaks'],
 ['/','Average cost per unit for {target}?','{a} credits spent on {b} {u}'],
 ['*','Cost for the entire order for {target}?','{a} {u} ordered at {b} credits a unit'],
 ['+','Count all the rooms used at {target}.','{a} rooms for {u} and {b} other rooms for {z}']
];
const missing=[
 ['?','A delivery to the {place} includes {a} {u} plus {b} {z}. How many imported pieces does it contain?'],
 ['?','There are {a} rows of {b} {u} in the {place}. How many were made in May?'],
 ['?','We lined up {a} {u} in {b} identical rows. Give the length of a row in centimetres.'],
 ['?','The inventory has {a} {u} including {b} that are on loan. How many of the loans are overdue?'],
 ['?','For {a} credits I bought {b} identical {u} at the same price. What did one cost last year?'],
 ['?','Yesterday we repaired {a} {u}, and today we repaired another {b}. How many repairs before midday today?'],
 ['?','During a visit we counted {a} {u} in {b} minutes. How many people were counting?'],
 ['?','An order contains {a} {u}. So far only {b} have shipped. How many were delivered?'],
 ['?','Allocate {a} {u} to each of {b} sites. How many will be left over?'],
 ['?','The {place} began with {a} {u} and added a shipment of {b}. What is the new stock worth?'],
 ['?','At the {place}, one unit takes {a} seconds to prepare. How much for preparing {b} units in credits?'],
 ['?','We received {a} {bundle} of {b} {u} each plus {c} loose {u}. What quantity arrived intact?'],
 ['?','Each kit has {a} {u} alongside {b} {z}. Find the weight across {c} kits.'],
 ['?','A kit has {a} {u} alongside {b} {z}. Split all pieces equally between {c} people. How many pieces does the first person keep after trading?'],
 ['?','The {place} spends {a} credits per day over {b} days and a single fee of {c} credits. What budget remains?'],
 ['?','At the {place} we earned {a} credits per shift for {b} shifts and paid a single fee of {c} credits. What amount was due as tax?'],
 ['?','The counts on the three trucks are {a}, {b} and {c} {u}. How many were made locally?'],
 ['?','The list for the {place} has {a} entries. We delete the first {b} and the last {c}. How many expired entries remain?'],
 ['?','How many pieces did {target} return?','{a} {u} as well as {b} {z} ordered'],
 ['?','How many staff were absent at {target}?','{a} resident and {b} visiting {team}'],
 ['?','What is the total rent bill in {target}?','{a} {team} receiving {b} credits each'],
 ['?','Find all delayed shipments in this period for {target}.','{a} shipments before the break and {b} since'],
 ['?','What amount goes back to {target} in rebates?','{a} credits tendered for a bill of {b} credits'],
 ['?','How many additional units could fit at {target}?','{a} storage slots with {b} in use, no capacity per slot specified'],
 ['?','Cost after discounts for {target}?','{a} {u} ordered at {b} credits a unit, discount amount unspecified']
];
freeze('fresh',[single,compound,records,missing],domains,3560206);
// The shared generator writes next to bank.mjs. Retain a lab-local copy too.
for(const suffix of ['.json','-keys.json']){
  const bytes=readFileSync(resolve(process.env.COVERAGE_LAB,'fresh'+suffix));
  writeFileSync(new URL('fresh'+suffix,import.meta.url),bytes);
}
