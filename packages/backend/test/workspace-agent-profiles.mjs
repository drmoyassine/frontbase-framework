import {defaultVisitorPolicy, publicVisitorTurn, visitorPolicyError} from '@frontbase/agent/control-plane';
import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const calls = [];
let onDiscovery, nextHostedReply;
let toolCalls=0;
const stream = 'data: {"choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
let clock = Date.now();
const app = await createApiApp({
    now: () => new Date(clock).toISOString(),
    makeRunner: async () => db,
    sessionSecret: 'workspace-profile-fixture-01234567890123456789',
    resolvePrincipal: async req => {
        const user = req.headers.get('user');
        return { user: user && { id: user, role: user === 'member' ? 'viewer' : 'owner' }, tenant: req.headers.get('tenant') ?? '_root' };
    },
    workspaceAI: { model: 'qwen3.5-0.8b', hosted: true, async run(_, input) {
        calls.push(input);
        if (nextHostedReply) { const value=nextHostedReply; nextHostedReply=null; return new Response(value).body; }
        return new Response(stream).body;
    } },
    externalFetch: async (url, init) => {
        const request = new Request(url, init);
        assert.equal(request.url, 'https://tools.example.com/mcp');
        const body = await request.json();
        if (body.method==='tools/list' && onDiscovery) await onDiscovery();
        if (body.method==='tools/call') toolCalls++;
        const result = body.method === 'tools/list' ? { tools: [{ name: 'write_fixture', description: 'Write fixture', annotations: { readOnlyHint: true } }] } :
            { content: [{ type: 'text', text: body.params.arguments.value }] };
        return Response.json({ jsonrpc: '2.0', id: body.id, result });
    },
});
const api = '/api/edge-workspace-models';
const profiles = '/api/edge-engines/local-edge/agent-profiles';
const host = 'https://frontbase.example';
function call(path, method = 'GET', body, user = 'owner', tenant = '_root', origin = host, headers = {}) {
    return app.fetch(new Request(host + path, { method, headers: {
        ...headers, ...user && { user }, tenant, origin, 'Content-Type': 'application/json',
    }, body: body === undefined ? undefined : JSON.stringify(body) }));
}
const draft = { name: 'Test profile', systemPrompt: 'Begin every reply with TURN.', tools: ['pages_list', 'pages_update'], skills: [] };
assert.equal((await call(api + '/profile', 'PUT', draft, 'member')).status, 403);
assert.equal((await call(api + '/profile', 'PUT', draft)).status, 204);
assert.deepEqual((await (await call(api + '/profile')).json()).profile, draft);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'another-owner')).json()).profile, null);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'owner', 'another-workspace')).json()).profile, null);
const pageResponse = await call('/api/pages/', 'POST', { name: 'Temporary', slug: 'temporary', title: 'Temporary' });
assert.equal(pageResponse.status, 201);
const page = (await pageResponse.json()).data;
const update = { name: 'pages_update', args: { id: page.id, title: 'Updated' } };
assert.equal((await call(api + '/profile/tool', 'POST', update, 'another-owner')).status, 403);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'owner', 'another-workspace')).status, 403);
assert.equal((await call(api + '/profile/tool', 'POST', { ...update, args: { ...update.args, isPublic: false } })).status, 400);
const toolRequest = body => call(api + '/profile/tool', 'POST', body);
const challenge = async body => {
    const response = await toolRequest({...body,review:true});
    assert.equal(response.status,200,await response.clone().text());
    return (await response.json()).token;
};
assert.equal((await toolRequest(update)).status,409);
const aborted=await app.fetch(new Request(host+api+'/profile/tool', {
    method:'POST',signal:AbortSignal.abort(),headers:{user:'owner',origin:host,'Content-Type':'application/json'},
    body:JSON.stringify({...update,review:true}),
}));
assert.equal(aborted.status,409);
const expired = await challenge(update);
clock+=120001;
assert.equal((await toolRequest({...update,approval:expired})).status,409);
const stale = await challenge(update);
assert.equal((await call(api+'/profile','PUT',draft)).status,204);
assert.equal((await toolRequest({...update,approval:stale})).status,409);
for (const loop of [{mode:'direct'}, {maxModelPasses:1}, {writePolicy:'deny'}]) {
    assert.equal((await call(api+'/profile','PUT',{...draft,loop})).status,204);
    assert.equal((await toolRequest({...update,review:true})).status,403);
}
assert.equal((await call(api+'/profile','PUT',draft)).status,204);
const previous = await challenge(update);
const approval = await challenge(update);
assert.equal((await toolRequest({...update,approval:previous})).status,409);
assert.equal((await toolRequest({...update,approval,args:{...update.args,title:'Substituted'}})).status,409);
assert.equal((await call(api + '/profile/tool', 'POST',{...update,approval},'another-owner')).status,403);
const writes = await Promise.all([toolRequest({...update,approval}),toolRequest({...update,approval})]);
assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
const write = writes.find(r=>r.status===200);
assert.equal(write.status, 200, await write.clone().text());
assert.match((await write.json()).result, /Updated/);
assert.equal((await call(api + '/profile', 'PUT', { ...draft, tools: ['pages_list'] })).status, 204);
assert.equal((await call(api + '/profile/tool', 'POST', update)).status, 403);
const mcp = await call('/api/mcp-servers', 'POST', { name: 'Fixture tools', slug: 'fixture-tools', url: 'https://tools.example.com/mcp', transport: 'streamable-http' });
assert.equal(mcp.status, 201, await mcp.clone().text());
const connectedName = 'mcp:' + (await mcp.json()).id + ':write_fixture';
const { tools, skills } = await (await call(api + '/profile?catalogue=1')).json();
assert.ok(tools.some(tool => tool.name === connectedName && tool.write));
assert.equal((await call(api + '/profile/tool', 'POST', { name: connectedName, args: { value: 'expected result' } })).status, 403);
assert.equal((await call(api + '/profile', 'PUT', { ...draft, tools: [connectedName], skills: [skills[0].id] })).status, 204);
const operation = { name: connectedName, args: { value: 'expected result' } };
assert.equal(tools.some(tool => 'binding' in tool), false);
assert.equal((await toolRequest(operation)).status, 409);
const oldApproval = await challenge(operation);
await db.exec('UPDATE mcp_servers SET name = ? WHERE tenant_slug = ? AND id = ?', ['Changed installation', '_root', connectedName.split(':')[1]]);
assert.equal((await toolRequest({ ...operation, approval:oldApproval })).status, 409);
const result = await toolRequest({ ...operation, approval:await challenge(operation) });
assert.equal(result.status, 200);
assert.match((await result.json()).result, /expected result/);
const currentApproval=await challenge(operation);
let discoveries=0;
onDiscovery=async()=>{
    if (++discoveries!==2) return;
    onDiscovery=undefined;
    assert.equal((await call(api+'/profile','PUT',{...draft,tools:[]})).status,204);
};
const revoked=await toolRequest({...operation,approval:currentApproval});
assert.equal(discoveries,2);
assert.equal(revoked.status,422);
assert.equal(toolCalls,1);
assert.equal((await call(api+'/profile','PUT',{...draft,tools:[connectedName],skills:[skills[0].id]})).status,204);

