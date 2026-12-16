// Synthetic application. Only this trusted fixture constructs the verified
// actor, the published revision and their independently resolved assignments.
import assert from 'node:assert/strict';
import { createSecretCipher } from '../dist/db/secret-cipher.js';
import { createAgentMemory } from '../dist/api/agent-memory.js';
import { migrateUp } from '../dist/db/migrations.js';
import { offlineDatabase } from './offline-database.mjs';
import { memoryResolver, resolveMemoryAccess } from '@frontbase/agent/control-plane';

const base={tenant:'_root',workspace:'admissions',space:'student-cases'};
const record={...base,preset:'record',source:'crm',entity:'students',record:'s-123'};
const actor=id=>({kind:'user',issuer:'accounts',id});
const student=actor('student-123'), counsellor=actor('advisor-3'), outsider=actor('student-456');
const intake={id:'student-agent',revision:'v4'}, admission={id:'admissions-agent',revision:'v2'};
const userGrant={scope:record,actor:student,access:'write',destinations:['browser','docker']};
const agentGrant={scope:record,agent:intake,access:'write',destinations:['browser','docker']};
const origin={scope:record,actor:student,agent:intake,actorGrant:userGrant,agentGrant};
const advisor={scope:record,actor:counsellor,agent:admission,
    actorGrant:{...userGrant,actor:counsellor,access:'read'},
    agentGrant:{...agentGrant,agent:admission,access:'read'}};
const bind=(scope,identity=origin)=>({...identity,scope,
    actorGrant:{...identity.actorGrant,scope},agentGrant:{...identity.agentGrant,scope}});
const grant=async(host,identity)=>{
    const session=await host.open(async()=>identity);
    assert(session);
    return session;
};
const update=(text,base=0,key='budget')=>({key,base,op:crypto.randomUUID(),
    value:text===null?null:{kind:'fact',text}});
const budget='Annual tuition budget GBP 20000';
const corrected='Annual tuition budget GBP 24000';
const signal=new AbortController().signal;
async function empty(session) {
    assert.equal(await session.get('budget'),null);
    assert.deepEqual(await session.search('GBP'),[]);
    assert.equal(await session.summary(),'');
}

