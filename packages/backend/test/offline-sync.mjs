import {noteSourceDigest,noteVectorFormat,packNoteVector} from '@frontbase/agent/browser-models';
import assert from 'node:assert/strict';
import {offlineDatabase} from './offline-database.mjs';
import {createApiApp} from '../dist/api/app.js';
import {exportStateBackup} from '../dist/api/backup-restore.js';
import {migrateUp} from '../dist/db/migrations.js';
import {createSecretCipher} from '../dist/db/secret-cipher.js';
import {KeyValueStore} from '../dist/api/store.js';
import {Phase2Store} from '../dist/db/phase2-store.js';
import {AppUserSessions} from '../dist/api/app-user-sessions.js';

const {db, reconnect, dispose} = await offlineDatabase();
try {
await migrateUp(db);
const origin = 'https://workspace.test';
let subject = crypto.randomUUID();
const secret = 'offline-test-session-secret-only-0000';
const cipher = await createSecretCipher(secret);
let ms = Date.parse('2026-12-14T11:00:00Z');
let revoked = false;
const now = () => new Date(ms).toISOString();
const options = {
    makeRunner: () => db,
    resolvePrincipal: async req => ({
        user: req.headers.has('user') ? {id:req.headers.get('user'),role:req.headers.get('role') || 'owner'} : null,
        tenant:req.headers.get('tenant') || '_root',
    }),
    now, sessionSecret:secret,
    externalFetch: async (url, init) => {
        assert.equal(String(url), 'https://id.test/auth/v1/user');
        assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer PRIVATE_TEST_TOKEN');
        return Response.json({id:subject}, {status:revoked ? 401 : 200});
    },
};
const app = await createApiApp(options);
const workspace = '/api/offline/workspace';
const id = crypto.randomUUID(), second = crypto.randomUUID();
const visitor = '/api/offline/visitor/' + id;
const profiles = [id, second].map(id => ({id, name:'Visitor', visitor_instructions:'Hello'}));
const store = new KeyValueStore(db, '_root');
await store.setJson('agent_profiles', profiles, now());
const owner = {user:'owner-account'};
const empty = {changes:[]};
const post = (path, data = empty, headers = owner, target = app, host = origin) =>
    target.fetch(new Request(host + path, {
        method:'POST', headers:{origin, 'sec-fetch-site':'same-origin', 'content-type':'application/json', ...headers},
        body:JSON.stringify(data),
    }));
const change = (key, value, base = 0, kind = 'conversation') =>
    ({op:crypto.randomUUID(), key, kind, value, deleted:value===null, base});
async function json(promise, status = 200) {
    const response = await promise;
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data).slice(0,180));
    if (status !== 200) {
        for (const field of ['storageKey','records','scope','accepted']) assert(!Object.hasOwn(data,field));
        assert.doesNotMatch(JSON.stringify(data), /PRIVATE|TOKEN|app-session/);
    } else assert.match(response.headers.get('Cache-Control'), /no-store/);
    return data;
}

