// Run from the repo root after building @frontbase/agent. No inference or network.
// Check literal evidence in the selected input, not what a model might guess.
import assert from 'node:assert/strict';
import { conversationRecord, compactWorkspaceHistory, workingTransport, workingTurn, workingState, fitChatContext } from '../packages/agent/dist/control-plane/index.js';

const goal = 'shortlist three London universities';
const id = '1d4fe37f-d7fb-43f5-b02a-10962906a618';
const request = 'Continue with the original goal, current limit and case ID.';
const messages = [];
const checkpoints = [];
for (let n = 1; n <= 100; n++) {
    const instruction = n === 1 ? `Goal: ${goal} within GBP 20000. Reference ${id}.`
        : n === 50 ? 'Correction: increase the annual limit to GBP 24000.'
        : `Check document number ${n} against the application checklist. Please list all missing items.`;
    messages.push(
        { role: 'user', content: instruction },
        { role: 'assistant', content: `Document ${n} has been checked. All required fields are present. Continue with the next document.` },
    );
    if (![5, 25, 50, 75, 100].includes(n)) continue;

    const source = [...messages, {role: 'user', content: request}];
    const copy = structuredClone(source);

    // Record the old path separately. A failed control never changes acceptance.
    const control=compactWorkspaceHistory(source,4096,1024).map(m=>m.content).join('\n');
    const restored=JSON.parse(JSON.stringify(conversationRecord('nano',1,source)));
    assert.deepEqual(restored.working,workingState(source));
    for(const channel of ['browser','hosted']){
        const input=channel==='browser'?restored.messages:workingTransport(restored.messages);
        if(channel==='hosted')assert(input.length<=99);
        const {messages,fragments}=workingTurn(input);
        const fit=await fitChatContext(messages,{window:4096,output:1024,fragments});
        const text=fit.messages.at(-1).content;
        assert(text.endsWith(request));
        assert(fit.plan.used<=3072);
        assert.deepEqual(source,copy);
        const correction=n<50?text.includes('GBP 20000'):text.includes('GBP 24000')&&!text.includes('GBP 20000');
        checkpoints.push({channel,exchanges:n,legacyGoal:control.includes(goal),used:fit.plan.used,goal:text.includes(goal),
            exactID:text.includes(id),correction});
    }
}
console.table(checkpoints);
assert(checkpoints.every(row=>row.goal&&row.exactID&&row.correction),
    'Missing original objective, case ID or budget correction');
