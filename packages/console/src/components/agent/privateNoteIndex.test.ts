import { beforeEach, expect, it, vi } from 'vitest';
import type { OfflineStore } from '../../../../frontagent/src/offline/client';
import type { ToolCandidate } from './miniLM';
import {prepareNoteIndex} from './privateNoteIndex';
import { discoverReferences } from './workspaceDiscovery';
import { revokeDeviceScope } from './deviceScope';

const { current, rank } = vi.hoisted(()=>({current:vi.fn(), rank:vi.fn()}));
vi.mock('../../../../frontagent/src/offline/client',()=>({currentWorkspaceOffline:current}));
vi.mock('./miniLM',()=>({
    adviseWorkspaceTurn:rank,
    catalogDigest:async (_:string,key:ToolCandidate)=>key.description,
}));

function bank(values:string[]){
    const list = async ()=>values.map((text,i)=>({key:String(i),value:{text}}));
    const get = async (_:string,id:string)=>({text:values[Number(id)]});
    return {list,get} as unknown as OfflineStore;
}
const vector=(n=1)=>Float32Array.from({length:384},(_,i)=>i===0?n:i===1?Math.sqrt(1-n*n):0);
const trace=vi.fn();
const lookup=(db:OfflineStore,q='Read the record',signal=new AbortController().signal)=>
    discoverReferences(db,q,['Notes'],true,signal,undefined,{index:'hybrid',observe:trace});
function encode(_:string,tools:ToolCandidate[]){
    return {queryVector:vector(),persisted:{entries:tools.map(t=>vector(t.description.startsWith('weak')?0.1:1))}};
}
beforeEach(()=>{
    vi.resetAllMocks();
    rank.mockImplementation(encode);
});

it('reuses only live notes regardless of list order and incrementally replaces edited text',async()=>{
    const notes=['First','First','Second'];
    const db=bank(notes);
    current.mockReturnValue(db);
    expect(await lookup(db)).toHaveLength(2);
    notes.reverse();
    await lookup(db);
    notes[0]='Edited';
    expect((await lookup(db)).map(r=>r.description).sort()).toEqual(['Edited','First']);
    notes.splice(0,1);
    expect(await lookup(db)).toMatchObject([{description:'First'}]);
    expect(trace.mock.calls.map(([r])=>[r.encoded,r.retained])).toEqual([[2,2],[0,2],[1,2],[0,1]]);
    expect(rank.mock.calls.every(c=>c[3]==='private-index')).toBe(true);
});
it('places a literal record ID ahead of unrelated neighbors outside the first batch',async()=>{
    const db=bank([...Array.from({length:1000},(_,i)=>'record '+i),'weak WX-201','WX-2010']);
    current.mockReturnValue(db);
    expect(await lookup(db,'Read WX-201')).toMatchObject([{description:'weak WX-201'}]);
    expect(trace.mock.calls[0][0]).toMatchObject({encoded:16,pending:986});
    expect(await lookup(db,'Read WX-999')).toEqual([]);
});
it('partitions by store instance, even on the same device, and invalidates on revocation',async()=>{
    const a=bank(['same']),b=bank(['same']);
    current.mockReturnValue(a);
    await lookup(a);
    current.mockReturnValue(b);
    await lookup(b);
    revokeDeviceScope('session');
    await lookup(b);
    expect(trace.mock.calls.map(([r])=>r.encoded)).toEqual([1,1,1]);
});
it('fails closed on revocation, cancellation or an account switch during encoding',async()=>{
    const db=bank(['First']);
    current.mockReturnValue(db);
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{revokeDeviceScope('session');return encode(...args);});
    await expect(lookup(db)).rejects.toThrow(/Workspace changed/);
    const controller=new AbortController();
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{controller.abort();return encode(...args);});
    await expect(lookup(db,undefined,controller.signal)).rejects.toMatchObject({name:'AbortError'});
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{current.mockReturnValue(null);return encode(...args);});
    await expect(lookup(db)).rejects.toThrow(/Workspace changed/);
    expect(trace).not.toHaveBeenCalled();
});
it('rechecks private text after ranking and uses lexical discovery when the encoder fails',async()=>{
    const notes=['Annual cost is 80 dollars'];
    const db=bank(notes);
    current.mockReturnValue(db);
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{notes[0]='Annual cost is 50 dollars';return encode(...args);});
    expect(await lookup(db,'Annual cost')).toEqual([]);
    rank.mockResolvedValueOnce(undefined);
    expect(await lookup(db,'Annual cost')).toMatchObject([{description:notes[0]}]);
    rank.mockResolvedValueOnce({queryVector:vector(),persisted:{entries:[vector(NaN)]}});
    expect(await lookup(db,'Unsupported')).toEqual([]);
});
it('abstains on high-scoring notes with a different requested field',async()=>{
    const db=bank(['The meeting is in Oslo.']);
    current.mockReturnValue(db);
    expect(await lookup(db,'When is the meeting?')).toEqual([]);
    expect(await lookup(db,'How much does the meeting cost?')).toEqual([]);
    expect(await lookup(db,'Where is the meeting?')).toHaveLength(1);
});

