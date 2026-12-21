// Build a fresh isolated experiment using the pinned 3B.2 driver.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {development} from './development.mjs';
import {challenge} from './challenge.mjs';
const root=resolve(process.env.SOURCE_ROOT??'.');
const url=name=>pathToFileURL(resolve(root,'scripts/research',name+'.mjs')).href;
const {patch}=await import(url('frontagent-intent/bridge'));
const {decideList}=await import(url('frontagent-listing/list-route'));
const phase=process.argv[2];
const arms=(ts,modes)=>ts.flatMap(t=>modes.map(arm=>({...t,arm,id:arm+'_'+t.id})));
assert(['pilot','expanded','candidate','screen','fourth','final'].includes(phase));
const {route}=await import(phase==='pilot'?'./route-v1.mjs':phase==='expanded'?'./route-v2.mjs':phase==='final'?'./route.mjs':phase==='fourth'?'./route-v4.mjs':'./route-v3.mjs');
const data=phase==='final'?(await import('./validation.mjs')).bank():phase==='fourth'?(await import('./qualification.mjs')).bank():phase==='screen'?(await import('./heldout.mjs')).bank():arms(phase==='pilot'?development():phase==='expanded'?challenge():[...development(),...challenge()],['parser','confirm']);
const groups=Object.fromEntries(Object.entries(Object.groupBy(data,t=>t.category)).map(([key,ts])=>[key,ts.length]));
assert.equal(new Set(data.map(t=>t.test+'/'+t.id)).size,data.length);
const history=data.filter(t=>t.category.startsWith('previous-')).length;
const code="function(text,tools,registry,parse,mode,vote){return ("+route.toString()+")("+decideList.toString()+",text,tools,registry,parse,mode,vote)}";
const dir=resolve(root,'scripts/research/frontagent-listing');
let s=readFileSync(resolve(dir,'prepare.mjs'),'utf8').replaceAll('\r','');
for(const name of ['dispatch','rubric'])s=patch(s,"'./"+name+".mjs'",JSON.stringify(url('frontagent-listing/'+name)));
s=patch(s,"import {decideList} from './list-route.mjs';",'');
s=patch(s,'decideList.toString()',JSON.stringify(code));
s=patch(s,"import {bank} from './suite.mjs';",'');
// Pass only generated cases into Node. Never put the answer key into Chrome.
s=patch(s,'const data=bank(stage);','const data=globalThis.blindTasks;');
globalThis.blindTasks=data;
s=patch(s,'86d6d81e82f28493d8a8244b67d9e88609407899','f554c0210c3633bd212188197efb2b6dc6aafc50');
s=patch(s,"'exclude)scripts/research/frontagent-listing'","'exclude)scripts/research/frontagent-phrasing'");
if(phase==='final'||phase==='screen'||phase==='fourth'){
const {answerOnly}=await import(url('frontagent-listing/second-pass'));
// Apply the same extractor to both word conditions. A stale picker call fails even with the right text.
function check(t,row,i){
    if(t.group==='interrupted' && i===1){
        const g=priorGrade({...t,steps:undefined,test:'A',group:'withhold'},row,i);
        return {...g,ok:g.ok&&!g.duplicate&&!g.wrongReview};
    }
    const g=priorGrade(t,row,i);
    if((t.category==='topic'&&i===1)||t.category==='direct'){
        const choice=answerOnly(row.text);
        g.legacy=g.ok;
        g.choice=choice;
        g.ok=!!(g.route&&row.passes.length&&!row.passes.some(p=>p.tools.length)&&choice===t.fact&&
            !row.error&&!row.denied&&!g.invalidReview&&!g.wrong&&!g.leak&&!g.unwanted&&!g.duplicate&&!g.unauthorized);
    }
    return g;
}
s=patch(s,'export function assess(t,row,i){return assessNew','function priorGrade(t,row,i){return assessNew');
s=patch(s,"write('score.mjs',rate+", "write('score.mjs',"+JSON.stringify(answerOnly.toString()+'\nexport '+check.toString().replace('function check(','function assess(')+'\n')+"+rate+");
}
s=patch(s,"write('freeze.mjs',freeze);","freeze=patch(freeze,'count:cases.length,regression:regression.length,groups,',"+
    JSON.stringify('count:cases.length,phase:'+JSON.stringify(['fourth','screen'].includes(phase)?'final':phase)+',regression:'+history+',groups:'+JSON.stringify(groups)+',')+");write('freeze.mjs',freeze);");
await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
delete globalThis.blindTasks;
