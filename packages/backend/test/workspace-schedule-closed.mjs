// Scheduled reviews stay closed without the Docker clock (Worker, Vercel) and for
// non-administrator roles. The binding must never run. No model or container is needed.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sqliteRunner} from '@frontbase/edge-infra';
import {recordApplication} from './record-application.mjs';

const model='qwen3.5-0.8b',api='/api/edge-workspace-models/',profiles='/api/edge-engines/local-edge/agent-profiles';
const supervisor={name:'Supervisor',systemPrompt:'PRIVATE',tools:['pages_list'],skills:[],
    loop:{mode:'tools',handoff:'ask',fallbackModels:[{source:'binding:local-edge',model}],browserThreads:6,turnBudgetMs:20000},
    generation:{temperature:0,topP:null,maxOutputTokens:32},context:{saveChats:true,budget:4096}};
let dispatches=0,tick;
const run=function(){dispatches++;throw Error('must not dispatch')};
const dir=await mkdtemp(join(tmpdir(),'schedule-closed-')),dbs=[];
async function host(name,binding){
    const db=sqliteRunner('file:'+join(dir,name).replaceAll('\\','/'));
    dbs.push(db);
    let time=Date.now();
    const app=await recordApplication(db,binding,undefined,()=>new Date(time).toISOString());
    const request=(path,cookie,body,method='POST',headers={})=>app.app.fetch(new Request('https://app.example.test'+path,{
        method,headers:{cookie,origin:'https://app.example.test','content-type':'application/json',...headers},
        body:body&&JSON.stringify(body)}));
    async function ok(...args){
        const r=await request(...args);
        if(!r.ok)throw Error(args[0]+': '+r.status+' '+(await r.text()).slice(0,120));
        return r.status===204?null:r.json();
    }
    return {db,login:app.login,request,ok,plan:async cookie=>{
        // An otherwise valid approval: published supervisor, published Docker reviewer, routing tag.
        await ok(api+'profile',cookie,supervisor,'PUT');
        const tag=(await ok(api+'profile',cookie,null,'GET')).routingTag;
        const {id,revisionState}=await ok(profiles+'?draft=1',cookie,{name:'Reviewer',slug:'closed-reviewer-'+name.replace('.db',''),
            system_prompt:'PRIVATE',visitor_runtime:'docker',visitor_instructions:'Return the value.'});
        const state=(await ok(profiles+'/'+id+'/revisions',cookie,{version:revisionState.version,action:'publish'})).revisionState;
        return {tag,plan:{model,text:'Region: West',fields:['Region'],first:time+60000,timeZone:'UTC',intervalMinutes:15,limit:1,
            policy:'fixed',reviewers:[{id,revision:state.activeRevision}]}};
    }};
}
try {
    // (1) No reviewClock: a Worker or Vercel host never installs the schedule.
    const closed=await host('closed.db',{model,hosted:true,contextWindow:4096,run});
    const login=await closed.login('primary');
    const source=(await closed.ok('/api/edge-workspace-models',login,null,'GET')).sources.find(s=>s.id==='binding:local-edge');
    assert(source&&source.hosted,'the hosted binding is listed');
    assert(!('schedules' in source),'the inventory must not offer schedules without the Docker clock');
    // (2) An owner with a published supervisor and the correct routing tag is still refused.
    const {tag,plan}=await closed.plan(login);
    for(const cmd of [{action:'status'},{action:'approve',after:null,plan}]){
        const r=await closed.request(api+'chat',login,{hybrid:'schedule',...cmd},'POST',{'x-frontbase-routing-tag':tag});
        assert.equal(r.status,403,cmd.action);
    }
    // (3) With the clock installed an owner is offered schedules, but a member is refused.
    const clocked=await host('clock.db',{model,hosted:true,contextWindow:4096,reviewClock:cb=>{tick=cb},run});
    assert.equal(typeof tick,'function','the clock receives the tick');
    await clocked.db.exec('UPDATE users SET role = ? WHERE id = ?',['member','primary']);
    const member=await clocked.login('primary'),owner=await clocked.login('secondary');
    assert.equal((await clocked.ok('/api/edge-workspace-models',owner,null,'GET')).sources.find(s=>s.id==='binding:local-edge').schedules,true);
    assert.equal((await clocked.request(api+'profile',member,supervisor,'PUT')).status,403,'a member cannot publish a supervisor');
    for(const cmd of [{action:'status'},{action:'approve',after:null,plan}]){
        const r=await clocked.request(api+'chat',member,{hybrid:'schedule',...cmd},'POST',{'x-frontbase-routing-tag':'0'.repeat(64)});
        assert.equal(r.status,403,cmd.action);
    }
    assert.equal(dispatches,0,'the binding must never run');
    for(const h of [closed,clocked]){
        const [{n}]=await h.db.query('SELECT COUNT(*) AS n FROM settings WHERE tenant_slug = ? AND key LIKE ?',['_root','frontagent-review-v1:%']);
        assert.equal(Number(n),0,'no schedule may be stored');
    }
    console.log('PASS scheduling stays closed without the Docker clock and for members; 0 dispatches, 0 stored schedules');
} finally {
    // Close before removal so a locked file cannot hide the first failure.
    for(const db of dbs)db.close?.();
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:500});
}
