// Paired policy probes. These do not represent generated-answer quality.
import assert from 'node:assert/strict';
import {routeWorkspaceTurn,workspacePageCountRequest,workspacePageTotal,resolveWorkspaceInstructions,
    WORKSPACE_DEFAULT_PROMPT as systemPrompt} from '../../../packages/agent/dist/control-plane/index.js';

const query='Show me the page count as a metric.';
const grant={name:'pages_list',write:false};
const raw=(total,data=[])=>JSON.stringify({success:true,total,data});
for(const views of [false,true]){
    const profile={systemPrompt,tools:['pages_list'],skills:[],loop:{mode:'smart',views}};
    const run=(options={})=>routeWorkspaceTurn({
        query,scope:'workspace-a',signal:new AbortController().signal,current:()=>true,
        profile,tools:[grant],read:()=>assert.fail('unexpected read'),...options
    });
    for(const [query,expected] of [
        ['Table: Route|Price;Central|3;West|5','root = Table("Table","Route|Price;Central|3;West|5")'],
        ['Display these as a bar chart: A|0\nB|12','root = BarChart("Bar chart","A|0;B|12")'],
        ['Table: Label|Quantity;Show my pages|0','root = Table("Table","Label|Quantity;Show my pages|0")'],
    ]){
        const result=await run({query});
        if(views)assert.equal(result.text,expected);
        else assert(!result.text?.startsWith('root ='));
        for(const mode of ['direct','tools']){
            assert.equal((await run({query,profile:{...profile,loop:{mode,views}}})).kind,'smart');
        }
        await assert.rejects(run({query,current:()=>false}),{name:'AbortError'});
    }
    for(const total of [0,1,47]){
        const calls=[];
        const result=await run({read:async(name,args)=>{
            calls.push({name,args});
            return raw(total,Array.from({length:Math.min(total,10)},()=>({title:'private'})));
        }});
        assert.deepEqual(calls,[{name:'pages_list',args:{}}]);
        assert.equal(result.reason,'page-count');
        assert.equal(result.text,views?'root = Metric("Accessible pages","'+total+'")':'Accessible pages: '+total);
    }
    for(const tools of [[],[grant,grant],[{...grant,write:true}],[{...grant,name:'styles_list'}]])
        assert.equal((await run({tools})).kind,'deny');
    for(const patch of [{tools:[]},{tools:['pages_list','pages_list']},{loop:{...profile.loop,maxToolSteps:0}},
        {systemPrompt:'Do something custom'},{skills:['skill']},...['tools','direct'].map(mode=>({loop:{views,mode}}))])
        assert(['deny','smart'].includes((await run({profile:{...profile,...patch}})).kind));
    let active=true;
    await assert.rejects(run({current:()=>active,read:async()=>{active=false;return raw(47)}}),{name:'AbortError'});
    const c=new AbortController();
    await assert.rejects(run({signal:c.signal,read:async()=>{c.abort();return raw(47)}}),{name:'AbortError'});
    for(const data of ['{}','[]',raw(undefined,[{}]),raw('4'),raw(-1),raw(2.5),raw(0,[{}]),raw(2**53),
        raw(1,null),'{"success":false,"total":1,"data":[]}','not JSON']){
        assert.equal(workspacePageTotal(data),undefined);
        assert.equal((await run({read:async()=>data})).reason,'unknown-total');
    }
}
for(const q of ['How many pages are published?', 'Count my pages in another workspace', 'Count my pages and delete them',
    'Count my pages\nList the users', 'How many pages can Bob access?', 'Count my pages tagged red', 'Count my pages excluding drafts'])
    assert.equal(workspacePageCountRequest(q),false);
for(const q of ['Hi','Tell me a joke','What is the capital of France?','Give me an overview of my data']){
    const run=views=>resolveWorkspaceInstructions(systemPrompt,{views},q,[],{hasTools:true});
    assert.deepEqual(run(true),run(false));
}
console.log('PASS Module 4 paired counts, grants, invalid totals, cancellations, filters and chat');
