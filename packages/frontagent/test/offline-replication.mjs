// Run after building @frontbase/backend. One in-memory PGlite worker-compatible
// connection, one SQLite deployment and a second writer using the server API.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { sqliteRunner } from '../../edge-infra/dist/index.js';
import { migrateUp } from '../../backend/dist/db/migrations.js';
import { createSecretCipher } from '../../backend/dist/db/secret-cipher.js';
import { OfflineStore as Server, offlineSigner, offlineRequest, maxBatchBytes } from '../../backend/dist/api/offline-store.js';

// Compile the real browser store in memory, including its constructor properties.
const {transformSync} = createRequire(new URL('../../console/package.json', import.meta.url))('esbuild');
const {code} = transformSync(await readFile(new URL('../src/offline/store.ts', import.meta.url), 'utf8'),
    {loader:'ts',format:'esm',target:'es2022'});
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
    // Lose the response *after* the server commits. Another edit is already
    // pending when the same client reconnects and retries its first mutation.
    const original = {text:'draft'};
    const updated = {text:'edited while sending'};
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
    console.log('Offline replication passed: PGlite/pgvector + SQLite, lost ACK with edits, replay, conflict choices, tombstones, cursor paging, count and byte limits, authorized nearest vectors and JSON rejection.');
} finally {
    client.close();
    await closed;
    db.close();
}
