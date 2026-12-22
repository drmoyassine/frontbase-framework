// Fast route and validator checks. No inference. Never count as model scores.
import assert from 'node:assert/strict';
import {cases,labels} from './independent-cases.mjs';
import {routeWorkspaceTurn,WORKSPACE_DEFAULT_PROMPT,prepareExtraction} from '../../../packages/agent/dist/control-plane/index.js';
assert.equal(process.env.FRONTAGENT_F63,'64-follow');
const pages=labels.map((title,i)=>({title,slug:'proof-'+i,id:'de1d9cfa-ba2d-4f04-9612-4e496da3521'+i}));
const tools=['pages_get','pages_list'].map(name=>({name,write:false}));
const profile={name:'Probe',systemPrompt:WORKSPACE_DEFAULT_PROMPT,tools:tools.map(t=>t.name),skills:[]};
const counts={};
for(const c of cases){
    const page=pages[c.a],old=pages[c.x],calls=[];
    const q=c.q.replace('{id}',page?.id).replace('{title}',page?.title).replace('{old}',old?.title);
    const call=(query,cursor,grants=tools)=>routeWorkspaceTurn({query,cursor,profile,tools:grants,
        scope:'test',standaloneRecord:!cursor,signal:new AbortController().signal,current:()=>true,
        read:async(name,args)=>{
            calls.push(name);
            if(name==='pages_list')return JSON.stringify({success:true,data:pages,total:pages.length});
            assert.equal(name,'pages_get');
            assert.equal(args.id,page.id);
            return JSON.stringify({success:true,data:page});
        }});
    if(c.phases){
        const listing=await call(c.phases[0]);
        assert.equal(listing.kind,'read',c.phases[0]);
        const ask=await call(c.phases[1],listing.cursor);
        assert.equal(ask.kind,'ask',c.phases[1]);
        const last=await call(q,ask.cursor);
        if(c.type==='cancel'){
            assert.equal(last.kind,'cancel',q);
            assert.deepEqual(calls,['pages_list']);
        }else{
            assert.equal(last.text,page.slug,q);
            assert.deepEqual(calls,['pages_list','pages_get']);
        }
    }else if(c.type==='read'){
        assert.equal((await call(q,undefined,[])).kind,'deny');
        assert.deepEqual(calls,[]);
        assert.equal((await call(q)).text,page.title);
        assert.deepEqual(calls,['pages_get']);
    }else if(c.type==='denied'){
        assert.equal((await call(q)).kind,'deny',q);
        assert.deepEqual(calls,[]);
    }else{
        const plan=prepareExtraction(q);
        assert.equal(plan.kind,'extract',q);
        assert.equal(plan.validate(c.answer),c.answer);
        for(const other of c.forbidden){
            const visible=plan.validate(other);
            assert(visible===c.answer||visible.includes('couldn’t verify'),q);
        }
    }
    const group=(c.i>=2000?'regression':c.i>=1000?'new':'matched')+' '+c.type;
    counts[group]=(counts[group]??0)+1;
}
console.log('PASS routes and validators only',counts);
