// Score the four arms from captured replies. No labels enter inference.
// Usage: node scripts/research/frontagent-workspace/report.mjs [--save]
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {answerOnly} from '../frontagent-listing/second-pass.mjs';

const lab=process.env.LAB4;
const models=['nano','mini','vision','qwen'];
const hash=s=>createHash('sha256').update(s).digest('hex');
const outcomes={};
const trials=[];
const text=(file)=>readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const quant=(rows,k,p)=>{
    const values=rows.map(t=>t[k]).sort((a,b)=>a-b);
    assert(values.every(Number.isFinite));
    return values[Math.ceil(values.length*p)-1];
};
const readJSON=path=>JSON.parse(text(resolve(lab,path)).split(/\r?\n/).filter(s=>!s.startsWith('[turn_metrics] ')).join('\n'));
const result={host:readJSON('host.txt'),qualification:readJSON('qualification.txt'),outcomes};
assert(!result.host.wrong&&!result.qualification.wrong);
const verify=(stage,model,n)=>{
    const log=text(resolve(lab,stage,model+'.log'));
    const path=resolve(lab,stage,model+'.jsonl');
    const data=text(path).trim().split('\n').map(s=>JSON.parse(s));
    const rows=data.filter(t=>t.kind!=='lookup');
    const lookups=data.filter(t=>t.kind==='lookup');
    assert.equal(rows.length,n*8);
    assert.equal(new Set(rows.map(t=>t.key)).size,rows.length);
    assert.equal(new Set(rows.map(t=>t.frozen)).size,1);
    assert.equal(lookups.length,n===20?10:3);
    for(const row of lookups){
        assert.equal(row.reply,row.slug);
        assert.deepEqual(row.sent,[{name:'pages_get',args:{id:row.source}}]);
    }
    const snapshots=Array.from(log.matchAll(/Minimum observed free MiB (\d+)/g),m=>Number(m[1]));
    const stats={promptSet:rows[0].frozen,lookups:lookups.length,readP50:quant(lookups,'ms',.5),
        minimumFreeMiB:Math.min(...rows.map(t=>t.free),...snapshots),conditions:{}};
    const jobs=[];
    for(const kind of ['title','path'])for(const prompt of ['normal','brief']){
        const subset=rows.filter(t=>t.kind===kind&&t.prompt===prompt);
        const instructions=new Set(subset.map(t=>t.system));
        assert.equal(instructions.size,1);
        const item={prompt:subset[0].system,identical:0};
        for(const switched of [false,true]){
            const group=subset.filter(t=>t.switched===switched);
            assert.equal(group.length,n);
            for(const row of group){
                const {q,actual,answer,rival,timings}=row;
                assert.equal(row.threads,6);
                assert.match(row.context,/\/4096\b/);
                assert(!row.tools.length&&!row.calls.length);
                assert.equal(timings.cache_n,0);
                assert.equal(answerOnly(actual)===answer.toLowerCase(),row.correct);
                assert.equal(answerOnly(actual)===rival.toLowerCase(),row.opposite);
                jobs.push({key:row.key,kind,q,answer,rival,prompt,switched});
                if(!switched){
                    const paired=subset.filter(p=>p.q===q&&p.switched);
                    assert.equal(paired.length,1);
                    if(paired[0].actual===actual)item.identical++;
                }
                trials.push(JSON.stringify([stage,model,row.key,q,answer,rival,actual,row.first,row.total,row.updates]));
            }
            item[switched?'interrupted':'fresh']={n,correct:group.filter(t=>t.correct).length,
                opposite:group.filter(t=>t.opposite).length,firstP50:quant(group,'first',.5),
                firstP95:quant(group,'first',.95),totalP50:quant(group,'total',.5)};
        }
        stats.conditions[kind+'-'+prompt]=item;
    }
    const order=j=>Number(j.key.split('-')[1])*8+Number(j.kind==='path')*4+Number(j.prompt==='brief')*2+Number(j.switched);
    const prompts={normal:stats.conditions['title-normal'].prompt,brief:stats.conditions['title-brief'].prompt};
    assert.equal(hash(JSON.stringify([jobs.sort((a,b)=>order(a)-order(b)),prompts])),stats.promptSet);
    outcomes[stage+'-'+model]=stats;
    console.log(stage,model,stats.minimumFreeMiB,Object.values(stats.conditions).map(t=>[t.fresh.correct,t.interrupted.correct,t.identical,t.fresh.opposite,t.fresh.firstP50,t.interrupted.firstP50]));
};
for(const s of ['pilot','candidate'])verify(s,'nano',4);
for(const model of models)verify('final',model,20);
if(process.argv.includes('--save')){
    const data=trials.join('\n')+'\n';
    result.columns=['stage','model','key','query','expected','alternative','reply','firstMs','totalMs','updates'];
    result.trialHash=hash(data);
    writeFileSync(new URL('replies.jsonl',import.meta.url),data);
    writeFileSync(new URL('results.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
}