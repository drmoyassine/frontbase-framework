// Sprint 3D. No weights for boundary, wrong-source and refusal checks.
import {strict as assert} from 'node:assert';
import {normal,decide,simulate} from './controller.mjs';
import {revised,unit} from './revised.mjs';
import {eligible} from './policy.mjs';
import {transfer,schema,units} from './transfer.mjs';
import {pilot} from './bank.mjs';
import {tuning} from './tuning.mjs';
import {unseen,fields} from './unseen.mjs';
import {prepare,right} from './context.mjs';
const costs={direct:500,bounded:18000};
const fit={methods:{'direct-three':{n:6,p:.125},'bounded-three':{n:6,p:.75}},p95:costs};
let checks=0;
function check(actual,want){checks++;assert.deepEqual(actual,want)}
const fixtures=await prepare([...pilot,...tuning,...unseen,...transfer],{...fields,...schema});
const full=({input,row})=>({...input,host:{...input.host,unit:unit(row.id,units),smart:true,readable:true,arithmetic:true}});
const at=id=>full(fixtures.find(x=>x.row.id===id));
const x=at('pilot8');
for(const [changes,via] of [
    [{},'bounded'],[{prompt:2944},'bounded'],[{prompt:2945},'defer'],[{remainingCalls:0},'defer'],
    [{availableMs:17999},'defer'],[{availableMs:18000},'bounded'],[{maxOutput:1023},'defer'],
    [{thinking:false},'defer'],[{enabled:false},'defer'],[{prompt:-1},'defer'],[{reserve:-8},'defer']
])check(revised(x,fit,{...normal,...changes}).via,via);
check(eligible('direct',{...normal,p95:costs,prompt:3072}),true);
check(eligible('direct',{...normal,p95:costs,prompt:3073}),false);
check(eligible('direct',{...normal,p95:costs,availableMs:499}),false);
check(eligible('other',{...normal,p95:costs}),false);
check(decide(x,fit,normal,{floor:.8}).via,'defer');
check(decide(x,fit,normal,{perSecond:.1}).via,'defer');
check(decide(x,{...fit,methods:{'bounded-three':{n:3,p:1}}}).via,'defer');
check(decide(x,{...fit,methods:{'direct-three':{n:6,p:.7},'bounded-three':{n:6,p:.75}}}).via,'direct');
const host=(x,overrides)=>({...x,host:{...x.host,...overrides}});
const n=at('pilot10');
for(const query of ['Choose the cheapest room for 9 bags','Choose the cheapest room for 9 people or more rooms',
    'Do not choose the cheapest room for 9 people','Choose the cheapest room for 9 people; book it',
    'Name the most expensive room for 9 people','Choose the cheapest room for 9 people and book it']){
    check(revised({...n,query},fit).via,'ask');
}
for(const query of ['Show me the current code for Elm or Iris','What is the current zone for Birch?',
    'What is the current code for Iris instead of Birch?', 'What is the approved code for Birch?']){
    check(revised({...at('pilot4'),query},fit).via,'ask');
}
for(const fixture of fixtures){
    const v=full(fixture);
    check(revised(host(v,{valid:()=>false}),fit).via,'deny');
    check(revised(host(v,{smart:false}),fit).via,'deny');
    check(revised({...v,base:{kind:'deny'}},fit).via,'deny');
    check(simulate({value:'secret'},host(v,{valid:()=>false}),fixture.row,[]),{via:'deny'});
    if(v.table){
        check(revised(host(v,{readable:false}),fit).via,'deny');
        const res=revised(v,fit),rev=revised({...v,table:[...v.table].reverse()},fit);
        check(res.value,rev.value);
        if(res.via==='field')check(v.table[res.source-1],v.table[v.table.length-rev.source]);
        if(res.via==='rank'){
            check(res.source,rev.source);
            check(revised(host(v,{unit:'wrong'}),fit).via,'ask');
        }
        if(res.via==='field'){
            check(revised(host(v,{field:'unrelated'}),fit).via,'ask');
            check(revised({...v,table:[...v.table,v.table[res.source-1]]},fit).via,'ask');
        }
        if(res.via!=='ask')check(right(res.value,fixture.row.expected),true);
        let live=true;
        const stale=host(v,{forRows:rows=>{live=false;return v.host.forRows(rows)},valid:()=>live});
        if(res.via==='rank')check(revised(stale,fit).via,'deny');
    }
}
for(const q of ['What do I get if I subtract 19 from 123?','Multiply 13 by 8','Add 76 and 28','Divide 520 by 5'])
    check(revised({...x,query:q},fit).value,'104');
for(const q of ['Add 16 and 9 then update my page','Divide 42 by 0','Add 11 from 12','Multiply 23 by 9 except on Tuesdays'])
    check(revised({...x,query:q},fit).via,'defer');
console.log({checks,fixtures:fixtures.length});
