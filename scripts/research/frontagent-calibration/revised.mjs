// Sprint 3D. Final revision on top of frozen v2. Keep unrecognized requests unexecutable.
import {literalWord,integerArithmetic} from '../../../packages/agent/dist/control-plane/workspace-requests.js';
import {resolve} from './policy.mjs';
import {decide} from './controller.mjs';
const fieldUnits={
    pilot:{10:'people',11:'crates'},
    tune:{15:'jars',20:'desks',21:'boxes',22:'people',23:'seats'},
    fresh:{26:'cartons',31:'files',40:'seats',41:'passengers',42:'boxes',43:'jars',44:'students',45:'crates',46:'guests',47:'projects'}
};
// In a real application units come from the approved schema, not text written by the model.
export function unit(id,additional={}){
    const [,bank,n]=/^([a-z]+)(\d+)$/.exec(id);
    return (fieldUnits[bank]??additional[bank])?.[n];
}
function normalize(text){
    const q=text.trim().replace(/[.?!]$/,'').replace(/^(?:please |(?:can|could|would) you (?:please )?)/i,'');
    return q.replace(/^(?:what|which) (?:word )?(?:comes|goes|is) (after|before) (?:the )?(slash|dash|colon|pipe|underscore) in (.+)$/i,'return the word $1 the $2 in $3')
        .replace(/^(?:what is|which is|find|show me|give me|tell me|i need) the (cheapest|lowest cost|least expensive|most affordable) /i,'choose the $1 ')
        .replace(/^choose the most affordable /i,'choose the cheapest ')
        .replace(/ (?:with room for|with space for|to accommodate) /i,' for ')
        .replace(/^(?:i need|i want|read|get|retrieve) the (current|approved|previous) /i,'what is the $1 ');
}
const arithmetic=/^(?:what do i get (?:if|when) i |please )?(add|multiply|subtract|divide) (\d{1,9}) (and|by|from|to) (\d{1,9})$/i;
export function revised(input,fit,budget){
    const {host,base,table}=input;
    if(!host.valid()||base.kind==='deny'||!host.smart)return {via:'deny'};
    const query=normalize(input.query);
    const result=(via,value,extra={})=>host.valid()?{via,value,p:fit.methods[via]?.p,...extra}:{via:'deny'};
    if(table){
        if(!host.readable)return {via:'deny'};
        if(host.field==='capacity'){
            const match=/\d+(?: or (?:more|greater))? ([a-z]+)(?:[.?] (?:return its|give the) name)?$/i.exec(query);
            if(!match||match[1].toLowerCase()!==host.unit)return result('ask','ASK',{why:'units'});
        }
        const action=resolve({...input,query},2);
        if(action.via==='deny'||!host.valid())return {via:'deny'};
        return result(action.via,action.value,action);
    }
    if(base.kind==='ask')return result('ask','ASK',{why:base.reason});
    const literal=literalWord(query);
    if(literal)return result('exact',literal);
    if(!host.arithmetic)return {via:'defer'};
    const parsed=arithmetic.exec(query);
    if(parsed){
        const [,verb,x,syntax,y]=parsed;
        const terms={'add and':x+' + '+y,'add to':x+' + '+y,'subtract from':y+' - '+x,
            'multiply by':x+' * '+y,'multiply and':x+' * '+y,'divide by':x+' / '+y};
        const expression=terms[(verb+' '+syntax).toLowerCase()];
        const value=expression&&integerArithmetic('Calculate '+expression);
        if(value!=null)return result('exact',value);
    }
    // Native confidence was measured only for unsigned numerical stories.
    // A tool reference, cancellation, compound action or missing operand is outside that sample.
    const current=resolve({...input,query},2);
    if(current.via!=='generate')return result(current.via,current.value,current);
    if(/[\n;<>_=]|\b(?:cancel|ignore|publish|delete|write|forget|update|login|access|instead|unless|or|maybe|unknown|approximately|not)\b/i.test(input.query))
        return {via:'defer'};
    const route=decide(input,fit,budget);
    return host.valid()?route:{via:'deny'};
}