await json(post(workspace, empty, {}), 401);
await json(post(workspace, empty, {...owner, role:'viewer'}), 403);
await json(post(workspace, empty, {...owner, origin:'https://foreign.test'}), 403);
await json(post(workspace, empty, {...owner, origin:'null'}), 403);
await json(post(workspace, empty, {...owner, 'sec-fetch-site':'cross-site'}), 403);
await json(post(workspace, empty, {...owner, 'content-type':'text/plain'}), 415);
await json(post(workspace, {...empty, user:'forged'}), 400);
await json(post(workspace + '?tenant=foreign'), 400);
await json(post(workspace, {changes:[change('bad key', 1)]}), 400);
await json(post(workspace, {changes:[change('c','x'.repeat(140000))]}), 400);
await json(post(workspace, {changes:[change('c','x'.repeat(262144))]}), 413);
await json(post(workspace, {changes:Array.from({length:17},(_,i) => change('x'+i, i))}), 400);
const session = await json(post(workspace));
const {scope, storageKey} = session;
assert.match(scope, /^[0-9a-f]{64}$/);
assert.match(storageKey, /^[0-9a-f]{64}$/);
assert.notEqual(scope, storageKey);
assert.deepEqual(session.records, []);
assert.deepEqual(await json(post(workspace, {scope,changes:[]}, owner, app, 'http://workspace.test')), session);
const first = change('conversation:user-123/chat@1', {body:'PRIVATE_WORKSPACE'});
await json(post(workspace, {changes:[first]}), 409);
const commit = await json(post(workspace, {scope, changes:[first]}));
assert.deepEqual(commit.accepted, [first.op]);
assert.equal(commit.records[0].version, 1);
assert.deepEqual(commit.records[0].value, first.value);
assert.equal(commit.storageKey, storageKey);
assert.equal((await json(post(workspace,{scope, changes:[],cursor:commit.cursor}))).records.length, 0);
for (const foreign of [{user:'another'}, {...owner,tenant:'other'}]) {
    const other = await json(post(workspace, empty, foreign));
    assert.notEqual(other.scope, scope);
    assert.notEqual(other.storageKey, storageKey);
    assert.deepEqual(other.records, []);
    await json(post(workspace, {scope, changes:[first]}, foreign), 409);
}

const contenders = ['one','two'].map(text => change(first.key, text, 1));
const races = await Promise.all(contenders.map(c => json(post(workspace, {scope, changes:[c]}))));
assert.equal(races.flatMap(r => r.accepted).length, 1);
assert.equal(races.flatMap(r => r.conflicts).length, 1);
const replay = await json(post(workspace, {scope, changes:[first]}));
assert.deepEqual(replay.accepted, [first.op]);
assert.equal(replay.records.length, 1);
assert.equal(replay.records[0].version, 2);
assert.deepEqual((await json(post(workspace, {scope, changes:[{...first,value:'different'}]}))).conflicts, [first.op]);
const tombstone = change(first.key, null, 2);
const deleted = await json(post(workspace, {scope, changes:[tombstone],cursor:commit.cursor}));
assert.deepEqual(deleted.records, [{op:tombstone.op,kind:first.kind,key:first.key,value:null,version:3,deleted:true}]);
const rows = await db.query('SELECT * FROM offline_changes WHERE tenant_slug=? AND scope_hash=?', ['_root',scope]);
assert.equal(rows.length, 3);
assert.equal(rows.filter(row => row.encrypted_payload != null).length, 1);
assert.doesNotMatch(JSON.stringify(rows), /PRIVATE_WORKSPACE|conversation:user|owner-account/);
const page1 = Array.from({length:16},(_,i) => change('pref:'+i, 'v'+i, 0, 'preference'));
const {cursor} = await json(post(workspace, {scope, changes:page1, cursor:deleted.cursor}));
const more = await json(post(workspace, {scope, changes:[change('p','x'.repeat(130000),0,'memory'),
    change('q','y'.repeat(130000),0,'memory')], cursor}));
assert.equal(more.more, true);
assert.equal(more.records.length, 1);
const rest = await json(post(workspace, {scope, changes:[],cursor:more.cursor}));
assert.equal(rest.more, false);
assert.equal(rest.records[0].key, 'q');
assert.equal((await json(post(workspace))).records.length, 16);
if (db.dialect === 'postgres') {
    // The operator export API is SQLite-specific. Check durable receipts through a fresh PG connection.
    const receipts = await reconnect().query('SELECT encrypted_payload FROM offline_changes');
    assert.equal(receipts.length,21);
    assert.equal(receipts.filter(r => r.encrypted_payload?.startsWith('enc:')).length,19);
} else {
    const backup = await exportStateBackup(db, now(), true);
    assert.equal(backup.encCounts['offline_changes.encrypted_payload'],19);
    assert.equal(backup.counts.offline_changes,21);
}

