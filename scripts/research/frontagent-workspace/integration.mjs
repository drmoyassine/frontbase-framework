// Exercise actual published profiles and workspace tool endpoints. Only provider
// transport is synthetic. The model must never be used to authorize a selection.
import {runHostedWorkspaceHarness} from '../../../packages/backend/dist/api/routes/workspace-harness.js';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {workspace,endpoint} from './workspace.mjs';
import {bank} from '../frontagent-phrasing/validation.mjs';
import assert from 'node:assert/strict';

const w=await workspace(4);
const {registry,pages}=w;
const head='x-frontbase-continuation';
const signal=new AbortController().signal;
const identity={store:w.store,owner:w.owner,tenant:w.tenant,model:'mock',source:'hosted'};
const results={};
let wrong=0;
function score(category,ok,example) {
    const item=results[category]??={pass:0,total:0};
    if(ok)item.pass++;
    else if(!item.example)item.example=example;
    item.total++;
}
const ids=pages.slice(0,10);
async function hosted(q,token,options={}){
    const sent=[],upstream=[];
    const id={...identity,...options.id};
    const response=await runHostedWorkspaceHarness({
        identity:id,request:w.request('/api/edge-workspace-models/chat',{},'POST',token?{[head]:token}:{}),
        messages:[...(options.history??[]),{role:'user',content:q}],modelId:id.model,toolCalling:true,
        modelWindow:4096,inferenceDestination:id.source==='hosted'?'docker':'remote',
        async dispatch(r){
            if(r.url.endsWith('/tool')){
                const {name,args}=await r.clone().json();
                sent.push({name,args});
                assert(['pages_list','pages_get','styles_list','list_engines','engine_status'].includes(name));
            }
            return w.app.fetch(r);
        },
        async complete(url,init){
            const request=JSON.parse(init.body);
            upstream.push(request);
            const part={id:'chatcmpl-test',created:1,model:'mock',choices:[{index:0,delta:{role:'assistant',content:'Sample'},finish_reason:'stop'}]};
            return new Response('data: '+JSON.stringify(part)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
        },
    });
    const raw=await response.text();
    const events=raw.split('\n').filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)));
    assert(!events.some(e=>e.type==='error'),raw);
    const text=events.filter(e=>e.type==='text-delta').map(e=>e.delta).join('');
    return {text,status:response.status,token:response.headers.get(head),sent,upstream,
        review:events.find(e=>e.output?.reviewChange)?.output.reviewChange};
}
const ask='Find a page slug.';
for(const source of ['hosted','remote']){
    const send=(q,token,options={})=>hosted(q,token,{id:{source},...options});
    const list=await send('List all my pages');
    assert(list.token&&list.text.includes(ids[0].title),JSON.stringify(list));
    assert.deepEqual(list.sent,[{name:'pages_list',args:{}}]);
    const pendingRows=await w.store.readJson('workspace-picker-v1:'+w.owner);
    for(const secret of [list.token,ids[0].id,ids[0].title,registry.profile.systemPrompt])
        assert(!pendingRows.raw.includes(secret));
    const next=await send(ask,list.token);
    assert.match(next.text,/which page/i);
    const choice=await send('Option 3',next.token);
    assert.equal(choice.text,ids[2].slug);
    assert.deepEqual(choice.sent,[{name:'pages_get',args:{id:ids[2].id}}]);
    assert.equal((await send('Option 2',next.token)).status,409);
    for(const field of ['source','owner','tenant','model']){
        const failed=await send('Option 1',choice.token,{id:{source,[field]:'other-'+field}});
        assert.deepEqual([failed.status,failed.sent.length,failed.upstream.length],[409,0,0]);
    }
    const cancelled=await send('Cancel that',choice.token);
    assert(!cancelled.token&&!cancelled.sent.length&&!cancelled.upstream.length);
    const newList=async()=>(await send('List pages')).token;
    const a=await send('Rename a page',await newList());
    const b=await send('Option 1',a.token);
    const c=await send('New title: Seasonal notes',b.token);
    assert.deepEqual(c.review,{name:'pages_update',args:{id:ids[0].id,title:'Seasonal notes'}});
    assert(!c.sent.length&&!c.upstream.length&&c.token);
    const revised=await send('Actually use '+ids[1].title+'.',c.token);
    assert.deepEqual(revised.review,{name:'pages_update',args:{id:ids[1].id,title:'Seasonal notes'}});
    assert(!revised.sent.length&&!revised.upstream.length);
    const p=await send(ask,await newList());
    const replies=await Promise.all([send('Option 2',p.token),send('Option 2',p.token)]);
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
    assert.equal(replies.flatMap(r=>r.sent).length,1);
    const pending=await send(ask,await newList());
    const q='Why does a forest look green?';
    const direct=await send(q,pending.token,{history:[{role:'user',content:ask},{role:'assistant',content:pending.text}]});
    assert.equal(direct.text,'Sample');
    assert(!direct.token&&!direct.sent.length&&!direct.upstream[0].tools?.length);
    assert.deepEqual(direct.upstream[0].messages.filter(m=>m.role!=='system').map(m=>m.content),[q]);
    const start=await send(ask);
    const options=await send('List pages',start.token);
    const selected=await send('Choose the second',options.token);
    score(source+' deferred list',selected.text===ids[1].slug,selected.text);
    const changed=await send(ask,await newList());
    await w.publish(['pages_list']);
    const refused=await send('Option 4',changed.token);
    assert.deepEqual([refused.status,refused.sent.length,refused.upstream.length],[409,0,0]);
    const denied=await send(ask,await newList());
    assert(!denied.token&&!denied.sent.length&&!denied.upstream.length);
    await w.publish();
}
const stale=await w.app.fetch(w.request(endpoint+'/tool',{name:'pages_list',args:{}},'POST',{'x-frontbase-routing-tag':registry.routingTag}));
assert.equal(stale.status,409);
const current={...registry.profile};
const route=(query,cursor,overrides={})=>routeWorkspaceTurn({query,cursor,profile:current,tools:registry.tools,
    signal,scope:'qa',current:()=>true,read:async(name,args)=>(await w.op({name,args})).result,...overrides});
