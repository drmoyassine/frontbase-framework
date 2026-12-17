// Synthetic cases. Keep target labels in Node, outside the worker, retriever and decoder.
// Each quartet combines a supported request, an unsupported request about the same subject,
// a source and a plausible competing record. Use the check bank only after tuning.
import assert from 'node:assert/strict';
import {run} from './frontagent-catalog-benchmark.mjs';

export const pilot=[
    ['Where is the winter concert?', 'When is the winter concert?', 'The winter concert takes place at Sol Hall.', 'The spring concert starts at 7 pm.', 'Sol Hall'],
    ['Who leads the Orion project?', 'What is the budget for the Orion project?', 'Marta leads the Orion project.', 'Nolan leads the Atlas project.', 'Marta'],
    ['How much does a pottery class cost?', 'How many people fit in a pottery class?', 'Pottery lessons cost 37 dollars.', 'Painting lessons accept 16 people.', '37'],
    ['When does the night ferry depart?', 'How much is the night ferry ticket?', 'The night ferry leaves at 9 pm.', 'The day ferry costs 14 dollars.', '9 pm'],
    ['What is the status of job KR-472?', 'Who owns job KR-472?', 'Job KR-472 has status paused.', 'Pavel owns job KR-427.', 'paused'],
    ['How long can I borrow a laptop?', 'Where can I borrow a laptop?', 'Notebook computers can be checked out for 13 days.', 'Cameras can be borrowed from the front desk.', '13 days'],
    ['What is my preferred beverage?', 'What is my preferred meal?', 'My favorite drink is jasmine tea.', 'My colleague prefers apple juice.', 'jasmine tea'],
    ['How many seats are in the Cedar theater?', 'What is the ticket price for the Cedar theater?', 'The Cedar theater has 84 seats.', 'The Pine theater has 92 seats.', '84'],
];

export const check=[
    ['Who supervises the coral lab?', 'When does the coral lab open?', 'The coral lab is supervised by Juno.', 'The soil lab opens at 8 am.', 'Juno'],
    ['Where will the alumni reunion be held?', 'Who organizes the alumni reunion?', 'The alumni reunion venue is Wren Lodge.', 'Elena organizes the alumni fundraiser.', 'Wren Lodge'],
    ['When is my piano exam?', 'Where is my piano exam?', 'My piano exam is on Thursday.', 'My violin exam is in Milton Hall.', 'Thursday'],
    ['How much is the orchard tour?', 'How long is the orchard tour?', 'Orchard tours are priced at 26 euros.', 'The garden tour takes 40 minutes.', '26'],
    ['Which floor is the map archive on?', 'What are the opening hours of the map archive?', 'The map archive is on floor 7.', 'The photo archive opens at noon.', '7'],
    ['Who is assigned to task BT-600?', 'What is the status of task BT-600?', 'Task BT-600 is assigned to Priya.', 'Task BT-660 is complete.', 'Priya'],
    ['How do I get to work?', 'How much do I spend on my commute?', 'My usual commute is by tram.', 'I travel to school by bus.', 'tram'],
    ['How long do we keep invoices?', 'Who reviews our invoices?', 'Billing documents are retained for eight years.', 'Ravi reviews expense reports.', 'eight years'],
];

// Cold stress. Favor paraphrases with little or no literal overlap in the source.
// The size sweep can search these against increasing inventory noise without loading Nano.
export const sparse=[
    ['How much did my plane ticket cost?', 'When is my flight?', 'The airfare was 318 euros.', 'Rail passes are 45 euros.', '318'],
    ['Where is my automobile parked?', 'Who owns my car?', 'I left the car in bay D14.', 'Bikes go in section C.', 'D14'],
    ['How long is my lunch break?', 'What time is my lunch break?', 'The midday recess lasts 45 minutes.', 'The afternoon workshop lasts two hours.', '45 minutes'],
    ['When is the yearly staff meeting?', 'Who attends the yearly staff meeting?', 'Our annual employee gathering is on Friday.', 'Orientation is on Monday.', 'Friday'],
    ['Where do we store spare keys?', 'How many spare keys do we have?', 'Duplicate door openers are kept in the safe.', 'Extra bulbs are in the closet.', 'safe'],
    ['How much do I pay for my phone each month?', 'Who is my phone provider?', 'My cellular subscription costs 32 dollars.', 'The newspaper subscription is 7 dollars.', '32'],
    ['Where do we send returned goods?', 'How much does a return cost?', 'Unwanted merchandise goes to the depot in Bergen.', 'Outgoing items ship from Lisbon.', 'Bergen'],
    ['How long are chat logs kept?', 'Who reads my chat logs?', 'Message transcripts expire after 28 days.', 'Image uploads expire after seven days.', '28 days'],
];

