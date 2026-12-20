// Run after building @frontbase/backend. One in-memory PGlite worker-compatible
// connection, one SQLite deployment and a second writer using the server API.
import './offline-cache.mjs';
import {createHash} from 'node:crypto';
import {miniLMAssets,noteSourceDigest,noteVectorFormat} from '../../agent/dist/browser-models.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { sqliteRunner } from '../../edge-infra/dist/index.js';
import { conversationRecord, offlineMemory, verificationOutbox } from '../../agent/dist/control-plane/index.js';
import { migrateUp } from '../../backend/dist/db/migrations.js';
import { createSecretCipher } from '../../backend/dist/db/secret-cipher.js';
import { OfflineStore as Server, offlineSigner, offlineRequest, maxBatchBytes } from '../../backend/dist/api/offline-store.js';

// Compile the real browser store in memory, including its constructor properties.
const {buildSync,transformSync} = createRequire(new URL('../../console/package.json', import.meta.url))('esbuild');
const code = buildSync({entryPoints:[fileURLToPath(new URL('../src/offline/store.ts',import.meta.url))],
    bundle:true, platform:'browser',format:'esm',target:'es2022',write:false}).outputFiles[0].text;
const {OfflineStore, tables} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const db = sqliteRunner(':memory:');
await migrateUp(db);
const secret = 'offline-replication-local-test-secret';
const sign = offlineSigner(secret);
const tenant = 'replication-test';
const scope = await sign('offline-scope-v1', tenant, 'workspace', 'owner');
const server = new Server(db, await createSecretCipher(secret), sign, tenant, scope);
const serverPage = (changes = [], cursor = '') => {
    const request = {scope, changes, cursor};
    assert(Buffer.byteLength(JSON.stringify(request)) <= maxBatchBytes);
    return server.sync(offlineRequest.parse(request), new Date().toISOString());
};
const edit = (kind,key,value,base=0) => ({kind,key,value,base,op:crypto.randomUUID(),deleted:value===null});
const serverRows = async () => Number((await db.query(
    'SELECT COUNT(*) AS n FROM offline_changes WHERE tenant_slug=? AND scope_hash=?', [tenant,scope]))[0].n);

const pg = await PGlite.create({extensions:{vector}});
let closed;
const connection = {
    query:pg.query.bind(pg), transaction:pg.transaction.bind(pg),
    close() { closed=pg.close(); return closed; },
};
const codec = {async seal(_,value){return JSON.stringify(value)}, async unseal(_,body){return JSON.parse(body)}};
const exchanges = [];
let afterCommit;
const client = new OfflineStore(scope, connection, codec, async (changes, cursor) => {
    const page = await serverPage(changes, cursor);
    assert.equal(page.scope, scope);
    assert(page.records.length <= 16);
    assert(Buffer.byteLength(JSON.stringify(page)) <= maxBatchBytes);
    exchanges.push({cursor, count:changes.length, next:page.cursor, returned:page.records.length, more:page.more});
    if (afterCommit) {
        const hook = afterCommit;
        afterCommit = undefined;
        await hook(changes, page);
    }
    return page;
});

