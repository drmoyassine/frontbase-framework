// Entry point checks. SQLite, local administrator, scripted binding, no network or paid inference.
import assert from 'node:assert/strict';
import {fixture,cases} from './audit-9a.mjs';
import {defaultVisitorPolicy,publicVisitorTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {root} from './bank.mjs';

const f=await fixture();
try{
    const {auth,ok,send,host}=f.app;
    const chat=async q=>{
        const res=await send(root+'chat',{model:'qwen3.5-0.8b',source:'binding:local-edge',harness:true,
            messages:[{role:'user',content:'PRIVATE_MARKER'},{role:'assistant',content:'Earlier private'},
                {role:'user',content:q}]},auth);
        await res.text();
        return res.status;
    };
    for(const i of [0,1,2]){
        const before=host.requests.length;
        assert.equal(await chat(cases(i)[0].q),200);
        assert.equal(host.requests.length,before+1);
        const input=JSON.stringify(host.requests.at(-1).messages);
        assert(input.includes(cases(i)[0].q));
        assert.doesNotMatch(input,/Check seals|Verify receipt|Record mileage|Inspect straps|Scan label|Count keys/);
    }
    console.log('Published workspace ordinary route: 3 requests, no injected published guidance');
    const path=root+'profile';
    const state=async()=>(await ok(path+'?catalogue=1',null,auth)).revisions;
    const preset={preset:'record',space:'work',source:'maintenance',entity:'machine'};
    const profile={...f.registry.profile,context:{...f.registry.profile.context,memory:preset}};
    const draft=await ok(path+'/revisions',{version:(await state()).version,profile},auth,'PUT');
    assert.deepEqual((await ok(path,null,auth)).profile,f.registry.profile);
    const active=await ok(path+'/revisions',{action:'publish',version:draft.version},auth);
    assert.deepEqual(active.active,profile);
    const grant=host.assign('primary',String(active.activeRevision),preset,'technician');
    const device=await host.device(auth.cookie);
    const store=device.exchange(await device.issue());
    assert.equal(await store.save({op:crypto.randomUUID(),key:'technician',base:0,value:{kind:'fact',text:'Unit Maple'}}),'accepted');
    const q='What is the current technician? Also list my pages.';
    const before=host.requests.length;
    assert.equal(await chat(q),200);
    const last=host.requests.at(-1);
    assert.match(JSON.stringify(last.messages),/Unit Maple/);
    assert.doesNotMatch(JSON.stringify(last.messages),/PRIVATE_MARKER|Earlier private|pages_list|Check seals/);
    assert(!last.tools?.length);
    grant.agentGrant.destinations=['browser'];
    assert.equal(await chat(q),403);
    assert.equal(host.requests.length,before+1);
    console.log('Linked revision',active.activeRevision,'fact only, no tools or history, stopped after narrowing');
    const base='/api/edge-engines/local-edge/agent-profiles';
    const policy=defaultVisitorPolicy();
    policy.context={...policy.context,historyTurns:1,budget:4096,notes:false};
    policy.skills=[{name:'Format',description:'Answer briefly.'}];
    policy.loop.browserThreads=6;
    policy.calculator=true;
    const topics=[['North','South','equipment returns'],['East','West','parcel collection'],['Red','Blue','vehicle handover']];
    policy.answers=topics.flatMap(([a,b,label])=>[a,b].map(name=>({name:name+' '+label,description:'Desk '+name})));
    const {id,revisionState}=await ok(base+'?draft=1',{name:'Public help',slug:'public-help',visitor_model:'nano',
        system_prompt:'PRIVATE_MARKER',visitor_runtime:'browser',visitor_policy:policy,
        visitor_instructions:'Answer from public information.'},auth);
    const endpoint='/api/frontagent/visitor/'+id;
    assert.equal((await send(endpoint)).status,404);
    await ok(base+'/'+id+'/revisions',{version:revisionState.version,action:'publish'},auth);
    const pub=await ok(endpoint);
    assert.deepEqual(pub.policy,policy);
    assert.doesNotMatch(JSON.stringify(pub),/PRIVATE_MARKER|Unit Maple|pages_list|workspace\.primary/);
    const ask=question=>{
        const plan=publicVisitorTurn(pub,[{role:'user',content:question}],question);
        assert.match(plan.system,/Answer briefly/);
        assert.equal(plan.contextLimits.budget,4096);
        const answers=plan.tools.find(t=>t.name==='public_answers')?.run();
        return Array.isArray(answers)?answers.map(r=>r.name):[];
    };
    let pass=0,wrong=0;
    for(const [a,b,label] of topics)for(const [question,expected] of [
        [a+' '+label,[a+' '+label]],[b+' '+label,[b+' '+label]],[label,[]],[a+' or '+b+' '+label,[]]]){
        const got=ask(question);
        wrong+=got.filter(name=>!expected.includes(name)).length;
        if(JSON.stringify(got)===JSON.stringify(expected))pass++;
    }
    console.log('Published visitor public-answer selection',{pass,total:12,wrong});
    assert.equal(wrong,0);assert.equal(pass,12);
    // Fresh names, units, short codes, qualifiers in different positions and reversed catalogs.
    let checked=0;
    for(const [pattern,keys] of [
        ['Museum # admission',['adult','junior','group','guest']],
        ['Room #',['101','102','103','104']],
        ['Depot # hours',['A','B','C','D']],
        ['# service area',['lake','hill','coast','river']],
        ['Line # status',['amber','green','red','blue']],
    ]){
        const titles=keys.map(k=>pattern.replace('#',k));
        const answers=titles.map((name,i)=>({name,description:'Desk '+(10+i)}));
        for(const mode of ['smart','tools'])for(const order of [answers,[...answers].reverse()]){
            const sample={...pub,policy:{...policy,loop:{...policy.loop,mode},answers:order}};
            const probe=(q,expected)=>{
                const value=publicVisitorTurn(sample,[{role:'user',content:q}],q)
                    .tools.find(t=>t.name==='public_answers')?.run();
                assert.deepEqual(Array.isArray(value)?value:[],expected,q);
                checked++;
            };
            for(const [j,name] of titles.entries())probe('Tell me about '+name.toUpperCase()+'?', [answers[j]]);
            probe(pattern.replace('#',''),[]);
            probe(pattern.replace('#','unknown'),[]);
            probe(pattern.replace('#',keys[0]+' or '+keys[1]),[]);
        }
    }
    console.log('Visitor holdout, both modes and orders',checked);
}finally{await f.close();}
