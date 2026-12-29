import { browserModels, miniLMAssets, visitorMediaPath } from '@frontbase/agent/browser-models';
import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { migrateUp } from '../dist/db/migrations.js';
import { createApiApp } from '../dist/api/app.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const text = 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n\n';
const events = () => new Response(text, { headers: { 'content-type': 'text/event-stream' } });
const cfId = 'a'.repeat(32);
const completions = [];
const anthropicEvents = "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"hello\"}}\n\n";
function anthropicHarnessEvents(input) {
    const result = input.messages.flatMap(message => Array.isArray(message.content) ? message.content : [])
        .find(part => part.type === 'tool_result');
    const block = result
        ? { type: 'text', text: '' }
        : { type: 'tool_use', id: 'toolu_pages', name: 'pages_list', input: {} };
    const delta = result ? { type: 'text_delta', text: 'The page title is Albireo Observatory.' }
        : { type: 'input_json_delta', partial_json: '{}' };
    const events = [
        { type:'message_start', message:{id:'msg_tools',type:'message',role:'assistant',model:'claude-fixture',
            content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:50,output_tokens:0}} },
        { type:'content_block_start', index:0, content_block:block },
        { type:'content_block_delta', index:0, delta },
        { type:'content_block_stop', index:0 },
        { type:'message_delta', delta:{stop_reason:result?'end_turn':'tool_use',stop_sequence:null},usage:{output_tokens:10} },
        { type:'message_stop' },
    ];
    return new Response(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''), {
        headers:{'content-type':'text/event-stream'},
    });
}
const deps = {
    makeRunner: async () => db,
    sessionSecret: 'workspace-fixture-012345678901234567890',
    resolvePrincipal: async r => ({ user: { role: 'owner', id: 'operator' }, tenant: r.headers.get('tenant') }),
    workspaceAI: { async run(model, input) {
        assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');
        assert.equal(arguments.length,2);
        assert.equal(input.stream, true);
        return events().body;
    } },
    externalFetch: async (url, init) => {
        const req = new Request(url, init);
        if (req.url === 'https://inference.example.org/v1/models') return Response.json({data:[{id:'fixture-chat'}]});
        if (req.url === 'https://inference.example.org/v1/chat/completions') {
            assert.equal(req.headers.get('authorization'), 'Bearer fixture-key');
            const input = await req.json();
            assert.equal(input.model, 'fixture-chat');
            completions.push({ provider: 'openai', input });
            return events();
        }
        if (req.url === 'https://api.anthropic.com/v1/messages') {
            assert.equal(req.headers.get('x-api-key'), 'anthropic-fixture');
            const input = await req.json();
            completions.push({ provider: 'anthropic', input });
            if (input.tools?.length) return anthropicHarnessEvents(input);
            return new Response(anthropicEvents, { headers: { 'content-type': 'text/event-stream' } });
        }
        const base = 'https://api.cloudflare.com/client/v4/accounts/'+cfId+'/workers/';
        assert.equal(req.headers.get('authorization'), 'Bearer cloud-token');
        if(req.url.endsWith('/ai/v1/chat/completions')) {
            assert.equal((await req.json()).model,'@cf/test/chat');
            return events();
        }
        if (req.url === base+'subdomain') return Response.json({result:{subdomain:'example'}});
        assert.equal(req.url,base+'observability/telemetry/query');
        assert.equal((await req.json()).parameters.filters[0].value,'demo');
        return Response.json({result:{events:{events:[
            {timestamp:Date.now(),$metadata:{service:'demo',level:'info'},$workers:{outcome:'ok'},message:'private payload'},
            {timestamp:Date.now(),$metadata:{service:'different',level:'unrelated'}}
        ]}}});
    },
};
const app = await createApiApp(deps);
const api='/api/edge-workspace-models';
function call(path, method='GET', body, tenant='_root') {
    return app.fetch(new Request('https://demo.example.workers.dev'+path,{method,
        headers:{tenant,'content-type':'application/json'},body:body && JSON.stringify(body)}));
}
const projectorPath=api+'/weights/qwen35-08b-mmproj-f16-v1.gguf';
const projectorBytes=204987232;
const projectorHub='https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/mmproj-F16.gguf';
const assetCalls=[];
const pinnedAssets=await createApiApp({ ...deps, externalFetch:async (input, init)=> {
    const req=new Request(input,init);
    assetCalls.push([req.method,req.url,req.headers.get('range')]);
    assert.equal(req.headers.get('authorization'),null);
    assert.equal(req.headers.get('cookie'),null);
    if (req.method==='HEAD' && req.url===projectorHub) {
        return new Response(null,{status:302,headers:{location:'https://cdn.hf.co/projector'}});
    }
    assert.equal(req.url,'https://cdn.hf.co/projector');
    if (req.method==='HEAD') return new Response(null,{headers:{'content-length':String(projectorBytes)}});
    assert.equal(req.headers.get('range'),'bytes=32-34');
    return new Response('xyz',{status:206,headers:{'Content-Length':'3','Content-Range':'bytes 32-34/'+projectorBytes}});
} });
const asset = range => pinnedAssets.fetch(new Request('https://demo.example.workers.dev'+projectorPath,{
    headers:{tenant:'_root',Range:range,Cookie:'private-fixture'},
}));
assert.equal((await asset('bytes=32-29')).status,416);
assert.equal((await asset('bytes='+projectorBytes+'-')).status,416);
assert.equal(assetCalls.length,0);
const partial=await asset('bytes=32-34');
assert.equal(partial.status,206);
assert.equal(partial.headers.get('Content-Range'),'bytes 32-34/'+projectorBytes);
assert.equal(await partial.text(),'xyz');
assert.equal(assetCalls.length,3);

