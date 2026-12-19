// Local integration fixture. Two independent Chrome storage partitions, one open
// at a time, real pinned MiniLM, PGlite and the workspace sync API. No decoder.
import assert from 'node:assert/strict';
import {offlineDatabase} from '../packages/backend/test/offline-database.mjs';
import {createApiApp} from '../packages/backend/dist/api/app.js';
import {migrateUp} from '../packages/backend/dist/db/migrations.js';
import {noteVectorFormat} from '../packages/agent/dist/browser-models.js';

import {focus,distractors,disputes} from './frontagent-memory-challenge.mjs';

const challenge=process.env.FB_SYNC_CHALLENGE==='1';
const extras=challenge?[...focus.map(t=>t[2]),...focus.map(t=>t[3]),...distractors]:[];
const question='Where are loaner tablets kept?';
const source='The loaner tablets are in cabinet K8.';
const size=Number(process.env.FB_SYNC_SIZE||24);
assert(Number.isInteger(size)&&size>=2+extras.length&&size<=1024);
const prepare=async page=>page.evaluate(async()=>{
    const {prepareNoteIndex}=await window.loadNoteIndex();
    const db=window.discoveryDb;
    const started=performance.now();
    const encoded=await prepareNoteIndex(db,AbortSignal.timeout(90000),{sync:true});
    const notes=await db.list('memory');
    const vectors=await db.readNoteVectors(notes.map(row=>row.key));
    const hash=await crypto.subtle.digest('SHA-256',new Float32Array(
        [...vectors].sort(([a],[b])=>a.localeCompare(b)).flatMap(([,row])=>[...row.vector])).buffer);
    return {encoded,stored:vectors.size,elapsedMs:Math.round(performance.now()-started),
        fingerprint:[...new Uint8Array(hash)].join('.'),verified:db.verified};
});

async function search(page){
    return page.evaluate(async q=>{
        const {discoverReferences}=await window.loadDiscovery();
        let encoded;
        const rows=await discoverReferences(window.discoveryDb,q,['Notes'],true,AbortSignal.timeout(30000),
            {text:q},{index:'grounded',observe:stats=>{encoded=stats.encoded}});
        return {answers:rows.map(r=>r.description),encoded};
    },question);
}

// Send only the question to the lookup. Keep expected record IDs outside Chrome.
async function checkQuestions(page){
    const queries=focus.flatMap(([q,absent])=>[q,absent]);
    const rows=await page.evaluate(async questions=>{
        const {discoverReferences}=await window.loadDiscovery();
        const results=[];
        for(const q of questions){
            let conflict=false,encoded;
            const rows=await discoverReferences(window.discoveryDb,q,['Notes'],true,AbortSignal.timeout(15000),
                {text:q},{index:'grounded',observe:s=>{encoded=s.encoded},onConflict:()=>{conflict=true;}});
            results.push({keys:rows.map(r=>r.localKey),conflict,encoded});
        }
        return results;
    },queries);
    for(const [i,row] of rows.entries()){
        const keys=i%2?[]:['item-'+(2+i/2)];
        const conflict=disputes.focus.includes(queries[i]);
        assert.deepEqual(row,{keys,conflict,encoded:0},queries[i]);
    }
    return rows.length;
}

// Change the actual inventory independently of vector order. Reload the
// verified store after each sync. Do not let a cached rival fill a gap.
async function verifyArrivals(page,audit){
    const queries=[focus[0][0],focus[4][0],focus[4][1]];
    const id=n=>'item-'+(2+n);
    const six=focus.length+4, two=2*focus.length;
    const steps=[
        {remove:[0,six],expect:[null,4,two]},
        {remove:[4,two],expect:[null,null,null]},
        {add:[0,six],expect:[0,null,six]},
        {add:[4,two],expect:[0,4,null]},
    ];
    for(const {remove=[],add=[],expect} of steps){
        const before=await audit();
        await page.evaluate(async({removed,added})=>{
            const db=window.discoveryDb;
            for(const key of removed)await db.remove('memory',key);
            for(const [key,text] of added)await db.put('memory',key,{text});
            await db.sync();
            (await window.loadNoteIndex()).releaseNoteIndex(db);
        },{removed:remove.map(id),added:add.map(n=>[id(n),extras[n]])});
        const ready=await prepare(page);
        assert(ready.verified);
        assert.equal(await audit(),before-remove.length+add.length);
        assert.equal(ready.encoded,add.length);
        const results=await page.evaluate(async qs=>{
            const {discoverReferences}=await window.loadDiscovery();
            const rows=[];
            for(const q of qs){
                let conflict=false;
                const refs=await discoverReferences(window.discoveryDb,q,['Notes'],true,AbortSignal.timeout(15000),
                    {text:q},{index:'grounded',onConflict:()=>{conflict=true;}});
                rows.push({keys:refs.map(r=>r.localKey),conflict});
            }
            return rows;
        },queries);
        assert.deepEqual(results,expect.map((n,i)=>({keys:n===null?[]:[id(n)],conflict:i===2&&add.includes(two)})));
    }
    return steps.length*queries.length;
}