const {db,reconnect,dispose}=await offlineDatabase();
try {
    await migrateUp(db);
    const secret=crypto.randomUUID();
    const first=await createAgentMemory(db,secret);
    const second=await createAgentMemory(await reconnect(),secret);
    const writer=await grant(first,origin);
    const reader=await grant(second,advisor);
    const firstEdit=update(budget);
    assert.equal(await writer.save(firstEdit),'accepted');
    assert.equal((await reader.get('budget')).text,budget);
    assert.equal((await reader.search('tuition'))[0].text,budget);
    assert.equal(await reader.summary(),budget);
    assert.equal(await reader.save(update('Read-only edit',1)),'denied');
    assert.equal(await reader.save(update(null,1)),'denied');
    for (const side of ['actorGrant','agentGrant']) {
        const changed=await grant(second,{...origin,[side]:{...origin[side],access:'read',destinations:['docker']}});
        assert.equal(await changed.save(update('one-sided approval',1)),'denied');
        assert.equal(await changed.reference('budget').read(origin,'browser',signal),null);
        assert.equal(await changed.summary(),budget);
    }
    const ref=reader.reference('budget');
    assert.equal((await ref.read(advisor,'docker',signal)).text,budget);
    assert.equal(await ref.read(advisor,'remote',signal),null);
    assert.equal(await ref.read(origin,'browser',signal),null);
    const result=await reader.get('budget');
    result.text='poison';
    assert.equal((await reader.get('budget')).text,budget);

    const wrong=[{...advisor,actor:outsider},{...advisor,agent:intake},
        {...advisor,agent:{...admission,revision:'v3'}},{...advisor,actorGrant:null},{...advisor,agentGrant:null},
        {...advisor,actor:{...counsellor,issuer:'other'}},{...advisor,actor:{...counsellor,kind:'visitor'}},
        {...advisor,scope:{...record,record:'another'}},{...advisor,scope:{...record,workspace:'other'}},
        {...advisor,agentGrant:{...advisor.agentGrant,scope:{...record,record:'another'}}},
        {...advisor,actorGrant:{...advisor.actorGrant,scope:{...record,tenant:'other'}}}];
    for(const bad of wrong){
        assert.equal(resolveMemoryAccess(bad),null);
        assert.equal(await second.open(async()=>bad),null);
    }
    for(const field of ['tenant','workspace','space','source','entity','record']){
        // Independently authorized but *different* partitions, identical item key.
        const other=await grant(second,bind({...record,[field]:'unrelated'}));
        await empty(other);
        assert.equal(await other.save({...firstEdit,value:{kind:'fact',text:'Other '+field}}),'accepted');
        assert.equal((await other.get('budget')).text,'Other '+field);
        assert.equal(await reader.summary(),budget);
    }
    // Two active users have independent cases with the same field key.
    // Even the same counsellor assigned to both must open a new binding.
    const sibling={...record,record:'s-456'};
    const otherStudent=await grant(first,bind(sibling,{...origin,actor:outsider,
        actorGrant:{...userGrant,actor:outsider}}));
    const otherAdvisor=bind(sibling,advisor);
    const otherReader=await grant(second,otherAdvisor);
    const otherText='Annual tuition budget GBP 9000';
    assert.equal(await otherStudent.save(update(otherText)),'accepted');
    for (const [other,who] of [[reader,otherAdvisor],[otherReader,advisor]]) {
        assert.equal(await other.reference('budget').read(who,'browser',signal),null);
    }
    assert.equal(await otherReader.summary(),otherText);
    assert.deepEqual(await otherReader.search('20000'),[]);
    assert.deepEqual(await reader.search('9000'),[]);
    const newer=update(corrected,1);
    assert.equal(await writer.save(newer),'accepted');
    assert.equal(await writer.save(firstEdit),'accepted');
    assert.equal(await writer.save(update('stale correction',1)),'conflict');
    assert.equal((await reader.get('budget')).text,corrected);
    assert.equal(await reader.summary(),corrected);
    assert.deepEqual(await reader.search('20000'),[]);
    assert.equal((await ref.read(advisor,'browser',signal)).text,corrected);
    assert.equal(await writer.save(update(null,2)),'accepted');
    await empty(reader);
    assert.equal(await otherReader.summary(),otherText);
    assert.equal(await ref.read(advisor,'browser',signal),null);
    console.log('Record sharing, 11 rejected bindings, six sibling partitions, correction and deletion passed.');

    const personal={...base,preset:'personal',owner:student};
    const mine=await grant(first,bind(personal));
    assert.equal(await mine.save(update('GBP private preference')),'accepted');
    assert.equal(await second.open(async()=>bind(personal,advisor)),null);
    await empty(reader);
    await empty(await grant(second,bind({...personal,owner:counsellor},advisor)));
    const library={...base,preset:'shared',audience:'counsellors'};
    const librarian=await grant(first,bind(library));
    const member=await grant(second,bind(library,advisor));
    assert.equal(await librarian.save(update('GBP reference guide')),'accepted');
    assert.equal(await member.summary(),'GBP reference guide');
    await empty(await grant(second,bind({...library,audience:'alumni'},advisor)));
    await empty(reader);
    assert.equal(await member.save(update('edit',1)),'denied');
    for(const scope of [{...record,record:''},{...record,record:'student@example.com'},
        {...record,preset:'shared',audience:'admin'}, {...library,audience:null},{...record,record:123}]){
        assert.equal(await first.open(async()=>bind(scope)),null);
    }
    assert.equal(await first.open(async()=>{throw Error('private provider diagnostic')}),null);
    for (const write of [{...update('Injected'),scope:library},update('   '),update('x'.repeat(2049)),
            {...update('x'),value:{kind:'fact',text:'x',owner:student}}]){
        assert.equal(await mine.save(write),'denied');
    }
    const sql=await db.query("SELECT * FROM offline_changes");
    assert(sql.length>0);
    // A three-letter currency code occurs by chance in valid base64.
    // Reject it everywhere except authenticated ciphertext. Verify every
    // live envelope and its binding instead of trusting an enc: prefix.
    const cipher=await createSecretCipher(secret);
    const privateMetadata=/GBP|advisor-3|student-123|student-agent|student-cases|counsellors/;
    const checkStored=async({encrypted_payload:payload,...metadata})=>{
        assert(!privateMetadata.test(JSON.stringify(metadata)));
        if(payload===null)return;
        assert(cipher.isEncrypted(payload));
        assert.equal('enc:'+Buffer.from(payload.slice(4),'base64').toString('base64'),payload);
        const envelope=JSON.parse(await cipher.decrypt(payload));
        assert.equal(envelope.op,metadata.op);
        assert.equal(envelope.kind,'memory');
        assert.equal(envelope.version,Number(metadata.item_version));
        return envelope.value?.text;
    };
    const values=new Set();
    for(const row of sql)values.add(await checkStored(row));
    assert(values.has(otherText)&&values.has('GBP private preference')&&values.has('GBP reference guide'));
    assert(!values.has(budget)&&!values.has(corrected),'Superseded and deleted bodies must be purged');
    const sampleRow=sql.find(row=>row.encrypted_payload);
    await assert.rejects(checkStored({...sampleRow,extra:'GBP'}));
    await assert.rejects(checkStored({...sampleRow,encrypted_payload:'GBP private preference'}));
    await assert.rejects(checkStored({...sampleRow,encrypted_payload:'enc:'+Buffer.from('GBP private preference').toString('base64')}));
    await assert.rejects(checkStored({...sampleRow,op:crypto.randomUUID()}));
    console.log('Personal ownership, audience, malformed grants and ciphertext checks passed.');


    // A synthetic application with independent ACLs and a verified current
    // student record. Re-resolve the relationship after every change.
    let selected=record;
    let user=student;
    let published=intake;
    let allowed=true;
    let agentAllowed=true;
    let preset={preset:'record',space:base.space,source:'crm',entity:'students'};
    const live=memoryResolver({
        async current(){ return {tenant:base.tenant,workspace:base.workspace,actor:user,agent:published,preset}; },
        async currentRecord(){return selected;},
        async actorGrant({scope,actor}){
            if (!allowed || actor.id===outsider.id) return null;
            return {...userGrant,scope,actor};
        },
        async agentGrant({scope,agent}){return agentAllowed?{...agentGrant,scope,agent}:null;},
    });
    async function acquire() {
        const session=await first.open(live);
        assert(session);
        return session;
    }
    const capture=await acquire();
    assert.equal(await capture.save(update(corrected,3)),'accepted');
    published=admission;
    user=counsellor;
    const advise=await acquire();
    assert.equal(await advise.summary(),corrected);
    await empty(capture);
    assert.equal(await capture.save(update('expired writer',4)),'denied');
    const pending=advise.reference('budget');
    for(const wrongRecord of [null,{...record,workspace:'foreign'},{...record,source:'other'},
        {...record,entity:'other'},{...record,tenant:'other'},{...record,space:'other'}]){
        selected=wrongRecord;
        assert.equal(await first.open(live),null);
    }
    selected={...record,record:'s-567'};
    await empty(advise);
    await empty(await acquire());
    selected=record;
    assert.equal(await pending.read(advisor,'docker',signal),null);
    for (const flip of ['actor','agent','workspace','revision','logout']) {
        const session=await acquire();
        const reference=session.reference('budget');
        assert.equal(await session.summary(),corrected);
        assert.equal((await session.search('24000')).length,1);
        if(flip==='actor')allowed=false;
        if(flip==='agent')agentAllowed=false;
        if(flip==='workspace')selected={...record,workspace:'other'};
        if(flip==='revision')published={...published,revision:'v22'};
        if(flip==='logout')user=outsider;
        assert.equal(await reference.read(advisor,'docker',signal),null);
        assert.equal(await session.save(update('rejected',4)),'denied');
        await empty(session);
        allowed=agentAllowed=true; user=counsellor; published=admission; selected=record;
        await empty(session);
    }
    preset={preset:'personal',space:base.space};
    user=student;
    assert.equal(await (await acquire()).summary(),'GBP private preference');
    preset={preset:'shared',space:base.space,audience:'counsellors'};
    assert.equal(await (await acquire()).summary(),'GBP reference guide');
    console.log('Verified stable record resolution, preset routing, logout, revocation and publication changes.');

    // Revocation after the first check, while a cached read or write is pending.
    let checks=0, denyOn=Infinity;
    const interrupted=async()=>++checks===denyOn?null:origin;
    const active=await first.open(interrupted);
    assert.equal(await active.summary(),corrected);
    denyOn=checks+2;
    assert.equal(await active.summary(),'');
    const writeRace=await first.open(interrupted);
    denyOn=checks+2;
    assert.equal(await writeRace.save(update('cross-boundary edit',4)),'denied');
    assert.equal((await reader.get('budget')).text,corrected);
    const slow=await first.open(interrupted);
    const task=slow.get('budget');
    slow.close();
    assert.equal(await task,null);
    const cancelled=AbortSignal.abort();
    await assert.rejects(()=>ref.read(advisor,'browser',cancelled),{name:'AbortError'});
    console.log('Mid-read revocation, pre-commit revocation, closing a session and cancellation passed.');


    // Use a separate partition. The hot snapshot must never truncate a case.
    // Seed through the same write API as a published agent.
    const extended=bind({...record,record:'s-798'});
    const many=await grant(first,extended);
    for(let i=0;i<70;i++){
        assert.equal(await many.save(update('Marker #'+i,0,'marker-'+i)),'accepted');
    }
    assert.equal((await many.get('marker-0')).text,'Marker #0');
    assert.equal((await many.get('marker-69')).text,'Marker #69');
    const matches=await many.search('marker');
    assert.equal(matches.length,20);
    assert.equal(matches[0].key,'marker-69');
    assert.equal(matches.at(-1).key,'marker-50');
    assert.equal((await many.search('#0'))[0].key,'marker-0');
    assert.equal(await many.summary(),[69,68,67,66,65].map(i=>'Marker #'+i).join('\n'));
    assert.equal(await many.get('budget'),null);
    assert.deepEqual(await reader.search('Marker'),[]);
    let count=0;
    const revokedDuringPaging=await first.open(async()=>++count>=5?null:extended);
    await empty(revokedDuringPaging);
    assert.equal(count,5);
    console.log('Large case paging, bounded reads, older key recall and mid-page revocation passed.');

    await checkTurns(second);
} finally {
    await dispose();
}