await json(post(visitor, empty, {origin:'https://other.test'}), 403);
await json(post(visitor, empty, {'x-project-id':'secondary'}), 404);
await json(post(visitor + '?tenant=other'), 400);
await json(post('/api/offline/visitor/'+crypto.randomUUID()), 404);
const firstVisit = await post(visitor, empty, {});
const header = firstVisit.headers.get('Set-Cookie');
assert.match(header,/^__Host-fb-offline=.+Path=\/; Secure; HttpOnly; SameSite=Strict/);
const cookie = header.split(';')[0];
const guest = await json(firstVisit);
assert(!Object.hasOwn(guest, 'storageKey'));
const submission = change('form:1', {text:'PRIVATE_SUBMISSION'}, 0, 'submission');
const guestData = await json(post(visitor, {scope:guest.scope, changes:[submission]}, {cookie}));
assert.deepEqual(guestData.accepted,[submission.op]);
assert.deepEqual(guestData.records[0].value,submission.value);
assert(!Object.hasOwn(guestData,'storageKey'));
const otherVisitor = await json(post(visitor, empty, {}));
assert.notEqual(otherVisitor.scope,guest.scope);
assert.deepEqual(otherVisitor.records,[]);
await json(post(visitor, {scope:guest.scope,changes:[]}, {}),409);
await json(post(visitor, empty, {cookie:cookie+'broken'}),401);
await json(post(visitor, empty, {cookie:cookie+'; '+cookie}),401);
await json(post(visitor, {scope:guest.scope,changes:[]}, {cookie:cookie+'; __Host-fb-app-session=bad'}),401);
const anotherProfile = await json(post('/api/offline/visitor/'+second, empty, {cookie}));
assert.notEqual(anotherProfile.scope, guest.scope);
assert.equal(anotherProfile.records.length,0);
assert.equal((await json(post(visitor, empty, {...owner,cookie}))).scope, guest.scope);

