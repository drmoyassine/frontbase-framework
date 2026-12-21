import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {task,decode} from './strategies.mjs';
import {digest} from './extra.mjs';

const [bank,mode]=process.argv.slice(2);
const phases=mode.split('-');
const read=part=>readFileSync(new URL(bank+part,import.meta.url),'utf8');
const items=JSON.parse(read('.json'));
const keys=JSON.parse(read('-key.json'));
for(const item of items){
    for(const phase of phases){
        const choices=task(item,phase).menu;
        const labels=choices.map(pick=>decode(item,phase,pick));
        assert(labels.every(r=>r.source===keys[item.id].source));
        assert(labels.filter(r=>r.answer===keys[item.id].expected).length===1);
    }
}
if(process.env.PREFLIGHT){console.log(items.length,phases,'cases valid');process.exit(0)}
const logs=read('.jsonl').trim().split('\n').map(JSON.parse);
const by=new Map(logs.map(r=>[r.id+':'+r.phase,r]));
assert.equal(by.size,logs.length);
assert.equal(logs.length,phases.length*items.length);
for(const phase of phases){
    const stats={phase,score:0,wrongSource:0,fixes:0,losses:0,group:{},labels:{},tokens:0,prompt:0,cache:0};
    const times=[];
    for(const item of items){
        const {id,kind}=item;
        const log=by.get(id+':'+phase);
        assert.equal(log.hash,digest(task(item,phase)));
        const {answer,source}=decode(item,phase,log.pick);
        const key=keys[id];
        const passed=source===key.source&&answer===key.expected;
        const ref=decode(item,phases[0],by.get(id+':'+phases[0]).pick);
        const previous=ref.answer===key.expected&&ref.source===key.source;
        if(!passed&&process.env.DETAIL)console.log(phase,id,kind,answer,'expected',key.expected);
        stats.wrongSource+=Number(source!==key.source);
        stats.score+=Number(passed);
        stats.fixes+=Number(passed&&!previous);
        stats.losses+=Number(!passed&&previous);
        const group=stats.group[kind]??=[0,0];
        group[1]++;
        group[0]+=Number(passed);
        stats.labels[log.pick]=(stats.labels[log.pick]??0)+1;
        stats.tokens+=log.tokens;
        stats.prompt+=log.prompt;
        stats.cache+=log.cache;
        times.push(log.ms);
    }
    times.sort((a,b)=>a-b);
    console.log(JSON.stringify({...stats,median:times[Math.ceil(.5*times.length)-1],p95:times[Math.ceil(.95*times.length)-1]}));
    assert.equal(stats.wrongSource,0);
}
