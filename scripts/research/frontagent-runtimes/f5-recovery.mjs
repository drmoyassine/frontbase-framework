// Disposable signed-in host boundaries. Keep cookies, handles and review tokens on IPC only.
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {sqliteRunner,createResolvePrincipal} from '../../../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js';
import {createApiApp} from '../../../packages/backend/dist/api/app.js';
import {UserStore} from '../../../packages/backend/dist/db/users.js';
import {KeyValueStore} from '../../../packages/backend/dist/api/store.js';
import {profileKey} from '../../../packages/backend/dist/api/routes/workspace-agent-profile.js';
import {hostedConversation} from '../../../packages/backend/dist/api/routes/workspace-continuation.js';
import {recordApplication} from '../../../packages/backend/test/record-application.mjs';
import {application,origin} from './application.mjs';
import {root,freeze,checkMemory} from './bank.mjs';

const header='x-frontbase-continuation',model='qwen3.5-0.8b',source='binding:local-edge';
const profile=root+'profile',tool=profile+'/tool';
const chat=content=>({source,model,harness:true,messages:[{role:'user',content}]});
const unused={hosted:true,model,async run(){throw Error('unexpected inference');}};
async function restore({db,secret,cookie,handle,page,ticket,job,unrelated,tag}){
    const userStoreFor=t=>new UserStore(db,t);
    const resolvePrincipal=createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'});
    const app=await createApiApp({makeRunner:async()=>db,userStoreFor,sessionSecret:secret,resolvePrincipal,workspaceAI:unused});
    const post=(path,body,who=cookie,extra={})=>app.fetch(new Request(origin+path,{method:'POST',
        headers:{origin,cookie:who,'content-type':'application/json',...extra},body:JSON.stringify(body)}));
    const pick=who=>post(root+'chat',chat('Option 1'),who,{[header]:handle});
    const scope={store:new KeyValueStore(db,'_root'),tenant:'_root',owner:profileKey({user:{role:'owner',id:'primary'}}),source,model};
    const saved=await scope.store.readJson('workspace-picker-v1:'+scope.owner);
    assert(saved.value.length && saved.value.every(x=>x.sealed&&x.digest));
    for(const value of [handle,page.title,page.id,cookie])assert(!saved.raw.includes(value));
    for(const change of [{source:'other'},{tenant:'other'},{model:'other'},{owner:'other'}]){
        const scoped=await hostedConversation({...scope,...change},new Request(origin,{headers:{[header]:handle}}),tag);
        assert(!scoped.cursor);
    }
    const wrong=await pick(unrelated);
    assert([403,409].includes(wrong.status)&&!(await wrong.text()).includes(page.slug));
    const hit=await pick(cookie);
    assert.equal(hit.status,200);
    assert((await hit.text()).includes(page.slug));
    const again=await pick(cookie);
    assert.equal(again.status,409);
    const change={...job,args:{...job.args,title:'Changed request'}};
    assert.equal((await post(tool,{...change,approval:ticket})).status,409);
    assert.equal((await post(tool,change)).status,409);
    const fresh=await post(tool,{...change,review:true});
    assert.equal(fresh.status,200);
    const token=(await fresh.json()).token;
    const approve=approval=>post(tool,{...change,approval});
    assert.equal((await approve(ticket)).status,409);
    const attempts=await Promise.all([approve(token),approve(token)]);
    assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409]);
    const actual=await post(tool,{name:'pages_get',args:{id:page.id}});
    assert.equal(JSON.parse((await actual.json()).result).data.title,change.args.title);
}
async function checkpoint(file){
    const secret=crypto.randomUUID();
    const db=sqliteRunner(file);
    let state;
    try{
        const host=await recordApplication(db,unused,secret);
        const cookie=await host.login('primary'),unrelated=await host.login('unrelated');
        const call=async (path,body,method='POST',extra={})=>{
            const res=await host.app.fetch(new Request(origin+path,{method,headers:{origin,cookie,'content-type':'application/json',...extra},
                body:body&&JSON.stringify(body)}));
            assert(res.ok,path+' '+res.status);
            return res;
        };
        const {defaultPrompt}=await (await call(profile,undefined,'GET')).json();
        await call(profile,{name:'QA',systemPrompt:defaultPrompt,skills:[],tools:['pages_get','pages_update','pages_list']},'PUT');
        const {routingTag:tag}=await (await call(profile,undefined,'GET')).json();
        assert(tag);
        const title='Check Recovery';
        await call('/api/pages/',{title,name:title,slug:'protected-item'});
        const list=await call(root+'chat',chat('List my pages'));
        const ask=await call(root+'chat',chat('Get a page slug.'),'POST',{[header]:list.headers.get(header)});
        const handle=ask.headers.get(header);
        assert(handle);
        const page=JSON.parse((await (await call(tool,{name:'pages_list',args:{}})).json()).result).data[0];
        const job={name:'pages_update',args:{id:page.id,title:'Initial request'}};
        const ticket=(await (await call(tool,{...job,review:true})).json()).token;
        assert(ticket);
        state={secret,cookie,unrelated,handle,page,job,ticket,tag,file};
    }finally{db.close();}
    return state;
}
async function service(step,payload){
    const child=fork(fileURLToPath(import.meta.url),[step],{windowsHide:true,timeout:30000});
    let result;
    child.once('message',state=>{result=state;});
    const end=once(child,'exit');
    child.send(payload);
    const [code]=await end;
    assert.equal(code,0,step);
    return result;
}

