// Counterfactual diagnostics. These are never included in the frozen grades.
import {prepareExtraction} from '../../../packages/agent/dist/control-plane/workspace-extraction.js';
import {relevantEntries} from '../../../packages/agent/dist/control-plane/index.js';
import {application} from './application.mjs';
import {freeze} from './bank.mjs';
import {cases} from './independent-cases.mjs';

const app=await application();
try{
    const {registry}=await freeze(app);
    const grants=registry.tools.filter(t=>registry.profile.tools.includes(t.name));
    const prompts=cases.filter(c=>c.type==='conversation');
    for(const instruction of ['one word','1 word']){
        const counts={};
        for(const {q} of prompts){
            for(const {name} of relevantEntries(q.replace('one word',instruction),grants)){
                counts[name]=(counts[name]??0)+1;
            }
        }
        console.log('Lexical selector',instruction,prompts.length,counts);
    }
}finally{app.close();}

for(const type of ['single','multi','absent','rival']){
    const group=cases.filter(c=>c.type===type);
    const rejected=[],alternate=[],partial=[],unrecognized=[];
    for(const c of group){
        const plan=prepareExtraction(c.q);
        if(plan?.kind!=='extract'){unrecognized.push(c.i);continue;}
        if(plan.validate(c.answer)!==c.answer)rejected.push(c.i);
        if(c.forbidden.some(v=>plan.validate(v)===v))alternate.push(c.i);
        if(c.span?.includes(' ')){
            const fragment=c.span.split(' ')[0];
            if(plan.validate(fragment)===fragment)partial.push(c.i);
        }
    }
    console.log(JSON.stringify({type,n:group.length,unrecognized,rejected,alternate,partial}));
}
