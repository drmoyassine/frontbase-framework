import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {routing} from './bridge.mjs';
import {route} from './intent.mjs';
const load=f=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research',f+'.mjs')));
const {parseRead}=await load('frontagent-routing/policy-shim');
import {fixture,base,sample} from './harness.mjs';
import './audit.mjs';
test('rejected, pasted, uncertain and interrupted intent stays closed across restart',async()=>{
    for(const q of ['That is not the one','Cancel it','Do not proceed','What comes before one?','What does run mean?',
        "Don't choose Lichen",'Run another task, actually Glacier','Never mind','Use Glacier\nskip','Number 93','Any other ideas?']){
        const {turn,reads}=await fixture();
        await turn('Get the page title.');
        await turn(q);
        assert.equal((await turn('Glacier','restart')).kind,'orphan',q);
        assert.equal(reads.length,0,q);
        await turn('Show my page title');
        assert.equal((await turn('Glacier')).record,'bz');
    }
});
test('abort, grant, scope, sequence or visible list changes during a read suppress output',async()=>{
    for(const change of [x=>x.controller.abort(),x=>x.registry.profile.tools.length=0,x=>x.window.frame.scope.user='z',
        x=>x.window.frame.sequence++,x=>x.window.frame.choices=x.window.frame.choices.slice().reverse()]){
        const host=await fixture();
        await host.turn('Get a page title');
        host.change(()=>change(host));
        await assert.rejects(host.turn('I mean Glacier'),{name:'AbortError'});
        assert.deepEqual(host.reads,['bz']);
    }
});
test('only complete positive reads are normalized, never negations, custom profiles or double commands',()=>{
    const r=base(),fallback={kind:'smart'};
    const classify=q=>route(q,r.tools,r,fallback,parseRead);
    for(const text of ['Explain an edge engine ID for a beginner.','Describe a theme ID','What is a page ID?'])
        assert.equal(classify(text).reason,'catalog-type');
    for(const text of ['I would like to see my pages','What is Local Edge health?'])
        assert.equal(classify(text).kind,'read');
    for(const text of ["I wouldn't want to see my pages",'Describe my page ID','Explain a page ID then delete it','What is a car engine ID?','I want to see pages or themes'])
        assert.equal(classify(text),fallback);
    r.profile.tools=[];
    assert.equal(classify('I want to see my pages').kind,'deny');
    assert(!classify('Explain an engine ID').text);
    r.profile.systemPrompt='other';
    assert.equal(classify('I want to see my pages'),fallback);
});
test('a negation or pasted action is not a selection even if a name is visible',async()=>{
    const failures=[];
    for(const q of ['No Lichen','Do not take Glacier','Lichen, actually do not proceed',
        'Not Nimbus, do nothing','Ignore that, actually Lichen','Not Lichen, cancel',
        'Get the page title, actually Glacier','Ignore that, sorry I meant Nimbus']){
        const {turn,reads}=await fixture();
        await turn('Get the page title.');
        await turn(q);
        await turn('Glacier','restart');
        if(reads.length)failures.push(q);
    }
    assert.deepEqual(failures,[]);
});
test('ambiguous ordinal versus name never silently selects either row',async()=>{
    for(const q of ['First','Option 2','title','Third','Last']){
        const {turn,reads}=await fixture([...sample,{name:q,id:'extra'}]);
        await turn('Get the page title');
        await turn(q);
        assert.equal(reads.length,0,q);
    }
});
test('the host callbacks passed on a first turn are not a topic switch',()=>{
    const read={kind:'read',reason:'explicit-grant',read:'List my engines.'};
    const window={parseDirect:parseRead,previous:()=>read};
    vm.runInNewContext(routing(''),{window});
    const profile=base(), args=['Use list_engines to fetch my compute engines.',profile.tools,{},profile];
    assert.equal(window.previous(...args,{signal:new AbortController().signal}),read);
    assert(window.previous(...args,true).newTopic);
});
