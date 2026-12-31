// Run after the backend build. No account, network access or deployed database needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {ProjectPublishing} from '../../packages/backend/dist/api/project-publishing.js';
import {readDeployment,publishedPaths} from './reader.mjs';
const require=createRequire(new URL('../../package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(require.resolve('wrangler'))('miniflare');
const target={host:'example.test',worker:'example',environment:'production',binding:'FB_PUBLISH_EXAMPLE',
    tenant:'example',project:crypto.randomUUID(),engine:crypto.randomUUID(),reservedPaths:['/docs']};
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',host:'127.0.0.1',d1Databases:['DB'],compatibilityDate:'2026-09-07',outboundService:()=>new Response(null,{status:403})}))
try {
const d1=await mf.getD1Database('DB')
const schema=fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8')
const statements=schema.split(/(?=CREATE (?:TABLE|TRIGGER) IF NOT EXISTS)/g).slice(1)
assert.equal(statements.length,6)
for(const statement of statements)await d1.prepare(statement).run()
const scope=target.tenant+':project:'+target.project
const {worker,host,environment,engine}=target
await d1.prepare('INSERT INTO fb_project_target VALUES(1,?,?,?,?,?)').bind(engine,host,scope,environment,worker).run()
const publisher=new ProjectPublishing({query:async()=>[{id:engine}]},{manifest:JSON.stringify([target]),binding:n=>n===target.binding?d1:undefined})
const p={id:crypto.randomUUID(),slug:'hello',name:'Hello',is_public:1,layout_data:'{"root":{},"content":[]}',content_hash:'hash'}
const write=(page,withdraw=false)=>publisher.write(scope,engine,page,new Date().toISOString(),withdraw)
assert.ok(await write(p))
assert.equal((await readDeployment(d1,target,'/hello')).name,p.name)
assert.equal(await write({...p,id:crypto.randomUUID()}),null)
assert.equal(await write({...p,slug:'docs'}),null)
assert.equal(await write({...p,is_public:0}),null)
assert.ok(await write({...p,name:'Updated'}))
assert.equal((await publisher.badges(scope)).size,1)
assert.equal((await readDeployment(d1,target,'/hello')).name,'Updated')
assert.deepEqual(await publishedPaths(d1,target),['/hello'])
assert.ok(await write(p,true))
assert.equal(await readDeployment(d1,target,'/hello'),null)
assert.equal((await d1.prepare('select count(*) n from fb_public_history').first()).n,3)
console.log('PASS isolated workerd D1 insert, read, conflict, reserved URL, private refusal, update, badges, published paths, unpublish, trigger history')
}finally{await mf.dispose()}