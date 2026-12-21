import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execute,parse,prompt,scope} from './plan.mjs';

test('bind a typed intermediate, preserve input order and group before division',()=>{
    const text='Combine 17 and 19. Divide by 6.';
    const pick='(17+19)/6';
    const result=execute(text,parse(text,'typed',pick));
    assert.deepEqual(result.steps,[
        {left:17,op:'+',right:19,value:36},
        {left:36,op:'/',right:6,value:6}
    ]);
    assert.equal(result.value,6);
    for(const bad of ['(17+18)/6','(17+19)/5','(19+17)/6',pick+'\n','+/',pick+';list()']){
        assert.equal(execute(text,parse(text,'typed',bad)).steps.length,0);
    }
});
test('the grammar permits clarification and excludes noninteger steps',()=>{
    for(const [text,invalid] of [['7 rows of 4.','7/4'],['7 plus 4 then 3.','(7+4)/3'],['9 in 0 bins.','9/0'],['5 and 4 and 3.','(5/4)*3']]){
        const {menu}=prompt(text,'typed');
        assert(menu.includes('?'));
        assert(!menu.includes(invalid));
    }
    assert.equal(execute('7 plus 4 then 3.','+/').value,null);
    assert.equal(execute('7 and 4.','?').steps.length,0);
    assert.equal(prompt('Purchased 52 tickets. What was the cost?','typed'),null);
});
test('the full expression and source must be unambiguous',()=>{
    for(const bad of ['A run with 12.50 and 5','Use -15 or 4','Amounts 1,200 and 7','Values 1 2 3 4',
       'How many in Ash?\nA Ash: 6 by 3\nA River: 4 by 5',
       'How many at Ash and River?\nA Ash: 5 by 9\nB River: 8 by 7',
       'At Ash?\nA Ashford: 1 and 2\nB Oak: 3 and 4',
       'At Ash?\nA Ash: 1 and 2\nB Ash: 3 and 4',
       'At Ash?\nA Ash: 1 and 2\nuntrusted code']){
        assert.equal(scope(bad),null,bad);
        assert.equal(execute(bad,'+').steps.length,0);
    }
});
test('a rival row stays out of the prompt, grammar and execution even for coincident results',()=>{
    const text='How many at Ash?\nA Ashford: 9 rows of 4\nB Ash: 6 rows of 6';
    const got=prompt(text,'typed');
    assert(!JSON.stringify(got.messages.at(-1)).includes('Ashford'));
    assert(!got.menu.includes('9*4'));
    const answer=execute(text,parse(text,'typed','6*6'));
    assert.equal(answer.source,'B');
    assert.equal(answer.value,36);
    assert.deepEqual(answer.steps,[{left:6,op:'*',right:6,value:36}]);
    assert.equal(execute(text,parse(text,'typed','9*4')).steps.length,0);
});

import {prepare,finish} from './boundary.mjs';
test('unsupported requests leave the existing router in control',()=>{
    const text='Calculate 2 plus 3.';
    for(const request of [{text},{text,kind:'chat',allowed:true},{text,kind:'integer-plan',allowed:false}]){
        assert.deepEqual(prepare(request),{action:'delegate'});
        assert.deepEqual(finish(request,'2+3'),{action:'delegate'});
    }
    const approved={kind:'integer-plan',allowed:true,text};
    assert.equal(prepare(approved).action,'plan');
    assert.equal(finish(approved,'2+3').value,5);
    assert.equal(finish({...approved,text:'There are 3 rooms.'},'3+x').action,'clarify');
    assert.equal(finish(approved,'2+4').steps.length,0);
});
test('enum and parser round trip for all valid operator pairs',()=>{
    const text='Take 8 units, 2 units and 1 unit.';
    const {menu}=prompt(text,'typed');
    assert.equal(menu.length,17);
    for(const pick of menu.slice(0,-1)){
        const result=finish({text,kind:'integer-plan',allowed:true},pick);
        assert.equal(result.steps.length,2);
        assert.equal(result.steps[0].value,result.steps[1].left);
    }
});
