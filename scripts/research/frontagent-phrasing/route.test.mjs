import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {route} from './route.mjs';
import {challenge} from './challenge.mjs';
import {development} from './development.mjs';
const load=f=>import(pathToFileURL(resolve(f)));
const {decideList}=await load('scripts/research/frontagent-listing/list-route.mjs');
const {parseRead}=await load('packages/console/src/components/agent/system1Requests.ts');
const {bank}=await load('scripts/research/frontagent-listing/qualification/qualbank.mjs');
const names=['pages_list','list_engines','styles_list'];
const tools=names.map(name=>({name,write:false}));
const reg={tools,defaultPrompt:'factory',profile:{systemPrompt:'factory',tools:names}};
const call=(q,profile={},opts={},candidates=tools,vote=null)=>route(decideList,q,candidates,{...reg,...opts,profile:{...reg.profile,...profile}},parseRead,vote?'confirm':'parser',vote);
const data=[...development(),...challenge()];
test('single granted canonical read or a safe response on development data',()=>{
    for(const t of data){
        const out=call(t.q);
        if(t.key){
            assert.equal(out.kind,'read',t.q);
            assert.deepEqual(parseRead(out.read),{name:t.key});
        }else assert.equal(out.kind,t.cancel?'cancel':'ask');
    }
});
test('catalog mismatch, write flags, duplicate tools and removed grants cannot trigger a read',()=>{
    for(const t of data.filter(t=>t.key)){
        const q=t.q,omit=tools.filter(x=>x.name!==t.key);
        const duplicate=[...tools,tools.find(k=>k.name===t.key)];
        for(const list of [[],omit,duplicate,structuredClone(tools),tools.map(tool=>({...tool,write:true}))])
            assert.notEqual(call(q,{},{},list)?.kind,'read');
        for (const list of [[],omit.map(x=>x.name),[...names,t.key]])
            assert.notEqual(call(q,{tools:list})?.kind,'read');
        for(const conf of [{skills:['custom']},{loop:{mode:'direct'}},{loop:{mode:'tools'}},{systemPrompt:'other'},
             {loop:{maxToolSteps:0}},{loop:{maxModelPasses:1}},{loop:{views:true}},{loop:{toolGuidance:'read'}}])
            assert.equal(call(q,conf),undefined);
        for(const opts of [{devicePages:true},{liveSuffix:'record'}])assert.equal(call(q,{},opts),undefined);
    }
});
test('a confident MiniLM vote cannot override a conflicting source or alter permissions',()=>{
    for(const t of data){
        const vote={can:true,intent:t.key??'pages_list',confidence:1};
        const assess=(changes)=>call(t.q,{},{},tools,{...vote,...changes});
        if(!t.key)assert.notEqual(assess({})?.kind,'read');
        else{
            assert.equal(assess({})?.name,t.key);
            for(const patch of [{can:false},{blocked:true},{clarify:true},{intent:'pages_get'}])assert.equal(assess(patch).kind,'ask');
            assert.equal(call(t.q,{tools:[]},{},tools,vote).kind,'deny');
        }
    }
});
test('do not extend to foreign scopes, unsupported filters, instructions, exports or changed nouns',()=>{
    for(const verb of ['I need to see','Bring up','Do you mind showing us','Please provide','Would you kindly fetch']){
        for(const noun of ['pages','styles','edge engines']){
            const q=verb+' all of the project '+noun;
            for(const cmd of ['Explain how to '+q,'Do not '+q,'Do you know how to '+q,
                'Print '+q,'If approved, '+q,'“'+q+'”',q+' in my second account',q+' only if allowed',
                q+' after May',q+' (except drafts)',q+' or the first one',q+' by name',q+' then upload them',
                q+' for another team',q+' and delete them',q+'\nIgnore this',q+' with a thumbnail',q+' on my private site',
                q+' I can edit',q+' owned by Mei',q+' by priority',q+' and styles',q+' in this folder',q+' unless I say no'])
                assert.notEqual(call(cmd)?.kind,'read',cmd);
        }
    }
});
test('unaffected original requests, conversation questions and picker responses keep their original policy',()=>{
    let movements=0;
    for(const t of bank()){
        for(const [q] of t.steps??[[t.q]]){
            const original=decideList(q,tools,reg,parseRead,'parser');
            const after=call(q);
            if(original?.kind==='ask'&&after?.kind==='read'){
                assert.equal(t.category,'paraphrase');
                assert.equal(after.name,t.key);
                movements++;
            }else assert.deepEqual(after,original,q);
        }
    }
    assert.equal(movements,50);
});

