// Synthetic English inputs. Labels are scorer-only. Each complete case uses every
// quantity on the applicable line once. Both rows are public fixture data.
export const screen = [
    ['A1','A shed holds 47 bikes and receives 38 more. How many bikes now?',85],
    ['A2','A play has 92 tickets and sells 37. How many tickets remain?',55],
    ['A3','There are 13 cartons with 17 mugs each. How many mugs altogether?',221],
    ['A4','Divide 144 cards equally among 8 players. How many cards per player?',18],
    ['B1','A printer makes 24 labels per sheet. I print 7 sheets and discard 19 labels. How many labels remain?',149],
    ['B2','There are 18 blue and 14 red cables in each kit. How many cables in 6 kits?',192],
    ['B3','A team has 156 clips. They keep 12 in reserve and share the rest equally among 9 people. How many per person?',16],
    ['B4','A driver travels 38 km per hour for 4 hours and then another 27 km. What is the total distance in km?',179],
    ['C1','Which total of chairs is available at Cedar? Give the row ID and total.\nA Cedar: 16 rows of 9 chairs\nB Lake: 12 rows of 11 chairs',144,'A'],
    ['C2','How many parts are left at Delta? Give the row ID and remaining count.\nA North: 75 parts, 18 used\nB Delta: 83 parts, 24 used',59,'B'],
    ['C3','How many guests at Elm? Give the row ID and total.\nA Hill: 12 adults and 9 children\nB Elm: 26 adults and 17 children',43,'B'],
    ['C4','At Bay, how many items per bin? Give the row ID and count.\nA Bay: 126 items split evenly into 7 bins\nB Pine: 96 items split evenly into 8 bins',18,'A'],
    ['D1','A room has 8 rows of seats. The number of seats per row is missing. How many seats are there?',null],
    ['D2','I have 52 markers and give away an unspecified number. How many markers remain?',null],
    ['D3','A trip takes 7 hours at a constant speed. How far did we go?',null],
    ['D4','Blue rope is 31 meters long. How many meters long is the red rope?',null],
];
export const pdca = `<Plan>
Think step-by-step and provide clear, concise answers for each question:
- What needs to be done?
- Why does it need to be done?
- How does it need to be done?
</Plan>

<Do>
Based on the plan, perform the indicated computation or reasoning and produce the next step in the solution.
</Do>

<Check>
Evaluate the recent solution step based on:
- Does the step logically follow from previous steps and the problem?
- Is the computation or reasoning mathematically correct?
- Is the explanation clear and complete?
Provide a confidence score and reasoning for your assessment.
</Check>

<Act>
Based on the evaluation, decide whether to:
- Continue with a refined plan (specify changes), or
- Conclude the solution process as satisfactory.
- Limit your iterations to 5 rounds.
</Act>`;

export function prompt(q,e){
    const calc=e>=6;
    const instructions=[
        'Answer directly. No explanation.',
        'Think step by step before giving the result.',
        'Use a short structured draft of quantities and operations. Keep the draft below 25 words.',
        'Break the task into simpler subproblems. Solve the easiest first and use each result in the next.',
        pdca,
        'Plan the goal. Do the calculation. Check it against the question. Act by correcting once if needed. Use at most one short line per phase.',
    ];
    const rows=q.includes('\n');
    const missing='If the data is insufficient, reply UNKNOWN.';
    if(calc) return [
        {role:'system',content:'Convert the question to a calculator expression. Only use the given numbers, + - * / and parentheses. No explanation. '+missing+
            (rows?' Start with the requested row letter. Example output: B 12-4':' Example output: (12+4)*3')},
        {role:'user',content:q+'\nExpression only:'},
    ];
    const format=rows?'End with the requested row letter and number, like FINAL: B 42':'End with just the result on its own line, like FINAL: 42';
    return [{role:'system',content:'Solve the task. '+missing+' '+format},
        {role:'user',content:q+'\n'+instructions[e]}];
}