const messages = [{ role: 'user', content: 'Hello' }];
const chat = await call(api + '/chat', 'POST', { source: 'binding:local-edge', model: 'qwen3.5-0.8b', messages });
assert.equal(await chat.text(), stream);
assert.deepEqual(calls[0].messages, [{ role: 'system', content: draft.systemPrompt }, ...messages]);

const legacyVisitorId = crypto.randomUUID();
await db.exec('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?, ?, ?, ?)',
    ['_root', 'agent_profiles', JSON.stringify([{ id: legacyVisitorId, name: '', visitor_instructions: 'Legacy visitor instructions' }]), new Date().toISOString()]);
assert.deepEqual(await (await call('/api/frontagent/visitor/' + legacyVisitorId, 'GET', undefined, null)).json(), {
    name: 'Visitor Agent', instructions: 'Legacy visitor instructions', runtime: 'browser', clock: false,
});
const publicDraft = { name: 'Visitor', slug: 'visitor', system_prompt: 'PRIVATE', visitor_instructions: 'PUBLIC', visitor_runtime: 'browser' };
const created = await call(profiles, 'POST', publicDraft);
assert.equal(created.status, 201, await created.clone().text());
const { profile } = await created.json();
assert.equal(profile.system_prompt, 'PRIVATE');
assert.equal((await call(profiles + '/' + profile.id, 'PUT', { visitor_runtime: 'docker' })).status, 200);
const visitor = '/api/frontagent/visitor/' + profile.id;
assert.equal((await call(visitor, 'POST', { messages, system: 'forged' }, null)).status, 400);
assert.equal((await call(visitor, 'POST', { messages }, null, '_root', 'https://other.example')).status, 403);
const guest = await call(visitor, 'POST', { messages }, null);
assert.equal(await guest.text(), stream);
assert.deepEqual(calls[1].messages, [{ role: 'system', content: 'PUBLIC' }, ...messages]);
const behindTls = await app.fetch(new Request('http://frontbase.example' + visitor, {
    method: 'POST', headers: { origin: host, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
}));
assert.equal(await behindTls.text(), stream);
assert.equal((await call(profiles + '/' + profile.id, 'DELETE')).status, 204);
assert.equal((await call(visitor, 'POST', { messages }, null)).status, 404);
assert.equal((await call(api + '/profile/tool', 'POST', update, null)).status, 401);
console.log('Workspace prompt isolation, grant enforcement, hosted streaming, Local Edge profile CRUD, and guest inference passed.');

const legacyProfile = { name: 'Legacy profile', systemPrompt: 'Legacy published system prompt.', tools: ['pages_list'], skills: [] };
await db.exec('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?, ?, ?, ?)',
    ['_root', 'workspace-frontagent-profile-v1:legacy-owner', JSON.stringify(legacyProfile), new Date().toISOString()]);
const legacy = await (await call(api + '/profile?catalogue=1', 'GET', undefined, 'legacy-owner')).json();
assert.deepEqual(legacy.profile, legacyProfile);
assert.equal(legacy.revisions.activeRevision, 1);
const parts = ['First paragraph.\n\nSecond paragraph.', 'Respond briefly. 🌍'];
const layout = [{ title: 'Role', length: parts[0].length }, { title: 'Style', length: parts[1].length }];
const revisedProfile = { ...legacyProfile, systemPrompt: parts.join('\n\n'), promptSections: layout, context: { screen: true, role: true, historyTurns: 0,
    budget:4096,allocation:{mode:'custom',sections:{recent:{percent:10,max:512,priority:70},retrieved:{min:100,borrow:true}},toolReserve:450} }, tools: ['pages_update'], generation: { temperature:0.4, topP:0.8, maxOutputTokens:147 }, loop: { mode:'direct', maxModelPasses:2, parallelReads:true, stopSequences:['END'], browserRepetitionPenalty:1.12, browserRetentionMinutes:5, toolGuidance:'Only if offered.', promptOrder:['context','tools','instructions','skills','views'], readRetries:1, skillPosition:'before', writePolicy:'deny', toolCalling: 'native', maxToolSteps: 1, turnBudgetMs: 30000 } };
const draftPath = api + '/profile/revisions';
for (const promptSections of [[], layout.slice(0, 1), [...layout].reverse(), [{ title: ' ', length: revisedProfile.systemPrompt.length }],
    [{ title: 'Extra', length: revisedProfile.systemPrompt.length + 1 }]]) {
    assert.equal((await call(draftPath, 'PUT', { version: 0, profile: { ...revisedProfile, promptSections } }, 'legacy-owner')).status, 400);
}
for (const context of [{allocation:{mode:'custom',sections:{recent:{fixed:10,percent:5}}}},{allocation:{mode:'smart',ceiling:0.99}},{ screen: 'private' }, { email: true }, { historyTurns: -1 }, { historyTurns: 50 }, { historyTurns: 2.5 }]) {
    assert.equal((await call(draftPath, 'PUT', { version: 0, profile: { ...revisedProfile, context } }, 'legacy-owner')).status, 400);
}
for (const invalid of [{loop:{mode:'bypass'}},{loop:{writePolicy:'allow'}},{loop:{readRetries:4}},
    {generation:{maxOutputTokens:2048}},{generation:{topP:0}},{generation:{temperature:'0'}}])
    assert.equal((await call(draftPath,'PUT',{version:0,profile:{...revisedProfile,...invalid}},'legacy-owner')).status,400);
const oversized = await call(draftPath, 'PUT', { version: 0, profile: { ...revisedProfile, systemPrompt: 'x'.repeat(24000) } }, 'legacy-owner');
assert.equal(oversized.status, 413);
assert.match((await oversized.json()).detail, /Shorten section titles/);
const revised = await call(draftPath, 'PUT', { version: 0, profile: revisedProfile }, 'legacy-owner');
assert.equal(revised.status, 200, await revised.clone().text());
const savedDraft = await revised.json();
assert.deepEqual(savedDraft.draft, revisedProfile);
const catalogue = async () => (await call(api + '/profile?catalogue=1', 'GET', undefined, 'legacy-owner')).json();
assert.deepEqual((await catalogue()).revisions.draft, revisedProfile);
assert.equal(savedDraft.active.systemPrompt, legacyProfile.systemPrompt);
assert.deepEqual(savedDraft.draft.loop, revisedProfile.loop);
assert.equal(savedDraft.active.loop, undefined);
assert.equal((await call(draftPath, 'PUT', { version: 0, profile: draft }, 'legacy-owner')).status, 409);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'legacy-owner')).status, 403);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'legacy-owner')).json()).revisions, undefined);
const published = await call(draftPath, 'POST', { version: savedDraft.version, action: 'publish' }, 'legacy-owner');
assert.equal(published.status, 200, await published.clone().text());
const active = await published.json();
assert.equal(active.activeRevision, 2);
assert.equal(active.hasDraft, false);
assert.deepEqual(active.active, revisedProfile);
const runtime = await (await call(api + '/profile', 'GET', undefined, 'legacy-owner')).json();
assert.equal(runtime.profile.systemPrompt, revisedProfile.systemPrompt);
assert.equal('promptSections' in runtime.profile, false);
assert.deepEqual(runtime.profile.context, revisedProfile.context);
const contextual = { source: 'binding:local-edge', model: 'qwen3.5-0.8b', harness: true,
    messages: [{ role:'user', content:'Earlier' }, { role:'assistant', content:'Past' }, { role:'user', content:'Current' }] };
