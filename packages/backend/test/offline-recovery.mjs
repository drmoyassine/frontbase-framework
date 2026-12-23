// Same keys across two users and two tenants. Synthetic principals are supplied
// by the fixture, production sync policy and encrypted storage are exercised.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {offlineDatabase} from './offline-database.mjs';

const {db,dispose}=await offlineDatabase();
try{
    await migrateUp(db);
    const origin='https://offline.example.test';
    const app=await createApiApp({
        makeRunner:()=>db, sessionSecret:randomUUID(),
        resolvePrincipal:async r=>({tenant:r.headers.get('tenant'),
            user:{id:r.headers.get('actor'),role:r.headers.get('role') || 'owner'}}),
    });
    const send=async(identity,scope,changes=[],status=200)=>{
        const res=await app.fetch(new Request(origin+'/api/offline/workspace',{
            method:'POST',headers:{origin,'content-type':'application/json',...identity},
            body:JSON.stringify({scope,changes}),
        }));
        const body=await res.json();
        assert.equal(res.status,status);
        assert.match(res.headers.get('cache-control')||'',/no-store/);
        if(status!==200){
            for(const field of ['records','storageKey','scope','accepted','conflicts'])
                assert(!Object.hasOwn(body,field));
            assert(!JSON.stringify(body).includes('PRIVATE'));
        }
        return body;
    };
    const change=({key,kind},base,deleted=false)=>({
        op:randomUUID(),kind,key,base,deleted,value:deleted?null:{text:'PRIVATE_'+randomUUID()},
    });
    const counts={};
    function check(category,reply,expected){
        assert.equal(reply.records.length,expected.length);
        const map=new Map(reply.records.map(r=>[r.kind+'/'+r.key,r]));
        for(const {key,kind,op,deleted,value,base} of expected){
            const row=map.get(kind+'/'+key);
            assert.deepEqual(row,{key,kind,op,deleted,value,version:base+1},category+' '+key);
            counts[category]=(counts[category]||0)+1;
        }
    }
    for(let cohort=0;cohort<10;cohort++){
        const actor='editor-'+cohort;
        const owner={tenant:'alpha',actor};
        const rivals=[{tenant:'beta',actor},{tenant:'alpha',actor:'reviewer-'+cohort}];
        const {scope}=await send(owner);
        const seed=Array.from({length:10},(_,i)=>change({key:'item-'+Math.floor(i/2),
            kind:i%2?'conversation':'memory'},0));
        for(const [i,rival] of rivals.entries()){
            const other=(await send(rival)).scope;
            assert.notEqual(other,scope);
            const shadow=seed.map(item=>change(item,0));
            check(i?'user boundary':'tenant boundary',await send(rival,other,shadow),shadow);
            await send(rival,scope,seed,409);
        }
        await send(owner,scope,seed); // Client loses this response after commit.
        const retry=await send(owner,scope,seed);
        assert.deepEqual(retry.accepted.slice().sort(),seed.map(r=>r.op).sort());
        check('retry',retry,seed);
        const updates=seed.map(item=>change(item,1));
        const stale=seed.map(item=>change(item,1));
        await send(owner,scope,updates);
        const conflicting=await send(owner,scope,stale);
        assert.deepEqual(conflicting.conflicts.slice().sort(),stale.map(r=>r.op).sort());
        check('conflict',conflicting,updates);
        const removed=updates.map(item=>change(item,2,true));
        await send({...owner,role:'viewer'},scope,removed,403);
        check('after denied write',await send(owner,scope),updates);
        await send(owner,scope,removed);
        check('old operation after deletion',await send(owner,scope,updates),removed);
        check('clean restore',await send(owner),removed);
    }
    for(const count of Object.values(counts))assert.equal(count,100);
    console.log('PASS offline rows by category',JSON.stringify(counts));
}finally{
    await db.close?.();
    await dispose();
}
