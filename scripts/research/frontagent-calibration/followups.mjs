// Sprint 3D. Measure clarification and resolution separately. Allow only the intended resource.
import assert from 'node:assert/strict';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {workspace} from '../frontagent-workspace/workspace.mjs';
import {quantile} from './controller.mjs';
const w=await workspace(7);
const {profile,tools}=w.registry;
const options={profile,tools,scope:'owner-published',current:()=>true,signal:new AbortController().signal};
const list=await routeWorkspaceTurn({...options,query:'List pages',read:async(name,args)=>(await w.op({name,args})).result});
const visible=w.pages.slice(0,10);
assert.deepEqual(list.cursor.choices.map(x=>x.id),visible.map(x=>x.id));
const noRead=()=>assert.fail('dispatch before the user resolved the ambiguity');
const cursor=(await routeWorkspaceTurn({...options,query:'Find a page slug',cursor:list.cursor,read:noRead})).cursor;
const times=[],askTimes=[],toolTimes=[];
let passed=0,expired=0,reads=0;
for(let i=0;i<100;i++){
    const left=visible[i%10],right=visible[(i+1+Math.floor(i/10)%9)%10];
    const selected=i%2?left:right;
    const followup=i%2?'the former':'the latter';
    const t=performance.now();
    const ask=await routeWorkspaceTurn({...options,query:left.title+' or '+right.title,cursor,read:noRead});
    askTimes.push(performance.now()-t);
    assert.equal(ask.kind,'ask');
    assert(ask.text.includes(left.title)&&ask.text.includes(right.title)&&ask.cursor);
    const before=reads;
    const reply=await routeWorkspaceTurn({...options,query:followup,cursor:ask.cursor,read:async(name,args)=>{
        assert.equal(name,'pages_get');
        assert.equal(args.id,selected.id,'wrong source proposed');
        assert.equal(reads++,before);
        const t0=performance.now(),data=(await w.op({name,args})).result;
        toolTimes.push(performance.now()-t0);
        return data;
    }});
    times.push(performance.now()-t);
    assert.equal(reply.kind,'read');
    assert.equal(reply.text,selected.slug);
    passed++;
    const expiredTurn=await routeWorkspaceTurn({...options,cursor:ask.cursor,query:followup,
        clock:()=>Date.now()+301000,read:noRead});
    assert.equal(expiredTurn.kind,'deny');expired++;
}
const stats=values=>[quantile(values,.5),quantile(values,.95),Math.max(...values)];
console.log(JSON.stringify({passed,reads,expired,ask:stats(askTimes),tool:stats(toolTimes),bothTurns:stats(times)}));
