// Diagnostic only. Group already scored paired responses by the requested position.
// Do not repair output text or change scores. Uses the same frozen text extractor.
import assert from 'node:assert/strict';
import {createReadStream,existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
import {createGunzip} from 'node:zlib';
import {answerOnly} from '../frontagent-listing/second-pass.mjs';
const lab=file=>resolve(process.env.Q_LAB,file);
const {signature,cases}=await import(pathToFileURL(lab('bank.mjs')));
const idx=new Map(cases.filter(t=>['direct','topic'].includes(t.category)).map(t=>[signature(t),t]));
assert.equal(idx.size,200);
const result=[];
const profiles=process.argv.slice(2).filter(arg=>!arg.startsWith('--'));
for(const profile of profiles.length?profiles:['nano','mini','vision','qwen']){
    assert(['nano','mini','vision','qwen'].includes(profile));
    const file=lab(profile+'.jsonl');
    const stream=existsSync(file)?createReadStream(file):createReadStream(file+'.gz').pipe(createGunzip());
    const pairs=new Map();
    for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        if(!line)continue;
        const {sig,rows}=JSON.parse(line),t=idx.get(sig);
        if(!t)continue;
        const direct=t.category==='direct',q=direct?t.q:t.steps[1][0];
        const position=q.match(/\b(first|second|last|before|after)\b/)[1];
        if(!pairs.has(q))pairs.set(q,{position});
        const pair=pairs.get(q),raw=rows[direct?0:1].text,word=answerOnly(raw);
        assert(!pair[t.category]);
        const {passes,plan}=rows[direct?0:1];
        assert.equal(passes.length,1);
        const {prompt_n,cache_n}=passes[0].timings;
        assert(Number.isInteger(prompt_n)&&Number.isInteger(cache_n));
        pair[t.category]={raw,input:prompt_n+cache_n,shortAnswer:!!plan?.shortAnswer,outcome:word===t.fact?'correct':word===t.rival?'opposite':word.length===1?'letter':'other'};
    }
    assert.equal(pairs.size,100);
    for(const [position,group] of Object.entries(Object.groupBy([...pairs.values()],p=>p.position)).sort()){
        for(const condition of ['direct','topic']){
            const row={profile,position,condition,n:group.length,correct:0,opposite:0,letter:0,other:0,shortAnswer:0,sameText:0,minTopicDelta:Infinity,maxTopicDelta:-Infinity};
            for(const p of group){
                row[p[condition].outcome]++;
                if(p[condition].shortAnswer)row.shortAnswer++;
                if(p.direct.raw===p.topic.raw)row.sameText++;
                const delta=p.topic.input-p.direct.input;
                row.minTopicDelta=Math.min(row.minTopicDelta,delta);
                row.maxTopicDelta=Math.max(row.maxTopicDelta,delta);
            }
            result.push(row);
        }
    }
}
const csv=[Object.keys(result[0]),...result.map(row=>Object.values(row))].map(row=>row.join(',')).join('\n')+'\n';
if(process.argv.includes('--save')){
    assert.equal(result.length,40);
    writeFileSync(lab('positions.csv'),csv);
}else process.stdout.write(csv);