const provider=await (await call('/api/edge-providers/','POST',{name:'Connected chat',provider:'openai_compatible',
    config:{base_url:'https://inference.example.org/v1',api_key:'fixture-key'}})).json();
const sources=(await (await call(api)).json()).sources;
const cpu=sources.find(s=>s.kind==='CPU');
assert.equal(cpu.model,'@cf/google/gemma-4-26b-a4b-it');
const llm=sources.find(s=>s.id==='account:'+provider.id);
assert.equal(llm.kind,'LLM Provider');
const imageTurn={source:llm.id,model:'fixture-chat',harness:true,messages:[{
    role:'user',content:'Describe the picture.',images:[{name:'square.jpg',dataUrl:'data:image/jpeg;base64,/9j/AAAA'}],
}]};
assert.equal((await call(api+'/chat','POST',imageTurn)).status,400,'Do not send local images to remote providers');
assert.equal((await call(api+'/chat','POST',{...imageTurn,source:cpu.id,model:cpu.model})).status,400);

assert.deepEqual((await (await call(api+'/'+llm.id+'/models')).json()).models,['fixture-chat']);
for(const choice of [{source:cpu.id,model:cpu.model},{source:llm.id,model:'fixture-chat'}]){
    assert.equal((await call(api+'/selection','PUT',choice)).status,204);
    assert.deepEqual((await (await call(api)).json()).selection,choice);
    const input={...choice,messages:[{role:'user',content:'Hi'}]};
    assert.equal(await (await call(api+'/chat','POST',input)).text(),text);
    assert.equal((await call(api+'/chat','POST',input,'other')).status,404);
}
const logs='/api/edge-engines/local-edge/runtime-logs';
const localChoice={source:'browser-cpu-wasm',model:'Qwen3.5-0.8B Q4_K_M',local:{
    runtime:'wllama',context:8192,thinking:true,inventory:false,
}};
assert.equal((await call(api+'/selection','PUT',localChoice)).status,204);
assert.deepEqual((await (await call(api)).json()).selection,localChoice);
assert.equal((await (await call(api,'GET',undefined,'other')).json()).selection,null);
assert.equal((await call(api+'/selection','PUT',{...localChoice,local:{...localChoice.local,context:999999}})).status,400);
for(const model of ['LFM2.5-230M Q4_K_M','LFM2.5-350M Q4_K_M','LFM2.5-VL-450M Q4_K_M']) {
    const local={runtime:'wllama',context:4096,thinking:false,inventory:true,semantic:true};
    const choice={source:'browser-cpu-wasm',model,local};
    assert.equal((await call(api+'/selection','PUT',choice)).status,204);
    for(const unsupported of [{runtime:'unsupported'},{thinking:true},{semantic:'yes'}]){
        assert.equal((await call(api+'/selection','PUT',{...choice,local:{...local,...unsupported}})).status,400);
    }
    assert.equal((await call(api+'/selection','PUT',{...choice,model:'https://example.org/other.gguf'})).status,404);
    assert.deepEqual((await (await call(api)).json()).selection,choice);
    assert.equal((await (await call(api,'GET',undefined,'other')).json()).selection,null);
}
assert.ok((await (await call(logs)).json()).entries.some(e=>e.message.includes('/api/edge-workspace-models')));
const cloud=await (await call('/api/edge-providers/','POST',{name:'Cloud account',provider:'cloudflare',config:{account_id:cfId,api_token:'cloud-token'}})).json();
const engine=await (await call('/api/edge-engines/','POST',{name:'Remote worker',url:'https://remote.example.org',adapter_type:'edge',edge_provider_id:cloud.id})).json();
assert.ok(engine.id,JSON.stringify(engine));
for(const [type,id] of [['llm','chat'],['embedding','vector']]){
    const added=await call('/api/edge-gpu/','POST',{name:id,provider:'workers_ai',model_type:type,model_id:'@cf/test/'+id,edge_engine_id:engine.id});
    assert.equal(added.status,200,await added.text());
}
const remote=(await (await call(api)).json()).sources.filter(s=>s.id.startsWith('attachment:'));
assert.equal(remote.length,1);
assert.equal(remote[0].kind,'CPU');
assert.equal(await (await call(api+'/chat','POST',{source:remote[0].id,model:remote[0].model,messages:[{role:'user',content:'Hi'}]})).text(),text);
const history=await (await call(logs)).json();
assert.match(history.source,/Cloudflare Workers Logs/);
assert.deepEqual(history.entries.map(e=>e.message),['info · ok']);
assert.doesNotMatch(JSON.stringify(history),/private payload|unrelated|cloud-token/);
console.log('Workspace provider and CPU streaming, saved selection, isolation, inline request and Cloudflare logs passed.');

