import assert from 'node:assert/strict';
import test from 'node:test';
import {recovery} from './recovery.mjs';

const origin='https://oauth.frontbase.dev';
const relay=()=>new Response('existing relay',{status:404});

test('only the bare browser return path serves recovery',async()=>{
  const html={headers:{accept:'text/html'}};
  for(const url of [origin+'/?code=abc',origin+'/api/provider-oauth/vercel/callback',origin+'/privacy','https://other.example/']){
    assert.equal(await (await recovery(new Request(url,html),{},relay)).text(),'existing relay');
  }
  assert.equal((await recovery(new Request(origin),{},relay)).status,404);
  const r=await recovery(new Request(origin,html),{},relay);
  assert.ok(r.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
  assert.equal(r.headers.get('referrer-policy'),'no-referrer');
  assert.ok((await r.text()).includes("history.replaceState(null,'','/')"));
});
test('only same-origin recovery POST can use the fixed service binding',async()=>{
  let n=0;
  const env={CLOUD:{async fetch(r){
    n++;assert.equal(r.url,'https://app.frontbase.dev/api/auth/reset-password');
    assert.equal(r.headers.get('cookie'),null);
    assert.equal(r.headers.get('authorization'),null);
    assert.deepEqual(Object.keys(await r.json()),['email','password','token']);
    return Response.json({success:true});
  }}};
  const body=JSON.stringify({email:'owner@example.test',token:'a.b.c',password:'local-test-fixture',url:'https://other.example'});
  const req=(headers={})=>new Request(origin+'/frontbase-recovery',{method:'POST',headers:{origin,'content-type':'application/json','content-length':String(body.length),...headers},body});
  for(const h of [{origin:'https://other.example'},{'content-length':'90000'},{'content-type':'text/plain'}])assert.equal((await recovery(req(h),env,relay)).status,403);
  assert.equal(n,0);
  assert.equal((await recovery(req({cookie:'secret'}),env,relay)).status,204);
  assert.equal(n,1);
});
