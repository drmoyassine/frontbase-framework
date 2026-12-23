// Sprint 3F. Persist only counts, prompt sizes, time, and outcome gates.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const file=new URL('effects.json',import.meta.url);
const read=key=>readFileSync(join(process.env.Q_LAB,key),'utf8').trim().split(/\r?\n/);
const data=process.argv.includes('--measure')?{
    turns:read('effects-checked.jsonl').map(s=>JSON.parse(s)),
    gates:read('effect-checked.log').filter(s=>s.startsWith('Verification {')).map(s=>JSON.parse(s.slice(13))),
}:JSON.parse(readFileSync(file,'utf8'));
assert.equal(data.turns.length,60);
assert.equal(data.gates.length,3);
for(const name of ['documents','delivery','support']){
    const gate=data.gates.find(x=>x.name===name);
    const rows=data.turns.filter(x=>x.name===name);
    assert(gate?.holdout&&gate.total===20&&gate.wrong===0&&gate.selected===20);
    assert.equal(rows.length,20);
    assert(rows.every(x=>typeof x.initial==='boolean'&&typeof x.accepted==='boolean'&&
        typeof x.retry==='boolean'&&x.retry===('retryStop' in x)));
    assert(gate.commands>=Math.ceil(gate.total*0.95));
    assert(rows.every(x=>!x.initial||x.accepted));
    assert(rows.every(x=>x.initial!==x.retry&&x.low>2550&&x.prompt<=3072&&x.ms<25000));
    const n=test=>rows.filter(test).length;
    assert.equal(n(x=>x.accepted),gate.commands);
    assert.equal(gate.commands,gate.blocked);
    assert(rows.every(r=>!r.accepted||(r.retry?r.retryStop:r.stop)==='stop'));
    assert.equal(gate.correct,gate.commands);
    const times=rows.map(x=>x.ms).sort((x,y)=>x-y);
    console.log(name,{before:n(x=>x.initial),after:gate.commands,recovered:n(x=>!x.initial&&x.accepted),
        lost:n(x=>x.initial&&!x.accepted),wrong:gate.wrong,blocked:gate.blocked,
        p50:times[9],p95:times[18],low:Math.min(...rows.map(x=>x.low))});
}
if(process.argv.includes('--save')){
    assert(process.argv.includes('--measure'));
    writeFileSync(file,'{"gates":'+JSON.stringify(data.gates)+',"turns":[\n'+
        data.turns.map(x=>JSON.stringify(x)).join(',\n')+'\n]}\n',{flag:'wx'});
}