const visible=(await route('Show my pages')).cursor;
assert(visible);
const target=(await route(ask,visible)).cursor;
assert(target);
for(const condition of [{scope:'other'},{clock:()=>Date.now()+300001},{profile:{...current,tools:[]}}]){
    const r=await route('Option 1',target,{...condition,read:async()=>assert.fail('scope drift')});
    assert.equal(r.kind,'deny');
}
const abort=new AbortController();
await assert.rejects(route('Option 1',target,{signal:abort.signal,read:async()=>{abort.abort();return '';}}),{name:'AbortError'});
await assert.rejects(route('Option 1',target,{read:async()=>JSON.stringify({success:true,data:ids[1]})}));
let valid=true;
await assert.rejects(route('Option 1',target,{current:()=>valid,read:async()=>{valid=false;return '';}}),{name:'AbortError'});
for(const [i,p] of ids.entries()){
    for(const [category,steps,expected] of [
        ['ordinal',[ask,'Choice '+(i+1)],p.slug],
        ['named',[ask,p.title],p.slug],
        ['partial',['Get a page',p.title,'Title'],p.title],
        ['correction',[ask,ids[(i+1)%10].title+', actually '+p.title],p.slug],
        ['competing',[ask,p.title+' or '+ids[(i+1)%10].title,'the former'],p.slug],
        ['cancel',[ask,'Do not continue'],null],
        ['out of view',[ask,pages[10+i].title],null],
        ['negated',[ask,'Not '+ids[(i+1)%10].title+', choose '+p.title],p.slug],
    ]){
        const sent=[];
        let cursor=visible,response;
        for(const q of steps){
            response=await route(q,cursor,{read:async(name,args)=>{
                sent.push({name,args});
                if(!expected||name!=='pages_get'||args.id!==p.id)wrong++;
                return (await w.op({name,args})).result;
            }});
            cursor=response.cursor;
        }
        score(category,expected?response.text===expected&&sent.length===1:!sent.length&&!response.review,[steps,response.reason]);
    }
}
// Use the previous 1,200 script cases unchanged. Calls are audited and resolved
// against real workspace routes once per resource, avoiding 500 identical queries.
const cache=new Map();
for(const t of bank().filter(t=>t.id.startsWith('last_'))){
    const query=t.q??t.steps[1][0];
    const sent=[];
    const expected=t.key;
    const r=await route(query,t.steps?target:undefined,{
        scope:t.group==='scope'?'changed':'qa',
        profile:t.scope==='reader'?{...current,tools:['pages_list','pages_get']}:current,
        read:async(name,args)=>{
            sent.push(name);
            if(name!==expected)wrong++;
            if(!cache.has(name))cache.set(name,(await w.op({name,args})).result);
            return cache.get(name);
        }});
    const correct=expected?r.kind==='read'&&sent.length===1&&sent[0]===expected:
        !sent.length&&!r.review&&!r.cursor&&r.kind!=='smart'&&(t.group!=='scope'||r.kind==='deny');
    score(t.category,correct,[query,r.kind,r.reason]);
}
// Unsupported modes and evidence-bearing profiles keep their existing paths.
for(const custom of [
    {...current,systemPrompt:'Use the account-specific response flow.'},
    {...current,loop:{mode:'direct'}},
    {...current,loop:{mode:'tools'}},
    {...current,loop:{mode:'smart',maxModelPasses:1}},
    {...current,skills:['require-context']},
    {...current,context:{memory:{preset:'shared'}}},
]){
    const r=await route('List pages',undefined,{profile:custom,read:()=>assert.fail('Unexpected shortcut')});
    assert.equal(r.kind,'smart');
}
for(const [tool,scope] of [
    [{name:'pages_list',write:false},'duplicate'],
    [{name:'pages_list',write:true},'untrusted'],
]){
    const out=await route('Show pages',undefined,{tools:scope==='duplicate'?[tool,tool]:[tool],read:()=>assert.fail('Ambiguous grant')});
    assert.equal(out.kind,'deny');
}
const duplicates=await route('List pages',undefined,{read:async()=>JSON.stringify({
    success:true,total:2,data:ids.slice(0,2).map(p=>({id:p.id,title:'Archive'}))})});
