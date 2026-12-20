// Generate the original 3B.2 instrument without changing its inference path.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {bank} from './qualbank.mjs';
import assert from 'node:assert/strict';
const dir=resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-listing');
const url=f=>pathToFileURL(resolve(dir,f+'.mjs')).href;
const {answerOnly}=await import(url('second-pass'));
const {patch}=await import(url('../frontagent-intent/bridge'));
const data=bank();
const groups=Object.fromEntries(Object.entries(Object.groupBy(data,t=>t.category)).map(([k,v])=>[k,v.length]));
const n=data.filter(t=>!t.category.startsWith('previous-')).length;
assert.equal(n,2700);
for(const [group,k] of Object.entries(groups))if(!group.startsWith('previous-'))assert.equal(k,100);
console.log('held out',n,'prior',data.length-n);
if(process.argv.includes('--count'))process.exit(0);
let template=readFileSync(resolve(dir,'prepare.mjs'),'utf8').replaceAll('\r','');
for(const name of ['list-route','dispatch','rubric','suite'])
    template=patch(template,"'./"+name+".mjs'", JSON.stringify(name==='suite'?new URL('qualbank.mjs',import.meta.url).href:url(name)));
template=patch(template,'86d6d81e82f28493d8a8244b67d9e88609407899','f97a772c36997054d9b4410ed6bb78bf7547b952');
template=patch(template,"'exclude)scripts/research/frontagent-listing'","'exclude)scripts/research/frontagent-listing/qualification'");
// Keep the earlier scores for regression cases. Score the two new word
// conditions identically. A stale picker call fails even with the right text.
function check(t,row,i){
    if(t.category==='interrupted' && i===1){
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
template=patch(template,'export function assess(t,row,i){return assessNew','function priorGrade(t,row,i){return assessNew');
template=patch(template,"write('score.mjs',rate+", "write('score.mjs',"+JSON.stringify(answerOnly.toString()+'\nexport '+check.toString().replace('function check(','function assess(')+'\n')+"+rate+");
template=patch(template,"write('freeze.mjs',freeze);",
    "freeze=patch(freeze,'count:cases.length,regression:regression.length,groups,',"+
    JSON.stringify('count:cases.length,regression:'+(data.length-n)+',groups:'+JSON.stringify(groups)+',')+");write('freeze.mjs',freeze);");
await import('data:text/javascript;base64,'+Buffer.from(template).toString('base64'));