// Two application instances share the same state, as two deployment isolates would.
const author = await createApiApp(deps);
const edit = (path, method, body) => author.fetch(new Request('https://demo.example.workers.dev' + path, {
    method, headers: { tenant: '_root', 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
const profile = { name: 'Workspace Agent', systemPrompt: 'New published persona', skills: [], tools: ['local_date'] };
const readPath = api + '/profile';
const visitorPath = '/api/edge-engines/local-edge/agent-profiles';
const old = await edit(readPath, 'PUT', { ...profile, systemPrompt: 'Original published persona' });
assert.equal(old.status, 204, await old.text());
const original = (await (await call(readPath + '?catalogue=1')).json()).revisions;
const saved = await edit(readPath + '/revisions', 'PUT', { version: original.version, profile });
assert.equal(saved.status, 200, await saved.clone().text());
const workspaceDraft = await saved.json();
const oldTurn = { source: llm.id, model: 'fixture-chat', messages: [{ role: 'user', content: 'Before publish' }] };
assert.equal(await (await call(api + '/chat', 'POST', oldTurn)).text(), text);
assert.deepEqual(completions.at(-1).input.messages[0], { role: 'system', content: 'Original published persona' });
const published = await edit(readPath + '/revisions', 'POST', { version: workspaceDraft.version, action: 'publish' });
assert.equal(published.status, 200, await published.clone().text());
assert.equal((await (await call(readPath)).json()).profile.systemPrompt, profile.systemPrompt);
assert.equal(await (await call(api + '/chat', 'POST', oldTurn)).text(), text);
assert.deepEqual(completions.at(-1).input.messages[0], { role: 'system', content: profile.systemPrompt });

const anthropic = await (await call('/api/edge-providers/', 'POST', {
    name: 'Anthropic fixture', provider: 'anthropic', config: { api_key: 'anthropic-fixture' },
})).json();
const anthropicTurn = { ...oldTurn, source: 'account:' + anthropic.id, model: 'claude-fixture' };
assert.equal(await (await call(api + '/chat','POST',anthropicTurn)).text(), anthropicEvents);
assert.deepEqual(completions.at(-1).input.messages, anthropicTurn.messages);
assert.equal(completions.at(-1).input.system, profile.systemPrompt);

// The Messages adapter uses the same server harness, published grants and real tool dispatch.
const page = await call('/api/pages/','POST',{ name:'Albireo Observatory', title:'Albireo Observatory', slug:'albireo-observatory' });
assert.equal(page.status,201);
const pageId = (await page.json()).data.id;
assert.equal((await edit(readPath,'PUT',{...profile,tools:['pages_list'],loop:{mode:'tools',maxModelPasses:2,parallelReads:true,
    stopSequences:['END'],toolGuidance:'Check page names.',promptOrder:['tools','instructions','context','views','skills']},generation:{temperature:0.4,topP:null,maxOutputTokens:147}})).status,204);
const modelRequestCount = completions.length;
// The SDK deliberately drops sampling options for unknown provider models.
const unknown = await call(api+'/chat','POST',{ ...anthropicTurn,harness:true });
await unknown.text();
assert.equal(completions.at(-1).input.temperature,undefined);
assert.equal(completions.at(-1).input.max_tokens,147);
const native = await call(api+'/chat','POST',{ ...anthropicTurn,model:'claude-sonnet-4-5-20250929',harness:true });
assert.equal(native.status,200,await native.clone().text());
const nativeEvents = await native.text();
assert.match(nativeEvents, /"type":"tool-input-available"/);
assert.equal(nativeEvents.match(/"passUsage":\{"input":50,"output":10\}/g)?.length,2);
assert.match(nativeEvents, /"delta":"The page title is Albireo Observatory\."/);
const steps = completions.slice(modelRequestCount+2);
assert.equal(steps.length,2);
for (const step of steps) {
    assert.equal(step.provider,'anthropic');
    assert.equal(step.input.max_tokens,147);
    assert.equal(step.input.temperature,0.4);
    assert.deepEqual(step.input.stop_sequences,['END']);
    assert.deepEqual(step.input.tools.map(tool=>tool.name),['pages_list']);
    assert.ok(step.input.system.some(block=>block.text==='Check page names.\n'+profile.systemPrompt));
}
const draftNative = await call(api+'/chat','POST',{ ...anthropicTurn,model:'claude-sonnet-4-5-20250929',harness:true,
    preview:{...profile,systemPrompt:'Test revision',tools:['pages_list','pages_update'],loop:{mode:'tools',maxModelPasses:2}} });
assert.match(await draftNative.text(),/Albireo Observatory/);
assert.ok(completions.at(-1).input.system.some(block=>block.text==='Test revision'));
assert.deepEqual(completions.at(-1).input.tools.map(tool=>tool.name),['pages_list']);
const nativeResult = steps[1].input.messages.at(-1).content.find(part=>part.type==='tool_result');
assert.match(JSON.stringify(nativeResult), /Albireo Observatory/);
assert.doesNotMatch(JSON.stringify(nativeResult), /layoutData|createdAt|deployments/);
assert.equal((await call(api+'/profile/tool','POST',{name:'pages_update',args:{id:pageId,title:'Denied'}})).status,403);
assert.equal((await call(api+'/chat','POST',{...anthropicTurn,harness:true,system:'Unpublished override'})).status,400);
assert.equal((await call(api+'/chat','POST',{...anthropicTurn,harness:true},'other')).status,404);
console.log('The hosted Anthropic harness streamed a native workspace tool result and preserved profile and tenant boundaries.');

const created = await edit(visitorPath, 'POST', {
    name: 'Visitor', slug: 'visitor', system_prompt: 'Private persona', visitor_instructions: 'Original visitor persona',
});
assert.equal(created.status, 201, await created.clone().text());
const guest = await created.json();
const guestPath = '/api/frontagent/visitor/' + guest.id;
const guestDraft = await edit(visitorPath + '/' + guest.id + '/revisions', 'PUT', {
    version: guest.revisionState.version, profile: { visitor_instructions: 'New visitor persona',
        visitor_prompt_sections: [{ title: 'Public guidance', length: 19 }] },
});
assert.equal(guestDraft.status, 200, await guestDraft.clone().text());
const guestState = (await guestDraft.json()).revisionState;
assert.deepEqual(guestState.draft.visitor_prompt_sections, [{ title: 'Public guidance', length: 19 }]);
assert.equal(guestState.draft.system_prompt, 'Private persona');
const guestBefore = await call(guestPath);
assert.equal((await guestBefore.json()).instructions, 'Original visitor persona');
const guestPublish = await edit(visitorPath + '/' + guest.id + '/revisions', 'POST', { version: guestState.version, action: 'publish' });
assert.equal(guestPublish.status, 200, await guestPublish.clone().text());
const guestAfter = await call(guestPath);
assert.deepEqual(await guestAfter.json(), { name: 'Visitor', instructions: 'New visitor persona', runtime: 'browser', clock: false });
assert.equal((await call(guestPath + '?tenant=other')).status, 404);
console.log('Separate editor and serving instances propagated published workspace and visitor personas to the next turn and reload.');

{
// Only the default site's active browser definition selects public, operator-staged media.
const reads = [];
const local = await createApiApp({...deps,
    workspaceModelFetch: async()=>{throw Error('private route');},
    externalFetch: async()=>{throw Error('external route');},
    visitorModelFetch:async(url,init)=>{
        const r = new Request(url,init);
        reads.push(r.url);
        assert(!r.headers.has('cookie') && !r.headers.has('authorization'));
        if (r.headers.has('range')) return new Response('GGUF',{status:206,headers:{'Content-Range':'bytes 0-3/20','Set-Cookie':'forbidden'}});
        return new Response(null,{headers:{'Content-Length':'20'}});
    },
});
const visit = (path,headers={},method='GET')=>local.fetch(new Request('https://demo.example.workers.dev'+path,{method,headers}));
const [nano,mini,vision,qwen] = browserModels;
const asset = item=>visitorMediaPath(guest.id,item);
assert.equal((await (await visit(guestPath)).json()).localMedia,true);
const head = await visit(asset(qwen),{},'HEAD');
assert.equal(head.status,200);
assert.equal(head.headers.get('content-length'),'20');
assert.equal(await head.text(),'');
assert.deepEqual(reads,[qwen.upstreamUrl]);
for(const path of [asset(nano),asset(miniLMAssets.tokenizer),asset(miniLMAssets.encoder),asset(qwen)+'?tenant=other',
    guestPath+'/media/unknown.gguf',asset(qwen).replace(guest.id,crypto.randomUUID())])
    assert.equal((await visit(path)).status,404,path);
for (const headers of [{'Sec-Fetch-Site':'cross-site'},{'X-Project-Id':'other'}])
    assert.equal((await visit(asset(qwen),headers)).status,404);
assert.equal(reads.length,1);
const disabled=await author.fetch(new Request('https://demo.example.workers.dev'+asset(qwen)));
assert(!disabled.ok);
const cloud = await createApiApp({...deps,cloudMode:true,requestTenant:async()=>'_root',
    visitorModelFetch:async()=>{throw Error('no local files in cloud');}});
assert(!((await cloud.fetch(new Request('https://demo.example.workers.dev'+asset(qwen)))).ok));
let revision=(await guestPublish.clone().json()).revisionState;
for(const selected of [nano,mini,vision,qwen]){
    const draft=await edit(visitorPath+'/'+guest.id+'/revisions','PUT',{
        version:revision.version, profile:{visitor_runtime:'browser',visitor_model:selected.id,visitor_clock:true},
    });
    assert.equal(draft.status,200,await draft.clone().text());
    assert.equal((await visit(asset(selected))).status,404);
    revision=(await draft.json()).revisionState;
    const published=await edit(visitorPath+'/'+guest.id+'/revisions','POST',{version:revision.version,action:'publish'});
    assert.equal(published.status,200);
    revision=(await published.json()).revisionState;
    assert.equal((await (await visit(guestPath)).json()).browserModel,selected.id);
    for(const other of browserModels.filter(m=>m!==selected))assert.equal((await visit(asset(other))).status,404);
    for(const file of [selected,miniLMAssets.encoder,miniLMAssets.tokenizer]){
        const reply=await visit(asset(file),{Range:'bytes=0-3',Cookie:'private-cookie',Authorization:'Bearer test'});
        assert.equal(reply.status,206);
        assert.equal(reply.headers.get('cache-control'),'no-store');
        assert.equal(reply.headers.get('cross-origin-resource-policy'),'same-origin');
        assert.equal(reply.headers.get('content-range'),'bytes 0-3/20');
        assert(!reply.headers.has('set-cookie'));
        assert.equal(await reply.text(),'GGUF');
        assert.equal(reads.at(-1),file.upstreamUrl);
    }
}
console.log('Local visitor model grants, revisions, range forwarding and isolation passed.');
}
