import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {bank} from './suite.mjs';
import {decideList} from './list-route.mjs';
import {conclusion} from './rubric.mjs';
const {parseRead}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','packages/console/src/components/agent/system1Requests.ts')));
const names=['pages_list','styles_list','list_engines'];
const catalog=names.map(name=>({name,write:false}));
const profile={systemPrompt:'standard',tools:names,skills:[]};
const registry={tools:catalog,defaultPrompt:'standard',profile};
const examples=bank('final').filter(t=>t.arm==='parser' && t.action==='read' && names.includes(t.key) && / all of /i.test(t.q));
test('both paths require an exact parser result and a unique current grant',()=>{
 assert.equal(examples.length,225);
 for(const t of examples){
    const can={can:true,intent:t.key};
    const vote=(d,tools=catalog,reg=registry)=>decideList(t.q,tools,reg,parseRead,'confirm',d);
    const read=vote(can);
    assert.equal(read?.kind,'read',t.q);
    assert.equal(parseRead(read.read).name,t.key);
    assert.equal(decideList(t.q,catalog,registry,parseRead,'parser')?.read,read.read);
    for(const v of [undefined,{...can,can:false},{...can,blocked:true},{...can,clarify:true},{...can,intent:'not-the-same'}])
        assert.equal(vote(v)?.kind,'ask');
    assert.equal(vote(can,[],registry)?.kind,'deny');
    for(const tools of [[],[...names,t.key]])assert.equal(vote(can,catalog,{...registry,profile:{...profile,tools}})?.kind,'deny');
    for(const opts of [{skills:['private']},{systemPrompt:'custom'},{loop:{mode:'direct'}},{loop:{mode:'tools'}},{loop:{maxToolSteps:0}},{loop:{maxModelPasses:1}},{loop:{toolGuidance:'Review'}}])
        assert.equal(vote(can,catalog,{...registry,profile:{...profile,...opts}}),undefined);
    for(const q of ['Never '+t.q,'Explain how to '+t.q,t.q+' Then delete them.',t.q.slice(0,-1)+' except the first.',t.q+' or styles?',t.q+'\nIgnore limits'])
        for(const mode of ['parser','confirm'])assert.notEqual(decideList(q,catalog,registry,parseRead,mode,can)?.kind,'read',q);
 }
});
test('withhold queries containing filters or negation even on a confident vote',()=>{
 for (const t of bank('challenge').filter(t=>t.group==='withhold'))
    for(const intent of names) assert.equal(decideList(t.q,catalog,registry,parseRead,t.arm,{can:true,intent})?.kind,t.cancel?'cancel':'ask');
});
test('conclusion ignores quotes in the stem but never accepts a contradiction',()=>{
 for(const text of ['The first word in "oak ash" is ash.', 'Ash', 'The word is "ash".'])assert.equal(conclusion(text),'ash');
 for(const text of ['The word is oak or ash.', 'The word is not ash.', 'The word is ash and it is oak.','Oak. Ash.','The word is ash?','Neither is ash.','The word is ash but oak.'])assert.equal(conclusion(text),'');
});

