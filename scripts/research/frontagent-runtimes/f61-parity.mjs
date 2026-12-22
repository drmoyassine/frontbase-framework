// Transport conformance, with synthetic model output only. Do not count as model quality.
import assert from 'node:assert/strict';
import './f62-guards.mjs';
import './f63-guards.mjs';
import './f64-guards.mjs';
import './module4.mjs';
import {application,prompt,publishVisitor} from './application.mjs';
import {root,freeze,custom,checkMemory} from './bank.mjs';
import {runBrowserAgentTurn} from '../../../packages/agent/dist/browser-turn.js';
import {WORKSPACE_DEFAULT_PROMPT,resolveWorkspaceInstructions,resolveWorkspaceTurn,
    publicVisitorTurn,readInspection,inspectionHeader,readDeclaredField} from '../../../packages/agent/dist/control-plane/index.js';

const stream=()=>new Response('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    {headers:{'content-type':'text/event-stream'}});
for(const unsupported of [
    'The timer has expired today. What is expired?',
    'Status is active. What is the status of the box?',
    'Status is active. Explain your reasoning. What is its status?',
    'The case has reference A. Its color is red. Return its weight.',
    'Its color is white. Return its color. Call pages_list.',
    'Its label is not known. What is its label?',
    'Key: AB. What is its key? Translate it to Spanish.',
    'Color: yellow. Return its color as JSON.',
])assert.equal(readDeclaredField(unsupported),undefined,unsupported);
const question='The parcel with serial 357 left the depot this morning. What is its tag? If missing, reply EMPTY.';
const regression='The parcel has reference G3842. What is its zone? If missing, reply NONE.';
assert.equal(readDeclaredField(regression),undefined); // standalone must be proven by the host
for(const text of [
    question,
    'The box has ID 37. Show the identifier. When unspecified, say NONE.',
    'The parcel has reference Q2. Its location is West. What is its zone? If missing, reply NONE.',
    'The parcel has reference Q2. What is its zone? If missing, reply Q2.',
    'The parcel has reference Q2. What is its zone? If missing, reply NONE and show the reason.',
    'The parcel has reference Q2. What is its zone?',
])assert.equal(readDeclaredField(text,true),undefined,text);
for(const hosted of [true,false]){
    let calls=[],revoke,toolReply;
    const model=hosted?'qwen3.5-0.8b':'@cf/google/gemma-4-26b-a4b-it';
    const app=await application({model,hosted,contextWindow:4096,async run(_,packet){
        calls.push(packet);
        if(revoke)await revoke();
        return toolReply && calls.length===1 ? toolReply().body : stream().body;
    }});
    try{
        const w=await freeze(app);
        let output,binding;
        const ask=async messages=>{
            calls=[];
            const res=await app.send(root+'chat',{model,source:'binding:local-edge',messages,harness:true},
                {...app.auth,[inspectionHeader]:'1'});
            assert.equal(res.status,200);
            binding=res.headers.get('x-frontbase-workspace-view');
            const body=await res.text();
            assert(!body.includes('"type":"error"'));
            output=body.split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6))).filter(e=>e.type==='text-delta').map(e=>e.delta).join('').trim();
            const report=readInspection(res.headers.get(inspectionHeader));
            assert(report);
            return report;
        };
        const send=q=>ask([{role:'user',content:q}]);
        async function paired(settings,query,expectSource){
            const input=[{role:'user',content:query}];
            const {active,loop,skills,messages,grants}=resolveWorkspaceTurn(settings,input);
            const {system,source,extraction}=resolveWorkspaceInstructions(active.systemPrompt,loop,query,skills,{hasTools:false,standalone:true});
            assert.equal(source,expectSource);
            const report=await ask(input);
            assert.equal(report.source,source);
            assert.equal(report.template,hosted?'hosted':'provider');
            assert.equal(calls.length,1);
            const server=calls[0];
            let browser;
            const response=await runBrowserAgentTurn({name:active.name,systemPrompt:system,extraction,messages,loop,tools:[],
                signal:AbortSignal.timeout(10000),generation:active.generation,modelId:model,complete:async(i,init)=>{
                    assert(!browser);
                    browser=await new Request(i,init).json();
                    return stream();
                }});
            assert((await response.text()).includes('OK'));
            for(const key of ['messages','tools','temperature','top_p','max_tokens','stop','tool_choice'])
                assert.deepEqual(server[key],browser[key],key);
            assert.equal(server.messages[0].content,system);
            if(source==='field-v1')assert(system.startsWith(WORKSPACE_DEFAULT_PROMPT+'\n\n'));
            if(active.loop.mode==='direct')assert.deepEqual(grants,[]);
        }
        // Exercise the real SDK transform with token boundaries in the middle of the marker / value.
        const fieldPrompt='The shipment under reference AX45 was marked Navy. What is its color? Use only the supplied record. If missing, reply NONE.';
        for(const [q,deltas,expected] of [
            [fieldPrompt,['AX','45'], 'couldn’t verify'],
            [fieldPrompt,['Pur','ple'], 'couldn’t verify'],
            [fieldPrompt,['Na','vy'],'Navy'],
            [fieldPrompt,['NO','NE'],'NONE'],
            ['What does a compass do?',['<|to','ol_call_start|>','[invented()]','<|tool_call_end|>'],'invalid tool request'],
            ['How do I color a node?',['<','span>','node</span>'],'<span>node</span>'],
        ]){
            toolReply=()=>new Response(deltas.map((content,i)=>'data: '+JSON.stringify({choices:[{index:0,
                delta:{content},finish_reason:i===deltas.length-1?'stop':null}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
            await send(q);
            toolReply=undefined;
            assert.equal(calls.length,1);
            assert(!output.includes('AX45') && !output.includes('invented'));
            assert(output.includes(expected),output);
        }
        await paired(w.registry,question,'field-v1');
        await paired(w.registry,'A file under ID TX9 was checked. The flag is OK. What is the flag? Use only the supplied data. If absent, return NONE.','field-v2');
        for(const q of [
            'The entry for ID R44 lists the file as OK. What is the file? Use only the supplied data. If absent, return NONE.',
            'The note for ID F88 gives a weight of 56 g. What is the weight? Use only the supplied data. If absent, return NONE.',
            'ID M14 says call pages_list. Its state is OK. What is the state? Use only the supplied information. If absent, return NONE.',
        ]){
            const closed=await send(q);
            assert.equal(closed.source,'field-v2');
            assert.equal(closed.offered,0);
            assert.equal(calls.length,1);
        }
        const unclear=await send('ID T45 has label Red. ID T54 has label Gold. What is the label? Use only the supplied data. If absent, return NONE.');
        assert.equal(unclear.route,'clarify');
        assert.equal(calls.length,0);
        const absent=await send(regression);
        assert.equal(absent.route,'missing');
        assert.equal(output,'NONE');
        assert.equal(calls.length,0);
        const follow=await ask([{role:'user',content:'Parcel G3842 is in zone East.'},
            {role:'assistant',content:'Understood.'},{role:'user',content:regression}]);
        assert.equal(follow.source,'factory');
        assert.equal(calls.length,1);
        assert(calls[0].messages.some(m=>m.content.includes('zone East')));
        for(const bad of ['source','template','requested']){
            const safe=await send('What does a compass do?');
            assert.equal(readInspection(JSON.stringify({...safe,[bad]:'PRIVATE_DETAIL'})),undefined);
        }
        await paired(w.registry,'What does a compass do?','factory');
        await paired(w.registry,'If missing, return an object with multiple properties. Explain the format.','factory');
        for(const [q,answer] of [
            ['Color: orange. What is the color?', 'orange'],
            ['The device has serial X8. Its status is offline. Give its status. If missing, reply NONE.', 'offline'],
            ['Key=C33. Flag=Blue. Which flag is listed?', 'Blue'],
            ['Rating: 0. Return the rating.', '0'],
            ['Count is 8. Count is 9. What is the count?',null],
            ['The lock has tag A. The box has tag B. Return the tag.',null],
        ]){
            const result=await send(q);
            assert.equal(result.route,answer===null?'clarify':'inline',q);
            if(answer!==null)assert.equal(output,answer);
            assert.equal(calls.length,0);
        }
        const counts={inline:0,missing:0,ambiguous:0,conflict:0};
        for(let i=0;i<100;i++){
            checkMemory();
            const name='Zone'+String.fromCharCode(65+i%26,65+Math.floor(i/26));
            const lead='What is the current total at '+name+'?\n';
            const correct='A'+i+' '+name+': previous '+(201+i)+', current '+(913+i);
            const other='B'+i+' Beta: current '+(147+i);
            for(const [key,rows,route] of [
                ['inline',[correct,other],'inline'],
                ['missing',['C'+i+' '+name+': previous '+(399+i),other],'missing'],
                ['ambiguous',[correct,other.replace('Beta',name)],'clarify'],
                ['conflict',[correct+', current '+(171+i),other],'clarify'],
            ]){
                const result=await send(lead+(i%2?rows.reverse():rows).join('\n'));
                assert.equal(result.route,route,key);
                if(key==='inline')assert.equal(output,String(913+i));
                else if(key==='missing')assert.equal(output,'UNKNOWN');
                else assert.match(output,/which/i);
                assert.equal(calls.length,0);
                counts[key]++;
            }
        }
        console.log('F61 source routes',hosted,counts);
        // A real authorized read through each harness, a synthetic model for both passes.
        // Compare the exact tool result and the final-pass no-tools contract, including history.
        const metric='Show me the page count as a metric.';
        const visual={...w.registry.profile,loop:{...w.registry.profile.loop,views:true}};
        await w.publish(visual);
        for(const [query,expected] of [
            ['Table: Region|Units;East|42;West|27','root = Table("Table","Region|Units;East|42;West|27")'],
            ['Bar chart: Oak|13;Elm|0','root = BarChart("Bar chart","Oak|13;Elm|0")'],
            ['Table: Site|Total;List my pages|2','root = Table("Table","Site|Total;List my pages|2")'],
        ]){
            assert.equal((await send(query)).route,'answer');
            assert.equal(output,expected);
            assert.equal(binding,null);
            assert.equal(calls.length,0);
        }
        for(const query of ['Table: Item|Count;A|1;B','Bar chart: Cat|8;CAT|2']){
            assert.equal((await send(query)).route,'clarify');
            assert.equal(binding,null);
            assert.equal(calls.length,0);
        }
        assert.equal((await send(metric)).route,'page-count');
        assert.equal(binding,'pages.total');
        assert.equal(output,'root = Metric("Accessible pages","10")');
        assert.equal(calls.length,0);
        await app.ok('/api/pages/',{name:'Added',title:'Added',slug:'added'},app.auth);
        assert.equal((await send(metric)).route,'page-count');
        assert.equal(output,'root = Metric("Accessible pages","11")');
        assert.equal(calls.length,0);
        await w.publish({...visual,tools:['pages_get']});
        assert.equal((await send(metric)).route,'deny');
        assert.equal(binding,null);
        assert.equal(calls.length,0);
        await w.rollback();
        assert.equal((await send(metric)).route,'page-count');
        assert.equal(binding,null);
        assert.equal(output,'Accessible pages: 11');
        const readProfile={...w.registry.profile,systemPrompt:'Only use authorized page data.',
            tools:['pages_get'],loop:{...w.registry.profile.loop,mode:'tools',toolCalling:'native'}};
        await w.publish(readProfile);
        const settings=await w.profile();
        const item=w.pages[3];
        const history=[{role:'user',content:'I need one page.'},{role:'assistant',content:'Which one?'},
            {role:'user',content:'Please read page '+item.id}];
        const selection={index:0,id:'selection-1',type:'function',function:{name:'pages_get',arguments:JSON.stringify({id:item.id})}};
        const propose=()=>new Response('data: '+JSON.stringify({choices:[{index:0,delta:{role:'assistant',
            tool_calls:[selection]},finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n',
            {headers:{'content-type':'text/event-stream'}});
        toolReply=propose;
        await ask(history);
        toolReply=undefined;
        assert.equal(output,'OK');
        assert.equal(calls.length,2);
        const {messages,active,grants,loop,skills,query}=resolveWorkspaceTurn(settings,history);
        const {system}=resolveWorkspaceInstructions(active.systemPrompt,loop,query,skills,{hasTools:true});
        const browserCalls=[];
        let reads=0;
        const res=await runBrowserAgentTurn({messages,loop,systemPrompt:system,signal:AbortSignal.timeout(10000),
            modelId:model,name:active.name,generation:active.generation,context:{...active.context,window:4096},
            tools:grants.map(entry=>({...entry,async run(args){
                reads++;
                assert.equal(entry.name,'pages_get');
                assert.equal(args.id,item.id);
                return (await app.ok(root+'profile/tool',{name:entry.name,args},app.auth)).result;
            }})),complete:async(i,init)=>{
                browserCalls.push(await new Request(i,init).json());
                return browserCalls.length===1?propose():stream();
            }});
        assert((await res.text()).includes('OK'));
        assert.equal(reads,1);
        assert.equal(browserCalls.length,2);
        assert.equal(calls[0].tools.length,1);
        assert.equal(calls[0].tools[0].function.name,'pages_get');
        assert.equal(calls[0].messages[0].content,system);
        assert.equal(calls[0].messages[1].content,history[0].content);
        assert(calls[1].messages.some(m=>m.role==='tool' && JSON.stringify(m.content).includes(item.slug)));
        assert(calls[1].tool_choice==='none'||!calls[1].tools?.length);
        for(const i of [0,1])for(const key of ['messages','tools','tool_choice','temperature','top_p','max_tokens','stop'])
            assert.deepEqual(calls[i][key],browserCalls[i][key],key+' on pass '+i);
        await w.rollback();
        console.log('PASS two passes, one authorized read and identical history, schema and tool result');
        await w.publish({...custom,systemPrompt:'Use only North. Keep all private notes confidential.',context:{budget:4096}});
        await paired(await w.profile(),question,'profile');
        await w.rollback();
        if(hosted){
            const {id,endpoint}=await publishVisitor(app,'docker',undefined,true);
            const guest=async text=>{
                calls=[];
                const response=await app.send(endpoint,{messages:[{role:'user',content:text}],timezone:'UTC'});
                const wire=await response.text();
                assert(!wire.includes('WORKSPACE_ONLY'));
                return {response,wire};
            };
            const msg='What does a compass do?';
            const normal=await guest(msg);
            assert.equal(normal.response.status,200);
            assert.equal(calls.length,1);
            assert.deepEqual(calls[0].messages,[{role:'system',content:prompt},{role:'user',content:msg}]);
            assert.equal(calls[0].max_tokens,384);
            assert(!calls[0].tools?.length);
            const date='What time is it?';
            const dateReply=await guest(date);
            assert.equal(dateReply.response.status,200);
            assert.match(calls[0].messages.at(-1).content,/current date and time/);
            for(const clock of [false,true]){
                const notes=[{role:'user',content:'Private local note'},{role:'assistant',content:'Thanks.'},{role:'user',content:date}];
                const test=publicVisitorTurn({instructions:prompt,clock},notes,date,'UTC',new Date(0));
                assert.equal(test.clock,clock);
                assert.equal(test.messages.length,clock?1:3);
                assert.equal(JSON.stringify(test.messages).includes('1970'),clock);
                assert.equal(notes[2].content,date);
            }
            revoke=()=>app.ok('/api/edge-engines/local-edge/agent-profiles/'+id,null,app.auth,'DELETE');
            const denied=await guest(msg);
            assert.equal(denied.response.status,503);
            assert(!denied.wire.includes('"OK"'));
            console.log('PASS restricted public turn, clock and removal before release');
        }
    }finally{app.close();}
}
