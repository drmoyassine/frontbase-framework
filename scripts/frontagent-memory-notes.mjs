export {cases, unrelated, transfer, transferUnknown};
// Synthetic notes. Use the same bank in both orders so catalog order is the only variable.
import assert from 'node:assert/strict';

const unrelated=['What is the deadline for scholarship renewal?','Do they offer online classes?','Does the university allow cars on campus?','What is the application fee?','What is the minimum English test score?','Can I pay tuition in installments?','What is my accommodation deposit?','Who is my course supervisor?','Which visa do I need?','When does the library close?'];
const cases=[
['What is my annual spending limit?', 'The yearly budget is capped at 20000 pounds.', 'What is my yearly budget?'],
['Where would I like to study?', 'My preferred university location is London.', 'Which university location is preferred?'],
['When do applications close?', 'The admission deadline is 15 January.', 'What is the admission deadline?'],
['Which language should you use?', 'Please reply in English.', 'Should you reply in English?'],
['How can I reach the advisor?', 'Contact the counsellor by email.', 'How should I contact the counsellor?'],
['Do I need financial aid?', 'I require a scholarship to afford tuition.', 'Do I require a scholarship?'],
['Where will I live?', 'My accommodation preference is campus housing.', 'What is my accommodation preference?'],
['When does the course begin?', 'Classes start in September.', 'When do classes start?'],
['How much does the degree cost?', 'Tuition fees are 12000 pounds.', 'What are my tuition fees?'],
['Can I bring my dog?', 'Pets are allowed in residence halls.', 'Are pets allowed in residence halls?']
];

// Separate transfer set. Keep this fixed across revisions.
const transfer = [
    ['Where do I keep backups?', 'Database snapshots are archived in Dublin.', 'Where are database snapshots archived?'],
    ['When is the next release?', 'The deployment date is 17 April.', 'What is the deployment date?'],
    ['Who can approve a refund?', 'Only the finance director authorizes reimbursements.', 'Who authorizes reimbursements?'],
    ['How do I commute?', 'I travel to work by train.', 'How do I travel to work?'],
    ['Where should I send bug reports?', 'File software defects in the support portal.', 'Where do we file software defects?'],
    ['When does the office shut?', 'Business hours end at five in the evening.', 'When do business hours end?'],
];
const transferUnknown = [
    'How long do we retain database snapshots?', 'Is the deployment automatic?',
    'What is the maximum refund?', 'What is my train ticket price?',
    'What is the support portal URL?', 'What are the weekend opening hours?',
];

const variants = {
    baseline: undefined,
    content: {contentOnly:true},
    coverage: {contentOnly:true,candidates:64},
    candidate: {contentOnly:true,candidates:64,minimum:0.52},
};

export async function benchmarkNotes(page, variant='baseline') {
    assert(Object.hasOwn(variants, variant), 'Choose baseline, content, coverage or candidate');
    console.log('Note policy',variant);
    const scores = await page.evaluate(async ({cases,unrelated,transfer,transferUnknown,policy}) => {
        const db = window.discoveryDb;
        const { discoverReferences } = await window.loadDiscovery();
        const list = db.list.bind(db);
        const inventory = ['red maple','blue scarf','silver fork','purple vase','brown coat','yellow sock','orange fruit','round clock'];
        const report = [];
        const run = async question => {
            const turn = { text:question };
            const start = performance.now();
            const hits = await discoverReferences(db,question,['Notes'],true,AbortSignal.timeout(30000),turn,policy);
            if (turn.vector?.length !== 384) throw Error('MiniLM unavailable for ' + question);
            return { keys:hits.map(hit=>hit.localKey), ms:Math.round(performance.now()-start) };
        };
        try {
            await run('What is my badge color?'); // Exclude model startup.
            await db.remove('memory','color');
            for (const [set, pairs, controls] of [['admissions',cases,unrelated],['transfer',transfer,transferUnknown]]) {
                for(let i=0;i<64;i++){
                    const text=pairs[i]?.[1] ?? 'Inventory '+(i-pairs.length+1)+': '+inventory[(i-pairs.length)%8]+'.';
                    await db.put('memory','item-'+i,{text});
                }
                for (const order of ['first','last']) {
                    db.list = async kind => {
                        const rows = await list(kind);
                        if (rows.length!==64) throw Error('Expected exactly 64 notes');
                        rows.sort((a,b)=>Number(a.key.slice(5))-Number(b.key.slice(5)));
                        return order==='first' ? rows : rows.slice(pairs.length).concat(rows.slice(0,pairs.length));
                    };
                    for (const [group,queries] of [['literal',pairs.map(p=>p[2])],['paraphrase',pairs.map(p=>p[0])],['unknown',controls]]) {
                        const results = [];
                        for (const [i,question] of queries.entries()) {
                            const {keys,ms}=await run(question);
                            results.push({question,keys,ms,match:group==='unknown'?keys.length>0:keys.includes('item-'+i)});
                        }
                        const times=results.map(r=>r.ms).sort((a,b)=>a-b);
                        const mid=times.length/2;
                        report.push({set,order,group,count:results.filter(r=>r.match).length,total:results.length,
                            medianMs:(times[mid-1]+times[mid])/2,results});
                    }
                }
            }
        } finally {
            db.list = list;
        }
        return report;
    },{cases,unrelated,transfer,transferUnknown,policy:variants[variant]});
    console.table(scores.map(({results,...row})=>row));
    const times=scores.flatMap(row=>row.results.map(result=>result.ms)).sort((a,b)=>a-b);
    console.log('Retrieval latency (ms)', {median:(times[times.length/2-1]+times[times.length/2])/2,
        p95:times[Math.ceil(times.length*0.95)-1]});
    console.log('NOTE_RESULTS '+JSON.stringify(scores));
    assert.equal(scores.length,12);
    assert(scores.every(row=>row.results.every(r=>r.keys.length<=2)));
}
