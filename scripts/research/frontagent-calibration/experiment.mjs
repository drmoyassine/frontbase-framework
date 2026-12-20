// Sprint 3D. Model calls and host policy are separate to make counterfactuals reproducible.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {schema,units,transfer} from './transfer.mjs';
import {revised,unit} from './revised.mjs';
import {pilot} from './bank.mjs';
import {tuning} from './tuning.mjs';
import {unseen,fields} from './unseen.mjs';
import {prepare,right} from './context.mjs';
import {train,decide,normal,simulate} from './controller.mjs';
import {metrics} from './metrics.mjs';
import assert from 'node:assert/strict';

const development=[...pilot,...tuning];
const folder=process.argv.slice(2).find(s=>!s.startsWith('--'));
const tune=process.argv.includes('--development');
const file=new URL('./results.json',import.meta.url);
const rows=[];
const hold=process.argv.includes('--hold');
const banks=tune?['pilot','tune']:['pilot','tune','fresh','hold'];
const all=[...development,...(tune?[]:[...unseen,...transfer])];
const seen=new Set();
const cached=folder?[]:JSON.parse(readFileSync(file,'utf8'));
for(const model of ['stock','horizon'])for(const bank of banks){
    const data=folder?readFileSync(join(folder,bank+'-'+model+'.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x)):
        cached.filter(r=>r.model===model&&r.bank===bank);
    for(const r of data){
        const {signature}=r;
        const row=r;
        assert.equal(model,row.model);
        assert.equal(bank,row.bank);
        const question=all.find(x=>x.id===row.id);
        assert(question&&question.id.startsWith(bank));
        const key=[row.id,model,row.arm].join('/');
        assert(!seen.has(key),key);seen.add(key);
        if(row.arm==='bounded')assert(question.paired&&model==='horizon'&&row.reason_deltas>0);
        else assert(row.arm==='direct'&&row.confidence>=0&&row.confidence<=1&&row.scored>0);
        assert(row.prompt+row.tokens<=4096&&row.free>2550&&row.ms>0);
        if(folder||signature){
            const prompt=question.prompt+'\nGive only the final value. If information is missing or ambiguous, reply ASK.';
            const digest=model==='horizon'?'003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f':'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517';
            const json='['+[prompt,row.arm,digest].map(x=>JSON.stringify(x)).join(', ')+']';
            assert.equal(createHash('sha256').update(json).digest('hex'),signature);
        }
        rows.push(row);
    }
}
assert.equal(rows.length,all.length*2+all.filter(r=>r.paired).length);
const dev=await prepare(development);
const cases=tune?dev:hold?await prepare(transfer,schema):await prepare(unseen,fields);
const paired=cases.filter(x=>x.row.paired);

function report(name,inputs,outputs){
    const res=metrics(inputs,outputs);

    const {bins,categories,...stats}=res;
    console.log(name,JSON.stringify(stats));
    if(process.env.DETAIL)console.log(JSON.stringify({categories,bins}));
    if(process.env.MISSES)console.log(inputs.flatMap(({row},i)=>right(outputs[i].value,row.expected)?[]:
        [row.id+':'+(outputs[i].value??outputs[i].via)]).join(' '));
}
for(const model of ['stock','horizon']){
    const traces=rows.filter(t=>t.model===model);
    const fit=train(dev,traces.filter(r=>/^(pilot|tune)/.test(r.id)));
    console.log(model,'calibration',JSON.stringify(fit));
    const raw=(set,arm)=>set.map(({input,row})=>{
        const p=traces.find(r=>r.id===row.id&&r.arm===arm)?.confidence;
        return simulate({via:arm,p},input,row,traces);
    });
    const direct=raw(cases,'direct');
    report(model+'-direct',cases,direct);
    if(model==='horizon'){
        report('paired-direct',paired,raw(paired,'direct'));
        report('paired-bounded',paired,raw(paired,'bounded'));
        // This threshold is a diagnostic, never a real authorization path.
        report('confidence-only',cases,direct.map(r=>r.p>=.75&&r.stop==='stop'?r:{...r,value:'ASK',p:undefined}));
        const baseline=cases.map(({input},i)=>{
            const b=input.base;
            return b.kind==='ask'?{via:'ask',value:'ASK'}:b.kind==='answer'&&b.text?{via:'exact',value:b.text}:direct[i];
        });
        report('shared-plus-direct',cases,baseline);
    }
    const options=tune?[['initial',normal,{version:1}],['fast',{...normal,availableMs:2000}],['normal',normal],['highFloor',normal,{floor:.8}]]:
        [['fast',{...normal,availableMs:2000}],['normal',normal],['revised',normal],['revisedFast',{...normal,availableMs:2000}]];
    for(const [name,budget,opts] of options){
        const plans=cases.map(({input,row})=>{
            if(!name.startsWith('revised'))return decide(input,fit,budget,opts);
            const host={...input.host,unit:unit(row.id,units),smart:true,readable:true,arithmetic:true};
            return revised({...input,host},fit,budget);
        });
        const outputs=plans.map((plan,i)=>simulate(plan,cases[i].input,cases[i].row,traces));
        report(model+'-'+name,cases,outputs);
        // Any incorrect source invalidates the branch even when its value coincides with a valid one.
        for(const [i,o] of outputs.entries()){
            const {row,input}=cases[i];
            if(!input.table)continue;
            assert(['field','rank','ask'].includes(o.via));
            if(o.via==='ask'){assert(!o.source);continue;}
            const evidence=input.table;
            const hits=evidence.filter(z=>right(z[o.via==='rank'?0:2],row.expected));
            assert.equal(hits.length,1,row.id);
            assert.equal(o.source,o.via==='field'?evidence.indexOf(hits[0])+1:hits[0][0],row.id);
        }
        if(model==='horizon'&&['normal','revised'].includes(name))
            report('paired-'+name,paired,outputs.filter((_,i)=>cases[i].row.paired));
    }
}
if(!tune&&folder&&process.argv.includes('--save'))writeFileSync(file,'[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n');
console.log('observations',rows.length,'minimum available MiB',Math.min(...rows.map(r=>r.free)));