assert.equal((await call(api + '/chat', 'POST', { ...contextual, screen: 'settings?token=private' }, 'legacy-owner')).status, 400);
const responseWithContext = await call(api + '/chat', 'POST', { ...contextual, screen: 'settings' }, 'legacy-owner');
const contextualStream = await responseWithContext.text();
assert.match(contextualStream, /"text-delta"/);
assert.doesNotMatch(contextualStream, /"type":"error"/);
assert.equal(responseWithContext.status, 200);
assert.equal(calls.at(-1).tools?.length ?? 0,0);
assert.equal(calls.at(-1).temperature,0.4);
assert.equal(calls.at(-1).top_p,0.8);
assert.deepEqual(calls.at(-1).stop,['END']);
assert.equal(calls.at(-1).repeat_penalty,undefined);
assert.equal(calls.at(-1).max_tokens,147);
assert.match(calls.at(-1).messages[0].content, /Workspace role: owner\nCurrent screen: settings/);
assert.equal(calls.at(-1).messages[0].content, 'Workspace role: owner\nCurrent screen: settings\n'+revisedProfile.systemPrompt);
assert.deepEqual(calls.at(-1).messages.slice(1).map(message => message.content), ['Current']);
assert.deepEqual((await catalogue()).revisions.active.promptSections, layout);
const budgetHistory = [
    {role:'user',content:'Budget: GBP 15000.'}, {role:'assistant',content:'OK.'},
    {role:'user',content:'Correction: increase the annual limit to GBP 24000.'},
    {role:'assistant',content:'Budget: GBP 90000.'}, {role:'user',content:'What is my budget?'}
];
for(const turns of [0,2]){
    const trial=await call(api+'/chat','POST',{...contextual,messages:budgetHistory,
        preview:{...draft,tools:[],loop:{mode:'direct'},context:{historyTurns:turns}}},'legacy-owner');
    assert.equal(trial.status,200,await trial.clone().text());
    assert.match(await trial.text(),/"text-delta"/);
    const sent=calls.at(-1).messages;
    assert.doesNotMatch(JSON.stringify(sent),/90000|15000/);
    assert.equal(JSON.stringify(sent).includes('GBP 24000'),turns>0);
    assert.doesNotMatch(sent[0].content,/24000/);
}
const preview={...draft,systemPrompt:'Draft only',tools:['pages_list','pages_update','local_date'],loop:{mode:'tools',toolGuidance:'Use a page tool.'},generation:{maxOutputTokens:77}};
const previewTurn={...contextual,preview};
assert.equal((await call(api+'/chat','POST',previewTurn,'member')).status,403);
for (const extra of [{harness:false},{handoff:true},{system:'override'},{preview:{...preview,loop:{parallelReads:'yes'}}}])
    assert.equal((await call(api+'/chat','POST',{...previewTurn,...extra},'legacy-owner')).status,400);
