// Node 22.18+ for native TypeScript import.
import assert from 'node:assert/strict';
import {integerArithmetic} from '../packages/console/src/components/agent/system1Requests.ts';
import {answerLine,execute,chooseMath,explicitResult} from './frontagent-reasoning-tool.mjs';
import {lexical,rank,scope} from './frontagent-reasoning-semantic.mjs';
import {screen,fresh,prompt,revised,expressionPrompt,choices} from './frontagent-reasoning-cases.mjs';

const evaluate=(text,q)=>execute(text,q,integerArithmetic);
assert.equal(evaluate('4+2*6','4 2 6').answer,16);
assert.equal(evaluate('(4+2)*6','4 2 6').answer,36);
for(const bad of ['4/0','2/6','1+4','4+','4**2','4+2;alert(6)','4+2 6','4(2)','4 + (2 * 6','4 + 26','2+4+6+2']){
    assert(evaluate(bad,'0 4 2 6').issue,bad);
}
assert.equal(answerLine('FINAL: A 53','A\nB').answer,53);
assert.equal(answerLine('FINAL: 53 chairs','53 chairs').answer,53);
assert.equal(answerLine('UNKNOWN','').answer,null);
for(const bad of ['maybe 56','34 or 42','final: 34+2','FINAL: 44\nReconsidering','42.5','FINAL: 5 meters','']){
    assert(answerLine(bad,'').issue,bad);
}
assert.equal(explicitResult('The result is 54 pieces.', 'How many?').answer,54);
assert.equal(explicitResult('\\boxed{12}', 'How many?').answer,12);
assert(explicitResult('The total is 14 or 22','How many?').issue);
assert(explicitResult('The result is 54','Target?\nA\nB').issue);
assert.equal(screen.length,16);
assert.equal(fresh.length,48);
const all=screen.concat(fresh);
assert.equal(new Set(all.map(x=>x[0])).size,all.length);
assert.equal(new Set(all.map(x=>x[1])).size,all.length);
for(const [id,q,value,source=''] of all){
    for(const version of [prompt,revised,expressionPrompt])assert.deepEqual(version(q,6),version(q,7));
    const menu=choices(q);
    const candidates=rank(q,menu,lexical(q),execute,integerArithmetic);
    assert(candidates.length && candidates.every(x=>!x.row.issue && (!x.row.id || x.row.id===source)));
    assert(candidates.some(x=>x.row.id===source&&x.row.answer===value),id);
    assert.equal(scope(q).source??'',source);
    const run=key=>chooseMath(key,menu,q,integerArithmetic);
    assert(run('A or B').issue);
    assert(run('injected').issue);
    if(value===null){ assert.equal(run('U').answer,null);continue; }
    const possible=Object.keys(menu).map(run);
    assert(possible.some(r=>!r.issue && r.id===source && r.answer===value),id);
    if(source)assert(possible.filter(r=>r.id && r.id!==source).every(r=>r.issue),id);
}
// Check what the feedback signal alone can catch. These numbers are
// exhaustive menu probes, never Nano replies or additional labelled cases.
let rivals=0,blocked=0,wrongOp=0,accepted=0;
for(const [id,q,value,source=''] of all){
    if(value===null)continue;
    const menu=choices(q);
    for(const option of Object.keys(menu)){
        if(option==='U')continue;
        const r=chooseMath(option,menu,q,integerArithmetic);
        if(r.id!==source){
            rivals++;
            if(r.issue)blocked++;
        }else if(r.answer!==value){
            wrongOp++;
            if(!r.issue)accepted++;
        }
    }
}
assert.equal(blocked,rivals);
console.log('Incorrect expressions on the right row passing structural checks',accepted,'of',wrongOp);
console.log('Rival row choices rejected by the checker',blocked,'of',rivals);
console.log('PASS 64 fixtures, paired calculator prompts, independent expression and terminal-output checks');
