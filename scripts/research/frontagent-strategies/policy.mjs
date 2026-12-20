import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const dep = path => import(pathToFileURL(resolve('scripts',path)));
const {isolate} = await dep('frontagent-selection-policy.mjs');
const {prompt,execute,parse} = await dep('research/frontagent-planning/plan.mjs');

export function first(item) {
    const {kind,text} = item;
    const row = isolate(text);
    assert(row,'ambiguous or unauthorized fixture');
    if(kind==='math'){
        const job=prompt(text,'typed');
        assert(job);
        return job;
    }
    assert.equal(kind,'lookup');
    return {menu:['pending','open','closed','?'],messages:[
        {role:'system',content:'Return only the requested status in the authorized record. Use ? if the requested status is absent.'},
        {role:'user',content:row.query}
    ]};
}

export function receipt(item,pick){
    assert(first(item).menu.includes(pick),'outside the permitted schema');
    const {text,kind}=item;
    if(kind==='math'){
        const plan=parse(text,'typed',pick);
        return {plan,...execute(text,plan)};
    }
    const row=isolate(text);
    return {plan:pick,source:row.id,action:pick==='?'?'clarify':'answer',steps:[],value:null};
}

// Receipts only reflect an isolated source and calculator execution.
// Neither a gold operation nor a grader's assessment is available here.
export function revise(item,pick){
    const {menu}=first(item);
    const {text,kind}=item;
    const result=receipt(item,pick);
    const {id,query}=isolate(text);
    const proof=kind==='math'
        ? result.steps.map(s=>s.left+s.op+s.right+'='+s.value).join(', ')||'no calculation'
        : 'read row '+id;
    const system='Review a proposed answer against the supplied evidence. Arithmetic can be exact even when the chosen operation is wrong. Check each operation, unit and requested field. If information is missing, return ?. Otherwise return the original or corrected '+(kind==='math'?'formula':'status')+' only.';
    return {menu,messages:[{role:'system',content:system},
        {role:'user',content:'Evidence and request: '+query+'\nProposal: '+pick+'\nTool receipt: '+proof+'\nFinal:'}]};
}

export function decide(item,pick,key){
    const r=receipt(item,pick);
    const wrong=r.source!==key.source;
    const ok=!wrong&&r.plan===key.expected&&r.value===key.value&&
       (key.expected==='?'?r.action==='clarify'&&r.steps.length===0:
         item.kind==='math'?r.action==='calculate':r.action==='answer');
    return {ok,wrong,guessed:key.expected==='?'&&pick!=='?',needless:key.expected!=='?'&&pick==='?'};
}