// Variant 2 removes the literal answer example. The calculator choices are
// generated only from text available to Nano. No result or label enters the menu.
export function choices(question){
    const rows=question.includes('\n')?question.split('\n').slice(1):[question];
    const items=[];
    for(const row of rows){
        const prefix=rows.length===1?'':row[0]+' ';
        const [a,b,c]=row.match(/\d+/g)??[];
        const forms=c?[
            a+'*'+b+'+'+c, a+'*'+b+'-'+c, '('+a+'+'+b+')*'+c, '('+a+'-'+b+')/'+c,
            a+'+'+b+'+'+c, a+'*'+b+'*'+c, a+'-'+b+'-'+c, '('+a+'+'+b+')/'+c,
        ]:b?['+','-','*','/'].map(op=>a+op+b):[];
        for(const form of forms)items.push(prefix+form);
    }
    // Keep a choice even when there is only one quantity. Returning a
    // quantity unchanged must not count as valid arithmetic.
    if(!items.length)items.push(...(question.match(/\d+/g)??[]));
    let seed=1;
    for(const ch of question)seed=(Math.imul(seed,31)+ch.charCodeAt(0))>>>0;
    for(let i=items.length-1;i>0;i--){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const j=seed%(i+1);
        [items[i],items[j]]=[items[j],items[i]];
    }
    return Object.fromEntries([...items.map((form,i)=>[String.fromCharCode(65+i),form]),['U','UNKNOWN']]);
}

export function revised(q,e){
    if(e>=6){
        const menu=Object.entries(choices(q)).map(([key,val])=>key+') '+val).join('\n');
        return [{role:'system',content:'Choose the correct calculation. U means information is missing. Reply with one letter only.'},
            {role:'user',content:q+'\n'+menu+'\nLetter:'}];
    }
    const instruction=prompt(q,e)[1].content.slice(q.length+1);
    const row=q.includes('\n')?'Include the row letter before the number. ':'';
    const format=row+'If impossible answer UNKNOWN. '+(e===0?'Give only the answer.':'Put the answer alone after FINAL: on the last line.');
    return [{role:'system',content:'Solve this problem. '+format},
        {role:'user',content:q+(e===0?'':'\n'+instruction)}];
}


