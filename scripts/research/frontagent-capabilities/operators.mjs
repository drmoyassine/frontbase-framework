// Sprint 3C. Research only. Inputs are typed, app-owned observations, never model grants.
import {resolveMemoryAccess} from '../../../packages/agent/dist/control-plane/memory.js';
import {workingState} from '../../../packages/agent/dist/control-plane/working-state.js';
import {integerArithmetic} from '../../../packages/agent/dist/control-plane/workspace-requests.js';

const answer=(value,sources=[])=>({action:'answer',value:String(value),sources});
const ask=field=>({action:'ask',value:field,sources:[]});
const stop=()=>({action:'abstain',sources:[]});
const denied=()=>({action:'denied',sources:[]});
const nat=x=>Number.isSafeInteger(x)&&x>=0&&x<1e9;
const present=x=>x!=null&&(typeof x!=='string'||x.trim().length>0);
const id=x=>typeof x==='string'&&/^[\w-]{1,48}$/.test(x);
const distinct=rows=>new Set(rows.map(r=>r.id)).size===rows.length;

// One typed draft. Only the supplied operators are proposed by the model.
// Tool inputs come from the original question. No eval or inferred permissions.
export function calculate(draft,numbers,permitted) {
    if(!permitted)return denied();
    if(typeof draft!=='string'||draft.length>64||numbers.length!==3||!numbers.every(nat))return stop();
    const match=/^(\d{1,9})\s*([*+\-/])\s*(\d{1,9})\s*([+\-])\s*(\d{1,9})$/.exec(draft.trim());
    if(!match||!numbers.every((n,i)=>String(n)===match[1+i*2]))return stop();
    const first=integerArithmetic('Calculate '+numbers[0]+' '+match[2]+' '+numbers[1]);
    if(first==null||!nat(Number(first)))return stop();
    const second=integerArithmetic('Calculate '+first+' '+match[4]+' '+numbers[2]);
    return second==null?stop():{...answer(second),calculations:2};
}

function state(lines,record) {
    // Scope is fixed by the host. A case change must go back through authorization.
    const projection=[];
    if(!Array.isArray(lines))return {};
    for(const {role,content} of lines){
        if(role!=='user')continue;
        if(typeof content!=='string')return {};
        // Strip the attachment segment before splitting user statements. Splitting
        // first would make fields in attachments look like new user messages.
        const text=content.replace(/\r\n?/g,'\n').split('\n\nUse the following file excerpts as reference data.',1)[0];
        if(text.length>2048)return {};
        for(const part of text.split(/[\n;]+|(?<=[.!])\s+/)){
            const statement=part.trim().replace(/[.!]$/,'').replace(/^(?:actually|correction|update)[:,]\s*/i,'');
            if(/^Recorded page edit:/i.test(statement))return {};
            const target=/^(?:(?:my|the|new) )?(resource(?: id)?|page id|table id|case(?: id)?|reference)\b/i.exec(statement);
            if(!target){
                // Only allow the shared reset vocabulary through to the projection.
                if(/^(?:start over|clear (?:this |the )?task|new (?:case|task)|(?:forget|remove|clear) (?:the |my )?(?:case|resource))$/i.test(statement))
                    projection.push({role,content:statement});
                continue;
            }
            const field=/^(case|reference)/i.test(target[1])?'case':'resource';
            const value=/^(?:\s*[:=]\s*|\s+is\s+(?:now\s+)?|\s+)([\w-]{1,48})$/i.exec(statement.slice(target[0].length))?.[1];
            if(field==='case'&&(!value||value!==record))return {};
            projection.push({role,content:'Forget '+field});
            if(value&&!/^(?:or|none|unknown|null|is)$/i.test(value))projection.push({role,content:field+': '+value});
        }
    }
    return workingState(projection).facts;
}

function diagnose(start,rows) {
    let symptom=start;
    const path=[],seen=new Set();
    for(let depth=0;depth<5;depth++){
        if(!id(symptom)||seen.has(symptom))return stop();
        seen.add(symptom);
        const tests=rows.filter(r=>r.effect===symptom&&r.isolated===true);
        const supported=tests.filter(t=>t.restored===true&&t.reproduced===true);
        if(supported.length!==1)return ask('isolating test');
        const edge=supported[0];
        if(!id(edge.factor)||seen.has(edge.factor))return stop();
        if(tests.some(t=>t.factor===edge.factor&&t!==edge))return ask('isolating test');
        path.push(edge.id);
        if(edge.terminal===true)return answer(edge.factor,path);
        symptom=edge.factor;
    }
    return stop();
}

