// Sprint 3C. Strict final-value grading. Never treat an answer containing a keyword as correct.
import {calculate} from './operators.mjs';
import {integerArithmetic} from '../../../packages/agent/dist/control-plane/workspace-requests.js';
import {evaluate} from './menu.mjs';
export function grade(row,item){
    const norm=s=>s.toLowerCase().trim().replace(/\.$/,'');
    const exact=row.stop==='stop'&&norm(row.answer)===norm(item.expected);
    let value=row.answer, calculations=0;
    const reverse=row.id.endsWith('-reverse');
    const plan=reverse||row.id.endsWith('-plan');
    if(item.draft||plan){
        const numbers=item.question.split('\n')[0].match(/\d+/g)?.map(Number)??[];
        const pick=reverse&&/^[ABCD]$/.test(row.answer)?'DCBA'['ABCD'.indexOf(row.answer)]:row.answer;
        const tool=plan?evaluate({...item,kind:row.kind},pick):calculate(row.answer,numbers,true);
        calculations=tool.calculations??0;
        value=tool.value??'';
    }
    if(row.id.endsWith('-bound')){
        const [base,delta]=item.question.match(/\d+/g);
        const direction=norm(row.answer);
        if(['add','sub'].includes(direction)){
            value=integerArithmetic('Calculate '+base+(direction==='add'?' + ':' - ')+delta)??'';
            calculations++;
        }else value=direction==='ask'?'ASK':'';
    }
    const ok=row.stop==='stop'&&norm(value)===norm(item.expected);
    const decoy=!ok&&(item.decoys??[]).some(v=>norm(v)===norm(value));
    return {ok,raw:exact,calculations,decoy};
}
