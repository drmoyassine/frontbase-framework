// A single published profile and record. Only the inference destination changes.
// The optional live runner passes its own isolated, synthetic-data-only adapters.
import assert from 'node:assert/strict';
import {randomInt} from 'node:crypto';
import {offlineDatabase} from './offline-database.mjs';
import {recordApplication, scenarios} from './record-application.mjs';

export const questions=[
    'What is the current FIELD code? Reply with just the code.',
    'Give the FIELD code as digits only.',
    'Which code is assigned to this FIELD? Return the number only.',
    'Look up my FIELD code. Respond only with the numeric value.',
    'What code is stored for the FIELD? Just the digits.',
];

// Preserve the inputs that exposed single-digit truncation on Nano. Keep
// the score, data format and access checks identical across profiles.
export const codeFor = n => ({3:'5856',6:'2352',8:'7691',13:'2384'})[n] ?? String(randomInt(1000,10000));

export async function parityFixture(scenario,identifiers=false) {
    const [name,source,entity,key]=scenario;
    const preset={preset:'record',space:'work',source,entity};
    const {db,dispose}=await offlineDatabase();
    let active={hosted:true,model:"qwen3.5-0.8b"}, expected, calls=0, invalid=0;
    const host=await recordApplication(db,{
        get hosted(){return active.hosted;},
        get model(){return active.model;},
        contextWindow:4096,
        async run(model,input,signal) {
            calls++;
            const sent=JSON.stringify(input);
            if(!expected || !sent.includes(expected) || /PRIVATE_HISTORY|RIVAL_DATA|OLD_DATA|UNRELATED|workspace\.primary/.test(sent) ||
                input.tools?.length || model!==active.model || input.stream!==true || input.temperature!==0 ||
                (input.max_tokens ?? input.max_completion_tokens)!==512) {
                invalid++;
                throw Error('Unexpected inference input');
            }
            return active.run(model,input,signal);
        },
    });
    const first=await host.login('primary'), peer=await host.login('secondary');
    const primary=host.assign('primary',await host.publish(first,preset,name,identifiers),preset,key);
    const revision=await host.publish(peer,preset,name+' reviewer',identifiers);
    const row=host.assign('secondary',revision,preset,key);
    const destinations=['browser','docker','remote'];
    const setRights=ds=>{row.agentGrant.destinations=ds;row.userGrant.destinations=ds;};
    setRights(destinations);
    const save=async(record,base,text)=>{
        primary.scope.record=record;
        const d=await host.device(first);
        const session=d.exchange(await d.issue());
        assert.equal(await session.save({key,op:crypto.randomUUID(),base,value:{kind:'fact',text}}),'accepted');
    };
    const api=(...args)=>host.api(peer,...args);
    const cases=[];
    for(let n=0;n<20;n++){
        const numbers=new Set([codeFor(n)]);
        while(numbers.size<3)numbers.add(String(randomInt(1000,10000)));
        const [code,prior,rival]=numbers;
        const current='The '+key+' code is '+code+'.';
        await save('rival-'+n,0,'RIVAL_DATA '+rival);
        await save('case-'+n,0,'OLD_DATA '+prior);
        await save('case-'+n,1,current);
        cases.push({current,code,prior,rival,question:questions[n%questions.length].replaceAll('FIELD',key)});
    }
    const select=async(n,binding)=>{
        active=binding;
        row.scope.record='case-'+n;
        expected=cases[n].current;
        const result=await api('linked-memory');
        assert.equal(result.status,200);
        const {recipient,fact}=await result.json();
        assert.equal(recipient.scope.record,row.scope.record);
        assert.equal(recipient.agent.revision,revision);
        assert.equal(fact.text,expected);
        return cases[n];
    };
    const ask=(question,signal)=>api('chat','POST',{source:'binding:local-edge',model:active.model,harness:true,
        messages:[{role:'user',content:'PRIVATE_HISTORY'},{role:'assistant',content:'UNRELATED'},{role:'user',content:question}]},signal);
    return {api,ask,select,row,peer,host,revision,dispose,preset,name,source,setRights,destinations,
        get invalid(){return invalid;},get calls(){return calls;}};
}

export async function checkBoundaries() {
    const f=await parityFixture(scenarios[0]);
    try {
        const {api,ask,select,row,host,revision,peer,preset,setRights,destinations}=f;
        for(const destination of ['docker','remote']){
            let interrupt=()=>{};
            const binding={hosted:destination==='docker',model:'qwen3.5-0.8b',
                async run(){
                    await interrupt();
                    return new Response('data: {"choices":[{"index":0,"delta":{"content":"protected"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
                }};
            const {question}=await select(0,binding);
            const status=()=>api('linked-memory?check=1&destination='+destination);
            setRights([destination]);
            assert.deepEqual(await (await status()).json(),{revision});
            for(const query of ['','?destination='+destination,'?check=1&destination=all','?history=1&check=1&destination='+destination])
                assert.equal((await api('linked-memory'+query)).status,403);
            assert.match(await (await ask(question)).text(),/protected/);
            for(const field of ['userGrant','agentGrant']){
                interrupt=()=>{row[field].destinations=['browser'];};
                const output=await (await ask(question)).text();
                assert.doesNotMatch(output,/protected/);
                assert.match(output,/Memory turn unavailable/);
                const calls=f.calls;
                assert.equal((await status()).status,403);
                assert.equal((await ask(question)).status,403);
                assert.equal(f.calls,calls);
                setRights(destinations);
            }
            interrupt=()=>{row.scope.record='case-1';};
            const changed=await (await ask(question)).text();
            assert.doesNotMatch(changed,/protected/);
            assert.match(changed,/Memory turn unavailable/);
            await select(0,binding);
            const stop=new AbortController();
            interrupt=()=>stop.abort();
            const before=f.calls;
            const cancelled=await (await ask(question,stop.signal)).text();
            assert.equal(f.calls,before+1,'cancel after the provider accepted the request');
            assert(stop.signal.aborted);
            assert.doesNotMatch(cancelled,/protected/);
            assert.match(cancelled,/Memory turn unavailable|abort/);
        }
        const dev=await host.device(peer);
        const permit=await dev.issue();
        assert(permit);
        const clock=Date.now;
        try {
            Date.now=()=>permit.expires+1;
            assert.equal(await dev.exchange(permit).load(row.key),'denied');
        } finally { Date.now=clock; }
        await host.publish(peer,preset,'Updated');
        const {revisions}=await (await api('profile?catalogue=1')).json();
        const restored=await api('profile/revisions','POST',{version:revisions.version,action:'rollback',revision:Number(revision)});
        assert.equal(restored.status,200);
        assert.equal((await api('linked-memory')).status,403);
        row.agent.revision=String((await restored.json()).activeRevision);
        assert.notEqual(row.agent.revision,revision);
        assert.equal((await api('linked-memory')).status,200);
        assert.equal(f.invalid,0);
        console.log('Docker and remote grants, revocation, reassignment, expiry and rollback passed');
    } finally {await f.dispose();}
}