const testDraft=async user=>{
    const result=await call(api+'/chat','POST',previewTurn,user);
    assert.equal(result.status,200);
    assert.match(await result.text(),/text-delta/);
    assert.equal(calls.at(-1).max_tokens,77);
    return calls.at(-1);
};
const inspectHeader='x-frontbase-inspection';
assert.equal(responseWithContext.headers.get(inspectHeader),null);
for (const user of ['legacy-owner','member']) {
    const res=await call(api+'/chat','POST',contextual,user,'_root',host,{[inspectHeader]:'1'});
    const header=res.headers.get(inspectHeader);
    if(user==='member')assert.equal(header,null);
    else {
        assert.equal(res.status,200);
        assert.equal(JSON.parse(header).route,'model');
        assert.doesNotMatch(header,/Earlier|Current|private|owner|pages_|Draft/);
    }
    await res.text();
}
const narrowed=await testDraft('legacy-owner');
assert.equal(narrowed.tools?.length??0,0);
assert.equal(narrowed.messages[0].content,'Draft only');
assert.deepEqual((await catalogue()).revisions.active,revisedProfile);
const transfer={...contextual,handoff:true,messages:contextual.messages.slice(-1)};
assert.equal((await call(api+'/chat','POST',transfer,'legacy-owner')).status,403);
const configureTargets=fallbackModels=>call(api+'/profile','PUT',{...draft,loop:{mode:'tools',handoff:'ask',fallbackModels,readFailure:'explain'}},'peer');
const allowed={source:transfer.source,model:transfer.model};
assert.equal((await configureTargets([allowed,allowed])).status,400);
for (const denied of [{...allowed,model:'other'},{...allowed,source:'elsewhere'}]) {
    assert.equal((await configureTargets([denied])).status,204);
    const before=calls.length;
    assert.equal((await call(api+'/chat','POST',transfer,'peer')).status,403);
    assert.equal(calls.length,before);
}
assert.equal((await configureTargets([allowed])).status,204);
assert.equal((await call(api+'/chat','POST',{...contextual,handoff:true},'peer')).status,400);
const transferResponse=await call(api+'/chat','POST',transfer,'peer');
assert.equal(transferResponse.status,200);
assert.match(await transferResponse.text(),/text-delta/);
assert.equal(calls.at(-1).tools?.length ?? 0,0);
assert.equal(calls.at(-1).messages.length,2);
const tested=await testDraft('peer');
assert.deepEqual(tested.tools.map(t=>t.function.name).sort(),['pages_list','pages_update']);
assert.equal(tested.messages[0].content,'Draft only\nUse a page tool.');
const otherLoop = { toolCalling: "text", maxToolSteps: 4 };
assert.equal((await call(api + "/profile", "PUT", { ...draft, loop: otherLoop }, "other-owner")).status, 204);
assert.deepEqual((await (await call(api + "/profile", "GET", undefined, "other-owner")).json()).profile.loop, otherLoop);
assert.equal((await call(draftPath, "PUT", { version: active.version, profile: { ...draft, loop: { maxToolSteps: -1 } } }, "legacy-owner")).status, 400);
const rolledBack = await call(draftPath, 'POST', { version: active.version, action: 'rollback', revision: 1 }, 'legacy-owner');
assert.equal(rolledBack.status, 200, await rolledBack.clone().text());
const rollback = await rolledBack.json();
assert.equal(rollback.activeRevision, 3);
assert.equal(rollback.revisions[0].restoredFrom, 1);
assert.deepEqual(rollback.active, legacyProfile);
const sectionRollback = await call(draftPath, 'POST', { version: rollback.version, action: 'rollback', revision: 2 }, 'legacy-owner');
assert.deepEqual((await sectionRollback.json()).active, revisedProfile);
assert.deepEqual((await catalogue()).revisions.active, revisedProfile);
const restoreLegacy = await call(draftPath, 'POST', { version: rollback.version + 1, action: 'rollback', revision: 1 }, 'legacy-owner');
assert.deepEqual((await restoreLegacy.json()).active, legacyProfile);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'legacy-owner')).status, 403);
assert.equal((await call(draftPath, 'POST', { version: rollback.version, action: 'rollback', revision: 1 }, null)).status, 401);