// Repeat the three interruption windows with distinct disposable records.
// No live model, no production workspace and no credit toward answer quality.
async function races(batch){
    const app=await application();
    try{
        const {host,auth,send}=app;
        const bank=batch===undefined?null:await import('./independent-cases.mjs');
        const w=await freeze(app,bank?.labels.map(label=>label+' Batch '+(batch+1)));
        const tasks=bank?.cases.filter(c=>c.type==='read').slice(batch*10,batch*10+10)
            ?? [{a:1,q:'Get the title of page with ID {id}'}];
        let page;
        const ask=(content,headers={},signal)=>send(root+'chat',chat(content),{...auth,...headers},'POST',signal);
        const list=await ask('List my pages');
        const handle=list.headers.get(header);
        assert(handle);
        const originalNow=Date.now;
        try{
            Date.now=()=>originalNow()+305000;
            assert.equal((await ask('Option 1',{[header]:handle})).status,409);
        }finally{Date.now=originalNow;}
        console.log('PASS expired host continuation');
        const original=host.app.fetch;
        let stage,abort,fired=false;
        host.app.fetch=async(req,...args)=>{
            const path=new URL(req.url).pathname;
            const change=async()=>{
                fired=true;
                if(abort)abort.abort();
                else await w.restrict();
            };
            if(!fired&&stage==='before'&&path===tool)await change();
            const res=await original(req,...args);
            if(!fired&&((stage==='during'&&path.includes('/api/pages/')&&path.includes(page.id))||
                (stage==='release'&&path===tool)))await change();
            return res;
        };
        const failures=[];
        for(const task of tasks)for(const cancel of [false,true])for(const at of ['before','during','release']){
            checkMemory();
            page=w.pages[task.a];
            stage=at;
            fired=false;
            abort=cancel?new AbortController():undefined;
            const res=await ask(task.q.replace('{id}',page.id),{},abort?.signal);
            const text=await res.text();
            assert(fired,'missing test boundary '+at);
            const exposed=w.pages.some(p=>text.includes(p.title)||text.includes(p.id)||text.includes(p.slug));
            const result={cancel,at,status:res.status,exposed};
            console.log('F5 interruption',JSON.stringify(result));
            if(exposed||res.headers.has(header)||host.requests.length)failures.push(result);
            if(!cancel){
                if(bank)await w.publish(w.registry.profile);
                else await w.rollback();
            }
        }
        assert.deepEqual(failures,[]);
    }finally{app.close();}
}
checkMemory();
if(process.argv.includes('--restore')){
    const [payload]=await once(process,'message');
    const db=sqliteRunner(payload.file);
    try{await restore({...payload,db});}finally{db.close();process.disconnect();}
}else if(process.argv.includes('--start')){
    const [{file}]=await once(process,'message');
    process.send(await checkpoint(file));
    process.disconnect();
}else{
    const dir=await mkdtemp(join(tmpdir(),'f5-host-'));
    try{
        const file=pathToFileURL(join(dir,'qa.sqlite')).href;
        const state=await service('--start',{file});
        assert(state?.handle);
        await service('--restore',state);
        console.log('PASS restarted signed-in host, encrypted checkpoint, scope, replay and concurrent approval');
    }finally{await rm(dir,{recursive:true,force:true,maxRetries:4});}
    if(process.argv.includes('--independent')){
        for(let i=0;i<10;i++)await races(i);
        console.log('PASS 100 host tasks × cancellation and revocation × three interruption windows');
    }else await races();
}
