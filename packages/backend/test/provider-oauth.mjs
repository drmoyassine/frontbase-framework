import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {createSecretCipher,noopCipher} from '../dist/db/secret-cipher.js';
import {Phase2Store} from '../dist/db/phase2-store.js';
const {createProviderOAuth}=await import(process.env.FRONTBASE_OAUTH_TEST_MODULE??'../dist/provider-oauth.js');
const {providerOAuthStore}=await import(process.env.FRONTBASE_OAUTH_STORE_TEST_MODULE??'../dist/provider-oauth-store.js');
const {providerOAuthVault}=await import(process.env.FRONTBASE_OAUTH_VAULT_TEST_MODULE??'../dist/provider-oauth-vault.js');
const {refreshOAuthAuthorization,revokeOAuthAuthorization}=await import(process.env.FRONTBASE_OAUTH_REFRESH_TEST_MODULE??'../dist/provider-oauth-refresh.js');
import {importProviderOAuth} from '../dist/provider-oauth-import.js';
const {resolveProviderOAuthCredentials}=await import(process.env.FRONTBASE_OAUTH_BINDINGS_TEST_MODULE||'../dist/provider-oauth-bindings.js');
import {createApiApp} from '../dist/api/app.js';
const origin='https://setup.example',db=sqliteRunner(':memory:');await migrateUp(db);
let time=1800000000000,calls=0,failProvider=false;
const cipher=await createSecretCipher('synthetic-connection-encryption-key'),actor={tenant:'a',subject:'owner'};
const clients={cloudflare:{provider:'cloudflare',clientId:'cf-public',redirectUri:origin+'/api/provider-oauth/cloudflare/callback',scopes:['account:read']},vercel:{provider:'vercel',clientId:'vc-client',clientSecret:'vc-private',integrationSlug:'frontbase-test',redirectUri:origin+'/api/provider-oauth/vercel/callback',scopes:[]}};
let tokenBody;
let revokeStatus=204;const revokeCalls=[];
const transport=async(url,init)=>{
 assert.equal(init.redirect,'manual');assert.ok(init.signal);
 if(String(url).endsWith('/token')||String(url).endsWith('/access_token')){calls++;tokenBody=new URLSearchParams(init.body);tokenBody.authorization=new Headers(init.headers).get('authorization');if(failProvider)return Response.json({access_token:'DO-NOT-LEAK',error:'private-provider-error'},{status:403});return Response.json({access_token:'synthetic-access-token',refresh_token:'synthetic-refresh-token',token_type:'bearer',expires_in:3600,scope:'account:read',team_id:'team_example'});}
 if(String(url)==='https://api.supabase.com/v1/oauth/revoke'){revokeCalls.push(JSON.parse(String(init.body)));return new Response(null,{status:revokeStatus});}
 assert.equal(init.headers.authorization,'Bearer synthetic-access-token');
 if(String(url).includes('cloudflare.com'))return Response.json({success:true,result:[{id:'a'.repeat(32),name:'Test CF account'}]});
 if(String(url).includes('api.supabase.com'))return Response.json([{id:'b'.repeat(32),ref:'testprojectref',name:'Test Supabase project'}]);
 assert.equal(String(url),'https://api.vercel.com/v2/teams/team_example');return Response.json({id:'team_example',name:'Test team'});
};
const make=(store=providerOAuthStore(db,cipher,()=>time))=>createProviderOAuth({origin,clients,store,fetch:transport,now:()=>time,authorize:async req=>{
 const raw=req.headers.get('x-actor');return raw?{tenant:raw.split('/')[0],subject:raw.split('/')[1]}:null;
}});
let app=make();
const request=(path,{body,cookie,who='a/owner',host=origin,requestOrigin=origin,method=body===undefined?'GET':'POST'}={})=>app.fetch(new Request(host+'/api/provider-oauth/'+path,{method,headers:{...(who?{'x-actor':who}:{}),...(cookie?{cookie}:{}),...(body===undefined?{}:{origin:requestOrigin,'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
const begin=async(provider='cloudflare',extra={})=>{
 const result=await request(provider+'/start',{body:{returnPath:'/frontbase-bootstrap/',...extra}});assert.equal(result.status,200);const data=await result.json();const url=new URL(data.url);return {state:url.searchParams.get('state'),cookie:result.headers.get('set-cookie').split(';')[0],url};
};
assert.equal((await request('status',{who:null})).status,403);
assert.equal((await request('status',{host:'https://other.example'})).status,403);
assert.equal((await request('cloudflare/start',{body:{returnPath:'/frontbase-bootstrap/'},requestOrigin:'https://bad.example'})).status,403);
for(const returnPath of ['https://bad.example','//bad.example','/\\bad.example','/ok\nwrong'])assert.equal((await request('cloudflare/start',{body:{returnPath}})).status,400);
assert.equal((await request('cloudflare/start',{body:{returnPath:'/'+'.'.repeat(70000)}})).status,409);
let pending=await begin();assert.equal(pending.url.origin,'https://dash.cloudflare.com');assert.equal(pending.url.searchParams.get('code_challenge_method'),'S256');assert.match(pending.cookie,/__Host-fb_oauth_cloudflare=/);
const finish=(p=pending,extra={})=>request('cloudflare/finish',{body:{code:'authorization-code',state:p.state},cookie:p.cookie,...extra});
assert.equal((await finish(pending,{cookie:pending.cookie+'; '+pending.cookie})).status,403);
assert.equal((await finish(pending,{cookie:pending.cookie.slice(0,-1)+'Z'})).status,403);
assert.equal((await finish(pending,{who:'b/owner'})).status,403);
assert.equal((await finish(pending,{who:'a/another'})).status,403);
assert.equal((await finish(pending,{requestOrigin:'https://bad.example'})).status,403);
assert.equal(calls,0);
// Another process/isolate can finish, and parallel callbacks consume the grant only once.
app=make();const results=await Promise.all([finish(),finish()]);assert.deepEqual(results.map(r=>r.status).sort(),[200,403]);assert.equal(calls,1);
const challenge=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tokenBody.get('code_verifier')))).toString('base64url');assert.equal(challenge,pending.url.searchParams.get('code_challenge'));
assert.equal(tokenBody.get('redirect_uri'),clients.cloudflare.redirectUri);
assert.equal((await finish()).status,403);
const accounts=new Phase2Store(db,'a',cipher),saved=(await accounts.listEdgeResources('provider'))[0];
assert.ok(saved);const raw=String((await db.query('SELECT config FROM edge_resources WHERE id = ? AND tenant_slug = ?',[saved.id,'a']))[0].config);assert.ok(cipher.isEncrypted(raw));assert.ok(!raw.includes('synthetic-access-token'));
assert.equal((await accounts.getEdgeResourceConfig(saved.id)).api_token,'synthetic-access-token');
assert.equal((await new Phase2Store(db,'b',cipher).listEdgeResources('provider')).length,0);
let status=await request('status');const statusText=await status.text();assert.ok(!statusText.includes('synthetic-access-token'));assert.ok(!statusText.includes('synthetic-refresh-token'));assert.match(statusText,/Test CF account/);
pending=await begin();time+=600001;assert.equal((await finish()).status,403);
pending=await begin();failProvider=true;const failed=await finish();assert.equal(failed.status,409);assert.ok(!(await failed.text()).includes('DO-NOT-LEAK'));assert.equal((await finish()).status,403);failProvider=false;
const vercel=await begin('vercel');assert.equal(vercel.url.pathname,'/integrations/frontbase-test/new');const vc=await request('vercel/finish',{body:{code:'vercel-code',state:vercel.state},cookie:vercel.cookie});assert.equal(vc.status,200);assert.equal(tokenBody.get('client_secret'),'vc-private');
clients.vercel.integrationTeamSlug='private-test-team';const privateVercel=await begin('vercel');assert.equal(privateVercel.url.pathname,'/private-test-team/~/integrations/frontbase-test');assert.equal(privateVercel.url.searchParams.get('redirect_uri'),clients.vercel.redirectUri);delete clients.vercel.integrationTeamSlug;assert.throws(()=>createProviderOAuth({origin,clients:{vercel:{...clients.vercel,integrationTeamSlug:'../escape'}},store:providerOAuthStore(db,cipher),fetch:transport,authorize:async()=>actor}));
// Supabase: standard OAuth2 authorize endpoint with PKCE, unconfigured until the operator sets a client.
assert.equal((await request('supabase/start',{body:{returnPath:'/'}})).status,409);
clients.supabase={provider:'supabase',clientId:'sb-public',redirectUri:origin+'/api/provider-oauth/supabase/callback',scopes:['projects.read','database.write']};
const supa=await begin('supabase');assert.equal(supa.url.origin+supa.url.pathname,'https://api.supabase.com/v1/oauth/authorize');assert.equal(supa.url.searchParams.get('client_id'),'sb-public');assert.equal(supa.url.searchParams.get('response_type'),'code');assert.equal(supa.url.searchParams.get('scope'),'projects.read database.write');assert.equal(supa.url.searchParams.get('code_challenge_method'),'S256');assert.equal(supa.url.searchParams.get('redirect_uri'),clients.supabase.redirectUri);assert.match(supa.cookie,/__Host-fb_oauth_supabase=/);
const supaFinish=await request('supabase/finish',{body:{code:'supabase-code',state:supa.state},cookie:supa.cookie});assert.equal(supaFinish.status,200);
assert.equal(tokenBody.get('grant_type'),'authorization_code');assert.equal(tokenBody.get('client_id'),'sb-public');assert.ok(tokenBody.get('code_verifier'));assert.equal(tokenBody.get('redirect_uri'),clients.supabase.redirectUri);assert.equal(tokenBody.get('client_secret'),null);
const supaStatus=await request('status');const supaJson=await supaStatus.json();
clients.supabase={...clients.supabase,scopes:[]};const supaNoScope=await begin('supabase');assert.equal(supaNoScope.url.searchParams.has('scope'),false);clients.supabase.scopes=['projects.read','database.write'];
const supaConn=supaJson.connections.find(c=>c.provider==='supabase');assert.ok(supaConn,'supabase connection listed');assert.equal(supaConn.accountId,'testprojectref');assert.equal(supaConn.reconnectRequired,false);
assert.ok(!JSON.stringify(supaJson).includes('synthetic-access-token'));assert.ok(!JSON.stringify(supaJson).includes('synthetic-refresh-token'));assert.match(supaConn.label,/Test Supabase project/);
const genericVault=providerOAuthStore(db,cipher,()=>time);
const savedVercel=(await accounts.listEdgeResources('provider')).find(r=>r.provider==='vercel');
await genericVault.save(actor,{provider:'vercel',accessToken:'private-test-token',scopes:[],accounts:[{id:'team_fixture',name:'Example'}]},savedVercel.id);
assert.ok(cipher.isEncrypted(String((await accounts.getEdgeResource(savedVercel.id)).config)));
// Matching names on different accounts must never redirect a saved grant.
const cfStore=providerOAuthStore(db,cipher,()=>time);
const grant={provider:'cloudflare',scopes:[],accessToken:'replacement',accounts:[{id:'a'.repeat(32),name:'Renamed'}]};
await assert.rejects(cfStore.save(actor,grant),/oauth_already_connected/);
assert.equal((await accounts.getEdgeResourceConfig(saved.id)).api_token,'synthetic-access-token');
const different={...grant,accounts:[{id:'b'.repeat(32),name:'Renamed'}]};
await assert.rejects(cfStore.save(actor,different,saved.id),/oauth_account_mismatch/);
await assert.rejects(cfStore.save({...actor,tenant:'other'},grant,saved.id),/oauth_account_mismatch/);
const simultaneous=await Promise.allSettled([cfStore.save(actor,different),cfStore.save(actor,different)]);
assert.equal(simultaneous.filter(r=>r.status==='fulfilled').length,1);
assert.equal((await accounts.listEdgeResources('oauth_cf_add')).length,0);
assert.equal((await accounts.listEdgeResources('provider')).filter(r=>r.provider==='cloudflare').length,2);
await cfStore.save({...actor,tenant:'other'},grant);
await cfStore.save(actor,{...grant,accounts:[...different.accounts,...grant.accounts]},saved.id);
assert.ok(cipher.isEncrypted(String((await accounts.getEdgeResource(saved.id)).config)));
assert.equal((await accounts.getEdgeResourceConfig(saved.id)).account_id,'a'.repeat(32));
// Reconnect cannot mutate another provider/tenant or revive a deleted account.
pending=await begin('cloudflare',{accountId:saved.id});assert.equal((await finish()).status,200);
const rotatedRaw=String((await db.query('SELECT config FROM edge_resources WHERE id = ? AND tenant_slug = ?',[saved.id,'a']))[0].config);assert.ok(cipher.isEncrypted(rotatedRaw));assert.ok(!rotatedRaw.includes('synthetic-access-token'));
pending=await begin('cloudflare',{accountId:saved.id});await accounts.deleteEdgeResource(saved.id);assert.equal((await finish()).status,409);assert.equal(await accounts.getEdgeResource(saved.id),null);
app=make(providerOAuthStore(db,noopCipher,()=>time));assert.equal((await request('cloudflare/start',{body:{returnPath:'/frontbase-bootstrap/'}})).status,409);
// The callback document remains public, but contains no credential and finishes via authenticated POST.
app=make();const callback=await request('cloudflare/callback?code=private-code&state=anything',{who:null});assert.equal(callback.status,200);assert.ok(!(await callback.text()).includes('private-code'));assert.match(callback.headers.get('content-security-policy'),/connect-src 'self'/);
// Bootstrap vault also supports restart/concurrent consumption without an application schema.
const map=new Map(),vault={get:async key=>map.get(key)??null,insert:async(key,value)=>{if(map.has(key))return false;map.set(key,value);return true;},replace:async(key,expected,value)=>{if(map.get(key)!==expected)return false;map.set(key,value);return true;},entries:async prefix=>[...map].filter(([key])=>key.startsWith(prefix)).map(([key,value])=>({key,value}))};
let boot=providerOAuthVault(vault,cipher,actor,()=>time);await boot.store.put('once',{...actor,provider:'cloudflare',verifier:'pkce',expires:time+1000,returnPath:'/frontbase-bootstrap/'});
boot=providerOAuthVault(vault,cipher,actor,()=>time);const consumed=await Promise.all([boot.store.consume('once',actor,'cloudflare',time),boot.store.consume('once',actor,'cloudflare',time)]);assert.equal(consumed.filter(Boolean).length,1);
await boot.store.save(actor,{provider:'cloudflare',accessToken:'persisted-bootstrap-token',scopes:[],accounts:[{id:'account',name:'Bootstrap account'}]});assert.ok(!JSON.stringify([...map]).includes('persisted-bootstrap-token'));
const grants=await boot.grants(),envelope=await cipher.encrypt(JSON.stringify({installationId:'test-installation',grants}));
const bindingManifest={bindings:{state:{adapterId:'d1-http',mode:'connect',config:{accountId:'account'},secretRefs:{token:'oauth/cloudflare/token'}}}};
assert.equal(resolveProviderOAuthCredentials(bindingManifest,{},grants,time)['oauth/cloudflare/token'],'persisted-bootstrap-token');
const vectorManifest={...bindingManifest,bindings:{vector:{adapterId:'cloudflare-vectorize-http',mode:'connect',config:{accountId:grants[0].accounts[0].id,indexName:'fixture-index'},secretRefs:{token:'oauth/cloudflare/token'}}}};
assert.throws(()=>resolveProviderOAuthCredentials(vectorManifest,{},grants,time),/oauth_vectorize_permission_required/);
assert.equal(resolveProviderOAuthCredentials(vectorManifest,{},grants.map(g=>({...g,capabilities:['vectorize']})),time)['oauth/cloudflare/token'],'persisted-bootstrap-token');
assert.throws(()=>resolveProviderOAuthCredentials(bindingManifest,{'oauth/cloudflare/token':'browser-override'},grants,time));
assert.throws(()=>resolveProviderOAuthCredentials({...bindingManifest,bindings:{state:{...bindingManifest.bindings.state,config:{accountId:'another-account'}}}},{},grants,time));
assert.throws(()=>resolveProviderOAuthCredentials(bindingManifest,{},grants.map(g=>({...g,expiresAt:time-1})),time));
await Promise.all([importProviderOAuth(db,cipher,'a',envelope),importProviderOAuth(db,cipher,'a',envelope)]);
const imported=(await accounts.listEdgeResources('provider')).filter(a=>a.id.startsWith('oauth-setup:'));assert.equal(imported.length,1);
await accounts.deleteEdgeResource(imported[0].id);await importProviderOAuth(db,cipher,'a',envelope);assert.equal(await accounts.getEdgeResource(imported[0].id),null);
// Token refresh: an expiring supabase grant rotates atomically in the vault; failure degrades to reconnectRequired without leaking provider output.
await boot.store.save(actor,{provider:'supabase',accessToken:'stale-access',refreshToken:'stale-refresh',expiresAt:time-1,scopes:['projects.read'],accounts:[{id:'testprojectref',name:'Test Supabase project'}]});
await assert.rejects(boot.store.save(actor,{provider:'supabase',accessToken:'stale-access',scopes:[],accounts:[{id:'testprojectref',name:'Test Supabase project'}]}),/oauth_duplicate_connection/);
let refreshed=await boot.refresh({supabase:{...clients.supabase,clientSecret:'sb-private'}},{fetch:transport,now:()=>time});
assert.equal(tokenBody.get('grant_type'),'refresh_token');assert.equal(tokenBody.get('refresh_token'),'stale-refresh');assert.equal(tokenBody.get('client_id'),null);assert.equal(tokenBody.get('client_secret'),null);assert.equal(tokenBody.authorization,'Basic '+btoa('sb-public:sb-private'));assert.equal(tokenBody.get('redirect_uri'),clients.supabase.redirectUri);
const supaGrant=refreshed.find(g=>g.provider==='supabase');assert.ok(supaGrant,'refreshed supabase grant returned');
assert.equal(supaGrant.accessToken,'synthetic-access-token');assert.equal(supaGrant.refreshToken,'synthetic-refresh-token');assert.equal(supaGrant.expiresAt,time+3600000);
assert.ok(refreshed.some(g=>g.accessToken==='persisted-bootstrap-token'),'unexpired grant passes through');
assert.equal((await boot.grants()).find(g=>g.provider==='supabase').accessToken,'synthetic-access-token');
assert.equal((await boot.store.connections(actor)).find(c=>c.provider==='supabase').reconnectRequired,false);
assert.ok(!JSON.stringify([...map]).includes('stale-refresh'));
// Direct protocol-level refresh call (the module under mutation), separate from the vault integration above.
await refreshOAuthAuthorization({provider:'supabase',clientId:'sb-public',redirectUri:clients.supabase.redirectUri,scopes:[],clientSecret:'sb-private'},{provider:'supabase',accessToken:'x',refreshToken:'direct-refresh',scopes:[],accounts:[]},{fetch:transport,now:()=>time});
assert.equal(tokenBody.get('client_secret'),null);assert.equal(tokenBody.get('grant_type'),'refresh_token');assert.equal(tokenBody.get('refresh_token'),'direct-refresh');assert.equal(tokenBody.get('client_id'),null);assert.equal(tokenBody.authorization,'Basic '+btoa('sb-public:sb-private'));
await assert.rejects(refreshOAuthAuthorization({provider:'supabase',clientId:'sb-public',redirectUri:clients.supabase.redirectUri,scopes:[],clientSecret:'sb-private'},{provider:'supabase',accessToken:'x',refreshToken:'r',scopes:[],accounts:[]},{fetch:async()=>Response.json({access_token:'macro-token',token_type:'macro',expires_in:100}),now:()=>time}),/oauth_refresh_refused/);
// A provider that answers without a new refresh token keeps the stored one (non-rotating providers).
refreshed=await boot.refresh({supabase:clients.supabase},{fetch:async()=>Response.json({access_token:'kept-token',token_type:'bearer',expires_in:3600}),now:()=>time});
assert.equal(refreshed.find(g=>g.provider==='supabase').refreshToken,'synthetic-refresh-token');
time+=3600001;failProvider=true;refreshed=await boot.refresh({supabase:clients.supabase},{fetch:transport,now:()=>time});
assert.ok(!refreshed.some(g=>g.provider==='supabase'),'unusable grant omitted');
assert.ok(!JSON.stringify(refreshed).includes('DO-NOT-LEAK'));
assert.equal((await boot.store.connections(actor)).find(c=>c.provider==='supabase').reconnectRequired,true);
failProvider=false;
// Apply-time grant resolution: the supabase binding consumes the actor's stored grant â€” refreshed
// before use, refused by name when unusable, never via a browser-supplied oauth/ override.
const supaBinding={bindings:{state:{adapterId:'supabase-postgres',mode:'create',config:{projectRef:'testprojectref',schema:'frontbase_edge_apply'},secretRefs:{token:'oauth/supabase/token'}}}};
let applyKey;for(const [key,value] of [...map]){if(!key.startsWith('connection:'))continue;const record=JSON.parse(await cipher.decrypt(value));if(record.authorization.provider==='supabase')applyKey=key;}
assert.ok(applyKey,'supabase vault record present');
const expireApply=async accessToken=>{const raw=map.get(applyKey),record=JSON.parse(await cipher.decrypt(raw));map.set(applyKey,await cipher.encrypt(JSON.stringify({...record,authorization:{...record.authorization,accessToken,expiresAt:time+1000}})));};
await expireApply('expiring-apply-token');
let applyRefreshBody;const applyGrants=await boot.refresh({supabase:{...clients.supabase,clientSecret:'sb-private'}},{fetch:async(url,init)=>{assert.equal(String(url),'https://api.supabase.com/v1/oauth/token');assert.equal(new Headers(init.headers).get('authorization'),'Basic '+btoa('sb-public:sb-private'));applyRefreshBody=new URLSearchParams(init.body);return Response.json({access_token:'apply-refreshed-token',refresh_token:'apply-rotated-refresh',token_type:'bearer',expires_in:3600});},now:()=>time});
assert.equal(applyRefreshBody.get('grant_type'),'refresh_token');assert.equal(applyRefreshBody.get('refresh_token'),'synthetic-refresh-token');assert.equal(applyRefreshBody.get('client_id'),null);
assert.equal(applyGrants.find(g=>g.provider==='supabase').accessToken,'apply-refreshed-token');
assert.equal(resolveProviderOAuthCredentials(supaBinding,{},applyGrants,time)['oauth/supabase/token'],'apply-refreshed-token');
assert.ok(!JSON.stringify([...map]).includes('expiring-apply-token')&&!JSON.stringify([...map]).includes('apply-refreshed-token'),'rotated grant exists only as ciphertext');
await expireApply('stale-apply-token');
const failedGrants=await boot.refresh({supabase:{...clients.supabase,clientSecret:'sb-private'}},{fetch:async()=>Response.json({access_token:'DO-NOT-LEAK',error:'private-provider-error'},{status:403}),now:()=>time});
assert.ok(!failedGrants.some(g=>g.provider==='supabase'),'unrefreshable grant omitted');
assert.throws(()=>resolveProviderOAuthCredentials(supaBinding,{},failedGrants,time),/oauth_binding_account_required/);
assert.ok(!JSON.stringify(failedGrants).includes('stale-apply-token')&&!JSON.stringify(failedGrants).includes('DO-NOT-LEAK'));
assert.equal(resolveProviderOAuthCredentials(supaBinding,{},applyGrants,time)['oauth/supabase/token'],'apply-refreshed-token');
assert.throws(()=>resolveProviderOAuthCredentials(supaBinding,{'oauth/supabase/token':'browser-override'},applyGrants,time),/oauth_credential_override/);
assert.throws(()=>resolveProviderOAuthCredentials({...supaBinding,bindings:{state:{...supaBinding.bindings.state,config:{projectRef:'otherprojectref'}}}},{},applyGrants,time),/oauth_binding_account_required/);
assert.throws(()=>resolveProviderOAuthCredentials({...supaBinding,bindings:{state:{...supaBinding.bindings.state,mode:'connect'}}},{},applyGrants,time),/oauth_binding_refused/,'the Management grant is not a PostgREST bearer');
assert.throws(()=>resolveProviderOAuthCredentials({...supaBinding,bindings:{state:{...supaBinding.bindings.state,secretRefs:{apiKey:'oauth/supabase/token'}}}},{},applyGrants,time),/oauth_binding_refused/);
assert.throws(()=>resolveProviderOAuthCredentials({...supaBinding,bindings:{state:{...supaBinding.bindings.state,secretRefs:{token:'oauth/vercel/token'}}}},{},applyGrants,time),/oauth_binding_refused/);
assert.throws(()=>resolveProviderOAuthCredentials({...supaBinding,bindings:{state:{...supaBinding.bindings.state,adapterId:'d1-http'}}},{},applyGrants,time),/oauth_binding_refused/);
// A concurrent rotation that lands between read and write wins; the losing refresh adopts the stored result.
let raceKey;for(const [key,value] of [...map]){if(!key.startsWith('connection:'))continue;const record=JSON.parse(await cipher.decrypt(value));if(record.authorization.provider==='supabase')raceKey=key;}
assert.ok(raceKey,'supabase connection key present');
const raceStale={provider:'supabase',accessToken:'race-stale',refreshToken:'race-stale-refresh',expiresAt:time-1,scopes:[],accounts:[{id:'testprojectref',name:'Test Supabase project'}]};
map.set(raceKey,await cipher.encrypt(JSON.stringify({actor,authorization:raceStale,createdAt:time})));
assert.equal(await vault.replace(raceKey,'wrong-expected','x'),false);
const raced=await boot.refresh({supabase:clients.supabase},{fetch:async()=>{
 map.set(raceKey,await cipher.encrypt(JSON.stringify({actor,authorization:{...raceStale,accessToken:'race-winner-token',refreshToken:'winner-refresh',expiresAt:time+3600000},createdAt:time})));
 return Response.json({access_token:'race-loser-token',token_type:'bearer',expires_in:3600});
},now:()=>time});
assert.equal(raced.find(g=>g.provider==='supabase')?.accessToken,'race-winner-token');
assert.ok(!JSON.stringify(raced).includes('race-loser-token'));
// Revocation: exact Supabase JSON contract, best-effort semantics, no call without secret/refresh token.
const revokeClient={...clients.supabase,clientSecret:'sb-private'},revokeGrant={provider:'supabase',accessToken:'x',refreshToken:'revoke-refresh',scopes:[],accounts:[]};
assert.equal(await revokeOAuthAuthorization(revokeClient,revokeGrant,{fetch:transport}),true);
assert.equal(revokeCalls.length,1);assert.deepEqual(revokeCalls[0],{client_id:'sb-public',client_secret:'sb-private',refresh_token:'revoke-refresh'});
revokeStatus=401;assert.equal(await revokeOAuthAuthorization(revokeClient,revokeGrant,{fetch:transport}),false);
assert.equal(await revokeOAuthAuthorization(revokeClient,revokeGrant,{fetch:async()=>{throw Error('network');}}),false);
revokeStatus=204;let revokeProbe=0;
assert.equal(await revokeOAuthAuthorization(clients.supabase,revokeGrant,{fetch:async()=>{revokeProbe++;return new Response(null,{status:204});}}),false);assert.equal(revokeProbe,0);
assert.equal(await revokeOAuthAuthorization(clients.vercel,{...revokeGrant,provider:'vercel'},{fetch:transport}),false);
// Exercise the actual installed-app mount: its resolver/roles remain authoritative.
let role='owner';const installed=await createApiApp({makeRunner:()=>db,sessionSecret:'synthetic-connection-encryption-key',resolvePrincipal:async()=>({tenant:'a',user:role?{id:'owner',role}:null}),providerOAuth:{origin,clients},externalFetch:transport});
assert.equal((await installed.fetch(new Request(origin+'/api/provider-oauth/status'))).status,200);
role='viewer';assert.equal((await installed.fetch(new Request(origin+'/api/provider-oauth/status'))).status,403);
role='';assert.equal((await installed.fetch(new Request(origin+'/api/provider-oauth/status'))).status,403);
assert.equal((await installed.fetch(new Request(origin+'/api/provider-oauth/cloudflare/callback?code=redacted&state=none'))).status,200);
// Disconnect revokes the provider grant best-effort through the installed app's console surface.
role='owner';clients.supabase={...clients.supabase,clientSecret:'sb-private'};
const disconnectRow=async(id,refreshToken)=>accounts.upsertEdgeResource({id,kind:'provider',provider:'supabase',name:'Test Supabase project (supabase)',config:await cipher.encrypt(JSON.stringify({api_token:'tok',access_token:'tok',account_id:'testprojectref',oauth:{version:1,provider:'supabase',scopes:[],accounts:[{id:'testprojectref',name:'Test Supabase project'}],expires_at:null,refresh_token:refreshToken}}))},new Date(time).toISOString());
revokeCalls.length=0;await disconnectRow('oauth-disconnect-a','disconnect-refresh');
assert.equal((await installed.fetch(new Request(origin+'/api/edge-providers/oauth-disconnect-a',{method:'DELETE'}))).status,204);
assert.equal(revokeCalls.length,1);assert.deepEqual(revokeCalls[0],{client_id:'sb-public',client_secret:'sb-private',refresh_token:'disconnect-refresh'});
assert.equal(await accounts.getEdgeResource('oauth-disconnect-a'),null);
revokeStatus=500;await disconnectRow('oauth-disconnect-b','disconnect-refresh-2');
assert.equal((await installed.fetch(new Request(origin+'/api/edge-providers/oauth-disconnect-b',{method:'DELETE'}))).status,204);
assert.equal(await accounts.getEdgeResource('oauth-disconnect-b'),null);revokeStatus=204;
const {dashboardRoutes}=await import('../dist/dashboard-origins.js');
const alias='https://admin.example',aliasTwo='https://another.example';
for(const bad of ['http://admin.example','https://*.example','https://user@admin.example','https://admin.example/','https://admin.example?alias=true']){
 assert.throws(()=>dashboardRoutes(db,cipher,origin,[bad]));
}
const routes=dashboardRoutes(db,cipher,origin,[alias,aliasTwo],()=>time);
for(const provider of ['cloudflare','supabase','vercel']){
 const saved=[];
 app=createProviderOAuth({origin,clients,routes,store:{...providerOAuthStore(db,cipher,()=>time),save:async(_,v)=>{saved.push(v.provider);return 'fixture'}},fetch:transport,now:()=>time,authorize:async()=>actor});
 const startAlias=async()=>{
  const result=await request(provider+'/start',{body:{returnPath:'/frontbase-admin/settings?tab=accounts'},host:alias,requestOrigin:alias});
  const url=new URL((await result.json()).url);
  assert.equal(url.searchParams.get('redirect_uri'),clients[provider].redirectUri);
  const state=url.searchParams.get('state');
  return {callback:new URL(clients[provider].redirectUri+'?state='+state+'&code=test-code'),cookie:result.headers.get('set-cookie').split(';')[0],body:{code:'test-code',state}};
 };
 assert.equal((await request(provider+'/start',{body:{returnPath:'/ok'},host:alias,requestOrigin:origin})).status,403);
 const cross=await startAlias();
 assert.equal((await request(provider+'/finish',{...cross,host:aliasTwo,requestOrigin:aliasTwo})).status,403);
 const good=await startAlias();
 const removed=dashboardRoutes(db,cipher,origin,[aliasTwo],()=>time);
 assert.equal((await removed.forward(good.callback)).status,403);
 const redirect=await routes.forward(good.callback);
 assert.equal(redirect.headers.get('location'),alias+good.callback.pathname+good.callback.search);
 assert.equal(await routes.forward(good.callback),undefined);
 const result=await request(provider+'/finish',{...good,host:alias,requestOrigin:alias});
 assert.equal(result.status,200,provider);
 assert.deepEqual(saved,[provider]);
 const expired=await startAlias();
 time+=610000;
 assert.equal((await routes.forward(expired.callback)).status,403);
}
console.log('PASS direct cross-domain callbacks, removal, expiry, origin binding');
console.log('PASS provider OAuth: CF PKCE / Vercel integration / Supabase PKCE + projects, encrypted SQL/vault restart and handoff, callback CSRF/role/tenant/actor/expiry, one-use concurrency, reconnect deletion, token refresh rotation/race/failure, disconnect revocation and no credential projection');