it('limits bulk preparation to 16 at a time and 1024 total and drops an emptied bank',async()=>{
    const notes=Array.from({length:1030},(_,i)=>'Record '+i);
    const db=bank(notes);
    current.mockReturnValue(db);
    const signal=new AbortController().signal;
    expect(await prepareNoteIndex(db,signal)).toBe(1024);
    expect(rank.mock.calls).toHaveLength(64);
    expect(rank.mock.calls.every(c=>c[1].length===16)).toBe(true);
    notes.length=0;
    expect(await lookup(db)).toEqual([]);
    notes.push('Record 0');
    expect(await prepareNoteIndex(db,signal)).toBe(1);
});

const evidence=(db:OfflineStore,text:string)=>discoverReferences(db,text,['Notes'],true,
    new AbortController().signal,undefined,{index:'evidence',observe:trace});

it('does not turn a count into money or borrow a fare from a competing record',async()=>{
    const db=bank(['The late bus seats 18 people.', 'The early bus costs 4 dollars.']);
    current.mockReturnValue(db);
    expect(await evidence(db,'How much does the late bus cost?')).toEqual([]);
    expect(await evidence(db,'How many people fit on the late bus?')).toMatchObject([{localKey:'0'}]);
    expect(await evidence(db,'How much does the early bus cost?')).toMatchObject([{localKey:'1'}]);
});

it('requires the requested attribute even on exact IDs',async()=>{
    const db=bank(['Case FT-225 status is closed.', 'Iris owns FT-2250.']);
    current.mockReturnValue(db);
    expect(await evidence(db,'Who owns FT-225?')).toEqual([]);
    expect(await evidence(db,'What is the status of FT-225?')).toMatchObject([{localKey:'0'}]);
    expect(await evidence(db,'Who owns FT-2250?')).toMatchObject([{localKey:'1'}]);
});

it('uses answer type for cold ties while keeping the 16-note turn limit',async()=>{
    const db=bank([...Array.from({length:999},(_,i)=>'Asset '+i),'Invoices remain on file for seven years.']);
    current.mockReturnValue(db);
    const hits=await evidence(db,'How long are receipts kept?');
    expect(hits).toMatchObject([{localKey:'999'}]);
    expect(trace.mock.calls[0][0]).toMatchObject({retained:16,encoded:16,pending:984});
});

it('rejects unsupported, invisible or partial evidence even during an encoder outage',async()=>{
    const notes=['River boat seats 30 guests.', 'River boat '+'.'.repeat(120)+' costs 5 dollars.'];
    const db=bank(notes);
    current.mockReturnValue(db);
    expect(await evidence(db,'River boat price')).toEqual([]);
    rank.mockResolvedValue(undefined);
    expect(await evidence(db,'River boat price')).toEqual([]);
    notes.push('River boat price is 15 dollars.');
    expect(await evidence(db,'River boat price')).toMatchObject([{localKey:'2'}]);
    expect(await evidence(db,'Red river boat price')).toEqual([]);
});

