import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dispatch } from './managed.mjs';
import { starter } from './site.mjs';

function fixture(){
  const sql=new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url),'utf8'));
  const DB={prepare(query){
    const stmt=sql.prepare(query);
    let args=[];
    return {bind(...params){args=params;return this},first:()=>stmt.get(...args),
      run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)})};
  }};
  let draft;
  const CLOUD={async fetch(request){
    const path=new URL(request.url).pathname;
    const auth=request.headers.get('cookie');
    assert.equal(request.headers.has('x-project-id'),false);
    assert.equal(request.headers.has('authorization'),false);
    const master=auth==='frontbase_session=operator';
    const owner=auth==='frontbase_session=rootowner';
    if(path==='/api/auth/me')return Response.json({user:{tenant_slug:master||owner?'_root':'other',is_master:master,role:master?'master':'owner'}});
    assert.ok(master||owner);
    assert.equal(path,'/api/pages/');
    if(request.method==='POST'){
      assert.ok(!draft);
      draft={...await request.json(),id:'root-page',updatedAt:'t1'};
      assert.equal(draft.isPublic,false);
      return Response.json({data:draft});
    }
    return Response.json({data:draft?[draft]:[]});
  }};
  const origin='https://app.frontbase.dev';
  const call=(path,body,session='operator',headers={})=>dispatch(new Request(origin+'/api/platform-site/'+path,{
    method:body?'POST':'GET',headers:{origin,'content-type':'application/json',cookie:'frontbase_session='+session,...headers},
    body:body?JSON.stringify(body):undefined,
  }),{DB,CLOUD},()=>new Response('legacy'));
  const visit=(path='/',host='frontbase.dev')=>dispatch(new Request('https://'+host+path),{DB,CLOUD},()=>new Response('legacy'));
  return {call,visit,page:()=>draft};
}

test('server checks role, host, origin, method and default project on every action',async()=>{
  const {call,visit}=fixture();
  for(const name of ['status','open','preview','publish','restore','legacy']){
    assert.equal((await call(name,name==='status'?undefined:{revision:0},'tenant')).status,403);
    assert.equal((await call(name,{revision:0},'operator',{origin:'https://other.frontbase.app'})).status,403);
    assert.equal((await call(name,undefined,'operator',{'x-project-id':'other'})).status,403);
    assert.equal((await call(name,undefined,'operator',{cookie:''})).status,403);
  }
  assert.equal((await call('status',undefined,'rootowner')).status,200);
  assert.equal(await (await visit('/api/platform-site/status')).text(),'legacy');
});

test('draft, preview, explicit promotion, stale conflicts, rollback and legacy switch',async()=>{
  const {call,visit,page}=fixture();
  assert.equal((await (await call('status')).json()).revision,0);
  const {id}=await (await call('open',{revision:0})).json();
  assert.equal((await (await call('open',{revision:0})).json()).id,id);
  assert.equal(page().layoutData.content.length,starter.length);
  page().layoutData.content[0].props.content='Private title <script>alert(0)</script>';
  const req={revision:0,id};
  assert.equal((await call('preview',{...req,id:'other'})).status,403);
  const {html,updatedAt}=await (await call('preview',req)).json();
  assert.ok(html.includes('Private title &lt;script&gt;'));
  assert.ok(!(await (await visit()).text()).includes('Private title'));
  assert.equal((await call('publish',{...req,updatedAt:'stale'})).status,409);
  assert.equal((await call('publish',{...req,updatedAt})).status,200);
  assert.equal((await call('publish',{...req,updatedAt})).status,409);
  assert.ok((await (await visit()).text()).includes('Private title'));
  assert.equal((await call('legacy',{revision:1})).status,200);
  assert.equal(await (await visit()).text(),'legacy');
  assert.equal((await call('restore',{revision:2,id:1})).status,200);
  assert.equal((await call('restore',{revision:3,id:0})).status,200);
  assert.ok(!(await (await visit()).text()).includes('Private title'));
  page().layoutData.content.push({type:'Code'});
  assert.equal((await call('preview',{revision:4,id})).status,422);
});

test('preserves existing paths and canonicalizes www',async()=>{
  const {visit}=fixture();
  assert.equal(await (await visit('/enterprise')).text(),'legacy');
  assert.equal((await visit('/docs?test=1','www.frontbase.dev')).headers.get('location'),'https://frontbase.dev/docs?test=1');
  for(const path of ['/','/pricing','/terms','/privacy','/robots.txt','/sitemap.xml','/frontbase-card.svg']) assert.equal((await visit(path)).status,200);
  for(const [path,suffix] of [['/support','?view=help'],['/changelog','?view=changes'],['/roadmap','']]){
    const r=await visit(path);
    assert.equal(r.status,302);
    assert.equal(r.headers.get('location'),'https://app.frontbase.dev/admin/product-updates'+suffix);
  }
  for(const path of ['/docs','/source','/self-host']) assert.match((await visit(path)).headers.get('location'),/^https:\/\/github.com\/drmoyassine\/frontbase-framework/);
});
