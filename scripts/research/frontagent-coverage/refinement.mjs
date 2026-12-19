import {freeze,demo} from './bank.mjs';
const sets=[
[
 ['+','Our bookings include {a} adults with {b} children. How many places are booked?'],
 ['-','Our bookings include {a} adults with {b} children. How many more adults than children are booked?'],
 ['/','I counted {a} books arranged on {b} shelves in equal numbers. Books per shelf?'],
 ['*','I counted {a} shelves with {b} books on each. Count the books I saw.'],
 ['*','A sensor logs {a} readings per cycle. The logger runs for {b} cycles. Find the count of readings.'],
 ['-','A sensor logs {a} readings. We throw out {b} for noise. How many readings survive?'],
 ['+','The crane moved {a} cases on Monday followed by {b} on Tuesday. How many cases did it move?'],
 ['/','A crane moved {a} cases in {b} identical loads. How many cases in one load?'],
 ['-','Of our {a} concert tickets, {b} have been claimed. Find the number still waiting to be claimed.'],
 ['/','We gave {a} concert tickets to {b} clubs in equal shares. How many tickets went to each club?'],
 ['+','The mill has {a} bags of flour as well as {b} sacks of rice. Count all bags and sacks.'],
 ['*','The mill needs {a} bags of flour for each run. How many bags for {b} runs?']
],[
 ['*+','I ordered {a} trays holding {b} cakes each, plus {c} cakes sold singly. Count my cakes.'],
 ['*-','I ordered {a} trays holding {b} cakes each, then served {c} cakes to staff. Count my remaining cakes.'],
 ['+/','I ordered {a} lemon cakes and {b} fruit cakes for {c} rooms. How many cakes per room if shared equally?'],
 ['+*','I ordered {a} lemon cakes and {b} fruit cakes per room for {c} rooms. Find my total.'],
 ['++','Sales for the past shifts were {a} hats, {b} hats and {c} hats respectively. Count all hats sold.'],
 ['--','Starting with {a} hats we sold {b} and set {c} aside. Count those still available for sale.'],
 ['-/','Starting with {a} hats we sell {b} and send the rest equally to {c} shops. How many hats for one shop?'],
 ['**','The supply room has {a} racks. Each has {b} rows with {c} caps per row. How many caps are there?'],
 ['*+','A dance has {a} groups, each with {b} people. Include {c} additional soloists. Count all dancers.'],
 ['*-','A dance has {a} groups, each with {b} people. If {c} people withdraw, how many remain?'],
 ['--','My mobile plan offers {a} minutes. Calls used {b} minutes yesterday and {c} today. How many minutes are unused?'],
 ['++','My mobile calls took {a} minutes over the weekend, {b} on Monday and {c} today. What is their total length?']
],[
 ['+','Count the requests at {target}.','{a} online requests and {b} postal requests'],
 ['-','How many more online than postal requests at {target}?','{a} online requests and {b} postal requests'],
 ['/','Give pages per report for {target}.','{a} pages split evenly into {b} reports'],
 ['*','Find the overall number of pages for {target}.','{a} reports of {b} pages each'],
 ['-','How many muffins are left in {target}?','{a} muffins before serving {b}'],
 ['+','How many muffins are there in {target}?','{a} muffins before baking another {b}'],
 ['*','Total files for {target}?','{a} drives containing {b} files apiece'],
 ['/','Find the number on a single drive for {target}.','{a} files evenly divided across {b} drives'],
 ['+','How many jobs are logged at {target}?','{a} regular jobs plus {b} urgent ones'],
 ['/','Find the number of jobs per technician at {target}.','{a} jobs evenly assigned to {b} technicians'],
 ['*','Total jobs at {target}?','{a} technicians complete {b} jobs each'],
 ['-','Jobs outstanding for {target}?','{a} scheduled jobs, {b} completed']
],[
 ['?','Our bookings include {a} adults with {b} children. How many adults need accessible places?'],
 ['?','I counted {a} books arranged on {b} shelves in equal numbers. How many are in English?'],
 ['?','I counted {a} shelves with {b} books on each. How many shelves are wooden?'],
 ['?','A sensor logs {a} readings per cycle. The logger runs for {b} cycles. How many seconds does this take?'],
 ['?','The crane moved {a} cases on Monday followed by {b} on Tuesday. How many cases were heavy?'],
 ['?','We gave {a} concert tickets to {b} clubs in equal shares. What was the cost of the tickets?'],
 ['?','The mill needs {a} bags of flour for each run. How many kilograms for {b} runs?'],
 ['?','I ordered {a} trays holding {b} cakes each, plus {c} cakes sold singly. How many of the cakes contained nuts?'],
 ['?','Sales for the past shifts were {a} hats, {b} hats and {c} hats respectively. How much profit was made?'],
 ['?','A dance has {a} groups, each with {b} people. Include {c} additional soloists. How many dancers were absent?'],
 ['?','What did {target} pay for printing?','{a} reports of {b} pages each'],
 ['?','How many jobs needed special tools in {target}?','{a} scheduled jobs, {b} completed']
]];
freeze('second',sets,demo,73651);
