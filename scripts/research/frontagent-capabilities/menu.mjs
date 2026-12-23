// Sprint 3C. Offer candidate operations from a trusted task schema. No answer or decoy labels.
import {calculate} from './operators.mjs';
export function plans(kind,question){
    const nums=question.split('\n')[0].match(/\d+/g)?.map(Number)??[];
    if(kind==='calculation'&&nums.length===3){
        return [['*','-'],['*','+'],['/','-'],['/','+']].map(([op,sign])=>({nums,op,sign}));
    }
    if(kind==='composition'&&nums.length===4){
        return [0,1].flatMap(index=>['+','-'].map(sign=>({nums:[nums[index],...nums.slice(2)],op:'*',sign})));
    }
    return [];
}
function expression({nums:[a,b,c],op,sign}){return [a,op,b,sign,c].join(' ')}
export function propose(item){
    const alternatives=plans(item.kind,item.question);
    if(!alternatives.length)return null;
    const options=alternatives.map((p,i)=>'ABCD'[i]+') '+expression(p)).join('\n');
    return {...item,id:item.id+'-plan',question:item.question+'\nSelect the expression that matches the request. Do not calculate.\n'+options+'\nWhich letter, A, B, C or D?',arms:['direct']};
}
export function evaluate(item,text){
    const match=/^([A-D])[.)]?$/i.exec(text.trim());
    if(!match)return {action:'abstain'};
    const steps=plans(item.kind,item.question);
    const selected=steps['ABCD'.indexOf(match[1].toUpperCase())];
    return selected?calculate(expression(selected),selected.nums,true):{action:'abstain'};
}
