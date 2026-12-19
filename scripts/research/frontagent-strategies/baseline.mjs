import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
export const cue={
    sequence:'Work forward in prerequisite order. Skip completed steps and choose the next action that can actually begin.',
    analysis:'Separate the requirements. Compare differences or check each constraint before choosing.',
    deduction:'Apply the stated rule in the given direction. Do not assume the converse. Choose unknown if nothing follows.',
    diagnosis:'Follow each cause back up to five links. Stop at the earliest cause backed by evidence. If causes compete without a distinguishing observation, select unknown.',
    inquiry:'Ask only for the single missing fact that would change the answer. If complete, do not ask.',
    divergent:'Look for a pair using two different mechanisms. Reject paraphrases and any option that breaks a constraint.',
    convergent:'Eliminate ineligible choices first. Rank only the remaining choices by the requested criterion.',
    analogy:'Identify the relationship in the example and transfer that relationship to the new setting. Ignore surface resemblance.',
};
export function task(item,phase){
    const row=isolate(item.text);
    assert(row&&cue[item.kind]);
    const {query}=row;
    const tags=['A','B','C','D'];
    const list=item.options.map((v,i)=>tags[i]+'. '+v).join('\n');
    const system='Choose the best option using only the information in the question. Return only the letter.';
    assert(['direct','cued'].includes(phase));
    return {menu:tags,messages:[{role:'system',content:system},
        {role:'user',content:(phase==='cued'?cue[item.kind]+'\n':'')+query+'\n'+list+'\nAnswer:'}]};
}
export function decode(item,phase,pick){
    const index=task(item,phase).menu.indexOf(pick);
    assert(index>=0);
    return {answer:item.options[index],source:isolate(item.text).id};
}
export async function strategyTrials(items,mode,ask){
    const phases=mode.split('-');
    for(const [i,item] of items.entries()){
        // Alternate the order of the conditions to balance cold prefix costs.
        for(const phase of (i%2?[...phases].reverse():phases))await ask(item.id,phase,task(item,phase));
    }
}
