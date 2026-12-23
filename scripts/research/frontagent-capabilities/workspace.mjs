// Sprint 3C. Real workspace reads followed by disposable approved per-page settings.
import assert from 'node:assert/strict';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {workspace} from '../frontagent-workspace/workspace.mjs';
import {hostFor} from './operators.test.mjs';
import {run} from './operators.mjs';

const w=await workspace(11);
const {profile,tools}=w.registry;
const ids=w.pages.slice(0,10);
let reads=0,wrong=0,done=0;
const abort=new AbortController();
async function step(query,cursor,expectedId,scope='test'){
    return routeWorkspaceTurn({query,cursor,profile,tools,signal:abort.signal,scope,current:()=>true,
        read:async(name,args)=>{
            if(!cursor)assert.equal(name,'pages_list');
            else {
                if(!expectedId||name!=='pages_get'||args.id!==expectedId)wrong++;
                assert(expectedId&&args.id===expectedId&&name==='pages_get');
                reads++;
            }
            return (await w.op({name,args})).result;
        }
    });
}
const visible=await step('Show my pages');
assert(visible.cursor);
const pending=await step('Find a page slug.',visible.cursor);
assert(pending.cursor);
const settings=ids.map(({id},i)=>({id:'setting'+i,key:id,status:'approved',version:4,expires:700,value:i+5}));
const user=content=>({role:'user',content});
for(let n=0;n<10;n++){
    const target=ids[n];
    for(let j=0;j<10;j++){
        const other=ids[(n+1+j%9)%10];
        const query=j===9?'Option '+(n+1):other.title+', actually '+target.title;
        const before=reads;
        const denied=await step(query,pending.cursor,undefined,'other');
        assert.equal(denied.kind,'deny');
        const result=await step(query,pending.cursor,target.id);
        assert.equal(reads,before+1);
        assert.equal(result.text,target.slug);
        const live=ids.filter(page=>page.slug===result.text);
        assert.equal(live.length,1);
        const job={kind:'composition',lines:[user('Page ID: '+other.id),user('Correction: Page ID: '+live[0].id)],
            count:1+j,fee:3,now:500};
        const actual=run(job,hostFor({rows:settings},n));
        assert.equal(actual.action,'answer');
        assert.equal(actual.value,String((1+j)*(5+n)+3));
        assert.deepEqual(actual.sources,['setting'+n]);
        assert.equal(run(job,hostFor({rows:settings},n,'revocation')).action,'denied');
        done++;
    }
}
console.log({done,reads,wrong});
assert.equal(wrong,0);