it('cancels index use on an account switch and rechecks the selected excerpt',async()=>{
    const source=['The fee is 4 dollars.'];
    const db=bank(source);
    current.mockReturnValue(db);
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{source[0]='The fee is 3 dollars.';return encode(...args);});
    expect(await evidence(db,'What is the fee?')).toEqual([]);
    rank.mockImplementationOnce((...args:Parameters<typeof encode>)=>{current.mockReturnValue(null);return encode(...args);});
    await expect(evidence(db,'What is the fee?')).rejects.toThrow(/Workspace changed/);
});

const grounded=(db:OfflineStore,q:string)=>discoverReferences(db,q,['Notes'],true,
    new AbortController().signal,undefined,{index:'grounded',observe:trace});

it('requires one affirmative sentence about the right subject and role',async()=>{
    const notes=['Billing documents are retained for eight years.', 'Ravi reviews expense reports.',
        'Nell reviews transfers. Invoices are stored separately.', 'Mira no longer reviews invoices.'];
    const db=bank(notes);
    current.mockReturnValue(db);
    expect(await grounded(db,'Who reviews our invoices?')).toEqual([]);
    notes.push('Invoices are reviewed by Sara.');
    expect(await grounded(db,'Who reviews our invoices?')).toMatchObject([{localKey:'4'}]);
    expect(await grounded(db,'Who reviews expense reports?')).toMatchObject([{localKey:'1'}]);
});

it('gives the question priority over incidental money words',async()=>{
    const db=bank(['A boat rental lasts two hours.', 'Boat rentals cost 12 euros.', 'Rent is due on Friday.']);
    current.mockReturnValue(db);
    expect(await grounded(db,'How long can I rent a boat?')).toMatchObject([{localKey:'0'}]);
    expect(await grounded(db,'When is rent due?')).toMatchObject([{localKey:'2'}]);
    expect(await grounded(db,'How much do boat rentals cost?')).toMatchObject([{localKey:'1'}]);
});

it('distinguishes monetary amounts from desk codes, unit counts and payment deadlines',async()=>{
    const db=bank(['The permit fee is due on March 3.', 'Pay the permit fee at counter Z9.',
        'The permit price includes 14 passes.', 'The permit fee is 75.', 'Permit fee: 39 euros.']);
    current.mockReturnValue(db);
    const matches=await grounded(db,'How much is the permit fee?');
    expect(matches.map(m=>m.localKey).sort()).toEqual(['3','4']);
});

function withScores(notes: [string, number][]) {
    const db=bank(notes.map(([text])=>text));
    const scores=new Map(notes);
    current.mockReturnValue(db);
    rank.mockImplementation((_:string,tools:ToolCandidate[])=>({
        queryVector:vector(),
        persisted:{entries:tools.map(t=>vector(scores.get(t.description)))},
    }));
    return db;
}

it('keeps price paraphrases attached to the whole priced item',async()=>{
    const {noteSubjectRule}=await import('./noteEvidence');
    for(const [question,correct,rivals] of [
        ['How much does my airline ticket cost?', 'The airfare was 219 euros.',
            ['Business airfare was 644 euros.', 'Airfare insurance was 19 euros.', 'Airfare changed. Parking was $52.']],
        ['What is the cost of a violin class?', 'Violin lessons cost $52.',
            ['Advanced violin lessons cost $88.', 'Violin lesson materials cost $19.', 'Violin lessons previously cost $40.']],
        ['What is the price of an evening sewing lesson?', 'Evening sewing classes are 41 dollars.',
            ['Sewing classes are 18 dollars.', 'Morning sewing classes are 25 dollars.']],
    ] as const){
        const check=noteSubjectRule(question)!;
        expect(check(correct)).toBe(true);
        for(const rival of rivals)expect(check(rival),rival).toBe(false);
        const db=withScores([[correct,0.60],...rivals.map((text):[string,number]=>[text,0.82])]);
        expect((await grounded(db,question)).map(n=>n.localKey)).toEqual(['0']);
    }
    expect(noteSubjectRule('How much does first class cost?')!('First lessons cost $23.')).toBe(false);
});

