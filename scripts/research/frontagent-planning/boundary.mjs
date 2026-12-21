// The caller supplies an already-authorized calculator task. A chat turn never
// grants a tool. A conflict inside a task fails closed instead of routing elsewhere.
import {parse,prompt,execute,scope} from './plan.mjs';

export function prepare(request){
    if(request.kind!=='integer-plan'||request.allowed!==true)return {action:'delegate'};
    const job=prompt(request.text,'typed');
    if(!job)return {action:'clarify'};
    return {action:'plan',job};
}

export function finish(request,pick){
    if(request.kind!=='integer-plan'||request.allowed!==true)return {action:'delegate'};
    const record=scope(request.text);
    if(!record||record.numbers.length===1)return execute(request.text,'?');
    return execute(request.text,parse(request.text,'typed',pick));
}
