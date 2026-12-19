// Independent confirmation, controlled pairs with similar premises and different goals.
import {freeze} from './bank.mjs';
const contexts=[
 ['sails','ropes','crates','sailors','Wren','Wrenley','shipyard'],
 ['badges','flags','packs','ushers','Ion','Iona','arena'],
 ['maps','charts','tubes','planners','Brook','Brooks','archive'],
 ['jackets','hats','cartons','clerks','Elm','Elms','store'],
];
const plain=[
 ['+','The {place} stocked {a} {u} and {b} {z}. Count the stock across both lines.'],
 ['-','The {place} stocked {a} {u} and {b} {z}. By how many do the {u} exceed the {z}?'],
 ['*','One van takes {a} {bundle} of {u}, {b} in a container. How many {u} travel in the van?'],
 ['/','A van takes {a} {u} split evenly into {b} {bundle}. How many go in the first container?'],
 ['-','We picked up {a} {u}. We have promised {b} of them to a partner. What quantity is unclaimed?'],
 ['+','We picked up {a} {u}. Our partner supplied a further {b}. What quantity do we now have?'],
 ['*','At each of {a} stops the driver drops off {b} {u}. How many does the driver drop off overall?'],
 ['/','A team packed {a} {u} in {b} hours without changing pace. What was their hourly output?'],
 ['-','Our manifest listed {a} {u}. We checked in {b}. Give the shortfall.'],
 ['+','There were {a} {u} at the {place} on Tuesday. Wednesday saw {b} arrivals and no departures. How many were there by Wednesday evening?']
];
const compound=[
 ['*+','We set out {a} piles of {b} {u} apiece. Another {c} individual {u} arrive. Count all the {u}.'],
 ['*-','We set out {a} piles of {b} {u} apiece. We take {c} individual {u} away. Count all the {u}.'],
 ['+*','One consignment includes {a} {u} alongside {b} {z}. Count individual items in {c} copies of this consignment.'],
 ['+/','One consignment includes {a} {u} alongside {b} {z}. We distribute every item equally among {c} sites. How many items reach a site?'],
 ['-/','From {a} {u} at the {place}, keep {b} as reserve. Split the others evenly between {c} {team}. What does each get?'],
 ['++','A convoy drops {a} {u} at the {place}. Two later deliveries drop {b} and {c} more. Count all arrivals.'],
 ['--','A convoy drops {a} {u} at the {place}. Two customers collect {b} and {c} respectively. Find the uncollected stock.'],
 ['**','There are {a} {team} in each shift for {b} shifts. They each inspect {c} {u} per shift. How many inspections take place?'],
 ['-/','The head office sends {a} {u}, including {b} unusable ones. The usable ones go into {c} equal lots. Give the lot size.'],
 ['*+','A fleet of {a} cars carries {b} {u} in each car plus {c} more in a trailer behind the first car. What is the fleet total?']
];
const named=[
 ['+','Combined quantity for {target}?','{a} {u} by day and {b} by night'],
 ['-','How many more by day at {target}?','{a} {u} by day and {b} by night'],
 ['/','Calculate the daily rate for {target}.','{a} {u} in {b} days at constant output'],
 ['*','Calculate total output for {target}.','{a} {u} per day for {b} days'],
 ['/','How much for a single item in {target}?','{a} credits paid for {b} equally priced {u}'],
 ['*','How many credits in total for {target}?','{a} {u} bought for {b} credits apiece'],
 ['-','Find the count awaiting inspection at {target}.','{a} {u} received and {b} already inspected'],
 ['+','Give the full delivery size for {target}.','{a} {u} already sent plus {b} to follow'],
 ['*','Number of items packed at {target}?','{a} {bundle} packed to the brim with {b} items per container'],
 ['/','Number of items in a container at {target}?','{a} items packed uniformly into {b} {bundle}']
];
const missing=[
 ['?','The {place} stocked {a} {u} and {b} {z}. Count the damaged stock across both lines.'],
 ['?','One van takes {a} {bundle} of {u}, {b} in a container. How many {u} stay behind?'],
 ['?','A team packed {a} {u} in {b} hours without changing pace. How many workers did this require?'],
 ['?','Our manifest listed {a} {u}. We checked in {b}. How many were stolen?'],
 ['?','We set out {a} piles of {b} {u} apiece. Another {c} individual {u} arrive. Count all the blue {u}.'],
 ['?','One consignment includes {a} {u} alongside {b} {z}. We distribute every item equally among {c} sites. How many defective items reach a site?'],
 ['?','A convoy drops {a} {u} at the {place}. Two later deliveries drop {b} and {c} more. Count all arrivals before noon.'],
 ['?','How many night workers at {target}?','{a} {u} by day and {b} by night'],
 ['?','Calculate the weekly profit for {target}.','{a} {u} per day for {b} days'],
 ['?','Find the count failing inspection at {target}.','{a} {u} received and {b} already inspected']
];
freeze('checkset',[plain,compound,named,missing],contexts,190024);