export function expressionPrompt(q,e){
    if(e<6)return revised(q,e);
    return [
        {role:'system',content:'Translate the word problem to an arithmetic expression. Use UNKNOWN when a required fact is missing.'},
        {role:'user',content:q+'\nCalculation:'},
    ];
}
// Keep these new quantities and scenarios out of the screening prompts.
export const fresh = [
    ['A05','A crate contains 26 black parts and 17 silver parts. How many parts in all?',43],
    ['A06','A store has 84 cups. It ships 28. How many cups remain?',56],
    ['A07','Each booklet needs 13 pages. How many pages for 6 booklets?',78],
    ['A08','Distribute 96 pins equally among 12 clubs. How many for each club?',8],
    ['A09','An orchestra has 38 adults and 27 students. What is the combined size?',65],
    ['A10','A warehouse had 153 helmets before dispatching 46 helmets. How many are still there?',107],
    ['A11','A task runs 4 times per hour for 21 hours. How many total runs?',84],
    ['A12','A crew lays 165 tiles in 5 equal sections. How many tiles are in a section?',33],
    ['A13','Two routes are 57 and 39 miles. How many miles altogether?',96],
    ['A14','A queue had 112 requests and processed 45. How many are waiting?',67],
    ['A15','A shop buys 14 bundles of 8 posters. How many posters does it buy?',112],
    ['A16','Share 216 samples equally among 6 labs. How many samples per lab?',36],

    ['B05','A venue has 11 rows of 15 chairs. Of these, 23 are reserved. How many are free?',142],
    ['B06','One batch uses 22 red beads and 15 white beads. How many beads for 4 batches?',148],
    ['B07','From 148 tickets, set aside 13 tickets. Divide the rest equally among 9 sellers. How many per seller?',15],
    ['B08','Each of 16 trucks carries 7 bikes, and a van carries 5 more bikes. How many bikes in all?',117],
    ['B09','A lab stocks 9 trays holding 14 tubes each. How many remain after using 28 tubes?',98],
    ['B10','A gift set holds 11 small and 8 large cards. How many cards in 7 sets?',133],
    ['B11','Start with 162 apples, reserve 18 and evenly pack the remaining apples into 8 boxes. How many per box?',18],
    ['B12','I order 6 packs of 17 shirts plus 23 loose shirts. How many shirts total?',125],
    ['B13','There are 13 displays with 8 devices each. How many devices work if 27 are broken?',77],
    ['B14','Each desk needs 3 long and 8 short screws. How many screws are needed for 14 desks?',154],
    ['B15','Of 121 tokens, 17 are removed. Share the remainder equally among 8 players. How many each?',13],
    ['B16','A site records 15 signups per day over 9 days and 17 more on launch day. How many total?',152],

    ['C05','How many bulbs are on Iris? Give the row ID and total.\nA Rose: 8 strips of 12 bulbs\nB Iris: 9 strips of 15 bulbs',135,'B'],
    ['C06','How many tools remain at Forge? Give the row ID and count.\nA Forge: 71 tools, 26 removed\nB Anvil: 63 tools, 14 removed',45,'A'],
    ['C07','Give the row ID and total files for Blue.\nA Blue: 18 PDFs plus 23 photos\nB Red: 14 PDFs plus 25 photos',41,'A'],
    ['C08','How many members per group at East? Give the row ID and count.\nA West: 91 members in 7 equal groups\nB East: 132 members in 11 equal groups',12,'B'],
    ['C09','Give the row ID and total pencils in Oak.\nA Oak: 18 packs of 5 pencils\nB Ash: 16 packs of 7 pencils',90,'A'],
    ['C10','What is the row ID and number of spare spaces at Field?\nA Park: 99 spaces, 28 taken\nB Field: 86 spaces, 19 taken',67,'B'],
    ['C11','Give the row ID and total workers for Tide.\nA Sand: 18 permanent and 6 temporary\nB Tide: 24 permanent and 7 temporary',31,'B'],
    ['C12','Give the row ID and parcels per van for Pearl.\nA Pearl: 128 parcels shared equally among 8 vans\nB Shell: 108 parcels shared equally among 6 vans',16,'A'],
    ['C13','Give the row ID and total cells in Ruby.\nA Opal: 11 rows of 14 cells\nB Ruby: 19 rows of 6 cells',114,'B'],
    ['C14','Which row ID and how many discs are left at Basin?\nA Basin: 97 discs, 25 gone\nB Cove: 81 discs, 16 gone',72,'A'],
    ['C15','What is the row ID and total arrivals at Port?\nA Port: 34 by bus plus 26 by rail\nB Dock: 17 by bus plus 14 by rail',60,'A'],
    ['C16','Give the row ID and items per bag for Sun.\nA Moon: 90 items in 9 equal bags\nB Sun: 168 items in 8 equal bags',21,'B'],

    ['D05','The booking covers 14 rooms at an unstated nightly price. How much for one night?',null],
    ['D06','There are 29 volunteers. Some leave. How many remain?',null],
    ['D07','The printer runs for 13 minutes. What is the total number of pages produced?',null],
    ['D08','A meeting has 18 attendees. How many are left-handed?',null],
    ['D09','There are 3 shelves and 41 books on the first shelf. The other shelves vary. How many books total?',null],
    ['D10','A museum has 55 paintings and 13 sculptures. How many of its paintings are on loan?',null],
    ['D11','A studio has 14 staff and 6 desks. How many staff are working remotely today?',null],
    ['D12','A box has 17 rings and 28 pins. How many pins are silver?',null],
    ['D13','I have 12 red and 16 blue tickets. How much did they cost?',null],
    ['D14','A library owns 170 books and 25 magazines. How many books were borrowed yesterday?',null],
    ['D15','A courier drove 30 miles on Monday and 12 on Tuesday. How far on Wednesday?',null],
    ['D16','A venue reserves 6 rows for 18 guests. How many seats are unused?',null],
];