// Exercise the actual shared harness with an intercepted model transport.
// Do not give real credentials, start a model or send any network requests.
async function checkTurns(host) {
    const {runBrowserAgentTurn}=await import('@frontbase/agent/browser-turn');
    const {runHostedWorkspaceHarness}=await import('../dist/api/routes/workspace-harness.js');
    const {runWorkspaceHarnessTurn,workspaceCompatibleModel}=await import('@frontbase/agent/workspace-turn');
    const requests=[];
    const complete=async (input,init)=>{
        const message=await new Request(input,init).json();
        requests.push(message);
        const chunks=[{content:'Local '},{content:'response'},{}].map((delta,i)=>({
            id:'trial',object:'chat.completion.chunk',created:1,model:'test',
            choices:[{index:0,delta,finish_reason:i===2?'stop':null}],
        }));
        return new Response(chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join('')+'data: [DONE]\n\n',
            {headers:{'content-type':'text/event-stream'}});
    };
    const messages=[{role:'user',content:'Recall the annual tuition budget.'}];
    const tool={name:'pages_list',description:'Read pages',write:false,run(){throw Error('unexpected tool');}};
    const common={name:'Admissions',systemPrompt:'Assist with admissions.',messages,tools:[tool],signal};
    const session=await grant(host,advisor);
    const source=session.reference('budget');
    const run=async (destination,recipient=advisor,reference=source,execution=destination,options={})=>{
        const memory={destination,recipient,source:reference};
        const response=execution==='browser'
            ?await runBrowserAgentTurn({...common,memory,complete})
            :await runHostedWorkspaceHarness({
                request:new Request('https://fixture.invalid/workspace'),modelId:'fixture',complete,
                dispatch:async()=>Response.json({profile:{name:common.name,systemPrompt:common.systemPrompt,
                    tools:[tool.name],skills:[],context:{},loop:{mode:'tools'}},tools:[tool],skills:[]}),
                messages,memory,toolCalling:true,inferenceDestination:execution,...options,
            });
        return await response.text();
    };
    for(const dest of ['browser','docker']){
        const stream=await run(dest);
        assert.match(stream,/"delta":"Local "/);
        assert.match(stream,/"delta":"response"/);
        const sent=requests.at(-1);
        assert(!sent.tools?.length);
        const user=sent.messages.at(-1);
        assert.equal(user.role,'user');
        assert(JSON.stringify(user.content).includes(corrected));
        assert(!JSON.stringify(sent.messages.slice(0,-1)).includes(corrected));
        assert(!/student-123|advisor-3|student-cases|private preference/.test(JSON.stringify(sent)));
        assert.deepEqual(messages,[{role:'user',content:'Recall the annual tuition budget.'}]);
    }
    const approved={...advisor,actorGrant:{...advisor.actorGrant,destinations:['remote']},
        agentGrant:{...advisor.agentGrant,destinations:['remote']}};
    const authorized=(await grant(host,approved)).reference('budget');
    assert.match(await run('remote',approved,authorized),/"delta":"response"/);
    assert.equal(requests.length,3);
    for(const args of [['remote'],['browser',origin],['docker',{...advisor,scope:{...record,record:'other'}}],
        ['browser',advisor,source,'docker'],['docker',advisor,source,'browser'],
        ['docker',advisor,source,'remote'],['remote',approved,authorized,'docker'],
        ['docker',advisor,source,'docker',{inferenceDestination:undefined}],
        ['docker',advisor,source,'docker',{preview:common}],
        ['docker',advisor,source,'docker',{handoff:true}],
        ['docker',advisor,source,'docker',{dispatch:async()=>Response.json({profile:null,tools:[],skills:[]})}]]){
        const stream=await run(...args);
        assert(!stream.includes(corrected));
        assert.match(stream,/Memory turn unavailable/);
        assert.equal(requests.length,3,'No provider call on denied or mismatched context');
    }
    session.close();
    const denied=await runWorkspaceHarnessTurn({...common,execution:'server',
        memory:{destination:'docker',recipient:advisor,source},model:workspaceCompatibleModel('fixture',complete)});
    assert(!(await denied.text()).includes(corrected));
    assert.equal(requests.length,3);
    console.log('Browser, hosted and remote model-boundary checks passed. Three approved streams, twelve blocked calls.');
    const captureSession=await grant(host,origin);
    const recordPlan={tasks:['consider'],fields:[{field:'budget',kind:'fact'}]};
    const capture=async(order,kind,text)=>assert.equal(await captureSession.episodes.capture('consider',{
        kind,order,text,time:100*order,id:crypto.randomUUID(),field:'budget',
    }),'accepted');
    await capture(1,'user','GBP 13100');
    await capture(2,'user','GBP 15200');
    await capture(3,'proposal','GBP 76000');
    const open=await grant(host,advisor),external=await grant(host,approved);
    const profile=open.intelligence(recordPlan);
    const latest=profile.reference('budget');
    const past=profile.reference('budget',150);
    const remote=external.intelligence(recordPlan).reference('budget');
    for(const [dest,recipient,ref,correct,excluded] of [
        ['browser',advisor,latest,'15200','13100'],['docker',advisor,past,'13100','15200'],
        ['remote',approved,remote,'15200','13100']]){
        assert.match(await run(dest,recipient,ref),/"delta":"response"/);
        const payload=JSON.stringify(requests.at(-1));
        assert(payload.includes(correct));
        assert(!payload.includes(excluded)&&!/76000|student-123|advisor-3|student-cases/.test(payload));
    }
    assert.equal(requests.length,6);
    await capture(4,'application','GBP 18500');
    for(const [dest,recipient,ref] of [['docker',advisor,latest],['browser',advisor,latest],['remote',approved,remote]]){
        assert.match(await run(dest,recipient,ref),/Memory turn unavailable/);
    }
    assert.equal(await captureSession.intelligence(recordPlan).forget('budget'),'erased');
    assert.match(await run('docker',advisor,past),/Memory turn unavailable/);
    assert.equal(requests.length,6);
    console.log('Intelligence references on three intercepted transports passed. Three conflicts and one erasure blocked before inference.');
}
