import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createSecretCipher,noopCipher} from '../dist/db/secret-cipher.js';
import {sqlOAuthRelayVault} from '../dist/provider-oauth-relay-store.js';
import {createGoogleReportRelay,createGoogleReportRelayClient} from '../dist/google-report-relay.js';

const relayOrigin='https://relay.example',origin='https://one.example',other='https://two.example';
const secret=()=>randomBytes(32).toString('base64url');
const receiverSecret=secret(),otherSecret=secret(),clientSecret=secret(),tenant='tenant-one';
const receivers=[{origin,secret:receiverSecret},{origin:other,secret:otherSecret}];
const clientId='123-test.apps.googleusercontent.com',callback=relayOrigin+'/google-report/callback';
const scopes=['analytics.readonly','webmasters.readonly'].map(s=>'https://www.googleapis.com/auth/'+s);
const edits=['analytics.edit','webmasters'].map(s=>'https://www.googleapis.com/auth/'+s);
const db=sqliteRunner(':memory:');
let clock=Date.now(),tokenCalls=0;
const now=()=>clock,vault=await sqlOAuthRelayVault(db,now),cipher=await createSecretCipher(secret());
const authToken=secret(),refreshToken=secret();
let tokenReply={access_token:authToken,refresh_token:refreshToken,token_type:'Bearer',scope:scopes.join(' ')};
let lastTokenBody;
const options={origin:relayOrigin,clientId,clientSecret,receivers,now,vault,cipher,fetch:async(url,init)=>{
    tokenCalls++;
    assert.equal(String(url),'https://oauth2.googleapis.com/token');
    assert.equal(init.redirect,'manual');
    assert.equal(init.method,'POST');
    const body=lastTokenBody=new URLSearchParams(init.body);
    assert.equal(body.get('client_id'),clientId);
    assert.equal(body.get('client_secret'),clientSecret);
    return tokenReply instanceof Response?tokenReply:Response.json(tokenReply);
}};
let relay=createGoogleReportRelay(options);
const transport=async(url,init)=>{
    assert.equal(new URL(url).origin,relayOrigin);
    assert.equal(init.redirect,'manual');
    const r=await relay.fetch(new Request(url,init));
    assert.equal(r.headers.get('Cache-Control'),'no-store');
    assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');
    const text=await r.clone().text();
    for(const item of [refreshToken,clientSecret,receiverSecret,otherSecret])assert.ok(!text.includes(item));
    return r;
};
const clientConfig={origin,relayOrigin,receiverSecret,fetch:transport};
const client=createGoogleReportRelayClient(clientConfig);
const otherClient=createGoogleReportRelayClient({...clientConfig,origin:other,receiverSecret:otherSecret});
const reject=async action=>assert.rejects(action,{message:'google_relay_refused'});
const verifier=secret(),challenge=createHash('sha256').update(verifier).digest('base64url');
const start=(list=scopes)=>({tenant,state:crypto.randomUUID(),challenge,scopes:list});
const redirect=(route,params={code:'test/code+1'})=>relay.fetch(new Request(callback+'?'+new URLSearchParams({state:route,...params})));
async function begin(list=scopes){
    const pending=start(list);
    const auth=new URL(await client.prepare(pending));
    assert.equal(auth.origin+auth.pathname,'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(auth.searchParams.get('redirect_uri'),callback);
    assert.equal(auth.searchParams.get('scope'),list.join(' '));
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
    assert.equal(auth.searchParams.get('code_challenge'),challenge);
    assert.equal(auth.searchParams.get('access_type'),list.some(s=>edits.includes(s))?'online':'offline');
    for(const value of [receiverSecret,clientSecret,verifier,tenant,pending.state])assert.ok(!auth.href.includes(value));
    const route=auth.searchParams.get('state');
    assert.match(route,/^s1\./);
    const exchange={tenant,scopes:list,state:pending.state,code:'test/code+1',verifier};
    return {route,exchange};
}
try{
    for(const bad of ['https://*.example','http://app.example','https://user@one.example','https://one.example/',
        'https://one.example?next=bad','https://127.0.0.1',relayOrigin]){
        assert.throws(()=>createGoogleReportRelayClient({...clientConfig,origin:bad}),/config_invalid/);
        assert.throws(()=>createGoogleReportRelay({...options,receivers:[{origin:bad,secret:receiverSecret}]}),/config_invalid/);
    }
    for(const invalid of [[],[receivers[0],receivers[0]],[receivers[0],{origin:other,secret:receiverSecret}],
        [{origin,secret:'x'.repeat(43)}],[{origin,secret:'too-short'}]])
        assert.throws(()=>createGoogleReportRelay({...options,receivers:invalid}),/config_invalid/);
    for(const extra of [{origin:'https://unregistered.example'},{receiverSecret:secret()},{origin:other}])
        await reject(createGoogleReportRelayClient({...clientConfig,...extra}).prepare(start()));
    for(const list of [[],['openid'],['https://www.googleapis.com/auth/spreadsheets'],[scopes[0],scopes[0]],edits,[scopes[0],edits[1]]])
        await reject(client.prepare(start(list)));
    const raw=(body,extra={})=>relay.fetch(new Request(relayOrigin+'/google-report/prepare',{method:'POST',
        headers:{authorization:'Bearer '+receiverSecret,'content-type':'application/json',...extra},body:JSON.stringify(body)}));
    for(const extra of [{origin},{cookie:'server=only'},{authorization:''},{'content-type':'text/plain'}])
        assert.equal((await raw({...start(),origin},extra)).status,403);
    for(const extra of [{target:other},{callback:other},{scopes:['openid']},{state:'invalid'},{padding:'x'.repeat(40000)}])
        assert.equal((await raw({...start(),origin,...extra})).status,403);
    relay=createGoogleReportRelay({...options,cipher:noopCipher});
    await reject(client.prepare(start()));
    relay=createGoogleReportRelay(options);
    const {route,exchange}=await begin();
    assert.equal((await redirect(route+'A')).status,403);
    assert.equal((await redirect(route,{code:'test',error:'access_denied'})).status,403);
    assert.equal((await relay.fetch(new Request(callback+'?state='+route+'&state='+route+'&code=duplicate'))).status,403);
    const returned=await redirect(route,{code:exchange.code,next:other,error_description:clientSecret});
    assert.equal(returned.status,303);
    assert.equal(returned.headers.get('referrer-policy'),'no-referrer');
    assert.equal(returned.headers.get('cache-control'),'no-store');
    const target=new URL(returned.headers.get('location'));
    assert.equal(target.origin+target.pathname,origin+'/api/visitors/providers/google/callback');
    assert.deepEqual(Object.fromEntries(target.searchParams),{state:exchange.state,code:exchange.code});
    assert.equal((await redirect(route)).status,403);
    for(const wrong of [{tenant:'other'},{code:'wrong'},{state:crypto.randomUUID()},{verifier:secret()},{scopes:edits.slice(0,1)}])
        await reject(client.exchange({...exchange,...wrong}));
    await reject(otherClient.exchange(exchange));
    assert.equal(tokenCalls,0);
    const race=await Promise.allSettled([client.exchange(exchange),client.exchange(exchange)]);
    assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(tokenCalls,1);
    assert.equal(lastTokenBody.get('code_verifier'),verifier);
    assert.equal(lastTokenBody.get('redirect_uri'),callback);
    const grant=race.find(r=>r.status==='fulfilled').value;
    assert.equal(grant.token,authToken);
    assert.match(grant.refresh,/^g1\./);
    const renew={tenant,refresh:grant.refresh};
    await reject(otherClient.refresh(renew));
    await reject(client.refresh({...renew,tenant:'other'}));
    await reject(client.refresh({...renew,refresh:grant.refresh+'A'}));
    await reject(client.refresh({...renew,refresh:route.replace('s1.','g1.')}));
    assert.equal(tokenCalls,1);
    tokenReply={access_token:authToken,scope:[...scopes].reverse().join(' '),token_type:'Bearer'};
    assert.equal((await client.refresh(renew)).refresh,grant.refresh);
    assert.equal(lastTokenBody.get('refresh_token'),refreshToken);
    tokenReply.scope=edits[0];
    await reject(client.refresh(renew));
    const replacement=secret();
    relay=createGoogleReportRelay({...options,receivers:[{origin,secret:replacement}]});
    await reject(createGoogleReportRelayClient({...clientConfig,receiverSecret:replacement}).refresh(renew));
    await reject(client.refresh(renew));
    relay=createGoogleReportRelay(options);
    const denial=await begin();
    const denied=new URL((await redirect(denial.route,{error:'access_denied',error_description:clientSecret})).headers.get('location'));
    assert.deepEqual(Object.fromEntries(denied.searchParams),{state:denial.exchange.state,error:'access_denied'});
    await reject(client.exchange(denial.exchange));
    for(const scope of edits){
        const creation=await begin([scope]);
        await redirect(creation.route);
        tokenReply={access_token:authToken,scope,token_type:'Bearer',refresh_token:refreshToken};
        assert.deepEqual(await client.exchange(creation.exchange),{token:authToken,refresh:'',scopes:[scope]});
    }
    for(const bad of [tokenReply,{...tokenReply,scope:scopes[0]},new Response(clientSecret,{status:400}),
        Response.redirect('https://other.example'),{...tokenReply,scope:scopes.join(' '),refresh_token:undefined}]){
        const read=await begin();
        await redirect(read.route);
        tokenReply=bad;
        await reject(client.exchange(read.exchange));
        await reject(client.exchange(read.exchange));
    }
    const old=await begin(),late=await begin();
    await redirect(late.route);
    clock+=120001;
    await reject(client.exchange(late.exchange));
    clock+=480000;
    assert.equal((await redirect(old.route)).status,403);
    const rows=await db.query('SELECT key,value FROM _frontbase_oauth_relay');
    for(const row of rows)assert.match(row.value,/^enc:/);
    for(const value of [tenant,origin,receiverSecret,clientSecret,authToken,refreshToken,verifier])assert.ok(!JSON.stringify(rows).includes(value));
    const untrusted=createGoogleReportRelayClient({...clientConfig,fetch:async()=>Response.json({url:other,clientId,state:route})});
    await reject(untrusted.prepare(start()));
    console.log('PASS confidential Google relay, exact receivers, single-use PKCE, read/write separation, expiry and scoped refresh');
}finally{await db.close();}
