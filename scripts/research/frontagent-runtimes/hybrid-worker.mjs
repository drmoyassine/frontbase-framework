// Disposable remote preview. Only the lifetime of waitUntil is under test.
// The fixture has no external actions, customer data, secrets or bindings.
import {workspaceRun} from '../../../packages/backend/dist/api/routes/workspace-run.js';
let raw=null, sends=0;
const store={
    async readJson(){return raw && {raw,value:JSON.parse(raw)}},
    async compareJson(key,previous,value){
        if(previous!==raw)return false;
        raw=JSON.stringify(value);
        return true;
    },
};
export default {async fetch(req,env,ctx){
    if(!env.KEY || req.headers.get('x-test')!==env.KEY)return new Response(null,{status:404});
    const result=await workspaceRun(await req.json(),{
        store,owner:'probe',now:()=>new Date().toISOString(),
        grant:async()=>({tag:'8'.repeat(64),loop:{handoff:'ask',turnBudgetMs:10000}}),
        defer:work=>ctx.waitUntil(work),
        async dispatch(target,text,attempt){
            await attempt.beforeSend();
            sends++;
            await new Promise(resolve=>setTimeout(resolve,750));
            return new Response('data: {"type":"text-delta","delta":"OK"}\n\ndata: {"type":"finish"}\n\n');
        },
    });
    return Response.json({colo:req.cf?.colo,sends,...await result.json()},{status:result.status});
}};
