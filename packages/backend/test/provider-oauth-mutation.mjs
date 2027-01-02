import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const cases=[
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','pending dashboard binding','(pending.dashboard ?? deps.origin) !== new URL(c.req.url).origin','false'],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','configured origin','caller !== deps.origin && !deps.routes?.admitted(caller)','false'],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','POST origin',"c.req.header('origin') !== new URL(c.req.url).origin",'false'],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','duplicate cookie','values.length !== 1','values.length === 0'],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','cookie binding',"!same(values[0].slice(cookie.length + 1), input.state)",'false'],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','bounded request','length > limit','false'],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','one-use SQL',"AND status = 'active' RETURNING config","AND status IN ('active','consumed') RETURNING config"],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','encrypted reconnect',"await encrypted(config), stamp",'JSON.stringify(config), stamp'],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','Cloudflare encrypted reconnect',"await encrypted(config);",'JSON.stringify(config);'],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','Cloudflare account identity',"a.id === previous.account_id","true"],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','Cloudflare duplicate guard',"saved.oauth && ids.has(String(saved.account_id))","false"],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','supabase PKCE verifier',"if (provider !== 'vercel' && provider !== 'kaggle')\n            params.set('code_verifier', pending.verifier);","if (provider === 'cloudflare')\n            params.set('code_verifier', pending.verifier);"],
 ['provider-oauth.js','FRONTBASE_OAUTH_TEST_MODULE','supabase project ref id',"String(p.ref ?? p.id)","String(p.id)"],
 ['provider-oauth-store.js','FRONTBASE_OAUTH_STORE_TEST_MODULE','supabase connection listing',"if (!['cloudflare', 'vercel', 'supabase', 'upstash', 'kaggle'].includes(String(row.provider)))","if (!['cloudflare', 'vercel', 'upstash'].includes(String(row.provider)))"],
 ['provider-oauth-refresh.js','FRONTBASE_OAUTH_REFRESH_TEST_MODULE','Supabase refresh client authentication',"headers.set('authorization', 'Basic ' + btoa(client.clientId + ':' + client.clientSecret));","headers.delete('authorization');"],
 ['provider-oauth-refresh.js','FRONTBASE_OAUTH_REFRESH_TEST_MODULE','refresh token type',"(token.token_type && (typeof token.token_type !== 'string' || token.token_type.toLowerCase() !== 'bearer'))",'(false)'],
 ['provider-oauth-refresh.js','FRONTBASE_OAUTH_REFRESH_TEST_MODULE','revoke client secret','{ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: authorization.refreshToken }','{ client_id: client.clientId, refresh_token: authorization.refreshToken }'],
 ['provider-oauth-vault.js','FRONTBASE_OAUTH_VAULT_TEST_MODULE','refresh rotation persisted','if (await replace(record.key, record.raw, await seal({ actor, authorization: rotated, createdAt: record.createdAt })))','if (true)'],
 ['provider-oauth-vault.js','FRONTBASE_OAUTH_VAULT_TEST_MODULE','rotation race re-read','const raw = await vault.get(record.key);','const raw = null;'],
 ['provider-oauth-bindings.js','FRONTBASE_OAUTH_BINDINGS_TEST_MODULE','Vectorize capability gate',"!grant.capabilities?.includes('vectorize')",'false'],
 ];
for(const [name,environment,label,before,after] of cases){
 const file=fileURLToPath(new URL('../dist/'+name,import.meta.url)),original=readFileSync(file,'utf8');
 assert.equal(original.split(before).length,2,label+' anchor');
 const variant=fileURLToPath(new URL('../dist/.oauth-fault-'+randomUUID()+'.js',import.meta.url));
 try{writeFileSync(variant,original.replace(before,after));const result=spawnSync(process.execPath,[fileURLToPath(new URL('./provider-oauth.mjs',import.meta.url))],{encoding:'utf8',timeout:30000,env:{...process.env,[environment]:pathToFileURL(variant).href}});assert.notEqual(result.status,0,label);assert.match(result.stderr,/AssertionError/,label+' must fail a behavioral assertion');console.log('PASS detected OAuth '+label);}
 finally{unlinkSync(variant);}assert.equal(readFileSync(file,'utf8'),original);
}
console.log('PASS '+cases.length+' OAuth security mutations; sources unchanged');
