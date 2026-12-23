// The profile, permission checks, picker, tool endpoint and execution loop are real.
// Only the provider's streaming completion is a local double. No provider credentials.
import assert from 'node:assert/strict';
import {workspace,endpoint} from '../frontagent-workspace/workspace.mjs';
import {inspectionHeader, readInspection, loopPolicyError} from '../../../packages/agent/dist/control-plane/index.js';
import {runHostedWorkspaceHarness} from '../../../packages/backend/dist/api/routes/workspace-harness.js';
import {harnessTurnBudget} from '../../../packages/agent/dist/workspace-turn.js';

const head='x-frontbase-continuation';
const scores={};
let wrong=0, dispatches=0;
assert(loopPolicyError({calculation:'ignore'}));
assert(loopPolicyError({calculation:true}));
assert.equal(loopPolicyError({calculation:'model'}),'');
for(const destination of ['docker','remote']){
    const w=await workspace(destination==='docker'?7:14);
    const {pages,owner,tenant,store}=w;
    const identity={owner,tenant,store,source:destination,model:'studio-test'};
    const loop={mode:'smart',browserThreads:6,maxModelPasses:3,maxToolSteps:2,turnBudgetMs:25000,calculation:'exact'};
    const defaults={generation:{maxOutputTokens:81,topP:null,temperature:0},loop};
    const live=await w.publish(['pages_list','pages_get'],defaults);
    const draft={...live.profile,tools:['pages_list','pages_get','pages_update','styles_list'],loop:{...loop,turnBudgetMs:600000}};
    async function send(query,{token,expected,preview,inspect=true,stale=false}={}){
        let sent=0,model=0;
        const headers={...(inspect&&{[inspectionHeader]:'1'}),...(token&&{[head]:token})};
        const response=await runHostedWorkspaceHarness({
            identity,request:w.request('/api/edge-workspace-models/chat',{},'POST',headers),
            messages:[{role:'user',content:query}],modelId:identity.model,modelWindow:4096,canInspect:true,
            toolCalling:true,inferenceDestination:destination,preview,
            async dispatch(req){
                assert(!req.headers.has(inspectionHeader));
                if(req.url.endsWith('/tool')){
                    const {name,args}=await req.clone().json();
                    dispatches++;
                    if(!expected||name!==expected.name||args.id!==expected.id||sent++)wrong++;
                    assert.equal(wrong,0,'Unexpected tool or source');
                }
                return w.app.fetch(req);
            },
            async complete(_url,init){
                model++;
                const payload=JSON.parse(init.body);
                for(const tool of payload.tools??[])assert(live.profile.tools.includes(tool.function.name));
                assert(!new Headers(init.headers).has(inspectionHeader));
                const chunk={id:'chatcmpl-test',created:1,model:identity.model,choices:[{index:0,delta:{role:'assistant',content:'Synthetic'},finish_reason:'stop'}]};
                return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
            }
        });
        const raw=await response.text();
        const wire=response.headers.get(inspectionHeader);
        if(stale){
            assert.equal(response.status,409);
            assert(!wire&&!model&&!sent);
            return;
        }
        assert.equal(response.status,200,raw.slice(0,120));
        assert.equal(sent,expected?1:0,query+' '+response.headers.get(inspectionHeader));
        assert(!raw.includes('"type":"error"'));
        const report=readInspection(wire);
        if(inspect){
            assert(report);
            assert.deepEqual(JSON.parse(wire),report);
            assert.equal(report.deadline,preview?harnessTurnBudget(preview.loop):25000);
            assert(![query,token,...pages.flatMap(p=>[p.title,p.slug,p.id])].filter(Boolean).some(text=>wire.includes(text)));
        }else assert.equal(wire,null);
        const text=raw.split('\n').filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)))
            .filter(e=>e.type==='text-delta').map(e=>e.delta).join('');
        return {report,token:response.headers.get(head),model,text};
    }
    function score(group,ok){
        const item=scores[destination+' '+group]??={correct:0,n:0};
        item.n++;
        if(ok)item.correct++;
        else console.log('Miss',group,item.n);
    }
    try {
        await send('What is 73 plus 24?',{inspect:false});
        for(let i=0;i<20;i++){
            const page=pages[i%10];
            const term=i%2===0?'plus':'minus';
            const calc=await send('What is '+(113+i)+' '+term+' '+(4+i)+'?');
            score('calculator',calc.report.route==='calculation' && calc.text===String(i%2?109:117+2*i)&&
                !calc.model&&!calc.report.passes&&!calc.report.offered);
            const list=await send(['List all my pages','Show my pages','Please list pages','List pages'][i%4],{expected:{name:'pages_list'}});
            score('listing',list.report.route==='pages'&&list.text.includes(page.title)&&!list.model&&list.token);
            const ask=await send(i%2?'Find a page slug.':'Get a page',{token:list.token});
            score('clarification',ask.report.route==='clarify'&&!ask.model&&ask.token);
            const field=i%2?null:await send(page.title,{token:ask.token});
            if(field)assert(field.token&&field.report.route==='clarify'&&!field.model);
            const pick=await send(i%2?'Choice '+(i%10+1):'Title',{token:field?.token??ask.token,expected:{name:'pages_get',id:page.id}});
            score('selection',pick.report.route==='page'&&!pick.model&&pick.text===(i%2?page.slug:page.title));
            await send('Option 1',{token:ask.token,stale:true});
            const blocked=await send(i%2?'List all my styles':'List my engines');
            score('permission',blocked.report.route==='deny'&&!blocked.model&&!blocked.report.offered);
            const preview=i%2?draft:{...draft,loop:{...draft.loop,directWhen:'first'}};
            const run=await send('Show the styles and pages for request '+i,{preview});
            score('draft limits',run.model===1&&run.report.route==='model'&&run.report.output===81&&
                run.report.branch===(i%2===0)&&run.report.passes===(i%2?3:1)&&
                (i%2?run.report.offered<=2:!run.report.offered&&!run.report.calls));
        }
        await w.publish(live.profile.tools,{...defaults,loop:{...loop,calculation:'model'}});
        const model=await send('Calculate 53 times 3');
        assert(model.model===1&&model.report.route==='model'&&!model.report.offered);
        await w.publish(live.profile.tools,{...defaults,systemPrompt:'A customized instruction.'});
        const custom=await send('Calculate 53 times 3');
        assert.equal(custom.report.route,'model');
    }finally{w.db.close();}
}
console.log(JSON.stringify({scores,dispatches,wrong}));
assert.equal(wrong,0);
assert(Object.values(scores).every(({correct,n})=>n===20&&correct/n>=.95));
