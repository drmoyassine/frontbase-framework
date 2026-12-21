import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {installCandidate} from './bridge.mjs';
import {pages} from './cases.mjs';

// The steering signals are synthetic here. The browser screen runs the real encoder.
const weak={decision:{intent:'none',can:false,clarify:true,confidence:.96,ask:.7,support:.18},
    ranking:[{name:'pages_get',similarity:.14}]};
async function setup(){
    const reads=[];
    const window={
        previous:()=>({kind:'smart',reason:'existing-policy'}),
        frame:{sequence:0,scope:{workspace:'ws',user:'u',session:'s',agent:'a',revision:'1',chat:'c',permissions:'p'},
            choices:pages.map(({name,id})=>({name,id}))},
    };
    await installCandidate({evaluate:s=>vm.runInNewContext(s,{window,structuredClone})},'v10');
    const tools=[{name:'pages_get',write:false},{name:'pages_update',write:true}];
    const registry={tools,skills:[],defaultPrompt:'test',profile:{systemPrompt:'test',skills:[],tools:tools.map(t=>t.name)}};
    const turn=(q,advice=weak)=>{
        window.frame.sequence++;
        return window.current(q,tools,advice,registry,{
            signal:new AbortController().signal,
            tryWorkspaceRead:async s=>{reads.push(s);return 'OK';},
        });
    };
    return {turn,window,registry,reads};
}
test('a self-contained question ends the pending choice even when MiniLM is uncertain',async()=>{
    const {turn,reads}=await setup();
    assert.equal((await turn('Get a page title.')).reason,'target');
    const next=await turn('What is a number line?');
    assert(next.newTopic&&next.direct&&next.weakClarification);
    assert.equal((await turn('Use Birch.')).kind,'orphan');
    assert.deepEqual(reads,[]);
});
test('a field can finish a pending read only on the confirmed resource',async()=>{
    const {turn,reads}=await setup();
    await turn('Show a page.');
    await turn('Choose the second one.');
    const answer=await turn('What is its title?');
    assert.equal(answer.record,pages[1].id);
    assert.deepEqual(reads,['Get the title of page with ID '+pages[1].id+'.']);
});
test('a strong tool match, a known intent or a reference prevents the weak-match override',async()=>{
    for(const [input,advice] of [
        ['Where is it?',weak],['What is my workspace called?',weak],
        ['How many rooms are available?',{...weak,ranking:[{name:'rooms',similarity:.6}]}],
        ['How many rooms are available?',{...weak,decision:{...weak.decision,intent:'rooms',can:true}}],
        ['How many rooms are available?',undefined],
    ]){
        const {turn,reads}=await setup();
        await turn('Get a page title.');
        const response=await turn(input,advice??{});
        assert(!response.newTopic);
        assert.deepEqual(reads,[]);
    }
});
test('a revoked grant overrides a confident selection and suppresses a stale read',async()=>{
    const {turn,registry,reads}=await setup();
    await turn('Get a page title.');
    registry.profile.tools=['pages_update'];
    assert.equal((await turn('Use Birch.')).kind,'deny');
    assert.deepEqual(reads,[]);
});

test('distinguish general calendar knowledge from a request for the live clock',async()=>{
    const clock={decision:{intent:'local_date',can:true,clarify:false,confidence:.65},
        ranking:[{name:'local_date',similarity:.28}]};
    for(const [q,signal,clear] of [
        ['What month comes before June?',clock,true],
        ['What month starts next week?',clock,false],
        ['What day is today?',clock,false],
        ['What is the local date?',clock,false],
        ['What month comes before June?',{...clock,ranking:[{name:'local_date',similarity:.68}]},false],
        ['What month comes before June?',{...clock,decision:{...clock.decision,confidence:.96}},false],
    ]){
        const {turn,reads}=await setup();
        await turn('Get a page title.');
        assert.equal(!!(await turn(q,signal)).weakClock,clear);
        assert.deepEqual(reads,[]);
    }
});