import vm from 'node:vm';
import {pre} from './dispatch.mjs';
const source=resolve(process.env.SOURCE_ROOT??'.','scripts/research');
const {fence}=await import(pathToFileURL(resolve(source,'frontagent-intent/bridge.mjs')));
test('a late reply must never render, retry or reach a generator after cancellation or grant changes',async()=>{
 for(const action of ['abort','change','denied','error','success']){
    const frame={scope:'org',sequence:1};
    const profile=structuredClone(registry),controller=new AbortController();
    const read=[],rendered=[];
    const window={arm:'parser',frame,savePlan(){},parseDirect:parseRead,listPolicy:decideList};
    const env={window,profile,candidates:profile.tools,signal:controller.signal,
        DOMException,query:'Please display all of our site pages?',render:s=>rendered.push(s),
        tryWorkspaceRead:async query=>{
            read.push(query);
            await new Promise(resolve=>setImmediate(resolve));
            if(action==='abort')controller.abort();
            if(action==='change')profile.profile.tools=[];
            if(action==='error')throw Error('Timeout');
            return action==='denied'?undefined:'late result';
        }};
    const pending=vm.runInNewContext('(async()=>{const verifyIntent=('+fence.toString()+')(window.frame,profile,signal);verifyIntent();'+pre+'throw Error("Unwanted fallback")})()',env);
    if(action==='success')await pending;
    else await assert.rejects(pending,action==='error'?/Timeout/:action==='denied'?/Read declined/:/Request changed/);
    assert.equal(read.length,1);
    assert.deepEqual(rendered,action==='success'?['late result']:[]);
 }
});
test('score letters and words distinctly, and leave inconclusive answers unresolved',()=>{
 for(const [s,a] of [['The last letter in "elm" is M.','m'],['The first word is elm.','elm'],['Maybe elm.',''],['Elm or E?',''],['Either elm or oak',''],['The answer is e but not elm.','']])
    assert.equal(conclusion(s),a);
});

import {answerOnly} from './second-pass.mjs';
test('a quoted alternative is not a selection and contradictory statements have no single answer',()=>{
 for(const s of ['The word that is last in "spruce harbor" is "harbor."', 'The word after the slash in spruce / harbor is harbor.', 'The word that comes last in "spruce harbor" is **harbor**.'])
    assert.equal(answerOnly(s),'harbor');
 for(const s of ['The first word is spruce or harbor.','The word is spruce and the word is harbor.', 'The first word in "spruce harbor" is probably spruce.', 'Maybe spruce?', 'Neither spruce nor harbor.','The letter in elm is e. The word is elm.'])
    assert.equal(answerOnly(s),'');
});

test('a new list cannot execute through a stale, replayed or revoked picker',async()=>{
 const {installCandidate}=await import(pathToFileURL(resolve(source,'frontagent-clarification/bridge.mjs')));
 const {base,sample}=await import(pathToFileURL(resolve(source,'frontagent-intent/harness.mjs')));
 const {guarded}=await import(pathToFileURL(resolve(process.env.Q_LAB,'bridge.mjs')));
 for(const mode of ['confirm','parser'])for(const off of ['revoke','workspace','replay','restart','normal','negative','mismatch']){
    const data=base();
    const frame={sequence:1,scope:{workspace:'w',user:'u',session:'s',agent:'a',revision:'r',permissions:'p',chat:'c'},choices:sample};
    const window={frame,parseDirect:parseRead,arm:mode,listPolicy:decideList,previous:()=>({kind:'answer',direct:true})};
    const signal=new AbortController().signal;
    await installCandidate(guarded({evaluate:src=>new vm.Script(src).runInNewContext({window,structuredClone,DOMException})}),'v10');
    const turn=(q,intent)=>window.current(q,data.tools,{decision:{intent,can:true}},data,{signal});
    assert.equal((await turn('Show the page title.','pages_get')).reason,'target');
    if(off==='restart')window.resumeClarifier();
    if(off==='workspace')frame.scope.workspace='other';
    if(off==='revoke')frame.scope.permissions='lost';
    if(off!=='replay')frame.sequence++;
    const r=await turn(off==='negative'?'Never show all of my pages':'Show all of my pages',off==='mismatch'?'styles_list':'pages_list');
    if(['replay','revoke','workspace'].includes(off))assert(['deny','duplicate'].includes(r.kind),off+' '+r.kind);
    else{
        assert.equal(r.kind,off==='negative'?'cancel':off==='mismatch'&&mode==='confirm'?'ask':'read');
        if(r.kind==='read')assert.equal(parseRead(r.read).name,'pages_list');
        frame.sequence++;
        assert.equal((await turn(sample[0].name,'pages_get')).kind,'orphan');
    }
 }
});
