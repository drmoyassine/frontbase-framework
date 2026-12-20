import {task as base, cue} from './baseline.mjs';
export function task(item,phase){
    if(phase==='direct'||phase==='cued')return base(item,phase);
    if(!['text','guided'].includes(phase))throw Error(phase);
    const q=base(item,'direct').messages.at(-1).content.split('\nA. ')[0];
    const message=(phase==='guided'?cue[item.kind]+'\n':'')+q+'\n'+item.options.map(s=>'- '+s).join('\n')+'\nAnswer:';
    return {menu:item.options,messages:[
        {role:'system',content:'Choose the best option using only the information in the question. Return only the exact answer text.'},
        {role:'user',content:message}
    ]};
}
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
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