export async function verifySync(browser,first,address,free){
    const {db,dispose,reconnect}=await offlineDatabase();
    let offlineApi=false,revoked=false,uploads=0,reads=0,min=free();
    const deadline=setTimeout(()=>{console.error('Fixture deadline reached');void browser.close()},size>100?600000:300000);
    const sample=setInterval(()=>{min=Math.min(min,free());},250);
    const origin='https://sync.test';
    const options={
        makeRunner:()=>db,now:()=>new Date().toISOString(),sessionSecret:crypto.randomUUID(),
        resolvePrincipal:async()=>({tenant:'_root',user:{id:'fixture',role:revoked?'viewer':'owner'}}),
    };
    await migrateUp(db);
    let api=await createApiApp(options);
    async function serve(route){
        if(offlineApi)return route.abort('internetdisconnected');
        const body=route.request().postData();
        const payload=JSON.parse(body);
        assert(!body.includes(question)&&!focus.some(([q,absent])=>body.includes(q)||body.includes(absent)),'Query must never enter sync');
        if(payload.noteVectors){
            const {items,format}=payload.noteVectors;
            assert.equal(format,noteVectorFormat);
            assert(items.length<=16);
            for(const entry of items)entry.embedding?uploads++:reads++;
        }
        const began=performance.now();
        const response=await api.fetch(new Request(origin+'/api/offline/workspace',{
            method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body,
        }));
        const elapsed=performance.now()-began;
        if(elapsed>200 || response.status!==200)console.log('sync request',response.status,Math.round(elapsed),payload.changes.length,payload.noteVectors?.items.length);
        await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
    }
    const audit=async()=>Number((await db.query(
        'SELECT COUNT(*) AS n FROM offline_changes WHERE encrypted_embedding IS NOT NULL'))[0].n);
    const route=page=>page.route('**/api/offline/workspace',serve);
    const result={engine:db.dialect||'sqlite',size};
    try{
        await route(first);
        await first.evaluate(async ({source,size,extras})=>{
            const store=window.discoveryDb=await window.openDiscovery();
            if(store.noteVectorSyncEnabled)throw Error('Unexpected private sync default');
            // Seed in batches. The measured preparation starts after note sync.
            for(let start=0;start<size;start+=32){
                const rows=await Promise.all(Array.from({length:Math.min(32,size-start)},async(_,j)=>{
                    const i=start+j,id='item-'+i;
                    const text=i===0?source:extras[i-2]??'Ticket QA-'+(8000+i)+' belongs to team '+i+'.';
                    return [id,await store.codec.seal(JSON.stringify(['memory',id]),{text}),crypto.randomUUID()];
                }));
                const values=rows.map((_,i)=>"('memory',$"+(3*i+1)+",$"+(3*i+2)+",$"+(3*i+3)+",0,false,true)");
                await store.db.query('INSERT INTO replicated(kind,id,payload,op,version,deleted,dirty) VALUES '+values.join(','),rows.flat());
            }
            do{await store.sync();}while(await store.pending());
        },{source,size,extras});
        const a=await prepare(first);
        assert.equal(a.encoded,size);
        assert.equal(a.stored,size);
        assert.equal(await audit(),size);
        assert.deepEqual(await search(first),{answers:[source],encoded:0});
        result.first={encoded:a.encoded,ms:a.elapsedMs};
        console.log('Prepared first store',result.first);
        await first.context().close();

        // A fresh server/connection must be sufficient. No sender state survives.
        api=await createApiApp({...options,makeRunner:reconnect});
        const second=await browser.newPage();
        await route(second);
        await second.goto(address);
        await second.evaluate(async()=>{
            window.discoveryDb=await window.offline.prepareWorkspaceOffline('synthetic-local-test-only');
        });
        const b=await prepare(second);
        assert.equal(b.stored,size);
        assert.equal(b.encoded,0);
        assert.equal(b.fingerprint,a.fingerprint,'Vectors changed in transit');
        assert.deepEqual(await search(second),{answers:[source],encoded:0});
        result.second={encoded:b.encoded,ms:b.elapsedMs};
        if(challenge)result.syncedLookups=await checkQuestions(second);

        console.log('Second store fingerprint matched',result.second);
        // The Vite fixture has no production service worker. Keep its static
        // chunks reachable on reload, with all sync requests disconnected.
        offlineApi=true;
        await second.reload();
        await second.evaluate(async()=>{
            window.discoveryDb=await window.offline.unlockWorkspaceOffline('synthetic-local-test-only');
        });
        const offline=await prepare(second);
        assert.equal(offline.verified,false);
        assert.equal(offline.encoded,0);
        assert.equal(offline.fingerprint,a.fingerprint);
        assert.deepEqual(await search(second),{answers:[source],encoded:0});
        // Now also disconnect static assets, drop the hot index and re-read.
        await second.context().setOffline(true);
        await second.evaluate(async()=>{(await window.loadNoteIndex()).releaseNoteIndex(window.discoveryDb);});
        assert.deepEqual(await search(second),{answers:[source],encoded:0});
        if(challenge)result.offlineLookups=await checkQuestions(second);
        const edited=source.replace('K8','K9');
        await second.evaluate(async text=>{
            const db=window.discoveryDb;
            await db.put('memory','item-0',{text});
            await db.remove('memory','item-1');
            if((await db.readNoteVectors(['item-0','item-1'])).size)throw Error('Edited vectors survived');
        },edited);
        const changed=await prepare(second);
        assert.equal(changed.encoded,1);
        assert.equal(changed.stored,size-1);
        assert.equal(await audit(),size);
        offlineApi=false;
        await second.context().setOffline(false);
        await second.evaluate(async()=>{await window.discoveryDb.sync();});
        assert.equal(await audit(),size-1);
        assert.deepEqual(await search(second),{answers:[edited],encoded:0});
        result.offline={reloaded:offline.stored,editsEncoded:changed.encoded,afterDeletion:changed.stored};

        assert.equal(uploads,size+1,'Repeated uploads during automatic and explicit sync');
        if(challenge)result.arrivalLookups=await verifyArrivals(second,audit);
        // Remove workspace rights between reading cached vectors and ranking.
        revoked=true;
        const denied=await second.evaluate(async q=>{
            const db=window.discoveryDb;
            const {releaseNoteIndex}=await window.loadNoteIndex();
            const {discoverReferences}=await window.loadDiscovery();
            releaseNoteIndex(db);
            const read=db.readNoteVectors.bind(db);
            let hit=false;
            db.readNoteVectors=async keys=>{
                const snapshot=await read(keys);
                hit=snapshot.size>0;
                await db.sync().catch(()=>{});
                return snapshot;
            };
            let rejected=false;
            try{await discoverReferences(db,q,['Notes'],true,AbortSignal.timeout(30000),{text:q},{index:'grounded'});}
            catch{rejected=true;}
            return {hit,rejected,locked:!window.offline.currentWorkspaceOffline()&&!window.offline.hasWorkspaceOffline()};
        },question);
        assert.deepEqual(denied,{hit:true,rejected:true,locked:true});
        await second.context().close();
        console.log('SYNC',JSON.stringify({...result,denied,reads,uploads,minFreeMiB:min}));
        assert.equal(uploads,size+1+(challenge?4:0),'Unexpected re-uploads');
    }finally{
        clearTimeout(deadline);
        clearInterval(sample);
        await dispose();
    }
}