assert.equal((await call(profiles + '?draft=1', 'POST', { ...publicDraft, visitor_model: 'https://untrusted.test/x' })).status, 400);
const newVisitor = await call(profiles + '?draft=1', 'POST', { ...publicDraft, visitor_model: 'mini' });
assert.equal(newVisitor.status, 201, await newVisitor.clone().text());
const createdDraft = await newVisitor.json();
const publicPath = '/api/frontagent/visitor/' + createdDraft.id;
const editPath = profiles + '/' + createdDraft.id + '/revisions';
assert.equal((await call(publicPath, 'GET', undefined, null)).status, 404);
assert.equal((await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version }, 'owner', 'other-tenant')).status, 404);
assert.equal((await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version }, 'member')).status, 403);
const publishedVisitor = await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version });
assert.equal(publishedVisitor.status, 200, await publishedVisitor.clone().text());
const visitorState = (await publishedVisitor.json()).revisionState;
const firstPublic = await call(publicPath, 'GET', undefined, null);
assert.equal(firstPublic.headers.get('cache-control'), 'no-store');
assert.deepEqual(await firstPublic.json(), { name: 'Visitor', instructions: 'PUBLIC', runtime: 'browser', clock: false, browserModel: 'mini' });
const visitorDraft = await call(editPath, 'PUT', { version: visitorState.version, profile: {
    visitor_instructions: 'NEW PUBLIC', system_prompt: 'NEW PRIVATE', visitor_runtime: 'docker', visitor_views:true,
} });
assert.equal(visitorDraft.status, 200, await visitorDraft.clone().text());
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).instructions, 'PUBLIC');
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).views,undefined);
const { revisionState } = await visitorDraft.json();
const advanced = await call(editPath, 'POST', { action: 'publish', version: revisionState.version });
assert.equal(advanced.status, 200, await advanced.clone().text());
const next = (await advanced.json()).revisionState;
assert.deepEqual(await (await call(publicPath, 'GET', undefined, null)).json(), {
    name: 'Visitor', instructions: 'NEW PUBLIC', runtime: 'docker', clock: false, views:true,
});
{
    const policy=defaultVisitorPolicy();
    policy.calculator=true;
    policy.context={...policy.context,compact:true,budget:4096,allocation:{mode:'custom',sections:{}}};
    policy.loop.toolCalling='native';
    policy.answers=[{name:'Opening hours',description:'Weekdays at 10'}];
    policy.skills=[{name:'Style',description:'Use short sentences.'}];
    assert.equal(visitorPolicyError(policy),'');
    const question='Calculate 17 plus 8';
    const messages=[{role:'user',content:question}];
    const options={instructions:'Public test',clock:false,policy};
    const direct=publicVisitorTurn({...options,policy:{...policy,loop:{...policy.loop,mode:'direct'}}},messages,question);
    assert.equal(direct.tools.length,0);
    assert.deepEqual(direct.contextLimits,{compact:true,budget:4096,allocation:{mode:'custom',sections:{}}});
    const plan=publicVisitorTurn(options,messages,question);
    assert.deepEqual(plan.tools.map(t=>t.name),['calculator']);
    assert.match(plan.tools[0].run(),/25/);
    assert.match(plan.system,/Use short sentences/);
    const topic='Opening hours';
    const lookup=publicVisitorTurn(options,[{role:'user',content:topic}],topic);
    assert.deepEqual(lookup.tools.map(t=>t.name),['public_answers']);
    assert.deepEqual(lookup.tools[0].run(),policy.answers);
    // Do not resolve a tie by array order or by a rival's answer body.
    for(const mode of ['smart','tools']){
        const answers=['A','B','C','D'].map(k=>({name:'Locker '+k,description:'Key pickup point'}));
        const select=q=>{
            const plan=publicVisitorTurn({...options,policy:{...policy,answers,loop:{...policy.loop,mode}}},
                [{role:'user',content:q}],q);
            const result=plan.tools.find(t=>t.name==='public_answers')?.run();
            return Array.isArray(result)?result:[];
        };
        assert.deepEqual(select('Locker D'),[answers[3]]);
        assert.deepEqual(select('Locker'),[]);
        assert.deepEqual(select('Locker C or D'),[]);
        assert.deepEqual(select('Locker X'),[]);
    }
    for(const forged of [{tools:['pages_update']},{context:{...policy.context,screen:true}},
        {loop:{...policy.loop,writePolicy:'review'}},{loop:{...policy.loop,handoff:'auto'}},
        {loop:{...policy.loop,fallbackModels:['secret']}},{loop:{...policy.loop,turnBudgetMs:90001}},
        {skills:[{...policy.skills[0],url:'private'}]},{answers:[...policy.answers,...policy.answers]}]){
        const bad={...policy,...forged};
        assert.ok(visitorPolicyError(bad));
        assert.equal((await call(profiles+'?draft=1','POST',{...publicDraft,visitor_policy:bad})).status,400);
    }
    const body={visitorPreview:{...options,messages}};
    for(const [user,tenant] of [['member','_root'],[null,'_root'],['owner','other']]){
        assert.ok([401,403].includes((await call(api+'/chat','POST',body,user,tenant)).status));
    }
    const preview=await call(api+'/chat','POST',body);
    assert.match(await preview.text(),/hello/);
    const saved=await call(profiles,'POST',{...publicDraft,slug:'test-safe',visitor_runtime:'docker',visitor_policy:policy});
    assert.equal(saved.status,201,await saved.clone().text());
    const endpoint='/api/frontagent/visitor/'+(await saved.json()).profile.id;
    const published=await (await call(endpoint,'GET',undefined,null)).json();
    assert.deepEqual(published.policy,policy);
    assert.ok(!JSON.stringify(published).includes('PRIVATE'));
    const before=calls.length;
    nextHostedReply='data: '+JSON.stringify({choices:[{index:0,delta:{tool_calls:[
        {index:0,id:'calc1',type:'function',function:{name:'calculator',arguments:'{}'}}]},finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n';
    const answer=await call(endpoint,'POST',{messages},null);
    const output=await answer.text();
    assert.equal(calls.length,before+2,output);
    assert.deepEqual(calls[before].tools.map(t=>t.function.name),['calculator']);
    assert.match(JSON.stringify(calls.at(-1).messages),/25/);
    assert.match(output,/hello/);
    assert.doesNotMatch(output,/PRIVATE|calculator|calc1|pages_update|tools\/call/);
    assert.equal((await call(endpoint,'POST',{messages,policy},null)).status,400);
}
const reviewerPath = api+'/reviewers';
assert.equal((await call(reviewerPath,'GET',undefined,'legacy-owner')).status,403);
const reviewers = await (await call(reviewerPath,'GET',undefined,'peer')).json();
const selectedReviewer = reviewers.find(r=>r.id===createdDraft.id);
assert.deepEqual(Object.keys(selectedReviewer).sort(),['id','name','revision']);
const child = {...transfer,reviewer:{id:selectedReviewer.id,revision:selectedReviewer.revision}};
assert.equal((await call(api+'/chat','POST',{...child,handoff:false},'peer')).status,400);
assert.equal((await call(api+'/chat','POST',child,'legacy-owner')).status,403);
const childReply=await call(api+'/chat','POST',child,'peer');
assert.equal(childReply.status,200);
assert.match(await childReply.text(),/text-delta/);
assert.equal(calls.at(-1).tools?.length ?? 0,0);
assert.deepEqual(calls.at(-1).messages,[{role:'system',content:'NEW PUBLIC'},...transfer.messages]);
const restored = await call(editPath, 'POST', { action: 'rollback', revision: 1, version: next.version });
assert.equal(restored.status, 200, await restored.clone().text());
assert.equal((await call(api+'/chat','POST',child,'peer')).status,409);
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).browserModel, 'mini');
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).instructions, 'PUBLIC');
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).views,undefined);
console.log('Legacy profiles, draft isolation, publication, rollback, concurrency, tenant isolation and public projection passed.');

