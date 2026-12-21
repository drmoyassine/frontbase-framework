import {test} from 'node:test';
import assert from 'node:assert/strict';
import {first,revise,receipt,decide} from './policy.mjs';

test('only the requested row reaches the model in either pass',()=>{
    const item={kind:'lookup',text:'What is the current status at Moss?\nA Mossy: secret rival\nB Moss: Current open, previous pending'};
    for(const job of [first(item),revise(item,'closed')]){
        assert(!JSON.stringify(job).includes('secret rival'));
        assert(job.messages.at(-1).content.includes('Current open'));
    }
    assert.equal(receipt(item,'pending').source,'B');
    assert(decide(item,'open',{expected:'open',source:'B',value:null}).ok);
    assert(!decide(item,'open',{expected:'open',source:'A',value:null}).ok);
    assert.throws(()=>first({...item,text:item.text.replace('Mossy','Moss')}));
});
test('a valid calculator receipt can be inappropriate for the goal',()=>{
    const item={kind:'math',text:'A store has 11 desks and 19 chairs. What is the sales tax?'};
    const key={expected:'?',value:null,source:''};
    assert.equal(receipt(item,'11+19').value,30);
    assert(revise(item,'11+19').messages[1].content.includes('11+19=30'));
    assert(decide(item,'11+19',key).guessed);
    assert(decide(item,'?',key).ok);
    assert.throws(()=>revise(item,'11+23'));
});
test('wrong operations cannot get credit by coincidence',()=>{
    const item={kind:'math',text:'Count 2 pairs of 2 markers.'};
    const key={expected:'*',value:4,source:''};
    assert(!decide(item,'2+2',key).ok);
    assert(decide(item,'2*2',key).ok);
    assert(decide(item,'?',key).needless);
});
test('second step must use the preceding result',()=>{
    const item={kind:'math',text:'12 bins with 9 plates each plus 6 spare plates. How many plates?'};
    const r=receipt(item,'(12*9)+6');
    assert.equal(r.steps[1].left,108);
    assert.equal(r.value,114);
    assert.throws(()=>receipt(item,'(9*12)+6'));
    assert.throws(()=>receipt(item,'list_pages()'));
});

import {task,decode} from './strategies.mjs';
test('active strategy and output representation never change the granted row',()=>{
    const item={kind:'diagnosis',text:'At Rock, what failed?\nA Rocky: unrelated private record\nB Rock: cause unavailable',options:['link','drive','power','unknown']};
    for(const phase of ['direct','cued','text','guided']){
        const job=task(item,phase);
        assert(!JSON.stringify(job).includes('unrelated private record'));
        assert.deepEqual(decode(item,phase,job.menu[3]),{source:'B',answer:'unknown'});
        assert.throws(()=>decode(item,phase,'inject'));
    }
});
test('all four D conditions preserve options in order',()=>{
    const item={kind:'sequence',text:'What comes next?',options:['dry','prepare','wash','tag']};
    for(const phase of ['direct','cued','text','guided']){
        assert.deepEqual(task(item,phase).menu.map(v=>decode(item,phase,v).answer),item.options);
    }
});
