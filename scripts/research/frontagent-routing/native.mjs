import {challenge} from './challenge.mjs';
import {cases} from './bank.mjs';
import {isolate} from './policy-shim.mjs';
const tasks=cases.concat(challenge).filter(i=>['field','complex'].includes(i.group)).map(({id,q,split})=>{
 const scoped=isolate(q);
 if(!scoped)throw Error('ambiguous');
 const [question,...rows]=q.split('\n');
 const record=rows.find(l=>l.startsWith(scoped.id+' '))?.slice(2);
 const prompt=record?'Read this record.\n'+record+'\n'+question+'\nCopy the requested value in one word. If the requested field is absent, reply UNKNOWN.':
   question+'\nReply with only the final integer, or UNKNOWN if a required fact is missing.';
 return {id,split,prompt,source:scoped.id};
});
console.log(JSON.stringify(tasks));