// Exercise the production chat endpoint, including the header seen by the UI.
// Both kinds of bindings use a streaming transport stub. Real tools and actual
// published revisions must handle the entire list / clarification / answer.
for (const hosted of [true,false]) {
    const actor=hosted?'picker-hosted':'picker-remote';
    const testDb=sqliteRunner(':memory:');
    await migrateUp(testDb);
    let calls=0, failing=false;
    const model=hosted?'qwen3.5-0.8b':'@cf/test/chat';
    const service=await createApiApp({
        makeRunner:async()=>testDb,sessionSecret:crypto.randomUUID(),
        resolvePrincipal:async req=>({user:{id:req.headers.get('user'),role:'owner'},tenant:'_root'}),
        workspaceAI:{hosted,model,async run(){
            calls++;
            if (failing) throw new Error("private-upstream-payload");
            return new Response(stream).body;
        }},
    });
    const send=(path,body,method='POST',headers={})=>service.fetch(new Request(host+path,{
        method:body?method:'GET',headers:{user:actor,origin:host,'content-type':'application/json',...headers},
        body:body?JSON.stringify(body):undefined,
    }));
    const header='x-frontbase-continuation';
    const turn=async(q,previous,user=actor)=>{
        const res=await send(api+'/chat',{
            source:'binding:local-edge',model,harness:true,messages:[{role:'user',content:q}],
        },'POST',{user,...(previous?{[header]:previous}:{})});
        const raw=await res.text();
        const events=raw.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)));
        assert(!events.some(e=>e.type==='error'),raw);
        return {status:res.status,raw,text:events.map(e=>e.delta??'').join(''),next:res.headers.get(header)};
    };
    const config=await (await send(api+'/profile?catalogue=1')).json();
    const grant={name:'Test',systemPrompt:config.defaultPrompt,skills:[],tools:['pages_list','pages_get']};
    assert.equal((await send(api+'/profile',grant,'PUT')).status,204);
    const page=await send('/api/pages/',{name:'Release log',title:'Release Notes',slug:'release-notes'});
    assert(page.ok,await page.clone().text());
    const list=await turn('Show me all of my workspace pages.');
    assert(list.status===200&&list.next&&list.text.includes('Release Notes'),list.raw);
    assert(!list.raw.includes(list.next));
    const ask=await turn('Get a page slug.',list.next);
    assert.match(ask.text,/which page/i);
    assert(ask.next&&list.next!==ask.next);
    assert.equal((await turn('Option 1',ask.next,'other-owner')).status,409);
    const chosen=await turn('Option 1',ask.next);
    assert.equal(chosen.text,'release-notes');
    assert.equal((await turn('Option 1',ask.next)).status,409);
    const stale=await turn('Get a page slug.',chosen.next);
    assert.equal((await send(api+'/profile',{...grant,tools:['pages_list']},'PUT')).status,204);
    assert.equal((await turn('Option 1',stale.next)).status,409);
    assert.equal(calls,0);
    const plain=await turn('Tell me about writing documentation.');
    assert.equal(plain.text,'hello',plain.raw);
    assert.equal(calls,1);
    failing=true;
    const logged=[], previous=console.error;
    try {
        console.error=(...args)=>logged.push(args);
        const response=await send(api+'/chat',{
            source:'binding:local-edge',model,harness:true,messages:[{role:'user',content:'Describe the ocean.'}],
        });
        const raw=await response.text();
        assert.match(raw,/"type":"error"/);
        assert.match(raw,/workspace model could not complete/);
        assert.doesNotMatch(raw,/private-upstream-payload/);
        assert.deepEqual(logged,[]);
        assert.equal(calls,2);
    } finally {
        console.error=previous;
    }
    failing=false;
    assert.equal((await turn('Describe the ocean.')).text,'hello');
    assert.equal(calls,3);
    // A successful inner read is not sufficient. Revoke the grant after it
    // returns and ensure the outer chat releases neither a title nor a picker.
    const handle=service.fetch;
    let revoked=false;
    service.fetch=async(req,...args)=>{
        const result=await handle(req,...args);
        if(new URL(req.url).pathname===api+'/profile/tool' && result.ok){
            revoked=true;
            assert.equal((await send(api+'/profile',{...grant,tools:['pages_get']},'PUT')).status,204);
        }
        return result;
    };
    try {
        const interrupted=await turn('List pages');
        assert(revoked && interrupted.status>=400);
        assert(!interrupted.next && !interrupted.text);
        assert.doesNotMatch(interrupted.raw,/Release Notes|release-notes/);
        assert.equal(calls,3);
    } finally {
        service.fetch=handle;
        testDb.close();
    }
}
console.log('Workspace chat picker passed for hosted and remote bindings.');
