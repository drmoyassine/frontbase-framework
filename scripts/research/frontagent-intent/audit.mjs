// Low-memory review of the picker state machine, independent of model quality.
// Force an overconfident page recommendation on every turn. This tests whether
// an untrusted hint can reactivate an abandoned intent or change the target.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cases,signature,fresh} from './bank.mjs';
import {fixture} from './harness.mjs';
import {route} from './intent.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {parseRead}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-routing/policy-shim.mjs')));
test('the coordinator ignores a conflicting high-confidence tool vote on every picker turn',async()=>{
    let reads=0,reviews=0,turns=0,ok=0,wrong=0;
    const failed=[];
    for(const t of cases.filter(t=>t.steps)){
        const env=await fixture(t.pages.map(({name,id})=>({name,id})));
        let pass=true;
        for(const [q,tag,event] of t.steps){
            const [step,k,value]=tag.split(':'), target=t.pages[Number(k)]?.id;
            const n=env.reads.length, r=await env.turn(q,event);
            const read=['title','slug'].includes(step);
            const good=read?r.kind==='read'&&r.record===target&&env.reads[n]===target&&r.text===(step==='title'?'read':'demo'):
                step==='review'?r.kind==='review'&&r.review.args.id===target&&r.review.args.title===value:
                step==='stop'?r.kind==='deny':step==='newTitle'?r.reason==='value':
                ['orphan','cancel','duplicate'].includes(step)?r.kind===step:
                ['target','choose','field'].includes(step)?r.reason===step:
                r.kind==='answer'&&r.direct;
            if(env.reads.slice(n).some(id=>!read||id!==target)||r.review&&(step!=='review'||r.review.args.id!==target))wrong++;
            if(!good||env.reads.length!==n+Number(read)){
                failed.push([signature(t),q,tag,r.kind,r.reason]);pass=false;
            }
            turns++;
            if(r.review)reviews++;
        }
        reads+=env.reads.length;
        if(pass)ok++;
    }
    console.log({ok,turns,reads,reviews,wrong,failed:failed.length});
    assert.equal(wrong,0);
    assert.equal(failed.length,0,JSON.stringify(failed.slice(0,4)));
});
test('definitions and lookups share a vocabulary but require different effects',async()=>{
    const {registry}=await fixture();
    registry.tools.push({name:'list_engines',write:false},{name:'styles_list',write:false});
    registry.profile.tools=registry.tools.map(t=>t.name);
    let hits=0,glossary=0; const fallthrough=[];
    for(const t of cases.filter(t=>t.test==='A'&&['read','definition'].includes(t.group))){
        const direct=parseRead(t.q);
        const plan=route(t.q,registry.tools,registry,{kind:'smart'},parseRead);
        if(t.group==='definition'){
            assert(!direct&&!plan.read&&plan.kind==='answer',t.q);
            if(plan.reason==='catalog-type')glossary++;
        }else{
            const target=direct??(plan.read?parseRead(plan.read):null);
            if(target){
                assert.equal(target.name,t.key,t.q);
                if(target.id)assert.equal(target.id,t.args.id,t.q);
                hits++;
            }else fallthrough.push(t.q);
        }
    }
    console.log({hits,glossary,examples:fallthrough.slice(0,3)});
});
