import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { sqliteRunner } from '@frontbase/edge-infra';

// Supplement the immutable one-request report with multi-request scenarios.
// Only credit a scenario after every assertion passes. Don't use SQL counts,
// HTTP success alone, or an incidental provider call as proof of an effect.
export async function checkEffects({createOperationContext, requestJsonIn, prepareFixture, temporaryDatabaseUrl, entries, fillPath, synth, behavior, reportPath}) {
    const pending = new Set(behavior.filter(row => (row.diagnostic?.outcome ?? 'inconclusive') === 'inconclusive').map(row => row.operation));
    const evidence = new Map();
    // Mutation controls repeat just the selected scenarios against a fresh app.
    // A 200 with a skipped write, leaked tenant row or absent provider request
    // must fail the exact assertion we intend, not an unrelated fixture.
    const controls = new Map([
        ['Redis settings persistence', ['PUT /api/settings/redis/', 'Redis setting not persisted']],
        ['tenant security event projection', ['GET /api/security-events/', 'Unexpected tenant event count']],
        ['provider: POST /api/edge-vectors/test-connection', ['POST /api/edge-vectors/test-connection', 'Unexpected upstream requests']],
    ]);
    async function scenario(name, test) {
        const labels = await run(test);
        for (const label of labels) if (!evidence.has(label)) evidence.set(label, name);
        const control = controls.get(name);
        if (control) {
            const [target, reason] = control;
            await assert.rejects(run(test, target), error => error.code === 'ERR_ASSERTION' && error.message.startsWith(reason), name);
            controls.delete(name);
        }
    }
    async function run(test, fault) {
        const ctx = await createOperationContext();
        const hits = new Set();
        async function call(method, route, body) {
            const pathname = new URL(route, 'https://probe.local').pathname;
            const segments = pathname.split('/');
            const matches = entries.filter(e => e.method === method.toLowerCase() && e.path.split('/').length === segments.length
                && e.path.split('/').every((s,i) => s === segments[i] || s.startsWith('{') && segments[i]));
            const op = matches.find(e => e.path === pathname) ?? (matches.length === 1 ? matches[0] : null);
            assert.ok(op, 'Unknown or ambiguous operation ' + method + ' ' + pathname);
            const label = method + ' ' + op.path;
            if (fault === label && method === 'PUT') return {success:true};
            const {res, body: value} = await requestJsonIn(ctx, method, route, body);
            if (fault === label && method === 'GET') value.total++;
            if (fault === label && method === 'POST') ctx.trace.provider = [];
            assert.ok(res.ok && value?.success !== false, label + ' failed (' + res.status + ')');
            if (pending.has(label)) hits.add(label);
            if (method === 'OPTIONS') {
                assert.equal(res.status,200);
                assert.equal(await res.text(),'');
            }
            if (res.headers.get('content-type')?.startsWith('text/')) return res.text();
            return value;
        }
        try {
            await test({ctx, call, get: path => call('GET',path), post: (path,body) => call('POST',path,body),
                put: (path,body) => call('PUT',path,body), del: path => call('DELETE',path)});
            return hits;
        } finally {
            ctx.close();
        }
    }

    const resources = [
        ['edge-caches/', 'edge_resources', {provider:'upstash',cache_url:'https://probe.example/cache'}],
        ['edge-queues/', 'edge_resources', {provider:'qstash',queue_url:'https://probe.example/queue'}],
        ['edge-vectors/', 'edge_resources', {provider:'turso',vector_url:'https://probe.example/vector'}],
        ['edge-databases/', 'edge_resources', {provider:'turso',db_url:'https://probe.example'}],
        ['edge-engines/', 'edge_resources', {url:'https://probe.example'}],
        ['edge-providers/', 'edge_resources', {provider:'cloudflare',provider_credentials:{token:'probe-only'}}],
        ['edge-api-keys', 'edge_api_keys', {scope:'user'}, 'keys'],
        ['mcp-servers', 'mcp_servers', {slug:'probe',url:'https://probe.example/mcp',transport:'http'}, 'mcpServers'],
        ['agent-skills', 'agent_skills', {slug:'probe',tool_definitions:[]}, 'skills'],
        ['variables/', 'template_variables', {type:'variable',value:'probe'}],
        ['themes/', 'themes', {component_type:'DataTable',styles_data:{}}],
        ['auth-forms/', 'auth_forms', {type:'login',config:{}}, 'data'],
        ['actions/drafts', 'workflows', {nodes:[],edges:[]}, 'drafts'],
        ['sync/datasources/', 'datasources', {type:'sqlite',config:{url:temporaryDatabaseUrl()}}],
    ];
    for (const [suffix, table, fields, listKey] of resources) {
        await scenario(suffix + ' lifecycle', async ({ctx,call,post,get,del}) => {
            const path = '/api/' + suffix;
            const name = 'probe_' + crypto.randomUUID().slice(0,8);
            const list = async () => {
                const value = await get(path);
                return listKey ? value[listKey] : value;
            };
            assert.ok(!(await list()).some(item => item.name === name));
            const created = await post(path, {name,...fields});
            const id = (created.data ?? created).id;
            assert.ok(id);
            const saved = async () => (await ctx.runner.query(
                'SELECT name FROM ' + table + ' WHERE tenant_slug=? AND id=?', ['_default',id]))[0];
            const verify = async expected => {
                assert.equal((await saved())?.name,expected);
                assert.equal((await list()).find(item => item.id === id)?.name,expected);
            };
            await verify(name);
            const base = path.replace(/\/$/, '');
            const item = base + '/' + id;
            const slash = ['auth-forms/','sync/datasources/','variables/'].includes(suffix) ? '/' : '';
            if (suffix !== 'themes/') {
                const changed = name + '_edited';
                await call(suffix === 'actions/drafts' ? 'PATCH' : 'PUT',item+slash,{name:changed});
                await verify(changed);
                if (['edge-engines/','edge-providers/','mcp-servers','variables/','auth-forms/','actions/drafts','sync/datasources/'].includes(suffix)) {
                    const row = await get(suffix === 'variables/' ? item : item + slash);
                    assert.equal((row.data ?? row).name,changed);
                    assert.equal((row.data ?? row).id,id);
                }
            }
            if (suffix === 'auth-forms/') {
                await call('PUT', item + '/set-primary/');
                assert.equal((await get(item+'/')).data.is_primary,true);
            }
            await del(item+slash);
            assert.equal(await saved(),undefined);
            assert.ok(!(await list()).some(entry => entry.id === id));
        });
    }
    for(const kind of ['caches','queues','vectors','databases','engines']) {
        await scenario('selective batch delete ' + kind, async ({post,get}) => {
            const suffix = 'edge-' + kind + '/';
            const [, , fields] = resources.find(([key]) => key === suffix);
            const path = '/api/' + suffix;
            const make = async name => (await post(path, {name, ...Object.fromEntries(Object.entries(fields)
                .map(([key,val]) => [key,key.endsWith('url') ? val + '/' + name : val]))})).id;
            const removed = await make('remove'), kept = await make('keep');
            assert.ok(removed && kept && removed !== kept);
            await post(path+'batch/delete',{[kind === 'engines' ? 'engine_ids' : 'ids']:[removed]});
            const ids = (await get(path)).map(row => row.id);
            assert.ok(ids.includes(kept) && !ids.includes(removed));
        });
    }

    await scenario('page lifecycle, history and recovery', async ({ctx,get,put,post,del}) => {
        const path = '/api/pages/';
        const slug = 'probe-' + crypto.randomUUID().slice(0,8);
        const {data:page} = await post(path,{slug,name:slug,title:slug});
        assert.ok(page.id);
        const item = path + page.id + '/';
        const list = async () => (await get(path)).data.some(row => row.id === page.id);
        assert.ok(await list());
        assert.equal((await get(path+'public/'+slug+'/')).data.id,page.id);
        await put(item,{name:'Changed',isHomepage:true});
        assert.equal((await get(path+'homepage/')).data.id,page.id);
        assert.equal((await get(item)).data.name,'Changed');
        const layout = text => ({ root:{props:{title:text}},content:[] });
        await put(item,{layoutData:layout('first')});
        const {data:snapshot} = await post(item+'versions/',{label:'first'});
        assert.ok(snapshot.id);
        assert.ok((await get(item+'versions/')).data.some(row => row.id === snapshot.id));
        const version = (await get(item+'versions/'+snapshot.id+'/')).data;
        assert.equal(version.layoutData.root.props.title,'first');
        await put(item,{layoutData:layout('second')});
        assert.equal((await get(item)).data.layoutData.root.props.title,'second');
        await post(item+'rollback/',{version_id:snapshot.id});
        assert.equal((await get(item)).data.layoutData.root.props.title,'first');
        const deleted = async () => (await ctx.runner.query('SELECT deleted_at FROM compat_pages WHERE id=? AND tenant_slug=?',[page.id,'_default']))[0];
        await del(item);
        assert.ok((await deleted()).deleted_at);
        assert.ok(!await list());
        await post(item+'restore/',{});
        assert.equal((await deleted()).deleted_at,null);
        assert.ok(await list());
        await del(item);
        await del(item+'permanent/');
        assert.equal(await deleted(),undefined);
    });

    await scenario('skill installation and removal', async ({get,post,del}) => {
        const engine = await post('/api/edge-engines/',{name:'Tool host',url:'https://probe.example'});
        const profiles = '/api/edge-engines/'+engine.id+'/agent-profiles';
        const profile = await post(profiles,{name:'Probe',slug:'probe',role:'assistant'});
        assert.ok((await get(profiles)).profiles.some(p => p.id === profile.id));
        const skill = await post('/api/agent-skills',{name:'Example',slug:'example',tool_definitions:[]});
        const path = '/api/agent-profiles/'+profile.id+'/skills';
        assert.equal((await get(path)).skills.length,0);
        await post(path,{skill_id:skill.id});
        const [installed] = (await get(path)).skills;
        assert.ok(installed.installId && JSON.stringify(installed).includes(skill.id));
        await del(path+'/'+installed.installId);
        assert.equal((await get(path)).skills.length,0);
    });

    for (const [route,field,value,method = 'PUT'] of [
        ['project/','name','Probe project'],
        ['settings/general','siteName','Probe site'],
        ['settings/privacy/','cookieExpiryDays',79],
        ['settings/security/','full_ip_retention_days',13],

        ['sync/settings/redis/','cache_ttl_data',101],
        ['auth/security/waf','enabled',true,'POST'],
        ['auth/security/bot-protection','site_key','probe-site-key','POST'],
    ]) {
        await scenario(route+' setting readback', async ({call,get}) => {
            const path = '/api/'+route;
            const before = await get(path);
            assert.notEqual(before[field],value);
            await call(method,path,{...(route.endsWith('bot-protection') ? {...before,provider:'cloudflare',secret_key:'fixture',enabled:false} : {}),[field]:value});
            assert.equal((await get(path))[field],value);
        });
    }
    await scenario('agent settings reset',async ({put,del,get}) => {
        const path = '/api/agent/settings';
        const defaults = (await get(path)).settings.general;
        await put(path,{general:{temperature:0.123,max_tokens:777}});
        assert.equal((await get(path)).settings.general.max_tokens,777);
        await del(path);
        assert.deepEqual((await get(path)).settings.general,defaults);
    });
    await scenario('blocklist removal',async ({get,post,del}) => {
        const path = '/api/auth/security/blocklist';
        await post(path,{ip_or_range:'192.0.2.1',reason:'fixture'});
        const entry = (await get(path)).find(x => x.ip_or_range === '192.0.2.1');
        assert.ok(entry?.id);
        await del(path+'/'+entry.id);
        assert.ok(!(await get(path)).some(x => x.id === entry.id));
    });
    await scenario('one-time key reveal',async ({ctx,get,post}) => {
        const key = await post('/api/edge-api-keys',{name:'Ephemeral',scope:'user'});
        const url = '/api/edge-api-keys/'+key.id+'/reveal';
        const revealed = await get(url);
        assert.ok(key.key && revealed.key === key.key);
        assert.equal((await requestJsonIn(ctx,'GET',url)).res.status,410);
    });

    await scenario('Redis settings persistence',async ({ctx,put}) => {
        await put('/api/settings/redis/',{cache_ttl_data:97});
        const [row] = await ctx.runner.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',['_default','redis']);
        assert.equal(row && JSON.parse(row.value).cache_ttl_data,97,'Redis setting not persisted');
    });

    await scenario('workflow release, restore and history',async ({ctx,call,get,post}) => {
        const base = '/api/actions/drafts';
        const draft = await post(base,{name:'Initial',nodes:[{id:'first',name:'Start',type:'trigger',inputs:[],position:{x:0,y:0}}],edges:[]});
        const url = base+'/'+draft.id;
        const workflow = async () => (await ctx.runner.query('SELECT * FROM workflows WHERE id=? AND tenant_slug=?',[draft.id,'_default']))[0];
        const version = (await post(url+'/versions/',{label:'first'})).data;
        assert.ok(version.id);
        assert.ok((await get(url+'/versions/')).data.some(v => v.id === version.id));
        assert.equal((await get(url+'/versions/'+version.id+'/')).data.id,version.id);
        await call('PATCH',url,{name:'Next'});
        assert.equal((await workflow()).name,'Next');
        await post(url+'/publish',{});
        assert.equal((await workflow()).is_published,1);
        assert.equal((await workflow()).is_active,1);
        await call('PATCH',url+'/active',{is_active:false});
        assert.equal((await workflow()).is_active,0);
        await post(url+'/rollback/',{version_id:version.id});
        assert.equal((await workflow()).name,'Initial');
        assert.equal((await workflow()).is_published,0);
        const second = await post(base,{name:'Other',nodes:[],edges:[]});
        await post(base+'/bulk-delete',{ids:[draft.id]});
        assert.equal(await workflow(),undefined);
        assert.equal((await get(base+'/'+second.id)).name,'Other');
    });
    await scenario('execution detail, counts and export',async ({ctx,get,post}) => {
        const a = '/api/actions/';
        const draft = await post(a+'drafts',{name:'Probe execution',nodes:[{id:'first',name:'Start',type:'trigger',inputs:[],position:{x:0,y:0}}],edges:[]});
        const ids = [];
        for(const endpoint of ['/test','/test-node/first']) {
            const {execution_id:id} = await post(a+'drafts/'+draft.id+endpoint,{});
            assert.ok(id && !ids.includes(id));
            ids.push(id);
            const [row] = await ctx.runner.query('SELECT workflow_id FROM workflow_executions WHERE tenant_slug=? AND id=?',['_default',id]);
            assert.equal(row.workflow_id,draft.id);
            for(const path of ['execution/','executions/detail/']) {
                const data = await get(a+path+id);
                assert.equal(data.id,id);
                assert.equal(data.workflowId,draft.id);
            }
        }
        for(const suffix of ['','/'+draft.id]) {
            const rows = (await get(a+'executions'+suffix)).executions;
            assert.deepEqual(rows.map(r=>r.id).sort(),[...ids].sort());
        }
        const [stat] = (await get(a+'execution-stats')).stats;
        assert.equal(stat.workflowId,draft.id);
        assert.equal(stat.totalRuns,2);
        const csv = await get(a+'executions/export');
        for(const id of ids) assert.ok(csv.includes('"'+id+'","Probe execution","'+draft.id+'"'));
    });

    await scenario('password reset delivery and use',async ({ctx,post}) => {
        const email = 'conformance-owner@example.com';
        await post('/api/auth/forgot-password',{email});
        const token = ctx.passwordResetTokens.get(email);
        assert.ok(token);
        const password = 'Conformance-reset-password-2!';
        await post('/api/auth/reset-password',{email,token,password});
        assert.equal((await post('/api/auth/login',{email,password})).user.email,email);
        const replay = await requestJsonIn(ctx,'POST','/api/auth/reset-password',{email,token,password});
        assert.ok([400,401,410].includes(replay.res.status));
    });

    await scenario('saved views, live records and aggregation',async ({post,get,call,del}) => {
        const url = temporaryDatabaseUrl();
        const source = sqliteRunner(url);
        try {
            await source.exec('CREATE TABLE published_pages (id TEXT PRIMARY KEY, slug TEXT, title TEXT)');
            await source.exec("INSERT INTO published_pages VALUES ('a','alpha','Alpha')");
            const ds = await post('/api/sync/datasources/',{type:'sqlite',name:'Local records',config:{url}});
            const base = '/api/sync/datasources/'+ds.id+'/';
            assert.ok((await get(base+'tables/')).includes('published_pages'));
            const db = '/api/database/';
            for (const path of ['tables/','supabase-tables/']) {
                assert.deepEqual((await get(db+path)).data.tables.map(t=>t.name),['published_pages']);
            }
            assert.deepEqual((await get(db+'table-schema/published_pages/')).data.columns.map(c=>c.name),['id','slug','title']);
            assert.deepEqual((await get(db+'table-data/published_pages/')).data,[{id:'a',slug:'alpha',title:'Alpha'}]);
            assert.deepEqual((await post(db+'distinct-values/',{tableName:'published_pages',column:'slug'})).data,['alpha']);
            for (const url of [base+'search','/api/sync/datasources/search-all/']) {
                const {matches} = await get(url+'?q=Alpha');
                assert.ok(matches.some(m=>m.table==='published_pages' && JSON.stringify(m).includes('Alpha')));
            }
            const table = base+'tables/published_pages/';
            assert.ok((await get(table+'schema/')).columns.some(c=>c.name==='title'));
            await post(table+'records/',{id:'b',slug:'beta',title:'Beta'});
            const title = async id => (await source.query('SELECT title FROM published_pages WHERE id=?',[id]))[0]?.title;
            assert.equal(await title('b'),'Beta');
            await call('PATCH',table+'records/b',{title:'Bravo'});
            assert.equal(await title('b'),'Bravo');
            assert.equal((await get(table+'data/')).records.find(r=>r.id==='b').title,'Bravo');
            assert.ok((await get(table+'distinct/slug/')).data.includes('beta'));
            const grouped = await get(table+'aggregate/?category=slug&aggregation=count');
            assert.equal(Number(grouped.data.find(r=>r.category==='beta').value),1);
            const view = await post(base+'views/',{name:'Published',target_table:'published_pages',field_mappings:{headline:'title'}});
            assert.ok(view.id && (await get(base+'views/')).some(v=>v.id===view.id));
            const path = '/api/sync/views/'+view.id+'/';
            assert.deepEqual((await post(path+'trigger/',{title:'Hello',omit:'omit'})).data,{headline:'Hello'});
            await call('PATCH',path,{name:'Renamed'});
            assert.equal((await get(path)).name,'Renamed');
            assert.equal((await get(path+'count')).total_records,2);
            await post(path+'records',{id:'c',slug:'gamma',title:'Gamma'});
            assert.equal(await title('c'),'Gamma');
            await call('PATCH',path+'records',{id:'c',title:'Charlie'});
            assert.equal(await title('c'),'Charlie');
            assert.equal((await get(path+'records/')).records.find(r=>r.id==='c').title,'Charlie');
            assert.equal((await get(path+'count')).total_records,3);
            await del(path);
            assert.equal((await get(base+'views/')).length,0);
            assert.equal(await title('c'),'Charlie');
        } finally { source.close(); }
    });
    await scenario('relationship and table session lifecycle',async ({post,get,put,del}) => {
        const url = temporaryDatabaseUrl();
        const source = sqliteRunner(url);
        await source.exec('CREATE TABLE published_pages (id TEXT PRIMARY KEY, slug TEXT, title TEXT)');
        source.close();
        const ds = await post('/api/sync/datasources/',{type:'sqlite',name:'Sessions',config:{url}});
        const base = '/api/sync/datasources/'+ds.id+'/';
        const session = base+'tables/published_pages/session/';
        const state = {columns:['title','slug']};
        await post(session,state);
        assert.deepEqual(await get(session),state);
        await del(session);
        assert.deepEqual(await get(session),{});
        const path = base+'relationships/';
        const link = {from_table:'published_pages',from_column:'slug',to_table:'published_pages',to_column:'id',relationship_type:'many_to_one'};
        const {index} = await post(path,link);
        const links = async () => (await get(path+'user-defined/')).relationships;
        assert.equal((await links())[0].from_column,'slug');
        await put(path+index+'/',{...link,from_column:'title'});
        assert.equal((await links())[0].from_column,'title');
        await del(path+index+'/');
        assert.equal((await links()).length,0);
        assert.ok((await get(path)).tables.length > 0);
    });
    await scenario('GPU configuration lifecycle',async ({get,post,put,del}) => {
        const engine = await post('/api/edge-engines/',{name:'Fixture engine',url:'https://probe.example'});
        const active = await get('/api/edge-engines/active/by-scope/full');
        assert.ok(active.some(e=>e.id===engine.id && e.name==='Fixture engine'));
        const path = '/api/edge-gpu/';
        const {id} = await post(path,{name:'Demo',model_type:'text',provider:'cloudflare',model_id:'demo',edge_engine_id:engine.id});
        assert.ok(id);
        assert.equal((await get(path))[0].name,'Demo');
        await put(path+id,{name:'Updated'});
        assert.equal((await get(path+'catalog?provider_id=cloudflare')).models_by_type.configured.find(m=>m.id===id).name,'Updated');
        await del(path+id);
        assert.deepEqual(await get(path),[]);
    });
    await scenario('provider credential redaction and workspace token',async ({get,post}) => {
        const base = '/api/edge-providers/';
        const {id} = await post(base,{name:'Fixture',provider:'openai',provider_credentials:{token:'probe-token'}});
        assert.deepEqual(await get(base+id+'/credentials'),{success:true,has_credentials:true});
        const path = base+'workspace-agent-token';
        assert.deepEqual(await get(path),{token:null});
        assert.deepEqual(await post(path,{provider_id:id}),{success:true,has_token:true,token:null,provider_id:id});
        assert.deepEqual(await get(path),{token:'••••••••',provider_id:id});
    });
    await scenario('local Turso registration',async ({post,get}) => {
        const base = '/api/edge-providers/';
        const {id} = await post(base,{name:'Fixture',provider:'turso',provider_credentials:{token:'probe-token'}});
        const {database} = await post(base+id+'/turso-databases',{name:'demodb',url:'libsql://probe.example',token:'fixture'});
        assert.ok((await get('/api/edge-databases/')).some(d=>d.id===database.id && d.name==='demodb'));
    });
    await scenario('tenant security event projection',async ({ctx,get}) => {
        for (const tenant of ['_default','other']) {
            await ctx.runner.exec('INSERT INTO security_events (id,tenant_slug,kind,severity,detail,created_at) VALUES (?,?,?,?,?,?)',
                [tenant,tenant,'failed_login','high','fixture','2026-01-01T00:00:00Z']);
        }
        const {events,total} = await get('/api/security-events/');
        assert.equal(total,1,'Unexpected tenant event count');
        assert.deepEqual(events.map(e=>[e.id,e.event_type,e.details]),[['_default','failed_login','fixture']]);
        const summary = await get('/api/security-events/summary');
        assert.equal(summary.total,1);
        assert.equal(summary.by_severity.high,1);
    });
    await scenario('tenant settings readback',async ({ctx,post,get}) => {
        const event = {install_id:'fixture',edition:'community',page_count:3,automation_count:1,data_sources:[],storage_providers:[],email_providers:[]};
        await post('/api/settings/telemetry',event);
        const read = async key => JSON.parse((await ctx.runner.query('SELECT value FROM settings WHERE tenant_slug=? AND key LIKE ?',['_default',key]))[0].value);
        assert.deepEqual(await read('telemetry_last_event'),event);
        await post('/api/settings/invites',{email:'editor@example.test',role:'member'});
        const invite = await read('community_invite:%');
        assert.deepEqual([invite.email,invite.status,invite.role],['editor@example.test','pending','editor']);
        await ctx.runner.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
            ['_default','auth_security_audit',JSON.stringify([{id:'one',details:'fixture'},{id:'two'}]),'2026-01-01T00:00:00Z']);
        assert.deepEqual(await get('/api/auth/security/audit-logs?limit=1'),[{id:'one',details:'fixture'}]);
    });
    await scenario('Supabase connection persistence and masking',async ({post,get,del}) => {
        const base = '/api/database/';
        const config = {url:'https://probe.example',anonKey:'fixture-key'};
        const read = async () => (await get(base+'connections/')).data.supabase;
        await post(base+'connect-supabase/',config);
        assert.deepEqual(await read(),{connected:true,url:config.url,hasServiceKey:false});
        await del(base+'disconnect-supabase/');
        assert.ok(!(await read())?.connected);
    });
    await scenario('RLS editor metadata and SQL drift',async ({post,get,del}) => {
        const base = '/api/database/rls/metadata/';
        const item = base+'published_pages/owner';
        const key = {tableName:'published_pages',policyName:'owner'};
        const formData = {field:'user_id'};
        const generatedUsing = 'auth.uid() = user_id';
        const verify = async currentUsing => (await post(base+'verify/',{...key,currentUsing})).data.isVerified;
        await post(base,{...key,formData,generatedUsing});
        assert.deepEqual((await get(item)).data.formData,formData);
        assert.deepEqual((await get(base)).data.map(m=>m.policyName),['owner']);
        assert.equal(await verify(generatedUsing),true);
        assert.equal(await verify('false'),false);
        await del(item);
        assert.equal((await get(item)).data,null);
    });
    await scenario('local bucket metadata and empty',async ({ctx,get,post,put,del}) => {
        const path = '/api/storage/buckets/{bucket_id}';
        const {params} = await prepareFixture(ctx,path,'get',entries.find(e=>e.path===path && e.method==='get').op);
        const id = params.bucket_id;
        const route = '/api/storage/buckets/'+id;
        const query = '?provider_id='+params.storage_provider_id;
        assert.ok((await get('/api/storage/providers/')).some(p=>p.id===params.storage_provider_id));
        await put(route+query,{name:'renamed'});
        assert.equal((await get(route+query)).bucket.name,'renamed');
        for (const bucket of [id,'unrelated']) {
            await ctx.runner.exec('INSERT INTO storage_files (id,tenant_slug,bucket_id,path,name,created_at) VALUES (?,?,?,?,?,?)',
                [bucket,'_default',bucket,'file','file','2026-01-01T00:00:00Z']);
        }
        await post(route+'/empty'+query,{});
        assert.deepEqual((await ctx.runner.query('SELECT bucket_id FROM storage_files')).map(f=>f.bucket_id),['unrelated']);
        await del(route+query);
        assert.equal((await ctx.runner.query('SELECT id FROM storage_buckets WHERE id=?',[id])).length,0);
    });
    for (const path of ['/api/storage/netlify-sites','/api/storage/vercel-projects']) {
        await scenario(path+' local records',async ({post,get}) => {
            await post(path,{account_id:'fixture',name:'Example'});
            assert.deepEqual((await get(path+'?account_id=fixture')).map(r=>r.name),['Example']);
        });
    }
    await scenario('Sheets connection handoff',async ({get,post}) => {
        const base = '/api/sync/datasources/sheets/connect/';
        const {token} = await post(base+'issue/',{});
        assert.ok(token);
        const read = () => get(base+'status/?token='+token);
        assert.equal((await read()).connected,false);
        const {accountId} = await post(base+'callback/?local_kw=probe',{token,spreadsheetId:'probe-sheet-id',spreadsheetName:'Probe Sheet',
            webAppUrl:'https://script.google.com/macros/s/probe/exec',webAppSecret:'probe-sheet-secret'});
        assert.ok(accountId);
        const result = await read();
        assert.equal(result.connected,true);
        assert.equal(result.accountId,accountId);
    });

    await scenario('seeded move progress projection',async ({ctx,get}) => {
        // move-cross is synchronous. This only tests reading an existing job.
        const job = {status:'running',bytes_total:12,bytes_transferred:3};
        await ctx.runner.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
            ['_default','storage_move_job:probe',JSON.stringify(job),'2026-01-01T00:00:00Z']);
        const result = await get('/api/storage/move-status/probe');
        assert.deepEqual([result.job_id,result.status,result.progress],['probe','running',0.25]);
    });

    // Request contract only. These are synthetic replies, never a live service.
    const upstream = {
        'POST /api/database/advanced-query/': ['POST https://probe.example/rest/v1/rpc/frontbase_get_schema_info'],
        'POST /api/database/rls/batch/': ['POST https://probe.example/rest/v1/rpc/frontbase_create_rls_policies_batch'],
        'POST /api/database/rls/bulk-delete/': ['POST https://probe.example/rest/v1/rpc/frontbase_drop_rls_policy'],
        'GET /api/database/rls/policies/': ['POST https://probe.example/rest/v1/rpc/frontbase_list_rls_policies'],
        'POST /api/database/rls/policies/': ['POST https://probe.example/rest/v1/rpc/frontbase_create_rls_policy'],
        'GET /api/database/rls/policies/{table_name}': ['POST https://probe.example/rest/v1/rpc/frontbase_list_rls_policies'],
        'DELETE /api/database/rls/policies/{table_name}/{policy_name}': ['POST https://probe.example/rest/v1/rpc/frontbase_drop_rls_policy'],
        'PUT /api/database/rls/policies/{table_name}/{policy_name}': ['POST https://probe.example/rest/v1/rpc/frontbase_update_rls_policy'],
        'GET /api/database/rls/tables/': ['POST https://probe.example/rest/v1/rpc/frontbase_get_rls_status'],
        'POST /api/database/rls/tables/{table_name}/toggle/': ['POST https://probe.example/rest/v1/rpc/frontbase_toggle_table_rls'],
        'POST /api/database/test-supabase/': ['GET https://probe.example/rest/v1/'],
        'POST /api/edge-caches/test-connection': ['GET https://probe.example/cache'],
        'POST /api/edge-caches/{cache_id}/test': ['GET https://probe.example/cache-url-#'],
        'POST /api/edge-databases/create-schema': ['POST https://probe.example/database/rest/v1/rpc/frontbase_create_edge_schema'],
        'POST /api/edge-databases/discover-schemas': ['POST https://probe.example/database/rest/v1/rpc/frontbase_discover_edge_schemas'],
        'POST /api/edge-databases/test-connection': ['GET https://probe.example/database'],
        'POST /api/edge-databases/{db_id}/test': ['GET https://probe.example/'],
        'GET /api/edge-providers/accounts/{account_id}/tables': ['GET https://probe.example/rest/v1/'],
        'POST /api/edge-providers/retest/{provider_id}': ['GET https://api.cloudflare.com/client/v4/user/tokens/verify'],
        'POST /api/edge-providers/test-connection': ['GET https://api.cloudflare.com/client/v4/user/tokens/verify'],
        'POST /api/edge-queues/test-connection': ['GET https://probe.example/queue/v2/topics'],
        'POST /api/edge-queues/{queue_id}/test/': ['GET https://probe.example/queue-url-#/v2/topics'],
        'POST /api/edge-vectors/test-connection': ['GET https://probe.example/vector'],
        'POST /api/mcp-servers/{server_id}/test': ['POST https://probe.example/mcp'],
        'GET /api/mcp-servers/{server_id}/tools': ['POST https://probe.example/mcp'],
        'POST /api/sync/datasources/{datasource_id}/apply-migration': ['POST https://probe.example/rest/v1/rpc/exec_sql'],
        'GET /api/sync/datasources/{datasource_id}/check-migration': ['POST https://probe.example/rest/v1/rpc/frontbase_get_schema_info', 'POST https://probe.example/rest/v1/rpc/frontbase_aggregate'],
        'GET /api/sync/datasources/{datasource_id}/wordpress/discover/': ['GET https://wordpress.example/wp-json/frontbase/v1/discover'],
        'POST /api/sync/wordpress/import/': ['GET https://wordpress.example/wp-json/frontbase/v1/extract/post'],
    };
    for (const [label, expected] of Object.entries(upstream)) {
        await scenario('provider: '+label,async ({ctx,call,get}) => {
            const [method,path] = label.split(' ');
            const {op} = entries.find(e=>e.path===path && e.method===method.toLowerCase());
            const fixture = await prepareFixture(ctx,path,method.toLowerCase(),op);
            const body = op.requestBody ? fixture.body ?? synth(op.requestBody.content['application/json'].schema) : undefined;
            const query = fixture.query.toString();
            ctx.trace.provider = [];
            const value = await call(method,fillPath(path,fixture.params)+(query?'?'+query:''),body);
            const requests = ctx.trace.provider.map(({method,url}) => {
                const target = new URL(url);
                return method+' '+target.origin+target.pathname.replace(/-url-\d+(?=\/|$)/,'-url-#');
            });
            assert.deepEqual(requests,expected,'Unexpected upstream requests for '+label);
            if (path.endsWith('/wordpress/discover/')) assert.equal(value.site.name,'Probe WordPress');
            if (path==='/api/sync/wordpress/import/') {
                const location = path+value.import_id+'/';
                const result = await get(location);
                assert.equal(result.importId,value.import_id);
                assert.equal(result.datasourceId,body.datasource_id);
                assert.equal(result.status,'completed');
                assert.equal(result.processedRecords,1);
                const stream = await get(location+'progress/');
                const progress = stream.split('\n').filter(line=>line.startsWith('data: ')).map(line=>JSON.parse(line.slice(6)));
                assert.ok(progress.some(p=>p.importId===value.import_id && p.processedRecords===1));
            }
        });
    }

    await scenario('protocol: status and preflight',async ({get,call}) => {
        assert.deepEqual(await get('/'),{message:'Frontbase API is running',test_mode:true});
        assert.deepEqual(await get('/health'),{status:'healthy',message:'API is operational',test_mode:true});
        assert.deepEqual(await get('/api/sync/health/'),{status:'healthy',timestamp_utc:'2026-01-01T00:00:00.000Z'});
        for (const path of ['/api/auth/login','/api/auth/signup']) {
            assert.equal(await call('OPTIONS',path),null);
        }
    });
    await scenario('protocol: local defaults and metadata',async ({get}) => {
        assert.deepEqual(await get('/api/agent/credits'),{enabled:true,unlimited:true});
        const queue = await get('/api/queue/health');
        assert.equal(queue.status,'unhealthy');
        assert.equal(queue.active_workers,null);
        assert.deepEqual(await get('/api/auth/security/bot-protection/metrics'),
            {solve_rate:0,total_challenges:0,blocked_solves:0,banned_ips:0});
        const {schemas,providers} = await get('/api/edge-gpu/schemas');
        assert.ok(providers.includes('workers_ai'));
        assert.equal(schemas['text-generation'].input.prompt,'string');
        const {variables} = await get('/api/variables/registry/');
        assert.ok(variables.some(v=>v.path==='page.id' && v.source==='page' && v.type==='string'));
    });

    await scenario('SQLite connection and invalid settings',async ({ctx,post}) => {
        const path = '/api/sync/datasources/';
        const create = async url => (await post(path,{name:'Probe '+crypto.randomUUID(),type:'sqlite',config:{url}})).id;
        const id = await create(temporaryDatabaseUrl());
        const invalid = 'invalid://probe.example';
        const other = await create(invalid);
        const test = path+id+'/test/';
        const update = path+id+'/test-update/';
        assert.equal((await post(test,{})).success,true);
        assert.equal((await post(update,{})).success,true);
        for (const [route,body] of [[path+other+'/test/',{}],[update,{url:invalid}]]) {
            const result = await requestJsonIn(ctx,'POST',route,body);
            assert.equal(result.body?.success,false,route);
        }
    });

    await scenario('protocol: GPU record presence only',async ({ctx,post,del}) => {
        const engine = await post('/api/edge-engines/',{name:'Fixture',url:'https://probe.example'});
        const base = '/api/edge-gpu/';
        const {id} = await post(base,{name:'Demo',model_type:'text',provider:'cloudflare',model_id:'demo',edge_engine_id:engine.id});
        const path = base+id+'/test';
        assert.equal((await post(path,{})).success,true);
        await del(base+id);
        assert.equal((await requestJsonIn(ctx,'POST',path,{})).res.status,404);
    });

    assert.equal(controls.size,0,'Mutation controls skipped');
    assert.equal(pending.size,229,'Review changed coverage against the 0.5.0 reference');
    const remaining = [...pending].filter(op => !evidence.has(op)).sort();
    assert.deepEqual(remaining,[],'Missing community scenarios');
    const counts = {local:0,provider:0,protocol:0};
    for (const name of evidence.values()) {
        const kind = name.startsWith('provider:') ? 'provider' : name.startsWith('protocol:') ? 'protocol' : 'local';
        counts[kind]++;
    }
    assert.deepEqual(counts,{local:187,provider:31,protocol:11});
    const result = {counts, scenarios:Object.fromEntries([...evidence].sort())};
    if (reportPath) writeFileSync(reportPath,JSON.stringify(result,null,2)+'\n');
    console.log('Supplementary community checks',counts,'and 3 mutation controls passed');
}
