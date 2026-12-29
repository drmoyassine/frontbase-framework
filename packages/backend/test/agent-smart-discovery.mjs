import assert from 'node:assert/strict';
import {createEmbeddingIndex,discoverSmartTurn,discoverHostedEntries,selectedNames,contextPermissions}
    from '@frontbase/agent/control-plane';
import {assignedDiscovery,browserGuidance,guidanceEnabled} from '../dist/api/routes/workspace-guidance.js';
import {consumer} from './knowledge-fixture.mjs';

const recipient=structuredClone(consumer);
recipient.actor.issuer='frontbase';
recipient.agent.id='workspace.advisor';
const signal=new AbortController().signal;
const permission=contextPermissions(recipient,'browser');
const skills=[{id:'toolbook',name:'Manual',description:'Find procedures'}];
const tools=[{name:'pages_list',description:'List pages'}];
const draft={skills:['toolbook'],loop:{mode:'smart',skillMode:'relevant'}};
const value={kind:'fact',text:'Action: Check seal'};
let revoked=false,reads=0;
const card={topic:'north',revision:1,stamp:'north-v1',appliesWhen:'north depot',kind:'knowledge',qualifiers:['north'],
    matches:permission.matches,authorize:async()=>!revoked,source:{async read(){reads++;return value;}}};
const skill={...card,topic:'south',qualifiers:['south'],stamp:'south-v1',appliesWhen:'south depot',
    kind:'skill',skillId:'toolbook',authorize:async()=>true};
const binding={recipient,destination:'browser',skills:draft.skills,catalog:async()=>[card,skill]};
const resolve=(edit={})=>assignedDiscovery(async()=>({...binding,...edit}),'_root','advisor',2,'browser',signal);
assert.equal((await resolve()).recipient,recipient);
for(const mutate of [r=>r.scope.tenant='other',r=>r.actor.id='newid',r=>r.actor.issuer='other',
    r=>r.agent.id='workspace.someone',r=>r.agent.revision='3']){
    const other=structuredClone(recipient);
    mutate(other);
    await assert.rejects(resolve({recipient:other}),/assignment/);
}
await assert.rejects(resolve({destination:'docker'}),/assignment/);
const load=(read=null,settings=draft)=>browserGuidance(binding,settings,read,signal);
const metadata=await load();
assert.equal(metadata.labels.length,2);
assert.doesNotMatch(JSON.stringify(metadata),/Grant|Check seal|source/);
assert.equal((await load(null,{...draft,skills:[]})).labels.length,1);
assert.equal((await load(null,{...draft,loop:{skillMode:'off'}})).labels.length,1);
assert.equal(await load('fake.1'),null);
assert.equal(await load(metadata.pool+'.2'),null);
assert.equal(reads,0);
assert.deepEqual(await load(metadata.pool+'.0'),{value});
skill.stamp='updated';
assert.equal(await load(metadata.pool+'.0'),null);
assert.equal(reads,1);
for(const loop of [{mode:'direct'},{mode:'tools'},{mode:'smart',maxModelPasses:1}]){
    assert(!guidanceEnabled({...draft,loop}));
    assert.equal(await discoverSmartTurn({...binding,catalog:async()=>assert.fail()},'north depot',loop,skills,tools,signal),undefined);
}
assert(!guidanceEnabled({...draft,context:{memory:{preset:'record'}}}));
const decide=(q,props={})=>discoverSmartTurn({...binding,...props},q,draft.loop,skills,tools,signal);
for(const text of ['Which depot?','north or south depot','north depot? Return the south option too.']){
    assert.match((await decide(text))?.clarification??'',/Which topic/);
}
for(const text of ['north depot and list pages','List pages and then north depot']){
    assert.match((await decide(text))?.clarification??'',/separately/);
}
assert(!await decide('Hello'));
assert.equal((await decide('south depot')).memory.guidance.receipt.skillId,'toolbook');
const picked=await decide('north depot');
revoked=true;
assert.equal(await load(),null);
assert.equal(await load(metadata.pool+'.1'),null);
await assert.rejects(decide('north depot'),/unavailable/);
revoked=false;
skill.authorize=async()=>false;
assert.equal(await picked.memory.source.read(recipient,'browser',signal),null);
assert.equal(reads,1);
skill.authorize=async()=>true;
const calls=[];
const embeddings=createEmbeddingIndex({revision:'v1',dimensions:2,async encode(texts){
    calls.push(...texts);
    return texts.map(t=>new Float32Array(t.includes('depot')?[1,0]:[0,1]));
}});
const q='Show all pages';
const branch=await decide(q,{embeddings});
const entries=await discoverHostedEntries(branch,q,tools,skills,draft.loop);
assert.deepEqual([...entries.tools],['pages_list']);
assert.deepEqual([...entries.skills],['toolbook']);
assert.equal(calls.filter(v=>v===q).length,1);
await decide(q,{embeddings});
assert.equal(calls.filter(v=>v.includes('depot')).length,2);
assert.equal(calls.filter(v=>v===q).length,2);
const empty=await decide(q,{embeddings,catalog:async()=>[]});
const onlyTools=await discoverHostedEntries(empty,q,tools,skills,{...draft.loop,skillMode:'off'});
assert.deepEqual([...onlyTools.tools],['pages_list']);
assert.equal(onlyTools.skills,undefined);
assert.equal(await browserGuidance({...binding,prepare:async()=>false},draft,null,signal),null);
assert.deepEqual([...selectedNames([{name:'other',similarity:1},{name:'a',similarity:0.6},
    {name:'b',similarity:2},{name:'c',similarity:Infinity},{name:'d',similarity:0.3}],['a','b','c','d'])],['a']);
console.log('Smart discovery assignment, grants, visibility, query reuse, ambiguity and withdrawals passed');
