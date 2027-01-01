import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { adopt, discover } from './adopt.mjs';
import { publishedPaths, readDeployment } from './reader.mjs';

const target={host:'test.example',worker:'example',engine:crypto.randomUUID(),
  environment:'production',tenant:'sample',project:crypto.randomUUID(),reservedPaths:['/redirect']};
const metadata={
  domain:{hostname:target.host,service:target.worker,environment:target.environment},
  deployments:[{versions:[{percentage:100,version_id:'approved'}]}],
  version:{id:'approved',resources:{bindings:[{type:'d1',name:'DB',id:'database'}]}},
  databaseId:'database',
};
assert.equal(discover(target,metadata).version,'approved');
for(const key of ['host','environment','worker'])assert.throws(()=>discover({...target,[key]:'other'},metadata));
assert.throws(()=>discover(target,{...metadata,databaseId:'other'}));
assert.throws(()=>discover(target,{...metadata,deployments:[]}));

const source={name:'Welcome',slug:'home',tenant_slug:'sample',is_homepage:1,is_published:1,is_public:1,
  layout_data:JSON.stringify({root:{},content:[{type:'Heading',props:{content:'Welcome'}}]})};
const {scope,pages:[page]}=adopt([source],target);
for(const change of [{tenant_slug:'other'},{deleted_at:'gone'},{is_published:0},{is_public:0},{is_homepage:0}]){
  assert.throws(()=>adopt([{...source,...change}],target));
}
assert.throws(()=>adopt([source,source],target));
assert.throws(()=>adopt([source,{...source,is_homepage:0,slug:'redirect'}],target));
assert.notEqual(page.id,adopt([source],{...target,project:crypto.randomUUID()}).pages[0].id);
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
sql.prepare('INSERT INTO fb_project_target VALUES(1,?,?,?,?,?)')
  .run(target.engine,target.host,scope,target.environment,target.worker);
const db={prepare(query){
  const stmt=sql.prepare(query);
  return {bind:(...args)=>({first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})})};
}};
sql.prepare('INSERT INTO fb_public_pages VALUES(?,?,?,?,?,?,?,?)')
  .run(target.engine,target.host,scope,page.id,page.path,page.document,page.hash,page.now);
const read=()=>readDeployment(db,target,'/');
const first=await read();
assert.equal(first.name,'Welcome');
for(const key of ['host','environment','engine','worker']){
  const wrong={...target,[key]:'wrong'};
  assert.equal(await readDeployment(db,wrong,'/'),null);
  assert.deepEqual(await publishedPaths(db,wrong),[]);
}
sql.prepare('UPDATE fb_public_pages SET document=?,hash=? WHERE page_id=?')
  .run(JSON.stringify({...first,name:'Changed'}),'changed',page.id);
assert.equal((await read()).name,'Changed');
sql.prepare('DELETE FROM fb_public_pages WHERE page_id=?').run(page.id);
assert.equal(await read(),null);
assert.deepEqual(await publishedPaths(db,target),[]);
// Replay a known release as a new history entry. Never edit earlier revisions.
sql.prepare(`INSERT INTO fb_public_pages (engine,host,scope,page_id,path,document,hash,published_at)
  SELECT h.engine,h.host,h.scope,h.page_id,h.path,h.document,h.hash,?
    FROM fb_public_history h JOIN fb_project_target t
    ON t.host=h.host AND t.scope=h.scope AND t.engine=h.engine
    WHERE h.revision=? AND h.withdrawn=0 AND h.page_id=?`).run(new Date().toISOString(),1,page.id);
assert.deepEqual(await read(),first);
assert.deepEqual(await publishedPaths(db,target),['/']);
assert.deepEqual(sql.prepare('SELECT withdrawn FROM fb_public_history ORDER BY revision').all().map(r=>r.withdrawn),[0,0,1,0]);
sql.close();
console.log('PASS discovery, adoption, identity, sitemap, update, withdrawal and rollback');