await store.setJson('project',{usersConfig:{enabled:true,authDataSourceId:'provider'}},now());
await new Phase2Store(db,'_root',cipher).upsertEdgeResource({
    id:'provider',kind:'provider',provider:'supabase',name:'Visitor auth',
    config:JSON.stringify({api_url:'https://id.test',anon_key:'sb_publishable_PUBLIC'}),
},now());
const sessions = new AppUserSessions(db,'_root',cipher);
const signedHandle = await sessions.create('provider','PRIVATE_TEST_TOKEN',ms);
const signed = {cookie:cookie+'; __Host-fb-app-session='+signedHandle.handle};
const user = await json(post(visitor, empty, signed));
assert(!Object.hasOwn(user,'storageKey'));
assert.notEqual(user.scope, guest.scope);
assert.deepEqual(user.records, []);
await json(post(visitor, {scope:guest.scope,changes:[submission]}, signed),409);
const signedRead = {scope:user.scope,changes:[]};
const memory = change('m','PRIVATE_SIGNED_IN_MEMORY',0,'memory');
await json(post(visitor,{scope:user.scope,changes:[memory]}, signed));
assert.equal((await json(post(visitor, signedRead, {authorization:'Bearer PRIVATE_TEST_TOKEN'}))).records[0].value,memory.value);
// Another authenticated session on a new app and database connection.
const peerApp = await createApiApp({...options, makeRunner: reconnect});
const peerSession = await sessions.create('provider','PRIVATE_TEST_TOKEN',ms);
const peer = {cookie:'__Host-fb-app-session='+peerSession.handle};
const initial = await json(post(visitor,empty,peer,peerApp));
assert.equal(initial.scope, user.scope);
assert.equal(initial.records[0].value, memory.value);
const queued = change(memory.key,'PRIVATE_PEER_EDIT',1,'memory');
const edited = change(memory.key,'PRIVATE_FIRST_EDIT',1,'memory');
const conversation = change('chat-a',{body:'PRIVATE_CONVERSATION'});
await json(post(visitor,{scope:user.scope,changes:[edited,conversation]}, signed));
const conflict = await json(post(visitor,{scope:user.scope,changes:[queued]},peer,peerApp));
assert.deepEqual(conflict.conflicts,[queued.op]);
const current = conflict.records.find(row=>row.key===memory.key);
assert.equal(current.value,edited.value);
assert.deepEqual(conflict.records.find(row=>row.key===conversation.key).value,conversation.value);
const reviewed = change(memory.key,queued.value,current.version,'memory');
for (let retry=0; retry<2; retry++) {
    const receipt = await json(post(visitor,{scope:user.scope,changes:[reviewed]},peer,peerApp));
    assert.deepEqual(receipt.accepted,[reviewed.op]);
}
const fromFirst = (await json(post(visitor,signedRead,signed))).records.find(row=>row.key===memory.key);
assert.equal(fromFirst.version,3);
assert.equal(fromFirst.value,queued.value);
const originalSubject = subject;
subject = crypto.randomUUID();
assert.deepEqual((await json(post(visitor,empty,peer,peerApp))).records,[]);
await json(post(visitor,signedRead,peer,peerApp),409);
subject = originalSubject;
await sessions.revoke(peerSession.handle);
await json(post(visitor,signedRead,peer,peerApp),401);
await json(post(visitor, signedRead, {cookie}),409);
assert.deepEqual((await json(post(visitor,empty,{cookie}))).records,guestData.records);
revoked = true;
await json(post(visitor, signedRead, signed),401);
revoked = false;
ms += 16 * 60 * 1000;
await json(post(visitor,signedRead,signed),401);
await json(post(visitor,signedRead,{}),409);
assert.doesNotMatch(JSON.stringify(await db.query('SELECT * FROM offline_changes')),/PRIVATE_/);

const cloud = await createApiApp({...options, cloudMode:true, requestTenant:async () => 'other'});
await json(post(visitor, empty, {cookie}, cloud),404);
await new KeyValueStore(db,'other').setJson('agent_profiles',profiles,now());
const otherSite = await json(post(visitor,empty,{cookie},cloud));
assert.notEqual(otherSite.scope,guest.scope);
assert.deepEqual(otherSite.records,[]);
await json(post(workspace,empty,{...owner,'x-project-id':'unverified'},cloud),403);
// Private vectors are encrypted metadata, never a note revision or a read grant.
assert.equal(session.noteVectorFormat,noteVectorFormat);
const note=change('note-sync',{text:'PRIVATE_note_test'},0,'memory');
const digest=await noteSourceDigest(note.value.text);
const unit=new Float32Array(384);
unit[0]=1;
const embedding=packNoteVector(digest,unit);
const batch=(items,format=noteVectorFormat)=>({scope,changes:[],noteVectors:{format,items}});
const write=batch([{op:note.op,embedding}]);
const pull=batch([{op:note.op}]);
const syncVectors=async data=>(await json(post(workspace,data))).noteVectors;
await json(post(workspace,{scope,changes:[note]}));
const original=(await db.query('SELECT COUNT(*) AS n FROM offline_changes'))[0].n;
for(const data of [{...write,scope:undefined},{...write,changes:[note]},{...write,cursor:'1'},
    batch([{op:note.op},{op:note.op}]),batch(Array.from({length:17},()=>({op:crypto.randomUUID()}))),
    ...['bad','A'.repeat(2048),'!'.repeat(2048),Buffer.alloc(1536,255).toString('base64')].map(data=>
        batch([{op:note.op,embedding:{...embedding,data}}]))])await json(post(workspace,data),400);
