import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createCompatApp} from '../dist/compat/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {providerOAuthClients} from '../dist/provider-oauth-config.js';

const origin = 'https://console.example';
const clientEnv = {FRONTBASE_KAGGLE_OAUTH_CLIENT_ID:'org:example', FRONTBASE_KAGGLE_OAUTH_OWNER_USERNAME:'orgowner',
    FRONTBASE_KAGGLE_OAUTH_CLIENT_SECRET:'fixture-owner-key'};
assert.equal(providerOAuthClients({...clientEnv, FRONTBASE_KAGGLE_OAUTH_OWNER_USERNAME:''}, origin).kaggle, undefined);
for (const useRelay of [false,true]) {
    const db = sqliteRunner(':memory:');
    await migrateUp(db);
    let refreshes = 0;
    const app = await createCompatApp({
        makeRunner:async()=>db,sessionSecret:'test-kaggle-oauth-session-secret-32-characters',
        resolvePrincipal:async r=>({tenant:r.headers.get('tenant'),user:{id:'admin',role:'owner'}}),
        providerOAuth:{origin,clients:providerOAuthClients(clientEnv,origin),...(useRelay && {
            relay:{relayOrigin:'https://relay.example',target:{origin,purpose:'connect',host:'cloudflare'}}})},
        externalFetch:async(url,init)=>{
            const req = new Request(url,init);
            if(req.url==='https://relay.example/health') return Response.json({providers:['vercel']});
            if(req.url==='https://www.kaggle.com/api/v1/oauth2/token'){
                const p = new URLSearchParams(await req.text());
                if(p.get('grant_type')==='refresh_token'){
                    refreshes++;
                    assert.deepEqual([...p.keys()].sort(),['grant_type','refresh_token']);
                    assert.equal(req.headers.get('authorization'),null);
                    assert.equal(p.get('refresh_token'),'fixture-refresh');
                    return Response.json({access_token:'fixture-renewed',expires_in:10800,refresh_token:'fixture-rotated'});
                }
                assert.equal(req.headers.get('authorization'),'Basic '+btoa('orgowner:fixture-owner-key'));
                assert.deepEqual([...p.keys()].sort(),['client_id','code','grant_type','redirect_uri']);
                return Response.json({access_token:'fixture-user',refresh_token:'fixture-refresh',expires_in:2});
            }
            if(req.url==='https://www.kaggle.com/api/v1/oauth2/introspect'){
                assert.deepEqual(await req.json(),{token:'fixture-user'});
                return Response.json({active:true,username:'notebook-owner'});
            }
            assert.ok(req.url.endsWith('/ListModels'));
            assert.equal(req.headers.get('authorization'),'Bearer fixture-renewed');
            return Response.json({models:[]});
        },
    });
    const call=(path,body,cookie='',tenant='tenant-a')=>app.fetch(new Request(origin+path,{
        method:body?'POST':'GET',headers:{tenant,cookie,origin,'content-type':'application/json'},body:body&&JSON.stringify(body)}));
    const base='/api/provider-oauth/kaggle/';
    assert.equal((await (await call('/api/provider-oauth/status')).json()).providers.find(p=>p.provider==='kaggle').available,true);
    const returnPath='/frontbase-admin/settings?tab=accounts';
    const start=await call(base+'start',{returnPath});
    const cookie=start.headers.get('set-cookie').split(';')[0];
    const login=new URL((await start.json()).url);
    assert.equal(login.origin+login.pathname,'https://www.kaggle.com/api/v1/oauth2/authorize');
    assert.deepEqual([...login.searchParams.keys()].sort(),['client_id','redirect_uri','response_mode','response_type','scope','state']);
    assert.equal(login.searchParams.get('redirect_uri'),origin+base+'callback');
    assert.equal(login.searchParams.get('scope'),'models.get:* kernels.get:* kernels.update:*');
    const finish={code:'fixture-code',state:login.searchParams.get('state')};
    assert.equal((await call(base+'finish',finish,cookie,'tenant-b')).status,403);
    const reply=await call(base+'finish',finish,cookie);
    assert.equal(reply.status,200);
    const result=await reply.json();
    assert.deepEqual(Object.keys(result).sort(),['accountId','returnPath']);
    assert.equal((await call(base+'finish',finish,cookie)).status,403);
    for(let i=0;i<2;i++)assert.equal((await call('/api/edge-kaggle/'+result.accountId+'/models')).status,200);
    assert.equal(refreshes,1);
}
console.log('Kaggle OAuth direct and relay-installed account, refresh, tenant isolation and replay passed');