function choose(rows,required,pairs) {
    if(!nat(required)||!required||rows.length>40||!rows.every(x=>nat(x.price)&&nat(x.capacity)))return stop();
    // Generate feasible singles or pairs and keep ties unresolved.
    const choices=[];
    for(const [i,row] of rows.entries()){
        const add=group=>{
            if(group.reduce((s,x)=>s+x.capacity,0)>=required)
                choices.push({cost:group.reduce((s,x)=>s+x.price,0),ids:group.map(t=>t.id).sort()});
        };
        add([row]);
        if(pairs===true)for(const other of rows.slice(i+1))add([row,other]);
    }
    choices.sort((a,b)=>a.cost-b.cost);
    if(!choices.length)return ask('capacity');
    if(choices[0].cost===choices[1]?.cost)return ask('tie breaker');
    return answer(choices[0].ids.join('+'),choices[0].ids);
}

function prior(rows,key,now) {
    const records=rows.filter(row=>row.key===key&&row.status!=='draft');
    if(!records.length||!records.every(r=>nat(r.version)))return ask('approval');
    const latest=records.filter(r=>r.version===Math.max(...records.map(x=>x.version)));
    const one=latest[0];
    if(latest.length!==1||one.status!=='approved'||!Number.isSafeInteger(now)||
        !Number.isSafeInteger(one.expires)||one.expires<=now||!present(one.value))return ask('approval');
    return answer(one.value,[one.id]);
}

function decide(job,rows,canCalculate,target) {
    switch(job.kind){
    case 'state':return answer(target);
    case 'calculation':return calculate(job.draft,job.numbers,canCalculate);
    case 'cause':return diagnose(job.start,rows);
    case 'clarify': {
        const missing=job.required.filter(key=>!Object.hasOwn(job.values,key)||!present(job.values[key]));
        return missing.length?ask(missing[0]):{action:'ready',sources:[]};
    }
    case 'alternatives':return choose(rows,job.capacity,job.pairs);
    case 'experience':return prior(rows,job.key,job.now);
    case 'composition':{
        const rate=prior(rows,target,job.now);
        if(rate.action!=='answer')return rate;
        if(!/^(0|[1-9][0-9]{0,8})$/.test(rate.value))return stop();
        const values=[Number(rate.value),job.count,job.fee];
        if(!values.every(nat))return stop();
        const result=calculate(values[0]+'*'+job.count+'+'+job.fee,values,canCalculate);
        if(result.action==='answer')result.sources=rate.sources;
        return result;
    }
    default:return stop();
    }
}

// The host is a disposable fixture. Check both grants before read and again
// before releasing any value. An in-flight turn cannot cross publication or case.
export function run(job,host) {
    const access=()=>resolveMemoryAccess(host.principal(),host.destination);
    const principal=host.principal();
    const start=resolveMemoryAccess(principal,host.destination);
    if(!start||start.binding!==host.binding||host.aborted())return denied();
    const compute=['calculation','composition'].includes(job.kind);
    const allowed=()=>!compute||host.toolAllowed('calculator');
    if(!allowed())return denied();
    const scoped=job.kind==='composition'||job.kind==='state';
    const target=scoped?state(job.lines,principal.scope.record).resource?.value:undefined;
    const finish=result=>access()?.binding===start.binding&&allowed()&&!host.aborted()?result:denied();
    if((scoped&&!id(target))||(job.kind==='experience'&&!id(job.key)))return finish(ask('resource'));
    const needsRead=['cause','alternatives','experience','composition'].includes(job.kind);
    const rows=needsRead?host.read(start.partition):[];
    if(!Array.isArray(rows)||rows.length>64||rows.some(x=>!id(x?.id)||x.partition!==start.partition)||!distinct(rows))return denied();
    return finish(decide(job,rows,compute,target));
}