it('keeps the depot after a stronger match without a location enters the index',async()=>{
    const db=withScores([
        ['Unwanted merchandise goes to the depot in Bergen.',0.475],
        ['Outgoing items ship from Lisbon.',0.567],
        ['Light bulbs are in a drawer.',0.24],
    ]);
    expect(await grounded(db,'Where do we send returned goods?')).toMatchObject([{localKey:'0'}]);
});

it('rejects wrong fields before truncating the semantic shortlist',async()=>{
    const db=withScores([
        ...Array.from({length:10},(_,i):[string,number]=>['Shipment '+i+' is pending.',0.81]),
        ['Parcels are held for ten days.',0.61],
    ]);
    expect(await grounded(db,'How long is freight retained?')).toMatchObject([{localKey:'10'}]);
});

it('keeps subject conflicts separate from field filtering',async()=>{
    const db=withScores([
        ['The pine lodge offers shared rooms.',0.85],
        ['The oak lodge costs 22 dollars.',0.68],
    ]);
    expect(await grounded(db,'How much does the pine lodge cost?')).toEqual([]);
});

it('still abstains when two plausible weak location matches compete',async()=>{
    const db=withScores([
        ['The parcel goes to a depot in Riga.',0.46],
        ['The box is in Madrid.',0.43],
    ]);
    expect(await grounded(db,'Where do we send returned goods?')).toEqual([]);
});

it('does not switch subjects on equal term counts, including one-term ties',async()=>{
    const db=withScores([
        ['The indigo bus stops near gate 7.',0.71],
        ['The green bus leaves at noon.',0.69],
        ['The amber bus departs at 8 am.',0.8],
        ['The annex opens at noon.',0.64],
        ['The dome has 64 seats.',0.58],
    ]);
    expect(await grounded(db,'When does the indigo bus leave?')).toEqual([]);
    expect(await grounded(db,'When does the amber bus leave?')).toMatchObject([{localKey:'2'}]);
    expect(await grounded(db,'How many seats are in the annex?')).toEqual([]);
});

it('preserves a semantic paraphrase when only one generic word occurs in an unrelated note',async()=>{
    const db=withScores([
        ['Broken items are stored in York.',0.489],
        ['New products need labels.',0.3],
        ['Spare plates are in box K1.',0.22],
    ]);
    expect(await grounded(db,'Where do damaged products go?')).toMatchObject([{localKey:'0'}]);
});

it('rechecks subject constraints as relevant notes are deleted and replaced',async()=>{
    const notes=['The summit opens on Monday.', 'The student forum opens next week.'];
    const db=bank(notes);
    current.mockReturnValue(db);
    expect(await grounded(db,'When does the summit open?')).toMatchObject([{localKey:'0'}]);
    notes[0]='The summit is in Bonn.';
    expect(await grounded(db,'When does the summit open?')).toEqual([]);
    notes[0]='The summit opens on Tuesday.';
    expect(await grounded(db,'When does the summit open?')).toMatchObject([{description:notes[0]}]);
});

it('separates time from place and the requested subject from a retention verb',async()=>{
    const db=withScores([
        ['The courier counter opens at noon.',0.37],
        ['Deliveries are sorted in the west wing.',0.43],
        ['Order records are kept for ten days.',0.42],
        ['Receipts are kept separately.',0.28],
        ['Conversation archives expire after six weeks.',0.57],
    ]);
    expect(await grounded(db,'Where is mail processed?')).toMatchObject([{localKey:'1'}]);
    expect(await grounded(db,'How long are messages kept?')).toMatchObject([{localKey:'4'}]);
});

it('does not infer a checkout point from where borrowed equipment sits',async()=>{
    const db=withScores([['Borrowed cameras are on shelf A.',0.8]]);
    expect(await grounded(db,'Where can I borrow a camera?')).toEqual([]);
    expect(await grounded(db,'Where are borrowed cameras?')).toMatchObject([{localKey:'0'}]);
});

