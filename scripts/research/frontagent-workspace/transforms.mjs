// New independent spans. Disjoint vocabulary from the browser prompt comparison.
import assert from 'node:assert/strict';
import {routeWorkspaceTurn,WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';
const profile={name:'QA',systemPrompt:WORKSPACE_DEFAULT_PROMPT,tools:['pages_list','pages_get'],skills:[]};
const signal=new AbortController().signal;
const tools=profile.tools.map(name=>({name,write:false}));
const evaluate=(query)=>routeWorkspaceTurn({query,scope:'literal',signal,profile,tools,current:()=>true,
    read:()=>assert.fail('A string transformation must not read workspace data')});
const nouns='intake permits articles payroll jobs quotes repairs supplies journal pricing survey terms resources courses locations videos support distributors dispatch staff'.split(' ');
const tally={};
async function verify(bank,q,expected){
    const r=await evaluate(q);
    const item=tally[bank]??={n:0,correct:0};
    const ok=expected===null?!r.text&&!r.review&&r.kind!=='read':r.kind==='answer'&&r.text===expected;
    item.n++;
    if(ok)item.correct++;else item.example??=[q,expected,r.reason,r.text];
}
for(let i=0;i<100;i++){
    const words=[nouns[i%20],nouns[(i+3)%20],'item'+i,nouns[(i+7)%20]];
    const idx=i%4;
    const cmd=['Give me','What is','Extract','Return','Tell me'][i%5];
    const position=['first','second','third','last'][idx];
    const target=['string','label','title','name','field'][Math.floor(i/4)%5];
    const spelling=words.join(i%5===1?'   ':' ');
    await verify('positions',cmd+' the '+position+' word in the '+target+' "'+spelling+'".',words[idx]);
    const sep=['slash','dash','colon','pipe','underscore'][i%5];
    const source=words.slice(1,3).join(i%2?' '+ '/-:|_'[i%5]+' ':'/-:|_'[i%5]);
    await verify('delimiters','Which word is '+(i%2?'after':'before')+' the '+sep+' in "'+source+'"?',words[i%2?2:1]);
    const uncertain=[
        'Which word comes after the slash in "'+words.join('/')+'"?',
        'What is the first word of the live page with ID "'+words[2]+'"?',
        'Extract the second word in "'+words[2]+'" then publish it.',
        'What is the last word in "'+spelling+'" or "'+words[2]+'"?',
        'What is the second word in "'+words[2]+'"?',
    ][i%5];
    await verify('unsupported',uncertain,null);
}
console.log(JSON.stringify(tally));
assert(Object.values(tally).every(t=>t.correct===t.n));