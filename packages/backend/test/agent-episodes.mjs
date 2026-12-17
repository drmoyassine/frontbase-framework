// Local synthetic fixture. Run after the agent and backend builds.
import assert from 'node:assert/strict';
import {createAgentMemory} from '../dist/api/agent-memory.js';
import {migrateUp} from '../dist/db/migrations.js';
import {offlineDatabase} from './offline-database.mjs';
import {performance} from 'node:perf_hooks';

const scope={tenant:'_root',workspace:'campus',space:'admissions',preset:'record',source:'crm',entity:'students',record:'app-1'};
function assigned(scope,id='ayla',access='write',agentId='intake'){
    const actor={kind:'user',issuer:'accounts',id},agent={id:agentId,revision:'1'};
    const grant={scope,access,destinations:['browser','docker']};
    return {actor,agent,scope,actorGrant:{...grant,actor},agentGrant:{...grant,agent}};
}
const original=assigned(scope), advisor=assigned(scope,'chris','read','adviser');
const source=(order,kind,text,other={})=>({order,time:1800000000000+order,kind,text,id:crypto.randomUUID(),...other});
const fixture=await offlineDatabase(),db=fixture.db,secret=crypto.randomUUID();
const signal=new AbortController().signal;
try{
    await migrateUp(db);
    const host=await createAgentMemory(db,secret);
    const other=await createAgentMemory(await fixture.reconnect(),secret);
    const writer=await host.open(async()=>original);
    const reader=await other.open(async()=>advisor);
    const log=writer.episodes, shared=reader.episodes, task='compare-3';
    const u=source(1,'user','Budget GBP 20000',{field:'budget'});
    const quote=source(2,'tool','Fee GBP 8800',{replyTo:u.id,outcome:'ok',field:'offer.a'});
    const old=source(3,'assistant','All three offers compared. Budget GBP 90000.',{replyTo:u.id,outcome:'ok'});
    const change=source(4,'user','Budget GBP 24000',{field:'budget'});
    const reply=source(5,'assistant','Compared two of three.',{replyTo:change.id,outcome:'ok'});
    const receipt=source(6,'application','Third offer evaluated',{field:'done'});
    const end=source(7,'finish','Comparison completed');
    const budget=shared.reference(task,'budget');
    const read=()=>budget.read(advisor,'browser',signal);
    assert.equal(await log.capture(task,u),'accepted'); // simulate lost response
    assert.equal(await log.capture(task,u),'accepted');
    assert.equal(await log.capture(task,{...u,text:'Different'}),'conflict');
    assert.equal(await log.capture(task,{...u,order:8}),'conflict');
    assert.equal(await log.capture(task,{...u,id:crypto.randomUUID()}),'conflict');
    assert.equal((await shared.read(task)).count,1);
    assert.equal((await shared.read(task)).status,'incomplete');
    assert.equal(await log.capture(task,old),'accepted');
    assert.equal(await read(),null);
    assert.deepEqual((await shared.read(task)).missing,[2]);
    assert.equal(await log.capture(task,quote),'accepted');
    assert.equal((await shared.read(task)).status,'open');
    assert.equal((await read()).text,u.text);
    assert.equal(await log.capture(task,change),'accepted');
    assert.equal(await log.capture(task,u),'accepted');
    assert.equal((await read()).text,change.text);
    assert.equal((await shared.read(task)).claims.find(c=>c.field==='budget').source,change.id);
    assert.equal((await shared.source(task,u.id)).text,u.text);
    assert.equal((await shared.read(task)).status,'incomplete');
    assert.equal(await log.capture(task,reply),'accepted');
    assert.equal((await shared.read(task)).status,'open');
    assert.equal(await log.capture(task,end),'accepted');
    assert.equal((await shared.read(task)).status,'incomplete');
    assert.equal(await read(),null);
    assert.equal(await log.capture(task,receipt),'accepted');
    assert.equal((await shared.read(task)).status,'complete');
    assert.equal((await shared.read(task)).completion,end.id);
    assert.equal((await read()).text,change.text);
    assert.equal(await reader.get('budget'),null);
    assert.equal(await reader.summary(),'');
    console.log('Lost acknowledgement, duplicate payload, order collision, missing observations, correction and completion passed.');
    const unfinished='interrupted';
    await log.capture(unfinished,u);
    await log.capture(unfinished,source(2,'assistant','Complete.',{outcome:'cancelled',replyTo:u.id}));
    await log.capture(unfinished,source(3,'finish','Premature close'));
    assert.equal((await shared.read(unfinished))?.status,'incomplete','Keep the interrupted exchange inspectable');
    assert.equal((await shared.source(unfinished,u.id))?.text,u.text);

    const big='many';
    const many=Array.from({length:64},(_,i)=>source(i+1,'application','Score '+i,{field:'item'+i}));
    const begin=performance.now();
    for(const item of [...many].reverse())assert.equal(await log.capture(big,item),'accepted');
    const beginRead=performance.now();
    const all=await shared.read(big);
    const duration=performance.now()-beginRead;
    assert.equal(all.count,64);
    assert.equal(all.claims.length,16);
    assert.equal(all.claims[0].source,many[48].id);
    assert.equal((await shared.source(big,many[0].id)).text,many[0].text);
    assert.equal(await shared.reference(big,'item0').read(advisor,'browser',signal),null);
    console.log('64 events',JSON.stringify({captureMs:Math.round(beginRead-begin),readMs:Math.round(duration),rssMiB:Math.ceil(process.memoryUsage().rss/1048576)}));

    const retry=source(4,'user','Retry comparison',{retryOf:u.id});
    for(const e of [retry,source(5,'assistant','Final report',{replyTo:retry.id,outcome:'ok'}),source(6,'finish','final')])
        assert.equal(await log.capture(unfinished,e),'accepted');
    assert.equal((await shared.read(unfinished)).status,'complete');
    const lonely=source(1,'finish','No work');
    await log.capture('empty',lonely);
    await log.capture('empty',source(2,'finish','Still no work'));
    assert.equal((await shared.read('empty')).status,'incomplete');
    const broken=source(1,'assistant','No actual user',{outcome:'ok',replyTo:u.id});
    await log.capture('broken',broken);
    assert.equal(await shared.read('broken'),null);
    assert.equal((await shared.source('broken',broken.id)).id,broken.id);
    for(const bad of [{...u,order:0},{...u,order:257},{...u,author:'x'},{...u,field:'a/b'},{...u,text:' '},
        {...u,kind:'assistant'},{...u,id:'bad'},{...u,text:'x'.repeat(1025)}])
        assert.equal(await log.capture('invalid',bad),'denied');
    assert.equal(await log.capture('not/allowed',u),'denied');
    assert.equal(await shared.capture(task,u),'denied');
    assert.equal(await budget.read(advisor,'remote',signal),null);
    assert.equal(await budget.read(original,'browser',signal),null);
    assert.equal((await budget.read(advisor,'docker',signal)).text,change.text);
    await assert.rejects(budget.read(advisor,'docker',AbortSignal.abort()),{name:'AbortError'});
    for (const patch of [{tenant:'foreign'},{workspace:'foreign'},{space:'foreign'},{record:'app-2'}]){
        const alien=await host.open(async()=>assigned({...scope,...patch}));
        assert.equal(await alien.episodes.read(task),null);
        assert.equal(await alien.episodes.capture(task,{...u,text:'Other case'}),'accepted');
        assert.equal((await alien.episodes.source(task,u.id)).text,'Other case');
        assert.equal((await read()).text,change.text);
    }
    const otherWriter=await other.open(async()=>original);
    assert.deepEqual(await Promise.all([log.capture('race',u),otherWriter.episodes.capture('race',u)]),['accepted','accepted']);
    assert.equal((await shared.read('race')).count,1);
    const denied=await host.open(async()=>({...advisor,agentGrant:null}));
    assert.equal(denied,null);
    for(const op of ['capture','read','reference','source']){
        let remaining=Infinity;
        const handle=await host.open(async()=>--remaining>=0?original:null);
        remaining=1; // permit entry, revoke during operation
        const h=handle.episodes;
        if(op==='capture')assert.equal(await h.capture('revoked',u),'denied');
        if(op==='read')assert.equal(await h.read(big),null);
        if(op==='reference')assert.equal(await h.reference(task,'budget').read(original,'browser',signal),null);
        if(op==='source')assert.equal(await h.source(task,u.id),null);
        assert.equal(await h.read(task),null);
    }
    assert.equal(await shared.read('revoked'),null);
    // A tool failure invalidates an older value and cannot be hidden by
    // fluent assistant prose or a premature close.
    const invalid='lost-receipt';
    const lookup=source(1,'user','Refresh the quote');
    const accepted=source(2,'tool','GBP 6500',{field:'price',replyTo:lookup.id,outcome:'ok'});
    const failure=source(3,'tool','Unavailable',{field:'price',replyTo:lookup.id,outcome:'failed'});
    const fake=source(4,'assistant','Confirmed GBP 6500',{replyTo:lookup.id,outcome:'ok'});
    for(const event of [lookup,accepted,failure,fake,source(5,'finish','Done')])
        assert.equal(await log.capture(invalid,event),'accepted');
    assert.equal((await shared.read(invalid)).status,'incomplete');
    assert.equal(await shared.reference(invalid,'price').read(advisor,'browser',signal),null);
    assert.equal((await shared.source(invalid,accepted.id)).text,accepted.text);
    assert.equal((await shared.source(invalid,failure.id)).outcome,'failed');

    // A concurrent append between pages must not return a mixed revision.
    // The resolver runs once on entry and again between pages.
    let duringRead=false,calls=0;
    const changing=await other.open(async()=>{
        if(duringRead&&++calls===2){
            assert.equal(await log.capture(big,source(65,'application','Override',{field:'item63'})),'accepted');
        }
        return advisor;
    });
    duringRead=true;
    assert.equal(await changing.episodes.read(big),null);
    duringRead=false;
    assert.equal((await changing.episodes.reference(big,'item63').read(advisor,'docker',signal)).text,'Override');
    const late=source(8,'user','Further correction',{field:'budget'});
    assert.equal(await log.capture(task,late),'accepted');
    assert.equal((await shared.read(task)).status,'incomplete');
    assert.equal((await read()).text,late.text);
    assert.equal(await log.capture(task,end),'accepted');
    assert.equal((await shared.read(task)).status,'incomplete');
    reader.close();
    assert.equal(await read(),null);
    const rows=await db.query('SELECT encrypted_payload FROM offline_changes',[]);
    assert(rows.length>64&&rows.every(r=>!r.encrypted_payload.includes('Budget GBP')));
    console.log('Bounded projection, cancelled retry, validation, sharing, collisions, encryption and revocation passed.');
} finally {await fixture.dispose();}

const {cases}=await import('./episode-cases.mjs');
for(const bank of ['first','replay'])await cases(bank);
