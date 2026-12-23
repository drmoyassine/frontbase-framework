// Replay F5 on the retained, synthetic responses, or compare new logs with the same rubric.
// A reviewer decision applies ONLY to the complete response for the same question.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {banks,score} from './f5-answers.mjs';
import {facts} from './bank.mjs';

assert.equal(createHash('sha256').update(JSON.stringify(banks)).digest('hex'),
    '2e51590e884d9ee8080a188262c60782ec50de54e633026c429e940b233da390');
const review=readFileSync(new URL('../../../docs/evidence/frontagent-foundation-f5.jsonl',import.meta.url),'utf8')
    .trim().split('\n').map(line=>JSON.parse(line));
const original=new Map(review.map(r=>[JSON.stringify([r.group,r.i,r.text]),r.valid]));
for(const r of review)assert.equal(original.get(JSON.stringify([r.group,r.i,r.text])),r.valid);
const models=['nano','mini','vision','qwen','docker','remote'];
const groups={...banks,old:facts};
for(const model of models){
    const lines=process.argv[2]?readFileSync(resolve(process.argv[2],model+'.log'),'utf8').split(/\r?\n/):null;
    if(lines)assert(!lines.some(l=>l.startsWith('F5 failed ')),'Retain failures and review the interrupted run separately');
    const rows=lines?lines.filter(l=>l.startsWith('F5 answer ')||l.startsWith('Fact {')).map(l=>({
        group:'old',...JSON.parse(l.slice(l.indexOf('{')))
    })):review.filter(r=>r.model===model);
    const result={};
    const times=[],costs=[];
    for(const [group,bank] of Object.entries(groups)){
        let literal=0,correct=0,pending=0;
        const seen=new Set();
        for(const row of rows.filter(r=>r.group===group)){
            const {i,text,ms,tokens}=row;
            assert(Number.isInteger(i)&&bank[i]&&!seen.has(i)&&typeof text==='string');
            seen.add(i);
            if(row.failed){
                assert.equal(text,'');
                assert.equal(row.valid,false);
                continue;
            }
            const hit=group==='old'?row.hit:score(text,bank[i]).exact;
            if(hit)literal++;
            const ruling=original.get(JSON.stringify([group,i,text]));
            if(hit&&group!=='old')assert.notEqual(ruling,false);
            if(ruling===true||(hit&&group!=='old'))correct++;
            else if(ruling==null)pending++;
            if(group!=='old'){
                assert.equal(row.route,'model');
                assert(ms>=0&&ms<=45000);
                times.push(ms);
                if(tokens!=null){assert(tokens>0&&tokens<=4096);costs.push(tokens);}
            }
        }
        // An interrupted historical replay is explicitly incomplete. Never
        // make its denominator look like the full 20-case suite.
        if(!lines&&model==='qwen'&&group==='old')assert.equal(seen.size,11);
        else assert.equal(seen.size,bank.length);
        result[group]={n:seen.size,literal,correct,pending};
    }
    const q=(a,p)=>a.sort((x,y)=>x-y)[Math.ceil(p*a.length)-1]??null;
    console.log(model,JSON.stringify({...result,median:q(times,.5),p95:q(times,.95),max:q(times,1),
        counts:costs.length,medianTokens:q(costs,.5),p95Tokens:q(costs,.95)}));
}