assert.deepEqual(await syncVectors(batch([{op:note.op,embedding:{...embedding,digest:'0'.repeat(64)}}])),[]);
assert.deepEqual(await syncVectors(batch([{op:first.op,embedding}])),[]);
assert.deepEqual(await syncVectors(batch(write.noteVectors.items,'previous-model')),[]);
assert.deepEqual(await syncVectors(pull),[]);
assert.deepEqual(await syncVectors(write),write.noteVectors.items);
assert.deepEqual(await syncVectors(write),write.noteVectors.items);
assert.deepEqual(await syncVectors(pull),write.noteVectors.items);
assert.deepEqual(await syncVectors(batch(pull.noteVectors.items,'old-tokenizer')),[]);
assert.equal((await db.query('SELECT COUNT(*) AS n FROM offline_changes'))[0].n,original);
const rowFor=async op=>(await reconnect().query('SELECT * FROM offline_changes WHERE op=?',[op]))[0];
const encrypted=(await rowFor(note.op)).encrypted_embedding;
assert(cipher.isEncrypted(encrypted));
assert(!JSON.stringify(await rowFor(note.op)).includes(digest));
assert(!encrypted.includes(embedding.data));
if(db.dialect!=='postgres')assert.equal((await exportStateBackup(db,now(),true)).encCounts['offline_changes.encrypted_embedding'],1);
await json(post(workspace,pull,{...owner,role:'viewer'}),403);
await json(post(workspace,pull,{}),401);
await json(post(workspace,pull,{user:'account-b'}),409);
await json(post(workspace,pull,{...owner,tenant:'tenant-b'}),409);
await json(post(visitor,{...pull,scope:guest.scope},{cookie}),403);
const otherScope=(await json(post(workspace,empty,{user:'account-b'}))).scope;
assert.deepEqual((await json(post(workspace,{...pull,scope:otherScope},{user:'account-b'}))).noteVectors,[]);
// Simulate a valid ciphertext moved to the wrong operation, then damage it.
const peerNote=change('note-peer',note.value,0,'memory');
await json(post(workspace,{scope,changes:[peerNote]}));
await db.exec('UPDATE offline_changes SET encrypted_embedding=? WHERE op=?',[encrypted,peerNote.op]);
assert.deepEqual(await syncVectors(batch([{op:peerNote.op}])),[]);
await db.exec('UPDATE offline_changes SET encrypted_embedding=? WHERE op=?',['enc:broken',note.op]);
assert.deepEqual(await syncVectors(pull),[]);
assert.deepEqual(await syncVectors(write),write.noteVectors.items);
const revision=change(note.key,{text:'PRIVATE_edited'},1,'memory');
await json(post(workspace,{scope,changes:[revision]}));
assert.deepEqual(await syncVectors(write),[]);
assert.equal((await rowFor(note.op)).encrypted_embedding,null);
assert.deepEqual(await syncVectors(batch([{op:revision.op,embedding}])),[]);
const updated=batch([{op:revision.op,embedding:packNoteVector(await noteSourceDigest(revision.value.text),unit)}]);
assert.deepEqual(await syncVectors(updated),updated.noteVectors.items);
await json(post(workspace,{scope,changes:[change(note.key,null,2,'memory')]}));
assert.deepEqual(await syncVectors(updated),[]);
assert.equal((await rowFor(revision.op)).encrypted_embedding,null);
console.log('Private note vector API passed. Scope, role, visitor, model, replay, encryption, damage, source revision and deletion.');
await db.exec('INSERT INTO rate_limit_counters (bucket_key, window_start, count) VALUES (?,?,?) ON CONFLICT(bucket_key) DO UPDATE SET count=excluded.count,window_start=excluded.window_start',
    ['rl:offline-sync:'+scope, now(), 120]);
await json(post(workspace),429);
console.log('Offline sync passed. Atomic writes, replay, encrypted records, paging, origin, rate and size gates, isolated workspace, guest, profile, site and verified app-user sessions.');
} finally { await dispose(); }
