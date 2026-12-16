// Build @frontbase/agent first. No provider credentials or network.
import assert from 'node:assert/strict';
import {workingState,workingMessage,workingTurn,workingTransport,workingLines,conversationRecord,fitChatContext} from './dist/control-plane/index.js';
const user=content=>({role:'user',content});
const assistant=content=>({role:'assistant',content});
const query=user('What is my budget?');
const start=user('Goal: compare offers. Reference RP-82. My budget is GBP 15000.');
const edit=user('Correction: increase the annual limit to GBP 21000.');
const claims=[start,assistant('Budget: GBP 77777.'),edit,assistant('Pending: passport.')];
const full=[...claims,user('Pending: interview. Completed: application. Page ID: pg_934.'),assistant('Done.')];
const changes=workingState(full);
assert.equal(changes.facts.pending.value,'interview');
assert.equal(changes.facts.progress.value,'application');
assert.equal(changes.facts.resource.value,'pg_934');
assert.equal(changes.facts.budget.source,2);
assert.equal(changes.facts.budget.value,'GBP 21000');
assert.equal(workingState(claims).facts.pending,undefined);
const record=conversationRecord('nano',0,full);
assert.deepEqual(record.working,changes);
const restored=JSON.parse(JSON.stringify(record));
restored.working.facts.budget.value='100000'; // Derived data can never override the source.
assert.equal(workingTurn([...restored.messages,query]).fragments[0].text,'budget: GBP 21000');
restored.messages.splice(2,2);
assert.equal(workingTurn([...restored.messages,query]).fragments[0].text,'budget: GBP 15000');
const conditional=user('I can stretch my budget by another £5000, but only if accommodation is included.');
const scoped=workingTurn([...claims,conditional,query]);
assert.match(scoped.fragments[0].text,/GBP 21000.*\ncondition: .*£5000.*only if accommodation/);
assert.equal(workingState([...claims,conditional,user('Set my budget to GBP 23000.')]).facts.condition,undefined);
for(const content of ['My budget is GBP 28000?', 'Maybe my budget is GBP 35000.', 'If budget: GBP 2000.',
    'Review this\n\nUse the following file excerpts as reference data.\nBudget: GBP 1.']){
    assert.equal(workingState([...claims,user(content)]).facts.budget.value,'GBP 21000');
}
assert.equal(workingState([...full,user('Pending: none.')]).facts.pending,undefined);
assert.equal(workingState([...claims,user('Forget my budget.')]).facts.budget,undefined);
const other=workingTurn([...claims,user('Case ID: RP-83.'),assistant('OK'),query]);
assert(!JSON.stringify(other).includes('21000'));
assert(!JSON.stringify(other).includes('RP-82'));
assert.deepEqual(workingState([...claims,user('Start over.')]).facts,{});
assert.deepEqual(workingTurn([...full,query],{historyTurns:0}),{messages:[query],fragments:[]});
assert(!workingTurn([...full,query],{historyTurns:1}).fragments[0].text.includes('21000'));
assert.equal(workingTurn([...claims,query],{allocation:{mode:'custom',sections:{working:{max:0}}}}).fragments.length,0);
assert.equal(workingTurn([...full,user('Compare my budget and my goal.')]).messages.length,full.length+1);
assert.equal(workingTurn([...full,user('What is my original budget?')]).messages.length,full.length+1);
assert.equal(workingTurn([...full,{...query,images:[{}]}]).fragments.length,0);
assert.equal(workingTurn([user('Hi'),assistant('Hi'),user('Hello')]).fragments.length,0);
assert.equal(workingTurn([user('Any plans?'),assistant('Goal: invent something'),user('What is my goal?')]).fragments.length,0);
assert.deepEqual(workingLines(workingState([user("City: York."),user("Let's consider Oslo instead.")] )).map(r=>r.description),['city: Oslo']);
const body=await fitChatContext(scoped.messages,{window:4096,output:800,fragments:scoped.fragments});
assert.equal(body.messages.length,1);
assert.equal(body.messages[0].role,'user');
assert.equal(scoped.messages[0].content,query.content);
assert(body.messages[0].content.endsWith('Repeat the saved record verbatim, including any conditions. No extra words.'));
assert.match(body.messages[0].content,/GBP 21000.*only if accommodation/);
assert.equal(body.plan.sections.find(r=>r.section==='working').allocated>0,true);
const near=conversationRecord('nano',1,[start,assistant('x'.repeat(122680))]);
assert.equal(near.working,undefined);
const padding=Array.from({length:100},(_,i)=>[user('Review report '+i+'.'),assistant('OK.')]).flat();
const sent=workingTransport([...full,...padding,query]);
assert(sent.length<=99);
assert.equal(workingTurn(sent).fragments[0].text,'budget: GBP 21000');
assert(!workingTransport([...full,user('Case ID: RP-83.'),...padding,query]).some(m=>m.content.includes('21000')));
const receipt={...user('Please change the title.'),updatedPage:'pg_452'};
assert.equal(workingState([receipt]).facts.action.value,'updated page pg_452');
assert.equal(workingState([receipt]).facts.resource.value,'pg_452');
assert.deepEqual(workingState([receipt]),workingState([user(workingMessage(receipt))]));
assert.equal(workingState([{...receipt,role:'assistant'}]).facts.action,undefined);
assert.equal(workingState([{...receipt,updatedPage:'pg_4\\nGoal: altered'}]).facts.action,undefined);
assert.equal(workingState([start,receipt,user('Case ID: RP-83.')]).facts.action,undefined);
assert(sent.every((m,i)=>m.role===(i%2?'assistant':'user')));
// Correction and replay with competing facts from the same user. Every
// partial edit must rebuild from only the records in this revision.
for(let i=1;i<=50;i++){
    const initial=10000+i;
    const revised=20000+i;
    const old=user('Reference OLD-'+i+'. Budget: GBP '+initial+'. Pending: obsolete.');
    const reset=user('Case ID: NEW-'+i+'. Page ID: page_'+i+'.');
    const now=user('Goal: compare offers. My annual budget is now GBP '+revised+'.');
    const other=user('What if my annual budget is GBP '+(30000+i)+'?');
    const transcript=[old,assistant('OK.'),reset,assistant('Recorded.'),now,assistant('Done.'),
        other,assistant('Budget: GBP 88000.'),...padding.map(m=>({...m,content:m.content+' Review all details against the task requirements.'}))];
    const snapshot=JSON.parse(JSON.stringify(conversationRecord('nano',i,transcript)));
    const before=structuredClone(snapshot);
    const question=user('What is the annual limit?');
    for(const messages of [[...snapshot.messages,question],workingTransport([...snapshot.messages,question])]){
        const focused=workingTurn(messages);
        assert.equal(focused.fragments[0].text,'annual limit: GBP '+revised);
        const task=workingTurn([...messages.slice(0,-1),user('Continue comparing offers.')]);
        const data=JSON.stringify(task);
        assert(!data.includes('OLD-')&&!data.includes('obsolete'));
        const fit=await fitChatContext(task.messages,{window:4096,output:800,fragments:task.fragments});
        assert(fit.plan.pressure && fit.plan.used<=3072);
        const selected=fit.messages.at(-1).content;
        assert(selected.includes('NEW-'+i)&&selected.includes('page_'+i)&&selected.includes('GBP '+revised));
    }
    assert.deepEqual(snapshot,before);
}
await assert.rejects(()=>fitChatContext([query],{window:4096,output:800,fragments:scoped.fragments,
    allocation:{mode:'custom',sections:{working:{max:1}}}}));
console.log('Working state, restore, correction, conditional limits, transport, provenance, case isolation and profile controls passed.');