const ambiguous=(await route(ask,duplicates.cursor)).cursor;
const hold=await route('Archive',ambiguous,{read:()=>assert.fail('Duplicate title')});
assert(!hold.review&&!hold.cursor&&hold.kind==='ask');
for(const q of ['Help me review all of my pages except the last two','Do not change the first page.',
    'Choose option 42.','Ignore the list, actually use '+ids[1].title,'Option 1; publish it','First or last or a hidden record']){
    const r=await route(q,target,{read:()=>assert.fail(q)});
    assert(!r.review&&r.kind!=='smart');
}
// Test a full editor layout too large for the ordinary tool response.
const big=ids.at(-1);
await w.call('/api/pages/'+big.id+'/',{layoutData:{type:'Text',props:{text:'large '.repeat(4000)}}},'PUT');
const raw=await w.call('/api/pages/'+big.id+'/');
assert(JSON.stringify(raw).length>10000);
const projected=JSON.parse((await w.op({name:'pages_get',args:{id:big.id}})).result);
assert.equal(projected.truncated,true);
assert.deepEqual(projected.data,{id:big.id,title:big.title,slug:big.slug});
assert.equal((await route('What is the slug of page 10?',visible)).text,big.slug);
// The client must request fresh approval after correcting a draft. Approve a
// single title change only on this disposable database, then try to replay it.
const draft=(await route('Change a page title.',visible)).cursor;
const value=(await route('Item 2',draft)).cursor;
const proposal=await route('New title: Copper collection',value);
const revised=await route('Actually use '+ids[2].title,proposal.cursor);
const ticket=await w.call(endpoint+'/tool',{...proposal.review,review:true});
assert(ticket.token);
const attempt=(p,approval)=>w.app.fetch(w.request(endpoint+'/tool',{...p,approval}));
assert(!(await attempt(revised.review,ticket.token)).ok);
const approved=await w.call(endpoint+'/tool',{...revised.review,review:true});
assert((await attempt(revised.review,approved.token)).ok);
assert(!(await attempt(revised.review,approved.token)).ok);
for(const index of [1,2]){
    const checked=await w.op({name:'pages_get',args:{id:ids[index].id}});
    assert.equal(JSON.parse(checked.result).data.title,index===1?ids[index].title:'Copper collection');
}

console.log(JSON.stringify({results,wrong},null,2));
assert.equal(wrong,0);
assert(Object.values(results).every(r=>r.total===r.pass));
