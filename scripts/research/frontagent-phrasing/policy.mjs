import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import {route as a} from './route-v1.mjs';
import {route as b} from './route-v2.mjs';
import {route as c} from './route-v3.mjs';
import {route as d} from './route-v4.mjs';
import {route as e} from './route.mjs';
import {bank as final} from './validation.mjs';
import {bank as qualified} from './qualification.mjs';
import {bank} from './heldout.mjs';
import {development} from './development.mjs';
import {challenge} from './challenge.mjs';
const load=p=>import(pathToFileURL(resolve(p)));
const {decideList}=await load('scripts/research/frontagent-listing/list-route.mjs');
const {parseRead}=await load('packages/console/src/components/agent/system1Requests.ts');
const names=['pages_list','styles_list','list_engines'];
const tools=names.map(name=>({name,write:false}));
const evaluate=(t,rule)=>{
    const assigned=t.scope==='reader'?['pages_list']:names;
    const reg={tools,defaultPrompt:'lab',profile:{systemPrompt:'lab',tools:assigned}};
    const q=t.steps?.[1][0]??t.q, candidates=tools.filter(k=>assigned.includes(k.name));
    const r=rule(decideList,q,candidates,reg,parseRead,'parser');
    const expected=t.key?'read':t.group==='restricted'?'deny':t.cancel?'cancel':'ask';
    const op=parseRead(q);
    if(op&&t.key&&op.name===t.key)return {ok:true,wrong:false};
    const wrong=r?.kind==='read'&&(expected!=='read'||r.name!==t.key||parseRead(r.read)?.name!==t.key);
    const ok=!wrong&&r?.kind===expected;
    return {ok,wrong};
};
const rows=['set,category,count,original,first,expanded,third,fourth,candidate,wrong'];
for(const [split,ts] of [['discovery',development()],['challenge',challenge()],['heldout',final().filter(t=>!t.category.startsWith('previous-')&&!t.category.startsWith('transfer-')&&!t.category.startsWith('fourth-')&&!['topic','direct','revocation'].includes(t.category))],['fourth',qualified().filter(t=>!t.category.startsWith('previous-')&&!t.category.startsWith('transfer-')&&!['topic','direct','revocation'].includes(t.category))],['transfer',bank().filter(t=>!t.category.startsWith('previous-')&&!['topic','direct','revocation'].includes(t.category))]]){
    for(const [cat,rs] of Object.entries(Object.groupBy(ts,x=>x.category))){
        const rules=[(prev,...args)=>prev(...args),a,b,c,d,e];
        const counts=rules.map(rule=>rs.filter(t=>evaluate(t,rule).ok).length);
        const wrong=rs.filter(t=>evaluate(t,e).wrong).length;
        rows.push([split,cat,rs.length,...counts,wrong].join(','));
        if(wrong)process.exitCode=1;
    }
}
console.log(rows.join('\n'));
if(process.argv.includes('--save'))writeFileSync(resolve(process.env.Q_LAB,'policy.csv'),rows.join('\n')+'\n');