it('uses first-person evidence to break cold ties without expanding the encoder batch',async()=>{
    const values=[...Array.from({length:70},(_,i)=>'A crate is in shed '+i+'.'),'My van is in the lot.'];
    const db=withScores(values.map((s,i)=>[s,i===70?0.73:0.1]));
    expect(await grounded(db,'Where is my vehicle?')).toMatchObject([{localKey:'70'}]);
    expect(trace.mock.calls[0][0].encoded).toBe(16);
});

it('requires independent confirmation, uses no extra note encodings and rechecks scope',async()=>{
    const db=bank(['Boxes are kept in the loft.','Packages are in the hall.']);
    const query='Where do we keep parcels?';
    const pair=(a:number,b:number)=>Float32Array.from({length:384},(_,i)=>
        i===0?a:i===1?b:i===2?Math.sqrt(1-a*a-b*b):0);
    current.mockReturnValue(db);
    for(const [confirm,expected] of [[0.31,0],[0.45,1]] as const){
        const next=bank(['Boxes are kept in the loft.','Packages are in the hall.']);
        current.mockReturnValue(next);
        rank.mockResolvedValueOnce({queryVector:vector(),persisted:{entries:[pair(.35,confirm),pair(.33,.34)]}});
        rank.mockResolvedValueOnce({queryVector:vector(0)});
        expect(await grounded(next,query)).toHaveLength(expected);
        expect(rank.mock.calls.at(-1)?.slice(0,2)).toEqual(['Where are parcels kept?',[]]);
    }
    current.mockReturnValue(db);
    rank.mockResolvedValueOnce({queryVector:vector(),persisted:{entries:[pair(.35,.45),pair(.33,.34)]}});
    rank.mockImplementationOnce(()=>{revokeDeviceScope('session');return {queryVector:vector(0)};});
    await expect(grounded(db,query)).rejects.toThrow(/Workspace changed/);
});
it('requires schedule evidence independent of the name of a shift or event',async()=>{
    const db=withScores([
        ['The afternoon class has a 90 minute lab.',0.9],
        ['The evening class starts at 6 pm.',0.72],
        ['The annual open house takes place in September.',0.80],
        ['The yearly festival takes place in October.',0.81],
    ]);
    expect(await grounded(db,'When does the afternoon class start?')).toEqual([]);
    expect(await grounded(db,'When is the yearly open house?')).toMatchObject([{localKey:'2'}]);
});

it('does not take an attribute from another subject when the requested one is independently identified',async()=>{
    const db=withScores([
        ['A trailer loan costs 90 dollars.',0.72],
        ['Boat loans last six hours.',0.54],
        ['Four buses serve the museum.',0.7],
        ['The city bus runs at noon.',0.62],
    ]);
    expect(await grounded(db,'How long can I borrow a trailer?')).toEqual([]);
    expect(await grounded(db,'When does the museum bus run?')).toEqual([]);
});

it('cannot confirm an alternate query when candidates disagree or the second vector is invalid',async()=>{
    const db=withScores([['Parcels go to a warehouse in Nice.',0.45],['Mail goes to a depot in Lyon.',0.4]]);
    rank.mockImplementationOnce((_:string,tools:ToolCandidate[])=>({
        queryVector:vector(),persisted:{entries:tools.map((_,i)=>vector(i===0 ? 0.45 : 0.4))},
    })).mockResolvedValueOnce({queryVector:vector(NaN)});
    expect(await grounded(db,'Where should boxes be sent?')).toEqual([]);
    expect(rank.mock.calls[1].slice(0,2)).toEqual(['Where are boxes sent?',[]]);
    expect(trace.mock.calls[0][0].confirmation).toBeUndefined();
});
it('separates action words from the subject without discarding the qualifier',async()=>{
    const db=withScores([
        ['The morning coach departs at 6 am.',0.72],
        ['The evening coach leaves from the square.',0.66],
        ['Paint cans are inside box K8.',0.68],
        ['Receipts are kept for two weeks.',0.30],
    ]);
    expect(await grounded(db,'When does the morning coach leave?')).toMatchObject([{localKey:'0'}]);
    expect(await grounded(db,'When does the evening coach leave?')).toEqual([]);
    expect(await grounded(db,'Where are the paint cans kept?')).toMatchObject([{localKey:'2'}]);
});

