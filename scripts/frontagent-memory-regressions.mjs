// Permanent 1.1b failures. Keep the original source, competing records, answer
// label and paired negative in every replay. Never feed these labels to the model.
import assert from 'node:assert/strict';

export const permanent=[
    ['dev','damaged',['Where do damaged products go?', 'Where do new products go?',
        'Broken items are stored in York.', 'New products need labels.', 'York'],
        'Broken devices go to the repair center in Oslo.'],
    ['dev','kayak',['How long can I rent a kayak?', 'How much does it cost to rent a kayak?',
        'Kayaks can be rented for six hours.', 'Rowboats cost 12 euros to rent.', 'six hours'],
        'Rental kayaks are available for two hours.'],
    ['dev','keys',['Where do we store spare keys?', 'How many spare keys do we have?',
        'Duplicate door openers are kept in the safe.', 'Extra bulbs are in the closet.', 'safe'],
        'Broken items are stored in York.'],
    ['acceptance','airport',['How long is the airport bus ride?', 'How much is the airport bus ride?',
        'The airport shuttle journey lasts 55 minutes.', 'The downtown bus ride costs 4 euros.', '55 minutes']],
    ['transferCheck','projector',['How long can I rent a projector?', 'How much does it cost to rent a projector?',
        'Projector rental lasts six hours.', 'Speaker rental costs 21 dollars.', 'six hours']],
];

export function verifyMemoryFixtures(bank,cases,sources){
    for(const [key,name,fixture,rival] of permanent){
        if(key!==bank)continue;
        assert.deepEqual(cases.find(row=>row[0]===fixture[0]),fixture,name+' regression changed');
        if(rival)assert(sources.includes(rival),name+' competing note missing');
    }
}

export function memoryRegressions(bank,cases,hit,match,gate){
    const outcomes={};
    for(const [key,name,[q,negative,,,label]] of permanent){
        if(key!==bank)continue;
        const row=cases.find(r=>r.q===q);
        const absent=cases.find(r=>r.q===negative);
        assert.equal(row?.fact,label,name+' regression missing or relabeled');
        assert.equal(absent?.fact,null,name+' paired negative missing');
        outcomes[name]={source:hit(row),answer:hit(row)&&match(row),abstained:row.abstain,negative:absent.abstain};
        if(gate){
            assert(absent.abstain,name+' introduced unsupported evidence');
            if(name==='kayak')assert(row.abstain && /conflict.*duration/i.test(row.text),'Conflicting durations must prompt clarification');
            else assert(hit(row)&&match(row),name+' requires the correct source and answer');
        }
    }
    return outcomes;
}
