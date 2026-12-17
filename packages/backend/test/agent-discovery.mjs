import assert from 'node:assert/strict';
import {discoverKnowledge,chooseGuidance,guidanceText} from '@frontbase/agent/control-plane';
import {libraryFixture,consumer,admin,id,target} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {lookup,publishCase,stream} from './discovery-cases.mjs';

const f=await libraryFixture();
try{
    const one=await publishCase(f,'tuition','one',['Tuition fees','','Check rates'],false,false,['Sponsored students']);
    const two=await publishCase(f,'rent','two',['Student housing','','Check rent'],true);
    const signal=new AbortController().signal;
    const authorized=structuredClone(consumer);
    for(const grant of [authorized.actorGrant,authorized.agentGrant])grant.destinations.push('remote');
    const cards=async(destination,person=authorized)=>{
        const library=await f.host.knowledge(f.policy('tuition',person));
        const skills=await f.host.knowledge(f.policy('rent',person));
        return [await library.card(person,destination),await skills.card(person,destination,'cost')];
    };
    const received=[],uses=[];
    const complete=async(input,init)=>{
        received.push(await new Request(input,init).json());
        return stream();
    };
    const settings=(destination,rows)=>({recipient:authorized,destination,catalog:async()=>rows,
        skills:['cost'],onUse:event=>uses.push(event)});
    const query='What are the tuition fees?';
    const ask='What about student housing?';
    let blocked=0;
    async function deny(input,q=query,extra={}){
        const before=received.length,prior=uses.length;
        const out=await lookup(input,q,complete,extra);
        assert.equal(received.length,before,'Unexpected provider request for '+q);
        assert.equal(uses.length,prior,'No use receipt on refused turn');
        assert(!out.includes('Check rates')&&!out.includes('Check rent'));
        blocked++;
    }
    for(const dest of ['browser','docker','remote']){
        const rows=await cards(dest);
        const params=settings(dest,rows);
        for (const [i,q] of [query,ask].entries()){
            const before=received.length;
            const out=await lookup(params,q,complete);
            assert.match(out,/"delta":"Ve"/);
            assert.match(out,/"delta":"rified"/);
            assert.equal(received.length,before+1);
            const sent=received.at(-1);
            assert(!sent.tools?.length);
            const data=JSON.stringify(sent);
            assert(!/Mira|XYZ-6138|Private prior|Incorrect earlier|Earlier static|director|advisor|\[private\]/.test(data));
            const last=sent.messages.at(-1);
            assert.equal(last.role,'user');
            const body=JSON.stringify(last.content);
            assert(body.includes(i?'Check rent':'Check rates'));
            assert(body.includes(i?'Step 2: Confirm totals':'Except: Sponsored students'));
            assert(!body.includes(i?'Check rates':'Check rent'));
            assert(!JSON.stringify(sent.messages.slice(0,-1)).includes('Check '));
            const trace=uses.at(-1);
            assert.deepEqual(Object.keys(trace).sort(),(i?['kind','revision','cost','measurement','topic','skillId']:
                ['kind','revision','cost','measurement','topic']).sort());
            assert.equal(trace.topic,rows[i].topic);
            assert.equal(trace.revision,1);
            assert.equal(trace.skillId,i?'cost':undefined);
            assert(trace.cost>0 && trace.cost<200);
        }
        await deny({...params,skills:[]},ask);
        await deny(params,ask,{loop:{skillMode:'off'}});
        if(dest!=='browser'){
            await deny(params,ask,{skills:[]});
            await deny(params,query,{hosted:{preview:{}}});
            await deny(params,query,{hosted:{handoff:true}});
            await deny(params,query,{hosted:{inferenceDestination:dest==='docker'?'remote':'docker'}});
        }
    }
    console.log('Browser, Docker and remote harness, published skill controls, context and trace checks passed.');
    const rows=await cards('browser');
    const input=settings('browser',rows);
    assert.equal(await one.reader.card(consumer,'remote'),null);
    assert.equal(await two.reader.card(consumer,'browser'),null);
    assert.equal(await one.reader.card(consumer,'browser','cost'),null);
    await deny({...input,recipient:member('outsider','read',target)});
    await deny({...input,recipient:{...authorized,agent:{...authorized.agent,revision:'3'}}});
    await deny({...input,recipient:member('advisor','read',{...target,workspace:'wrong'})});
    await deny({...input,destination:'remote'});
    await deny(input,'Hello');
    await deny(input,'Compare tuition fees with student housing');
    await deny({...input,rank:async()=>[.9,.88]},'Which cost?');
    await deny({...input,rank:async()=>[.37,.03]},'Budget help');
    await deny({...input,rank:async()=>[NaN,.01]});
    await deny({...input,catalog:async()=>[rows[0],rows[0]]});
    await deny(input,query,{context:{allocation:{mode:'custom',sections:{retrieved:{max:8}}}}});
    const controller=new AbortController();
    await deny({...input,rank:async()=>{controller.abort();return [1,0];}},query,{signal:controller.signal});
    const restricted=await one.reader.card(consumer,'browser',undefined,['York']);
    await deny(settings('browser',[restricted]),'Tuition fees in Lima');
    let changes=0;
    await deny({...input,catalog:async()=>changes++?[restricted,rows[1]]:rows},'Tuition fees in York');
    assert.equal(chooseGuidance('What is the first action for parcel?',['Missing parcel'],[.97]),-1);
    assert.equal(chooseGuidance('How do I start an inspection?',['Annual inspection'],[.99]),-1);
    assert.equal(chooseGuidance('How do I check an invoice?',['Unpaid invoice'],[.73]),-1);
    assert.equal(chooseGuidance('Where is the lost parcel?',['Missing parcel'],[.73]),0);
    assert.equal(chooseGuidance('Rental policy',['York rental policy','Oslo rental policy'],[.81,.6]),-1);
    assert.equal(chooseGuidance('Return deadline for 2027',['2025 return deadline','2026 return deadline'],[.4,.8]),-1);
    assert.equal(chooseGuidance('York rental policy',['York rental policy','Oslo rental policy'],[.2,.9]),0);
    const late=await discoverKnowledge(input,query,false,signal);
    assert(late);
    assert.equal(await late.source.read(consumer,'docker',signal),null);
    assert.equal(await late.source.read(admin,'browser',signal),null);
    let reads=0;
    await deny({...input,catalog:async()=>++reads===3?[]:rows});
    assert.equal(reads,3,'Ranking, context preparation, final provider boundary');
    assert.equal(chooseGuidance('Transfer fees',['Transfers','Rent'],[.45,.15]),0);
    assert.equal(chooseGuidance('Costs',['Education','Rent'],[.449,.05]),-1);
    assert.equal(chooseGuidance('Rent',['Rent'],[1.2]),-1);
    const caution=guidanceText({appliesWhen:'Transfer',exceptions:['Owner approval'],
        advice:{kind:'skill',stance:'avoid',steps:['Delete','Refund']}});
    assert(caution.includes('Avoid: Delete\nAvoid: Refund')&&caution.includes('Except: Owner approval'));
    console.log('Assignment, destination, ambiguity, cancellation, over-budget and late catalog changes passed.');

    const next=await publishCase(f,'tuition','replacement',['Tuition fees','','Use annual rate']);
    await deny(input);
    const revised=await one.reader.card(consumer,'browser');
    assert.equal(revised.revision,2);
    assert.match(await lookup(settings('browser',[revised]),query,complete),/"delta":"Ve"/);
    assert.equal(uses.at(-1).revision,2);
    assert(JSON.stringify(received.at(-1)).includes('Use annual rate'));
    const history=await next.editor.history();
    assert.equal(await next.editor.decide({op:id(),action:'rollback',version:history.version,revision:1}),'saved');
    await deny(settings('browser',[revised]));
    await deny(input);
    const rollback=await one.reader.card(consumer,'browser');
    assert.equal(rollback.revision,3);
    const restored=settings('browser',[rollback]);
    assert.match(await lookup(restored,query,complete),/"delta":"Ve"/);
    assert.equal(uses.at(-1).revision,3);
    const author=one.source.author;
    one.source.author=async()=>null;
    await deny(restored);
    one.source.author=author;
    const saved=Date.now;
    try {
        Date.now=()=>saved()+86400001;
        await deny(restored);
    }finally{Date.now=saved;}
    await deny({...restored,rank:async()=>{
        const version=(await one.editor.history()).version;
        assert.equal(await one.editor.decide({op:id(),action:'withdraw',version}),'saved');
        return [1];
    }});
    assert.equal(await one.reader.current('browser'),null);
    assert.equal(received.length,8);
    console.log('Discovery lifecycle passed',{blocked,accepted:received.length});
}finally{await f.db.dispose();}