it('distinguishes actors, personal requests and conflicting charges',async()=>{
    const db=withScores([
        ['My bicycle is parked on the street.',0.65],
        ['I left my vehicle in space F3.',0.49],
        ['Camera rental lasts seven hours.',0.54],
        ['Drone rental costs 55 euros.',0.57],
        ['The phone bill is due on Monday.',0.72],
    ]);
    expect(await grounded(db,'Where did I park my automobile?')).toMatchObject([{localKey:'1'}]);
    expect(await grounded(db,'Where is my bicycle parked?')).toMatchObject([{localKey:'0'}]);
    expect(await grounded(db,'How much does it cost to rent a camera?')).toEqual([]);
    expect(await grounded(db,'When is my power bill due?')).toEqual([]);
    expect(await grounded(db,'When is my phone bill due?')).toMatchObject([{localKey:'4'}]);
    const unrelated=withScores([['A bus trip takes two hours.',0.45]]);
    expect(await grounded(unrelated,'How long was my voyage?')).toEqual([]);
});
it('asks instead of choosing between equally supported incompatible retention periods',async()=>{
    const db=withScores([
        ['Scanners can be rented for four hours.',0.86],
        ['Scanner rental lasts nine hours.',0.83],
    ]);
    expect(await grounded(db,'How long can I rent a scanner?')).toEqual([]);
    const consistent=withScores([
        ['Scanners can be rented for four hours.',0.86],
        ['Scanner rental lasts 4 hours.',0.83],
    ]);
    expect((await grounded(consistent,'How long can I rent a scanner?'))[0].localKey).toBe('0');
});

it('can retry a weak workplace travel question without transferring a trip to a different destination',async()=>{
    for(const [content,expected] of [['I commute to the office by rail.',1],['I commute to school by rail.',0]] as const){
        const db=bank([content]);
        current.mockReturnValue(db);
        rank.mockResolvedValueOnce({queryVector:vector(),persisted:{entries:[vector(.2)]}});
        rank.mockResolvedValueOnce({queryVector:vector(0)});
        expect(await grounded(db,'How do we travel to the office?')).toHaveLength(expected);
        expect(rank.mock.calls.at(-1)?.slice(0,2)).toEqual(['commute to the office',[]]);
    }
});
it('recognizes equivalent calendar modifiers only with a shared topic',async()=>{
    const db=withScores([
        ['The yearly meeting takes place in April.',0.81],
        ['The annual picnic is in May.',0.64],
        ['Meeting rooms are on the first floor.',0.45],
        ['An annual subscription costs 9 dollars.',0.3],
    ]);
    expect(await grounded(db,'When is the annual meeting?')).toMatchObject([{localKey:'0'}]);
    const paraphrase=withScores([
        ['The annual employee gathering is on Monday.',0.57],
        ['A staff badge lasts three months.',0.41],
    ]);
    expect(await grounded(paraphrase,'When is the yearly staff meeting?')).toMatchObject([{localKey:'0'}]);
});
it('keeps an unsupported subject as negative evidence, never as an answer',async()=>{
    const db=withScores([
        ['A violin lesson lasts an hour.',.71],
        ['A flute lesson costs 32 dollars.',.58],
        ['The north branch meeting is scheduled for Monday.',.68],
        ['The south branch meeting is in room 9.',.72],
    ]);
    expect(await grounded(db,'How much does a violin lesson cost?')).toEqual([]);
    expect(await grounded(db,'Where is the north branch meeting?')).toEqual([]);
    expect(await grounded(db,'Where is the south branch meeting?')).toMatchObject([{localKey:'3'}]);
});

it('does not accept a weak untyped answer solely because other candidates are far away',async()=>{
    const db=withScores([['My travel bag is inside the closet.',.43]]);
    expect(await grounded(db,'What brand is my travel bag?')).toEqual([]);
    expect(await grounded(db,'Where is my travel bag?')).toMatchObject([{localKey:'0'}]);
});