try {
    await pg.exec(tables);
    // Device-only verification references survive a reconnect, never
    // enter the ordinary sync channel and carry no client verdict.
    const run=crypto.randomUUID(),hint={rule:'postcondition',id:crypto.randomUUID()};
    const queue=verificationOutbox(client,run);
    await queue.capture({...hint,result:'passed',ticket:'unauthorized'});
    await queue.capture(hint);
    const restarted=verificationOutbox(client,run);
    assert.deepEqual(await verificationOutbox(client,crypto.randomUUID()).replay(()=>assert.fail()),{accepted:0,remaining:0});
    await assert.rejects(restarted.replay(async()=>{throw Error('offline')}),/offline/);
    assert.deepEqual(await restarted.replay(async h=>{assert.deepEqual(h,hint);return 'pending';}),{accepted:0,remaining:1});
    assert.deepEqual(await restarted.replay(async()=> 'accepted'),{accepted:1,remaining:0});
    assert.deepEqual(await queue.replay(()=>assert.fail()),{accepted:0,remaining:0});
    assert.equal((await client.listLocal('verify:')).length,0);
    assert.equal(exchanges.length,0);

    // Existing corruption tests use a plaintext codec. Use the production
    // AES-GCM codec for shared-memory rows, without changing those fixtures.
    const bundle=buildSync({stdin:{contents:"export {encryptedCodec} from './client.ts'",
        resolveDir:fileURLToPath(new URL('../src/offline',import.meta.url)),loader:'ts'},
        bundle:true,platform:'browser',format:'esm',target:'es2022',write:false}).outputFiles[0].text;
    const {encryptedCodec}=await import('data:text/javascript;base64,'+Buffer.from(bundle).toString('base64'));
    const deviceKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const protectedStore=new OfflineStore(scope,connection,encryptedCodec(deviceKey),async()=>assert.fail(),undefined,true);
    const permit={slot:'1'.repeat(64),seal:'2'.repeat(64),expires:Date.now()+60000,writable:true};
    let logged=true;
    const bound=()=>offlineMemory(protectedStore,permit,()=>logged);
    const lease=bound();
    const pending={key:'reference',base:3,op:crypto.randomUUID(),value:{kind:'fact',text:'Private pending value'}};
    const exchange={slot:permit.slot,seal:permit.seal,load:async key=>({key,kind:'note',version:3,text:'Private current value'})};
    await lease.refresh(pending.key,exchange);
    assert.equal((await bound().read(pending.key)).text,'Private current value');
    assert(await lease.queue(pending));
    assert.equal(await bound().read(pending.key),null);
    assert.equal(await lease.queue(pending),false);
    assert.equal(await client.pending(),0);
    assert.equal(exchanges.length,0);
    const rows=await pg.query('SELECT * FROM device_items');
    assert(!/Private pending value|reference/.test(JSON.stringify(rows.rows)));
    await assert.rejects(lease.replay({...exchange,save:async()=>{throw Error('disconnected')}}));
    assert.deepEqual((await bound().replay({...exchange,save:async()=> 'conflict'})).conflicts,[pending.op]);
    assert.equal((await bound().replay({...exchange,save:async e=>{assert.deepEqual(e,pending);return 'accepted'}})).accepted,1);
    assert(await lease.queue({...pending,op:crypto.randomUUID(),value:null}));
    assert.equal(await lease.refresh(pending.key,exchange),null);
    assert.equal(await bound().read(pending.key),null);
    assert((await lease.replay({...exchange,save:async()=> 'denied'})).denied);
    assert.equal((await protectedStore.listLocal('memory-device:')).length,0);
    const actor=bound();
    await actor.refresh('reference',exchange);
    assert.equal(await offlineMemory(protectedStore,{...permit,expires:Date.now()-1},()=>true).read('reference'),null);
    logged=false;
    assert.equal(await actor.read('reference'),null);
    logged=true;
    assert.equal(await actor.read('reference'),null);
    await actor.revoke();
    assert.equal(exchanges.length,0);

    {
        // Connect the actual encrypted device adapter to the signed host on SQLite.
        // Another device can edit the same record but never use the first permit.
        const {memoryBridge}=await import('../../backend/dist/api/memory-bridge.js');
        const bridge=await memoryBridge(db,crypto.randomUUID());
        const scopeRow={tenant,workspace:'default',space:'shared',preset:'record',source:'work',entity:'task',record:'case-1'};
        const agent={id:'coordinator',revision:'4'};
        let subject='operator',allowed=true,enrollment='revision1';
        const resolve=async()=>{
            const actor={kind:'user',issuer:'local',id:subject};
            const grant={access:'write',destinations:['browser'],scope:scopeRow};
            return {scope:scopeRow,actor,agent,actorGrant:{...grant,actor},agentGrant:allowed?{...grant,agent}:null};
        };
        const firstDevice=async()=>({id:'device1',generation:enrollment});
        const otherDevice=async()=>({id:'device2',generation:enrollment});
        // A remote browser can lag the issuing host even on a fast connection.
        const now=Date.now;
        const issuedAt=now();
        let firstPermit;
        try {
            Date.now=()=>issuedAt;
            firstPermit=await bridge.issue(resolve,firstDevice);
            const explicit=await bridge.issue(resolve,firstDevice,issuedAt+900000);
            assert.equal(explicit.expires,issuedAt+900000);
            assert.equal(await bridge.issue(resolve,firstDevice,issuedAt+900001),null);
            Date.now=()=>issuedAt-500;
            assert.doesNotThrow(()=>offlineMemory(protectedStore,firstPermit,()=>true));
            assert.throws(()=>offlineMemory(protectedStore,explicit,()=>true),/Invalid expiry/);
            assert.equal(firstPermit.expires,issuedAt+840000);
        } finally {
            Date.now=now;
        }
        const online=bridge.exchange(resolve,firstDevice,firstPermit);
        const other=bridge.exchange(resolve,otherDevice,await bridge.issue(resolve,otherDevice));
        const reopen=()=>offlineMemory(protectedStore,firstPermit,()=>subject==='operator');
        const change=(base,text)=>({op:crypto.randomUUID(),key:'status',base,value:text?{kind:'fact',text}:null});
        const add=change(0,'On hold');
        assert(await reopen().queue(add));
        assert.equal(await bridge.exchange(resolve,otherDevice,firstPermit).save(add),'denied');
        await assert.rejects(reopen().replay({...online,save:async edit=>{
            assert.equal(await online.save(edit),'accepted');throw Error('No acknowledgement');
        }}),/acknowledgement/);
        assert.equal((await reopen().replay(online)).accepted,1);
        assert.equal((await reopen().refresh('status',online)).version,1);
        const revise=change(1,'Dispatched');
        assert(await reopen().queue(revise));
        assert.equal(await other.save(change(1,'Deferred')),'accepted');
        assert.deepEqual((await reopen().replay(online)).conflicts,[revise.op]);
        assert.equal((await other.load('status')).text,'Deferred');
        await reopen().discard(revise.op);
        assert.equal((await reopen().refresh('status',online)).text,'Deferred');
        assert(await reopen().queue(change(2,null)));
        assert.equal((await reopen().replay(online)).accepted,1);
        assert.equal(await other.load('status'),null);
        const locked=reopen();
        assert(await locked.queue(change(0,'Not permitted')));
        subject='different';
        assert.equal(await online.load('status'),'denied');
        assert.equal(await locked.read('status'),null);
        subject='operator';
        enrollment='revision2';
        assert.equal((await reopen().replay(online)).denied,true);
        assert.equal((await protectedStore.listLocal('memory-device:')).length,0);
        const expiring=await bridge.issue(resolve,firstDevice,Date.now()+800);
        const briefly=offlineMemory(protectedStore,expiring,()=>true);
        const valid=bridge.exchange(resolve,firstDevice,expiring);
        const temporary={...change(0,'Temporary'),key:'expires'};
        assert.equal(await valid.save(temporary),'accepted');
        assert.equal((await briefly.refresh('expires',valid)).text,'Temporary');
        const queued={...change(0,'Still offline'),key:'draft'};
        assert(await briefly.queue(queued));
        await new Promise(done=>setTimeout(done,820));
        assert.equal(await briefly.read('expires'),null);
        assert.equal(await valid.load('expires'),'denied');
        assert.equal((await briefly.replay(valid)).denied,true);
        // Expiry pauses encrypted edits. A different record, account or
        // enrollment cannot see or deliver the draft, even from the same store.
        for(const [swap,restore] of [
            [()=>subject='different',()=>subject='operator'],
            [()=>enrollment='new',()=>enrollment='revision2'],
            [()=>scopeRow.record='case-2',()=>scopeRow.record='case-1'],
            [()=>agent.revision='5',()=>agent.revision='4'],
        ]){
            swap();
            const wrong=await bridge.issue(resolve,firstDevice);
            assert.notEqual(wrong.slot,expiring.slot);
            const wrongSession=offlineMemory(protectedStore,wrong,()=>true);
            assert.equal((await wrongSession.replay(bridge.exchange(resolve,firstDevice,wrong))).accepted,0);
            restore();
        }
        const renewed=await bridge.issue(resolve,firstDevice);
        assert.equal(renewed.slot,expiring.slot);
        const after=offlineMemory(protectedStore,renewed,()=>true);
        assert.equal(await after.read('expires'),null);
        assert.equal((await after.replay(valid)).denied,true);
        const fresh=bridge.exchange(resolve,firstDevice,renewed);
        assert.equal((await after.replay(fresh)).accepted,1);
        assert.equal((await fresh.load('draft')).text,'Still offline');
        assert.equal((await after.replay(fresh)).accepted,0);
        assert.equal((await after.refresh('expires',fresh)).text,'Temporary');
        const revoked=await bridge.issue(resolve,firstDevice);
        const deny=bridge.exchange(resolve,firstDevice,revoked);
        const cache=offlineMemory(protectedStore,revoked,()=>true);
        await cache.refresh('expires',deny);
        allowed=false;
        assert.equal(await cache.refresh('expires',deny),null);
        assert.equal((await protectedStore.listLocal('memory-device:')).length,0);
        assert.equal(exchanges.length,0);
    }

    // Lose the response *after* the server commits. Another edit is already
    // pending when the same client reconnects and retries its first mutation.
    const question={id:'u1',role:'user',time:10,content:'Budget: GBP 17000.'};
    const original = conversationRecord('nano',10,[question]);
    const updated = conversationRecord('nano',11,[question,
        {id:'a1',role:'assistant',content:'Noted.',time:11,replyTo:'u1',outcome:'ok'}]);
    assert.equal(original.episodes[0].status,'interrupted');
    assert.equal(updated.episodes[0].status,'answered');
    assert.equal(updated.episodes[0].sources.budget,question.id);
    let first;
    await client.put('conversation','thread:1',original);
    afterCommit = async (batch, page) => {
        first = batch[0];
        assert.deepEqual(page.accepted,[first.op]);
        await client.put('conversation','thread:1',updated);
        throw Error('lost acknowledgement');
    };
    await assert.rejects(client.sync(), /lost acknowledgement/);
    assert.equal(await serverRows(),1);
    assert.equal(client.verified,false);
    assert.equal(await client.pending(),1);
    assert.deepEqual(await client.get('conversation','thread:1'),updated);
    afterCommit = async (batch,page) => {
        assert.deepEqual(batch,[first]);
        assert.deepEqual(page.accepted,[first.op]);
        assert.equal(await serverRows(),1);
    };
    await client.sync();
    assert.equal(client.verified,true);
    assert.equal(await client.pending(),0);
    assert.equal(await serverRows(),2);
    assert.deepEqual(await client.conflicts(),[]);
    const latest = (await serverPage()).records[0];
    assert.deepEqual(latest.value,updated);
    assert.equal(latest.version,2);
    assert.deepEqual((await serverPage([first])).accepted,[first.op]);
    assert.deepEqual((await serverPage([{...first,value:{text:'forged'}}])).conflicts,[first.op]);
    assert.equal(await serverRows(),2);

    // The second writer wins a stale-base collision. Preserve the local edit
    // for review, then explicitly keep it as a new revision above the winner.
    const mine = {name:'local'};
    const theirs = {name:'remote'};
    await client.put('memory','topic',mine);
    await serverPage([edit('memory','topic',theirs)]);
    await client.sync();
    assert.deepEqual(await client.get('memory','topic'),theirs);
    const conflicts = await client.conflicts();
    assert.equal(conflicts.length,1);
    assert.deepEqual(conflicts[0].value,mine);
    assert.equal(await client.get('memory','topic','recall'),undefined);
    assert.equal((await client.list('memory','recall')).some(row=>row.key==='topic'),false);
    assert.equal(await client.replaceNote('topic',theirs,null),false);
    await client.resolve(conflicts[0].op,'keep-local');
    await client.sync();
    const winner = (await serverPage()).records.find(record=>record.key==='topic');
    assert.deepEqual(winner.value,mine);
    assert.equal(winner.version,2);
    assert.deepEqual(await client.conflicts(),[]);

    // A remote tombstone must arrive via the existing cursor and cannot be
    // resurrected by a stale offline edit. Test the opposite resolution too.
    const beforeDelete = exchanges.at(-1).next;
    await client.put('memory','topic',{name:'pending offline'});
    const tombstone = edit('memory','topic',null,2);
    const removed = await serverPage([tombstone],beforeDelete);
    assert.deepEqual(removed.records.map(row=>[row.key,row.deleted,row.version]),[['topic',true,3]]);
    await client.sync();
    assert.equal(exchanges.at(-1).cursor,beforeDelete);
    assert.equal(await client.get('memory','topic'),undefined);
    const [collision] = await client.conflicts();
    assert.deepEqual(collision.value,{name:'pending offline'});
    await client.resolve(collision.op,'keep-server');
    await client.sync();
    assert.deepEqual(await client.conflicts(),[]);
    assert.equal(exchanges.at(-1).returned,0);
    assert.equal(exchanges.at(-1).next,removed.cursor);
    await client.remove('conversation','thread:1');
    await client.sync();
    assert.equal((await serverPage([],removed.cursor)).records[0].deleted,true);

    // Note replacement compares what the editor actually opened. A stale
    // tab must not remove a correction or bring back a deleted entry.
    const initialNote={text:'Assembly guide 4',time:1};
    const updatedNote={text:'Assembly guide 5',time:2,expiresAt:3,previous:initialNote};
    await client.put('memory','revision',initialNote);
    await client.sync();
    const winners=await Promise.all([updatedNote,{text:'Competing guide',time:4}].map(row=>
        client.replaceNote('revision',initialNote,row)));
    assert.equal(winners.filter(Boolean).length,1);
    const winningNote=winners[0]?updatedNote:{text:'Competing guide',time:4};
    await client.sync();
    assert.deepEqual(await client.get('memory','revision'),winningNote);
    assert.equal(await client.replaceNote('revision',initialNote,null),false);
    assert.equal(await client.replaceNote('revision',winningNote,null),true);
    await client.sync();
    assert.equal(await client.get('memory','revision'),undefined);
    assert.equal(await client.replaceNote('revision',winningNote,initialNote),false);

    // Both record count and total encoded bytes constrain a push. Large
    // values also exercise the unsent remainder of an in-flight snapshot.
    exchanges.length = 0;
    for (let i=0;i<19;i++) await client.put('preference','p:'+i,{i});
    await client.sync();
    assert.deepEqual(exchanges.map(row=>row.count),[16,3]);
    assert.equal((await client.list('preference')).length,19);
    exchanges.length = 0;
    for (let i=0;i<3;i++) await client.put('memory','large:'+i,{text:'x'.repeat(100*1024)});
    await client.sync();
    assert.deepEqual(exchanges.map(row=>row.count),[2,1]);
    assert.equal(await client.pending(),0);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM sending')).rows[0].n,0);

    // An independent writer creates more than one incremental page without
    // changing the client database. Pull until more=false and advance once.
    const foreign = Array.from({length:21},(_,i)=>edit('memory','remote:'+i,{i}));
    await serverPage(foreign.slice(0,16));
    // A manual flush already drained the last local write. Let its 650 ms
    // timer expire between the two remote writes. No extra pull should run.
    await new Promise(resolve=>setTimeout(resolve,850));
    assert.deepEqual(exchanges.map(row=>row.count),[2,1]);
    await serverPage(foreign.slice(16));
    exchanges.length = 0;
    await client.sync();
    assert.deepEqual(exchanges.map(row=>[row.returned,row.more]),[[16,true],[5,false]]);
    assert.equal(exchanges[1].cursor,exchanges[0].next);
    assert.equal((await client.list('memory')).filter(row=>row.key.startsWith('remote:')).length,21);
    await client.sync();
    assert.equal(exchanges.at(-1).returned,0);
    assert.equal(exchanges.at(-1).next,exchanges[1].next);

    // The best cosine match has no grant. Filter before limiting results.
    const embedding = (a,b) => { const v=new Float32Array(384); v[0]=a; v[1]=b; return v; };
    const query = embedding(1,0);
    await client.indexVectors([
        {category:'tool',digest:'denied',value:query},
        {category:'tool',digest:'permitted',value:embedding(.8,.6)},
        {category:'tool',digest:'unrelated',value:embedding(0,1)},
    ]);
    const found = await client.nearest(query,['unrelated','permitted'],1);
    assert.deepEqual(found.map(row=>row.digest),['permitted']);
    assert(Math.abs(found[0].similarity-.8)<.0001);
    assert.deepEqual(await client.nearest(query,[]),[]);
    assert.deepEqual((await client.vectors(['permitted'])).permitted,embedding(.8,.6));

    const module = transformSync(await readFile(new URL('../src/offline/records.ts',import.meta.url),'utf8'),
        {loader:'ts',format:'esm',target:'es2022'});
    const {offlineCollection} = await import('data:text/javascript;base64,' + Buffer.from(module.code).toString('base64'));
    const notes=offlineCollection(client,'notebook');
    const other=offlineCollection(client,'other');
    assert.throws(()=>offlineCollection(client,'../bad'));
    await assert.rejects(notes.put('item',{password:'do not store'}));
    await assert.rejects(notes.put('item',{nested:{a:1}}));
    await notes.put('item',{progress:'started'});
    await notes.sync();
    assert.deepEqual(await notes.list(),[{id:'item',fields:{progress:'started'}}]);
    assert.deepEqual(await other.list(),[]);
    await serverPage([edit('record','notebook:item',{progress:'remote'},1)]);
    await notes.put('item',{progress:'local'});
    await notes.sync();
    const [issue]=await notes.conflicts();
    assert.equal(issue.local.progress,'local');
    assert.equal((await notes.get('item')).progress,'remote');
    await assert.rejects(other.resolve(issue.op,'keep-server'));
    await notes.resolve(issue.op,'keep-local');
    await notes.sync();
    assert.equal((await notes.get('item')).progress,'local');
    await notes.remove('item');
    await notes.sync();
    assert.equal(await notes.get('item'),undefined);

    // Reject invalid JSON before journaling it, so no poison record can
    // repeatedly block the entire queue.
    const count = exchanges.length;
    let deep = 0;
    for(let i=0;i<33;i++) deep={next:deep};
    for(const invalid of [JSON.parse('{"__proto__":{"bad":true}}'), deep])
        await assert.rejects(client.put('memory','bad',invalid));
    assert.equal(await client.get('memory','bad'),undefined);
    assert.equal(await client.pending(),0);
    assert.equal(exchanges.length,count);
    // Intentional test codec above is plaintext to allow exact corruption and
    // model-change probes. The browser test uses the actual workspace AES key.
    assert.throws(()=>client.enableNoteVectors(),/Protected workspace/);
    const key='revision:vector';
    let enabled=false,drop=false,hook,requests=0;
    const device=new OfflineStore(scope,{...connection,close:async()=>{}},codec,async(changes,cursor,noteVectors)=>{
        if(!noteVectors){
            const page=await serverPage(changes,cursor);
            return enabled?{...page,noteVectorFormat}:page;
        }
        requests++;
        assert(enabled);
        const page=await server.sync(offlineRequest.parse({scope,changes,cursor,noteVectors}),new Date().toISOString());
        if(hook)await hook(page);
        if(drop)throw Error('simulated lost vector acknowledgement');
        return page;
    },undefined,true);
    try{
        device.enableNoteVectors();
        const text='Device A only';
        const digest=await noteSourceDigest(text);
        // A storage protocol bump must not reorder the partially filled index.
        assert.equal(digest,createHash('sha256').update(JSON.stringify(['v1',miniLMAssets.encoder.sha256,
            miniLMAssets.tokenizer.sha256,'private-note','',text])).digest('hex'));
        await device.put('memory',key,{text});
        await device.saveNoteVectors([{key,digest,vector:query}]);
        await device.sync();
        assert.equal(requests,0,'old server must receive only notes');
        const cursor=async()=> (await pg.query('SELECT position FROM checkpoints')).rows[0].position;
        const before=await cursor();
        const count=await serverRows();
        enabled=true;
        drop=true;
        await device.sync();
        assert(device.verified);
        assert.equal(await device.pending(),0);
        drop=false;
        await device.sync();
        assert.equal(await serverRows(),count);
        assert.equal(await cursor(),before);
        assert.deepEqual((await device.readNoteVectors([key])).get(key).vector,query);
        const saved=async()=> (await pg.query("SELECT note_vector,vector_dirty FROM replicated WHERE kind='memory' AND id=$1",[key])).rows[0];
        assert.equal((await saved()).vector_dirty,false);
        assert.equal((await device.vectors([digest]))[digest],undefined);
        const stale=JSON.parse((await saved()).note_vector);
        stale.format='retired-tokenizer';
        await pg.query('UPDATE replicated SET note_vector=$1 WHERE id=$2',[JSON.stringify(stale),key]);
        assert.equal((await device.readNoteVectors([key])).size,0);
        await pg.query('UPDATE replicated SET note_vector=NULL WHERE id=$1',[key]);
        // Ensure a read of the correct server revision races a local edit.
        await pg.query("UPDATE replicated SET vector_dirty=false WHERE kind='memory'");
        let raced=false;
        hook=async page=>{
            if(!page.noteVectors?.length)return;
            raced=true;
            hook=undefined;
            await device.put('memory',key,{text:'Changed before delivery'});
        };
        await device.syncNoteVectors(64);
        assert(raced);
        assert.equal((await saved()).note_vector,null);
        await device.saveNoteVectors([{key,digest,vector:query}]);
        assert.equal((await saved()).note_vector,null);
        const next=await noteSourceDigest('Changed before delivery');
        await device.saveNoteVectors([{key,digest:next,vector:query}]);
        await device.sync();
        assert.equal((await saved()).vector_dirty,false);
        await device.remove('memory',key);
        assert.equal((await saved()).note_vector,null);
        await device.sync();
        assert.equal((await device.readNoteVectors([key])).size,0);
        console.log('Vector replication passed. Opt-in, legacy server, dropped ACK, cursor stability, model changes and racing edits.');
    }finally{device.close();}
    // All devices share the test process's one PGlite instance. Finish the
    // original fixture before changing schema for the independent devices.
    clearTimeout(client.syncTimer);
    await client.sync();
    for(const size of [64,1000])await bulkNoteVectors(size);
    console.log('Offline replication passed: PGlite/pgvector + SQLite, lost ACK with edits, replay, conflict choices, tombstones, cursor paging, count and byte limits, authorized nearest vectors and JSON rejection.');
} finally {
    client.close();
    await closed;
    db.close();
}

