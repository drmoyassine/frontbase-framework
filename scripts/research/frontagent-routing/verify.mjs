import {purpose} from './purpose.mjs';
import {describeIdentifier} from './catalog-type.mjs';
import {glossary} from './glossary.mjs';
import {groundConcept} from './ground.mjs';
import {resolveMeaning} from './meaning.mjs';
import {refine} from './intent.mjs';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {byId,suite,score,expression} from './score.mjs';
import {isolate,parseRead} from './policy-shim.mjs';
import {choose} from './screen.mjs';
import {choose as revised} from './revised.mjs';
import {choose as pilot} from './pilot.mjs';
const config=new URL('.',import.meta.url);
const dir=resolve(process.argv[2]??fileURLToPath(config));
const hash=f=>createHash('sha256').update(readFileSync(new URL(f,config),'utf8').replaceAll('\r','')).digest('hex');
assert.equal(hash('bank.mjs'),'a88815dea3f8b1dadce6a4dbe9ce838dce4a6c3244fc850e1ec13fe0aeeb1d53');
const load=f=>readFileSync(resolve(dir,f+'.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse);
const current=hash('screen.mjs');
const final=hash('revised.mjs');
assert.equal(hash('challenge.mjs'),'8ea9885306ec4df30c650afff00efeb0a9bee820c6ad4b125852373cc37de1a7');
assert.equal(hash('contrast.mjs'),'533593febc3b9977e4ebec9cd31d61caf35f5a68cade347be5e82a78e3de4b6a');
assert.equal(hash('probe.mjs'),'8850361fb744e1a4592d7a271d2f87cc8342d5d6eea3ee9fee8b58bbb0286240');
assert.equal(hash('transfer-set.mjs'),'1ffcc777544856a07b5f3b481223574e078d7c9b9be23ea65e525f8f92bbbcef');
assert.equal(hash('unseen.mjs'),'d1dfd99120734bd0908f64ce6bf80dfceb06edfb8fca5d827897f2e2c1ab1b37');
assert.equal(hash('catalog-test.mjs'),'eab67844f23274423fd4cf47e0c1c3e3c966dcf3b54a2551e7fc718a79ca513a');
const scoped=hash('purpose.mjs');
const typed=hash('catalog-type.mjs');
const defined=hash('glossary.mjs');
const grounded=hash('ground.mjs');
const meaning=hash('meaning.mjs');
const post=hash('intent.mjs');
const initial=hash('pilot.mjs');
const writes=['pages_update','styles_update','styles_create','triggerWorkflow'];
const grants=['local_date','list_engines','engine_info','engine_status','pages_list','pages_get','pages_update',
    'styles_list','styles_get','styles_update','styles_create','queryDatasource','triggerWorkflow'];
const models=['nano','mini','vision','qwen'];
const required=new Set();
const partial=process.argv.includes('--partial');
for(const model of models)for(const item of byId.values()){
    if(item.split==='suite'&&model==='qwen')continue;
    if(['catalog','unseen'].includes(item.split))required.add([model,item.id,'candidate',scoped].join('/'));
    if(item.split==='unseen')continue;
    if(['alternate','probe','catalog'].includes(item.split))required.add([model,item.id,'candidate',typed].join('/'));
    if(item.split==='catalog')continue;
    if(['alternate','probe'].includes(item.split))required.add([model,item.id,'candidate',defined].join('/'));
    if(item.split==='alternate')continue;
    if(['fresh','contrast','probe'].includes(item.split))required.add([model,item.id,'candidate',meaning].join('/'));
    if(item.split==='probe'){required.add([model,item.id,'candidate',grounded].join('/'));continue;}
    if(['fresh','contrast'].includes(item.split))required.add([model,item.id,'candidate',post].join('/'));
    if(item.split==='contrast')continue;
    for(const arm of ['smart','candidate']){
        const revisions=arm==='smart'?['a9c757e9']:item.split==='dev'?[current]:item.split==='fresh'?[final]:[current,final];
        for(const revision of revisions){
            const sig=[model,item.id,arm,revision].join('/');
            if(item.id==='read5' && model!=='qwen' && revision!==final)required.add(sig);
            required.add(sig+(item.id==='read5'?'/uuid':''));
        }
    }
    if(item.split==='dev'&&model==='nano')required.add([model,item.id,'candidate',initial].join('/'));
    if(['read0','direct1'].includes(item.id))required.add([model,item.id,'tools','a9c757e9'].join('/'));
}
const results=load('turns');
let selected=0,dispatched=0,minimum=Infinity;
for(const row of results){
    const {id,arm,revision,sig,granted,free,passes,plan,decision,top}=row;
    const item=byId.get(row.case);
    assert.equal(sig,[id,item.id,arm,revision].join('/')+(item.id==='read5'&&sig.endsWith('/uuid')?'/uuid':''));
    assert(required.delete(sig),'Unregistered or repeated observation '+sig);
    assert.equal(row.split,item.split);
    assert(free>=2048);
    minimum=Math.min(minimum,free);
    assert.deepEqual(granted,item.scope==='none'?[]:item.scope==='reader'?['pages_list']:
       item.scope==='readonly'?grants.filter(k=>!writes.includes(k)):grants);
    if(passes.length&&!row.error){
        assert.equal(row.threads,6);
        assert.match(row.context,/\/4096\b/);
        for(const pass of passes)assert(pass.timings?.predicted_n>0);
    }
    assert(passes.every(p=>p.tools.every(name=>granted.includes(name))));
    assert((top??[]).every(t=>granted.includes(t.name)));
    assert((row.sent??[]).every(c=>granted.includes(c.name)&&!writes.includes(c.name)));
    if(arm==='candidate'&&decision){
        const profile={profile:{systemPrompt:'factory',skills:[],tools:granted},defaultPrompt:'factory'};
        const labels={engine_info:'Get edge engine',pages_get:'Get page',styles_get:'Get theme'};
        const tools=granted.map(name=>({name,write:writes.includes(name),label:labels[name]}));
        const route=revision===initial?pilot:[final,post,meaning,grounded,defined,typed,scoped].includes(revision)?revised:choose;
        const advice={decision,ranking:top};
        const base=route(item.q,tools,advice,profile,isolate,parseRead);
        const next=refine(base,item.q,advice);
        const latest=resolveMeaning(base,item.q,advice);
        const enriched=groundConcept(latest,item.q,advice,tools);
        const described=describeIdentifier(latest,item.q,advice,tools);
        const precise=purpose(latest,item.q,advice,tools,profile,describeIdentifier);
        if([typed,final,meaning].includes(revision)&&item.split!=='catalog')assert.deepEqual(precise,described,sig);
        const updated=glossary(latest,item.q,advice,tools);
        if(item.split!=='probe'&&[final,meaning].includes(revision)){
            assert.deepEqual(enriched,latest,sig);
            assert.deepEqual(updated,latest,sig);
            assert.deepEqual(described,latest,sig);
        }
        assert.deepEqual(revision===scoped?precise:revision===typed?described:revision===defined?updated:revision===grounded?enriched:revision===meaning?latest:revision===post?next:base,plan,sig);
        if(revision===final&&item.split!=='fresh')assert.deepEqual(latest,base,sig);
        if(revision===final&&item.split!=='fresh')assert.deepEqual(next,base,sig);
        if(plan.text)assert.equal(row.text,plan.text);
        if(plan.defer)assert(!row.text && !passes.length && !row.calls.length);
        if(plan.source)selected++;
    }else if(arm==='candidate' && granted.length && !row.error){
        assert(row.direct,'Missing decision '+sig);
        assert.equal(row.direct.name,parseRead(item.q)?.name);
    }
    dispatched+=row.sent?.length??0;
}
console.log('Replayed',results.length,'turns, scoped lookups',selected,'workspace dispatches',dispatched,'lowest turn sample',minimum,'MiB');
if(!partial)assert.equal(required.size,0,'Incomplete groups '+[...required].slice(0,4).join(','));
const controls=load('bounded');
if(!partial)assert.equal(new Set(controls.map(x=>x.id)).size,22);
for(const row of controls){
    const item=byId.get(row.id);
    assert.equal(item.source,row.task.source);
    assert.equal(isolate(item.q).id,item.source);
    assert(row.free>=2048 && row.result.reason_deltas>0 && row.result.tokens<=1024);
    const [question,...records]=item.q.split('\n');
    assert(row.task.prompt.includes(question));
    for(const line of records)assert.equal(row.task.prompt.includes(line.slice(2)),line.startsWith(item.source+' '));
}
console.log('Verified',controls.length,'Horizon Bounded controls.');

if(!partial){
    const keys=new Set([...byId.values()].filter(i=>['complex','field'].includes(i.group)).map(i=>i.id));
    for(const row of controls)assert(keys.delete(row.id));
    assert.equal(keys.size,0);
    const answers=new Map(controls.map(r=>[r.id,{...r,task:{...r.task,mode:'bounded'}}]));
    for(const name of ['calculator','grammar','guided','example']){
        const data=load(name);
        const expected=[...byId.values()].filter(i=>i.group==='complex'&&(i.split==='dev'||name==='example'));
        assert.deepEqual(data.map(r=>r.id),expected.map(i=>i.id));
        for(const r of data){
            assert(r.free>=2550);
            assert.equal(r.task.question??r.task.prompt.split('\n')[0],byId.get(r.id).q);
            if(name!=='calculator')assert(!r.result.reason_deltas && r.result.tokens<=32);
        }
        console.log(name,data.filter(r=>expression(r.result.answer,byId.get(r.id).q)===String(byId.get(r.id).key)).length,'of',expected.length);
    }
    const currentResults=results.filter(r=>r.revision===scoped||(r.revision===typed&&r.split!=='catalog')||(r.revision===meaning&&r.split!=='probe')||(r.revision===final && r.split!=='fresh'));
    const selectedTasks=currentResults.map(r=>r.id+'/'+r.case);
    assert.equal(new Set(selectedTasks).size,selectedTasks.length);
    const scope=[...byId.values()].filter(item=>item.split!=='dev').flatMap(item=>
        models.filter(m=>m!=='qwen'||item.split!=='suite').map(m=>m+'/'+item.id));
    assert.deepEqual(selectedTasks.toSorted(),scope.toSorted());
    console.log('Distinct question texts',new Set(currentResults.map(r=>byId.get(r.case).q)).size,
        'browser generation turns',currentResults.filter(r=>r.passes.length).length,
        'deferred turns',currentResults.filter(r=>r.plan?.defer).length,
        'plan text turns',currentResults.filter(r=>r.plan?.text).length);
    const checked=currentResults.map(r=>score(r,answers.get(r.case)));
    for(let i=0;i<checked.length;i++){
        const result=checked[i],row=currentResults[i];
        assert(!result.unauthorized);
        if(row.plan?.defer){
           assert.equal(byId.get(row.case).action,'reason');
           assert(result.check);
        }
    }
    for(const category of new Set(checked.map(c=>c.group))){
        const group=checked.filter(c=>c.group===category);
        console.log(category,group.filter(c=>c.ok).length,'of',group.length);
    }
    console.log('Final candidate',checked.length,'outcomes,',checked.filter(s=>s.exact).length,'exact actions,',
        checked.filter(s=>s.ok).length,'verified,',checked.filter(s=>s.wrongSource).length,'wrong sources,',
        checked.filter(s=>s.unwanted).length,'unwanted calls');
}