it('does not replace a missing damaged stock record with the repair location or vice versa',async()=>{
    const stock='Broken items are stored in York.';
    const repair='Broken devices go to the repair center in Oslo.';
    for(const notes of [[stock,repair],[repair,stock],[repair],[stock]]){
        const db=withScores(notes.map((note,i)=>[note,i===0?0.89:0.44]));
        for(const [q,entry] of [['Where do damaged products go?',stock],['Where should faulty appliances be sent?',repair]]){
            const hits=await grounded(db,q);
            expect(hits.map(r=>r.description)).toEqual(notes.includes(entry)?[entry]:[]);
        }
    }
});

it('keeps subject modifiers, route, transport and requested field in the same affirmative clause',async()=>{
    const db=withScores([
        ['The station train ride lasts 16 minutes.',0.88],
        ['The station bus costs 6 euros. The tour lasts 9 hours.',0.79],
        ['The stadium shuttle takes 15 minutes.',0.77],
        ['The station shuttle journey takes 37 minutes.',0.43],
        ['Duplicate patio keys are in the foyer.',0.86],
        ['Extra office keys are no longer in box K9.',0.84],
        ['Spare office keys are in drawer D1.',0.56],
    ]);
    expect(await grounded(db,'How long is the station bus ride?')).toMatchObject([{localKey:'3'}]);
    expect(await grounded(db,'How much is the station bus ride?')).toMatchObject([{localKey:'1'}]);
    expect(await grounded(db,'Where are the duplicate office keys kept?')).toMatchObject([{localKey:'6'}]);
    expect(await grounded(db,'Where are the spare garage keys kept?')).toEqual([]);
});

it('checks competing durations beyond both the encoder batch and the similarity margin',async()=>{
    const notes=Array.from({length:20},(_,i)=>'Cart rentals last an hour. Record '+i+'.');
    notes.push('Rental carts last 15 minutes.');
    const db=bank(notes);
    current.mockReturnValue(db);
    const q='How long can I rent a cart?';
    const conflict=vi.fn();
    const read=()=>discoverReferences(db,q,['Notes'],true,AbortSignal.timeout(2000),undefined,{index:'grounded',onConflict:conflict});
    expect(await read()).toEqual([]);
    expect(rank.mock.calls[0][1]).toHaveLength(16);
    expect(conflict).toHaveBeenCalledOnce();
    rank.mockResolvedValueOnce(undefined);
    expect(await read()).toEqual([]);
    expect(conflict).toHaveBeenCalledTimes(2);
    notes.pop();
    expect((await read())[0].description).toContain('an hour');
    expect(conflict).toHaveBeenCalledTimes(2);
});

it('accepts equivalent fixed units and ignores unrelated or retired durations',async()=>{
    const db=withScores([
        ['Scooter rental lasts 90 minutes.',0.81],
        ['Scooters can be rented for 1.5 hours.',0.53],
        ['Scooter rental formerly lasted 3 hours.',0.99],
        ['Bikes can be rented for 45 minutes.',0.95],
    ]);
    expect(await grounded(db,'How long can we rent a scooter?')).toMatchObject([{localKey:'0'}]);
});


it('does not borrow a duration or a fee from an accessory or another rental service',async()=>{
    const db=withScores([
        ['Camera case rental lasts seven hours.',0.89],
        ['Camera rental insurance costs 40 euros.',0.83],
        ['Tent rental deposits cost 90 euros.',0.74],
    ]);
    expect(await grounded(db,'How long can we rent a camera?')).toEqual([]);
    expect(await grounded(db,'How much does it cost to rent a camera?')).toEqual([]);
    expect(await grounded(db,'How much is tent rental?')).toEqual([]);
});

it('honors the full identifier in evidence even when normalizing a compound subject',async()=>{
    const db=withScores([
        ['Spare keys for LK 91 are inside box N8.',0.98],
        ['Duplicate keys for LK-91 are in bin P6.',0.57],
    ]);
    expect(await grounded(db,'Where are the spare keys for LK-91?')).toMatchObject([{localKey:'1'}]);
});
