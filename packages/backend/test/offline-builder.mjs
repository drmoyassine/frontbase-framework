import assert from 'node:assert/strict';
import {offlineDatabase} from './offline-database.mjs';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';

const {db, dispose} = await offlineDatabase();
try {
await migrateUp(db);
let when = Date.parse('2026-12-14T08:00:00Z');
let identity = { user: { id:'owner-a', role:'owner' }, tenant:'_root' };
const app = await createApiApp({
    makeRunner: () => db, resolvePrincipal: async () => identity,
    sessionSecret:'offline-builder-testing-only-123456789', now: () => new Date(when).toISOString(),
});
const account = {'X-Frontbase-Draft-Account':encodeURIComponent(JSON.stringify(['_root','owner-a']))};
const origin = 'https://workspace.test';
async function send(method, pageId, headers, data, expected) {
    const result = await app.fetch(new Request(origin + '/api/pages/' + (pageId ? pageId + '/' : ''), {
        method, headers: { origin, 'sec-fetch-site':'same-origin', 'content-type':'application/json', ...headers },
        body: data ? JSON.stringify(data) : undefined,
    }));
    const body = await result.json();
    assert.equal(result.status, expected, JSON.stringify(body).slice(0,180));
    return body.data;
}
const initial = await send('POST','',account,{name:'Test page',slug:'offline-test',layoutData:{root:{},content:[]}},201);
assert.equal(initial.isPublic,true);
const copy = await send('POST','',account,{name:'Private copy',slug:'offline-private',isPublic:false},201);
assert.equal(copy.isPublic,false);
assert.equal((await send('GET','',account,undefined,200)).find(row=>row.id===copy.id)?.isPublic,false);
const id = initial.id;
const base = { ...account, 'X-Frontbase-Draft-Updated': initial.updatedAt, 'If-Match': '"' + initial.contentHash + '"' };
when += 5000;
const remote = await send('PUT',id,{}, { title:'Online title' },200);
assert.equal(remote.contentHash,initial.contentHash,'A metadata-only edit leaves the layout hash unchanged');
assert.notEqual(remote.updatedAt,initial.updatedAt);
await send('PUT',id,account,{ title:'Missing revision' },409);
await send('PUT',id,base,{ title:'Stale draft' },409);
const fresh = { ...base, 'X-Frontbase-Draft-Updated':remote.updatedAt };
for (const [tenant,userId,role] of [['_root','owner-b','owner'], ['other','owner-a','owner'], ['_root','owner-a','viewer']]) {
    identity = { tenant, user:{id:userId,role} };
    await send('GET','',account,undefined,403);
    await send('PUT',id,fresh,{ title:'Forbidden' },403);
    await send('POST','',account,{name:'Forbidden',slug:'forbidden'},403);
}
identity = {tenant:'_root',user:null};
await send('PUT',id,fresh,{title:'Anonymous'},401);
identity = {tenant:'_root',user:{id:'owner-a',role:'owner'}};
const rows = await send('GET','',account,undefined,200);
assert.equal(rows.find(row => row.id === id).title,'Online title');
assert(!rows.some(row => row.slug === 'forbidden'));
const local = { root:{}, content:[{id:'hello',type:'Heading',props:{text:'Offline edit'}}] };
when += 5000;
const saved = await send('PUT',id,fresh,{layoutData:local},200);
assert.deepEqual(saved.layoutData,local);
assert.equal(saved.title,'Online title');
await send('PUT',id,fresh,{title:'Duplicate'},409);
console.log('Offline builder API passed account, role, tenant, login, metadata and layout revision checks.');
} finally { await dispose(); }