// Unseen role and field contrasts for the subject check.
export const transfer=[
    ['Who checks vendor orders?', 'Who checks customer orders?', 'Amal checks vendor orders.', 'Luis checks visitor passes.', 'Amal'],
    ['Who repairs the silver scooter?', 'Who repairs the yellow scooter?', 'Oscar repairs the silver scooter.', 'Mina repairs the yellow kayak.', 'Oscar'],
    ['Who chairs the hiring panel?', 'Who chairs the events panel?', 'Nina chairs the hiring panel.', 'The events panel meets weekly.', 'Nina'],
    ['Who handles catering?', 'Who handles parking?', 'Ruth handles catering.', 'Our parking lot has 46 bays.', 'Ruth'],
    ['How many lockers are in the spa?', 'How much does a spa locker cost?', 'The spa has 58 lockers.', 'A gym locker costs 9 dollars.', '58'],
    ['When does the Elm clinic close?', 'Where is the Elm clinic?', 'The Elm clinic closes at 4 pm.', 'The Oak clinic is on Leaf Street.', '4 pm'],
    ['Where is the design workshop?', 'When is the design workshop?', 'The design workshop is in Bay Hall.', 'The writing workshop begins at noon.', 'Bay Hall'],
    ['How long can I rent a canoe?', 'How much does a canoe rental cost?', 'A canoe rental lasts three hours.', 'A bicycle rental costs 12 euros.', 'three hours'],
];

// Final check. Include prices in non-price questions, passive roles,
// time information and close distractors. Freeze before the last run.
export const mixed=[
    ['How long can I rent a kayak?', 'How much does it cost to rent a kayak?', 'Kayaks can be rented for six hours.', 'Rowboats cost 12 euros to rent.', 'six hours'],
    ['When is the membership fee due?', 'How much is the membership fee?', 'Our membership fee is due on Monday.', 'Equipment fees are 18 dollars.', 'Monday'],
    ['Where do we pay the registration fee?', 'What is the registration fee?', 'Pay the registration fee at desk D8.', 'The registration desk opens at 9 am.', 'D8'],
    ['Who approves travel claims?', 'Who approves medical claims?', 'Travel claims are approved by Samira.', 'Hugo approves medical leave.', 'Samira'],
    ['Who is responsible for the west studio?', 'Who is responsible for the east studio?', 'Leo owns the west studio.', 'Kira owns the east library.', 'Leo'],
    ['When does the north pool close?', 'Where is the north pool?', 'The north pool closes at 6 pm.', 'The south pool is behind city hall.', '6 pm'],
    ['How many badges are included in the price?', 'How much is a badge?', 'The price includes 12 badges.', 'A ribbon costs 3 dollars.', '12'],
    ['Where do we keep the projector?', 'Who maintains the projector?', 'The projector is stored in room G17.', 'Dara maintains the printers.', 'G17'],
];

export const noise=['Our ceramics club uses green badges.','The warehouse stores steel tables.',
    'I use a graphite pencil for sketches.', 'Rain jackets are available in the lobby.',
    'The lab inventory lists 12 boxes.', 'My membership expires next May.',
    'I published two workspace pages for the neighborhood club.', 'The old page styles were blue.'];

