import assert from 'node:assert/strict';
import {hashPassword} from '@frontbase/edge-infra';
import {offlineMemory} from '@frontbase/agent/control-plane';
import {offlineDatabase} from './offline-database.mjs';
import {recordApplication, scenarios} from './record-application.mjs';

import {checkBoundaries} from './record-parity.mjs';
await checkBoundaries();
const {db,dispose} = await offlineDatabase();
const edit = (key,base,text) => ({op:crypto.randomUUID(),key,base,value:text ? {kind:'fact',text} : null});
const requireDenied = async response => {
    assert.equal(response.status,403);
    assert.deepEqual(await response.json(),{detail:'Linked memory is unavailable.'});
};
try {
    const host = await recordApplication(db);
    const {login,api,publish,assign,device,devices,grants,requests} = host;
    const first = await login('primary'), second = await login('secondary'), other = await login('unrelated');
    assert.equal((await api('', 'linked-memory')).status,401);
    const choices='linked-memory?choices=1&user=primary';
    assert.equal((await api('',choices)).status,401);
    assert.deepEqual(await (await api(other,choices)).json(),{choices:[]});
    const labels=await api(first,choices);
    assert.match(labels.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await labels.json(),{choices:[
        {name:'Current service job',policy:'Approved field',preset:{preset:'record',space:'work',source:'service',entity:'job'}},
        {name:'My team',preset:{preset:'shared',space:'work',audience:'team'}}
    ]});
    for (const [name,source,entity,key] of scenarios) {
        const preset = {preset:'record',space:'work',source,entity};
        const a = await publish(first,preset,name);
        const b = await publish(second,preset,name+' reviewer');
        await publish(other,preset,name+' unassigned');
        await requireDenied(await api(first,'linked-memory'));
        const primary = assign('primary',a,preset,key);
        const peer = assign('secondary',b,preset,key);
        const phone = await device(first), permit = await phone.issue();
        assert(permit);
        const session = phone.exchange(permit);
        const comparison = async record => {
            peer.scope.record = record;
            const reader = await device(second);
            return reader.exchange(await reader.issue());
        };
        const rival = await comparison('record-2');
        assert.equal(await rival.save(edit(key,0,'Rival 9078')),'accepted');
        const same = await comparison('record-1');
        assert.equal(await rival.load(key),'denied');
        assert.equal(await session.save(edit('unapproved',0,'Hidden 4710')),'denied');
        assert.equal(await session.load('unapproved'),'denied');
        assert.equal(await session.save(edit(key,0,'Original 5310')),'accepted');
        const store = new Map();
        const open = () => offlineMemory({
            putLocal:async(k,v)=>store.set(k,structuredClone(v)),
            getLocal:async k=>structuredClone(store.get(k)),
            removeLocal:async k=>store.delete(k),
            listLocal:async prefix=>Array.from(store,([key,value])=>({key,value})).filter(row=>row.key.startsWith(prefix)),
        },permit,()=>true);
        const local = open();
        const before = await local.refresh(key,session);
        assert.equal(before.text,'Original 5310');
        const correction = edit(key,before.version,'Corrected 6128');
        assert(await local.queue(correction));
        assert.equal((await same.load(key)).text,before.text);
        assert.equal((await open().replay(session)).accepted,1);
        assert.equal(await session.save(correction),'accepted');
        assert.equal((await same.load(key)).text,correction.value.text);
        const status = await api(second,'linked-memory?check=1');
        assert.deepEqual(await status.json(),{revision:b});
        assert.match(status.headers.get('cache-control'),/no-store/);
        const ask = cookie => api(cookie,'chat','POST',{source:'binding:local-edge',model:'qwen3.5-0.8b',harness:true,
            messages:[{role:'user',content:'Private 7723'},{role:'assistant',content:'Earlier 1001'},
                {role:'user',content:'What is the current '+key+'?'}]});
        let matched=0;
        const samples=20;
        for(let n=0;n<samples;n++){
            const record = 'record-'+(n+3);
            primary.scope.record = record;
            peer.scope.record = record;
            const active = await device(first);
            const field = active.exchange(await active.issue());
            const text = name+' '+key+' '+crypto.randomUUID();
            assert.equal(await field.save(edit(key,0,text)),'accepted');
            const read = await api(second,'linked-memory?record=record-2&key=unapproved&user=primary');
            assert.equal(read.status,200);
            const {fact,recipient} = await read.json();
            assert.deepEqual(fact,{kind:'fact',text});
            assert.equal(recipient.scope.record,record);
            assert.equal(recipient.actor.id,'secondary');
            assert.equal(recipient.agent.id,'workspace.secondary');
            const result = await ask(second);
            assert.equal(result.status,200);
            assert.match(await result.text(),/captured/);
            const input = JSON.stringify(requests.at(-1));
            assert(input.includes(text));
            assert.doesNotMatch(input,/Rival 9078|Original 5310|Corrected 6128|Private 7723|Earlier 1001|Hidden 4710|workspace\.primary/);
            assert.equal(input.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)?.length,1);
            matched++;
        }
        assert(matched/samples>=.95);
        primary.scope.record=peer.scope.record='record-1';
        const count = requests.length;
        for (const bad of [
            null,{...peer,user:'unrelated'},{...peer,key:'different'},
            {...peer,agent:{...peer.agent,revision:'stale'}},{...peer,agent:primary.agent},
            {...peer,userGrant:null},{...peer,agentGrant:null},
            {...peer,scope:{...peer.scope,workspace:'elsewhere'}},{...peer,scope:{...peer.scope,tenant:'elsewhere'}},
            {...peer,scope:{...peer.scope,entity:'other'}},{...peer,scope:{...peer.scope,source:'other'}},
        ]) {
            grants.set('secondary',bad);
            await requireDenied(await api(second,'linked-memory?check=1'));
            const blocked = await ask(second);
            assert.equal(blocked.status,403,'blocked missing or invalid assignment '+JSON.stringify(bad));
            assert.equal(await same.load(key),'denied');
        }
        grants.set('secondary',peer);
        await requireDenied(await api(other,'linked-memory'));
        assert.equal((await ask(other)).status,403);
        assert.equal(requests.length,count);
        devices.get('primary').generation = crypto.randomUUID();
        assert.equal(await session.load(key),'denied');
        assert.equal(await session.save(edit(key,2,'Revoked')),'denied');
        const newPhone = await device(first);
        const renewed = newPhone.exchange(await newPhone.issue());
        assert.equal((await renewed.load(key)).text,'Corrected 6128');
        assert.equal(await renewed.save(edit(key,2,null)),'accepted');
        await requireDenied(await api(second,'linked-memory'));
        assert.equal(await same.load(key),null);
        assert.equal((await ask(second)).status,403);
        assert.equal(requests.length,count);
        grants.clear();
        console.log(name,matched+'/'+samples,'correct bound inputs, zero wrong sources. Isolation, revocation, renewal and deletion passed.');
    }
    await host.users('_root').updatePasswordAndInvalidateSessions('primary',await hashPassword(crypto.randomUUID()),new Date().toISOString());
    assert.equal((await api(first,'linked-memory')).status,401);
    assert.equal(await device(first),null);
} finally { await dispose(); }