// Bulk transport check. Use generated unit vectors to test paging
// independently of encoder speed. No HTTP or rate-limit assumptions here.
async function bulkNoteVectors(size){
    const partition=await sign('offline-scope-v1',tenant,'workspace','scale-'+size);
    const remote=new Server(db,await createSecretCipher(secret),sign,tenant,partition);
    let uploads=0,downloads=0;
    const exchange=async(changes,cursor,noteVectors)=>{
        const request={scope:partition,changes,cursor,noteVectors};
        assert(Buffer.byteLength(JSON.stringify(request))<=maxBatchBytes);
        const response=await remote.sync(offlineRequest.parse(request),new Date().toISOString());
        for(const item of noteVectors?.items??[])item.embedding?uploads++:downloads++;
        assert(Buffer.byteLength(JSON.stringify(response))<=maxBatchBytes);
        return {...response,noteVectorFormat};
    };
    const entries=await Promise.all(Array.from({length:size},async(_,i)=>{
        const key='scale-'+i, text='Note '+i;
        const vector=new Float32Array(384);
        vector[i%384]=1;
        return {key,text,vector,digest:await noteSourceDigest(text)};
    }));
    for(let n=0;n<size;n+=16){
        await exchange(entries.slice(n,n+16).map(({key,text})=>edit('memory',key,{text})),'');
    }
    for(const name of ['sender','receiver']){
        const schema=name+size;
        await pg.exec('CREATE SCHEMA '+schema+'; SET search_path TO '+schema+',public;'+tables);
        const device=new OfflineStore(partition,{...connection,close:async()=>{}},codec,exchange,undefined,true);
        try{
            for(let n=0;n<3;n++){
                await device.sync();
                // This fixture drives each page explicitly. A 24-page flush
                // schedules a continuation which can otherwise download 16
                // missing vectors before the sender has encoded its first page.
                clearTimeout(device.syncTimer);
                if((await device.list('memory')).length===size)break;
            }
            assert.equal((await device.list('memory')).length,size);
            device.enableNoteVectors();
            if(name==='sender')for(let n=0;n<size;n+=16){
                await device.saveNoteVectors(entries.slice(n,n+16));
                clearTimeout(device.syncTimer);
            }
            await device.syncNoteVectors(64);
            if(name==='sender')assert.equal(downloads,0,'Sender unexpectedly requested missing vectors');
            for(let n=0;n<size;n+=64){
                const subset=entries.slice(n,n+64);
                const actual=await device.readNoteVectors(subset.map(e=>e.key));
                for(const {key,digest,vector} of subset)assert.deepEqual(actual.get(key),{digest,vector});
            }
            assert.equal(await device.pending(),0);
            assert.equal((await device.conflicts()).length,0);
        }finally{
            device.close();
            await pg.exec('SET search_path TO public');
        }
    }
    assert.equal(uploads,size);
    assert.equal(downloads,size);
    console.log('Bulk vector transport passed',{size,uploads,downloads});
}