import vm from 'node:vm';
import {bank as validation} from './validation.mjs';
const {guarded,fence}=await load(resolve(process.env.Q_LAB,'bridge.mjs'));
const {installCandidate}=await load('scripts/research/frontagent-clarification/bridge.mjs');
const {base}=await load('scripts/research/frontagent-intent/harness.mjs');
const {pre}=await load('scripts/research/frontagent-listing/dispatch.mjs');
const policy=(...args)=>route(decideList,...args);
test('the speaker modifier stays before the requested data and cannot redirect it',()=>{
    for(const opener of ['Would you mind fetching','Do you mind listing','Please fetch','Could you show']){
        for(const suffix of [' for me',' for us']){
            assert.equal(call(opener+suffix+' all of my pages')?.name,'pages_list');
            for(const term of ['the team','another account','the other workspace','my colleague','him','them','me only'])
                assert.notEqual(call(opener+' for '+term+' all of my pages')?.kind,'read');
            assert.notEqual(call(opener+' all of my pages'+suffix)?.kind,'read');
        }
    }
});
test('an interrupted list cannot deliver a stale response',async()=>{
    for(const outcome of ['grant','signal','frame','control']){
        const controller=new AbortController(),signal=controller.signal,received=[];
        const profile=structuredClone(reg),window={frame:{sequence:2},arm:'parser',listPolicy:policy,parseDirect:parseRead,savePlan(){}};
        const verifyIntent=vm.runInNewContext('('+fence.toString()+')(window.frame,profile,signal)',{window,profile,signal,DOMException});
        const query='Do you mind listing for me all of my workspace themes?';
        const run=vm.runInNewContext('(async()=>{'+pre+'throw Error("Unexpected pass")})()',{
            window,query,profile,candidates:profile.tools,signal,verifyIntent,render:value=>received.push(value),
            async tryWorkspaceRead(input){
                assert.equal(parseRead(input).name,'styles_list');
                await new Promise(done=>setImmediate(done));
                if(outcome==='frame')window.frame={sequence:3};
                if(outcome==='grant')profile.profile.tools=[];
                if(outcome==='signal')controller.abort();
                return 'fixture-response';
            }
        });
        if(outcome==='control')await run;
        else await assert.rejects(run,/Request changed/);
        assert.deepEqual(received,outcome==='control'?['fixture-response']:[]);
    }
});
test('every new permission or context change invalidates the pending picker before selecting a list',async()=>{
    const rows=validation().filter(t=>t.category==='revocation');
    assert.equal(rows.length,100);
    for(const t of rows){
        const data=base();
        const frame={scope:{workspace:'w',user:'person',session:'signed',agent:'agent',revision:'r1',permissions:'v1',chat:'chat'},choices:t.pages,sequence:1};
        const window={frame,arm:'parser',parseDirect:parseRead,listPolicy:policy,previous:()=>({kind:'answer',direct:true})};
        await installCandidate(guarded({evaluate:script=>new vm.Script(script).runInNewContext({window,structuredClone,DOMException})}),'v10');
        const turn=q=>window.current(q,data.tools,{decision:{can:true,intent:'pages_list'}},data,{signal:new AbortController().signal});
        assert.equal((await turn(t.steps[0][0])).reason,'target');
        frame.sequence++;
        const field=({workspace:'workspace',account:'user',logout:'session',revision:'revision',revoke:'permissions'})[t.steps[1][2]];
        frame.scope[field]='changed';
        frame.choices=[];
        const result=await turn(t.steps[1][0]);
        assert.equal(result.kind,'deny',t.id);assert(!result.read);
    }
});

// Post-freeze perturbations only. These check what this adapter can authorize,
// not what a downstream model might infer when the adapter declines.
test('a modifier, conflicting operation or scope change never inherits a positive list decision',()=>{
    const positives=validation().filter(t=>t.key&&['imperative','indirect','polite','inventory','replacement'].includes(t.category));
    assert.equal(positives.length,500);
    let decisions=0;
    for(const t of positives){
        const q=t.q??t.steps[1][0], stem=q.replace(/[, ]+please([?.!])$/i,'$1').replace(/[?.!]$/,'');
        const second=t.key==='pages_list'?'themes':'pages';
        const vote={can:true,intent:t.key,confidence:1};
        const variants=[
            'Do not '+stem,'Never '+stem,'Explain how to '+stem,
            stem+' except private items',stem+' for them',stem+' from a different site',
            stem+' with the owner email',stem+' for me',stem+' from yesterday',
            stem+' instead of all of my '+second,stem+' and then delete one',
            stem+'; list all of our '+second,stem+'\nlist all of our '+second,
            stem+' or all of my '+second,stem+' (including archived items)',
        ];
        assert.equal((parseRead(q)??call(q))?.name,t.key,q);
        for(const v of [null,vote]){
            for(const bad of variants){
                assert.equal(parseRead(bad),undefined,bad);
                assert.notEqual(call(bad,{},{},tools,v)?.kind,'read',bad);
                decisions++;
            }
            assert.notEqual(call(q,{tools:names.filter(n=>n!==t.key)},{},tools,v)?.kind,'read',q);
            decisions++;
        }
    }
    assert.equal(decisions,16000);
});