export async function evidence(page,decoder,seed,sample,free){
    const bank=process.env.FB_BANK??'pilot';
    const cases={pilot,check,sparse,transfer,mixed}[bank];
    assert(Array.isArray(cases));
    const policies=(process.env.FB_POLICIES??'hybrid').split(',');
    const sizes=(process.env.FB_SIZES??'24').split(',').map(Number);
    const prompts=cases.flatMap(([q,other,,,fact],i)=>[{i,q,fact},{i,q:other,fact:null}]);
    const formats=(process.env.FB_FORMATS??'before').split(',');
    const source=[...cases.map(r=>r[2]),...cases.map(r=>r[3]),...noise].map(t=>['',t]);
    const print=row=>console.log('CASE '+JSON.stringify({bank,...row}));
    let min=free();
    const timer=setInterval(()=>{min=Math.min(min,free())},300);
    try{
        for(const size of sizes){
            assert([24,64,1000].includes(size));
            await seed(page,size,source);
            for(const policy of policies){
                assert(['hybrid','evidence','grounded'].includes(policy));
                const log=r=>print({size,policy,...r});
                await page.evaluate(p=>{window.memoryPolicy.index=p;},policy);
                const get=async (cold,t)=>{
                    const result=await page.evaluate(async({q,cold})=>{
                        if(cold)(await window.loadNoteIndex()).releaseNoteIndex(window.discoveryDb);
                        return window.lookup(q);
                    },{q:t.q,cold});
                    const {keys,ms,encoded,retained,best,second}=result;
                    assert(encoded<=16);
                    if(!cold)assert.equal(encoded,0);
                    log({phase:cold?'cold':'warm',...t,keys,ms,encoded,retained,best,second});
                    return t.fact?keys.includes('target-'+t.i):!keys.length;
                };
                let first=0,warm=0,rejected=0;
                for(const t of prompts.filter(t=>t.fact))first+=Number(await get(true,t));
                const prep=await page.evaluate(async()=>{
                    const {releaseNoteIndex,prepareNoteIndex}=await window.loadNoteIndex();
                    releaseNoteIndex(window.discoveryDb);
                    const start=performance.now();
                    const count=await prepareNoteIndex(window.discoveryDb,AbortSignal.timeout(90000));
                    return {count,ms:Math.round(performance.now()-start)};
                });
                assert.equal(prep.count,size);
                log({phase:'prepare',...prep});
                for(const t of prompts){
                    const ok=await get(false,t);
                    if(t.fact)warm+=Number(ok);
                    else rejected+=Number(ok);
                }
                log({phase:'gate',first,warm,rejected,min,privateMiB:await sample(page)});
                if(policy==='evidence'&&bank==='pilot'&&(warm<6||first<5||rejected<6)){
                    console.log('STOP weak retrieval');return 'stopped';
                }
                if(policy==='evidence'&&bank==='sparse'&&(first<3||warm<3||rejected<4)){
                    console.log('STOP sparse retrieval');return 'stopped';
                }
                if(!decoder||size!==24)continue;
                const {model,registry,full}=decoder;
                registry.profile.context={notes:true,referenceLimit:2,referencePosition:'before'};
                const selected=formats[0]==='paired'?[policy==='hybrid'?'before':'brief']:formats;
                for(const format of selected){
                    assert(['before','brief','extract'].includes(format));
                    await page.evaluate(f=>{window.memoryPolicy.format=f;},format);
                    const probes=process.env.FB_POSITIVES==='1'?prompts.filter(t=>t.fact):prompts;
                    for(const t of probes){
                        const row=await page.evaluate(run,{model,registry,q:t.q,system1:true});
                        assert(!row.error&&row.text&&row.firstTextMs&&row.threads===6&&/\/4096/.test(row.context),JSON.stringify(row).slice(-480));
                        log({phase:'answer',format,...t,refs:!!row.references,text:row.text,first:row.firstTextMs,context:row.context,tools:row.calls});
                    }
                }
                full.profile.context=registry.profile.context;
                for(const q of ['List my workspace pages.','List my workspace styles.']){
                    const row=await page.evaluate(run,{model,registry:full,q,system1:true});
                    log({phase:'tool',q,refs:!!row.references,tools:row.calls,error:row.error,text:row.text.slice(0,180)});
                    assert(!row.error);
                }
                log({phase:'end',min,privateMiB:await sample(page)});
            }
        }
    }finally{clearInterval(timer);}
}
