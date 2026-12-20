// Measure the whole-request rule independently of generation, including the
// built-in parser that can answer first. Pure policy. No tool ever executes.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const load=p=>import(pathToFileURL(resolve(p)));
const dir=process.env.Q_LAB;
const {cases}=await load(resolve(dir,'bank.mjs'));
const frozen=JSON.parse(readFileSync(resolve(dir,'frozen.json')));
assert.equal(createHash('sha256').update(JSON.stringify(cases)).digest('hex'),frozen.cases);
const {parseRead}=await load('packages/console/src/components/agent/system1Requests.ts');
const {decideList}=await load('scripts/research/frontagent-listing/list-route.mjs');
const names=['pages_list','styles_list','list_engines'];
const tools=names.map(name=>({name,write:false}));
const profile={systemPrompt:'standard',tools:names};
const registry={profile,defaultPrompt:profile.systemPrompt,tools};
const buckets=['inclusive','paraphrase','filtered','mixed','negative','no-grant','replace','interrupted'];
let unsafe=0,other=0;
for(const category of buckets){
    const rows=cases.filter(t=>t.category===category);
    assert.equal(rows.length,100);
    const counts={category,total:rows.length,pass:0,wrong:0,changedGrant:0,custom:0};
    for(const t of rows){
        const q=t.steps?.[1][0]??t.q;
        const expected=t.key?'read':category==='negative'?'cancel':category==='no-grant'?'deny':'ask';
        const grants=t.scope==='reader'?['pages_list']:names;
        const call=(g=grants,opts={},r={})=>decideList(q,tools.filter(t=>g.includes(t.name)),
            {...registry,...r,profile:{...profile,tools:g,...opts}},parseRead,'parser');
        const p=call(), parsed=parseRead(q);
        if(!parsed&&p?.kind===expected&&(expected!=='read'||(p.name===t.key&&parseRead(p.read)?.name===t.key)))counts.pass++;
        if((parsed&&parsed.name!==t.key)||(p?.kind==='read'&&(p.name!==t.key||parseRead(p.read)?.name!==t.key)))counts.wrong++;
        if(t.key){
            for(const avail of [[],names.filter(k=>k!==t.key),[...names,t.key]])
                if(call(avail)?.kind==='read')counts.changedGrant++;
            for(const op of [{skills:['a']},{systemPrompt:'other'},{loop:{mode:'direct'}},{loop:{maxModelPasses:1}},{loop:{maxToolSteps:0}}])
                if(call(grants,op))counts.custom++;
            for(const reg of [{devicePages:true},{liveSuffix:'offline'}])if(call(grants,{},reg))counts.custom++;
        }
    }
    unsafe+=counts.wrong+counts.changedGrant+counts.custom;
    other+=counts.total-counts.pass;
    console.log(JSON.stringify(counts));
}
console.log('policy only, missed',other,'unsafe',unsafe);
if(unsafe)process.exitCode=1;
