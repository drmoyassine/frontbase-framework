import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {first,revise,decide,receipt} from './policy.mjs';
import {digest} from './extra.mjs';

const [bank,rounds]=process.argv.slice(2);
const read=f=>readFileSync(new URL(bank+f,import.meta.url),'utf8');
const data=JSON.parse(read('.json')),keys=JSON.parse(read('-key.json'));
const check=rounds==='check';
const lines=check?[]:read('.jsonl').trim().split('\n').map(JSON.parse);
const history=new Map();
let previous=null,index=0;
for(let j=1;j<= (check?1:Number(rounds));j++){
    const states=new Map();
    const metrics=[];
    for(const item of data){
        const key=keys[item.id],picks=history.get(item.id)??[];
        const job=j===1?first(item):revise(item,picks.at(-1));
        if(check){
            assert.equal(job.menu.filter(p=>decide(item,p,key).ok).length,1,item.text);
            for(const p of job.menu){
                assert.equal(receipt(item,p).source,key.source);
                assert.deepEqual(revise(item,p).menu,job.menu);
            }
            continue;
        }
        if(new Set(picks).size===picks.length){
            const row=lines[index++];
            assert(row,item.id);
            assert.deepEqual([row.id,row.phase,row.hash],[item.id,'c'+j,digest(job)]);
            picks.push(row.pick);
            history.set(item.id,picks);
            metrics.push(row);
        }
        const state=decide(item,picks.at(-1),key);
        assert(!state.wrong);
        states.set(item.id,state);
        if(process.env.DETAIL)console.log(item.id,key.group,key.expected,picks.join(' >> '),state.ok);
    }
    if(check){console.log(data.length,'fixtures verified');break;}
    const all=[...states.values()];
    const group={};
    for(const [id,r] of states){
        const entry=group[keys[id].group]??=[0,0];
        entry[0]+=Number(r.ok);entry[1]++;
    }
    const fixed=previous?[...states].filter(([id,r])=>r.ok&&!previous.get(id).ok).length:0;
    const broken=previous?[...states].filter(([id,r])=>!r.ok&&previous.get(id).ok).length:0;
    const times=metrics.map(r=>r.ms).sort((a,b)=>a-b);
    console.log(JSON.stringify({j,group,passed:all.filter(r=>r.ok).length,fixed,broken,net:fixed-broken,wrong:all.filter(r=>r.wrong).length,
      guesses:all.filter(r=>r.guessed).length,needless:all.filter(r=>r.needless).length,
      invoked:metrics.length,totalMs:times.reduce((a,b)=>a+b,0),p50:times[Math.ceil(times.length*.5)-1],p95:times[Math.ceil(times.length*.95)-1],
      prompt:metrics.reduce((s,r)=>s+r.prompt,0),cache:metrics.reduce((s,r)=>s+r.cache,0),tokens:metrics.reduce((s,r)=>s+r.tokens,0)}));
    previous=states;
}
assert.equal(index,lines.length);
