// Sprint 3D. Lab policy. The evidence contract is supplied by a host, never by the model.
// Scores can rank available options, but can't select a record, grant access or run a write.
import {run} from '../frontagent-capabilities/operators.mjs';
import {integerArithmetic} from '../../../packages/agent/dist/control-plane/workspace-requests.js';

const ask=(why='missing-evidence')=>({via:'ask',why,value:'ASK'});
const deny=()=>({via:'deny'});
const reply=(via,value,source)=>({via,value,...source?{source}:{}});
const key=x=>String(x).toLowerCase();
function select(query,table,host,version){
    if(!host.valid()||!table?.length||table.length>40)return deny();
    if(!table.every(r=>Array.isArray(r)&&r.length===3&&r.every(v=>typeof v==='string'&&v.length<70)))return deny();
    let q=key(query.trim().replace(/[.?!]$/,''));
    if(version>=2){
        // Normalize whole requests only. Do not erase negation, corrections or extra criteria.
        q=q.replace(/^(?:please |(?:can|could|would) you )/,'')
            .replace(/^(?:what was|what's|give me|find|fetch|return|tell me) the /,'what is the ')
            .replace(/^for ([a-z]+), (?:what is|show me) the ([a-z]+) ([a-z]+)$/,'what is the $2 $3 for $1')
            .replace(/^(?:which|what) ([a-z]+) is (current|previous|approved) (?:for|at) ([a-z]+)$/,'what is the $2 $1 for $3')
            .replace(/^(?:pick|select|find) the /,'choose the ')
            .replace(/^which ([a-z]+) costs (?:the )?least and (?:fits|holds) /,'choose the cheapest $1 for ')
            .replace(/ (?:that|which) (?:holds|fits|can (?:carry|hold|fit)) /,' for ')
            .replace(/ (?:or more|or greater) (?:([a-z]+))$/,' or more $1');
    }
    const field=host.field;
    if(field==='capacity'){
        const m=/^(?:choose|name|pick|which is) the (?:cheapest|least expensive|lowest cost) [a-z]+ (?:for|with|with capacity for) (?:at least )?(\d{1,6})(?: or more)? [a-z]+(?:[.?] (?:return its|give the) name)?$/.exec(q);
        if(!m||table.some(r=>!/^[a-z]+$/i.test(r[0])||!/^capacity \d{1,8}$/.test(r[1])||!/^cost \d{1,8}$/.test(r[2])))return ask('criteria');
        const rows=table.map(([id,a,b])=>({id,capacity:Number(a.slice(9)),price:Number(b.slice(5))}));
        if(new Set(rows.map(r=>key(r.id))).size!==rows.length)return ask('duplicate');
        const choice=run({kind:'alternatives',capacity:Number(m[1]),pairs:false},host.forRows(rows));
        if(choice.action==='denied'||!host.valid())return deny();
        return choice.action==='answer'?reply('rank',choice.value,choice.sources[0]):ask('capacity-or-tie');
    }
    if(!/^[a-z]+$/.test(field))return deny();
    const match=/^(?:what is|show me) the (current|previous|approved) ([a-z]+) (?:for|at) ([a-z]+)$/.exec(q);
    if(!match||match[2]!==field)return ask('field-or-target');
    const rows=table.filter(([name,status])=>key(name)===match[3]&&key(status)===match[1]);
    if(rows.length!==1||!/^[a-z0-9-]{1,40}$/i.test(rows[0][2]))return ask('no-single-match');
    return host.valid()?reply('field',rows[0][2],table.indexOf(rows[0])+1):deny();
}

export function resolve(input,version=1){
    const {query,table,host,base}=input;
    if(!host.valid())return deny();
    if(base.kind==='deny')return deny();
    if(table)return select(query,table,host,version);
    if(base.kind==='ask')return ask(base.reason);
    if(base.kind==='answer'&&base.text&&['literal-word','calculation'].includes(base.reason))return reply('exact',base.text);
    if(version>=2){
        const normalized=query.trim().replace(/^(?:how much is|how many is|evaluate|work out|what's)\s+/i,'Calculate ');
        const value=integerArithmetic(normalized);
        if(value!=null)return reply('exact',value);
        if(/^(?:what|how)\b/i.test(query)&&query.match(/\b\d+\b/g)?.length===1&&/\b(weigh|weight|cost|price|distance|mass)\b/i.test(query))
            return ask('rate-or-unit');
    }
    return {via:'generate',why:base.reason};
}

export function eligible(arm,budget){
    if(!['direct','bounded'].includes(arm)||!budget?.p95)return false;
    if(![budget.remainingCalls,budget.prompt,budget.maxOutput,budget.reserve,budget.window,budget.availableMs,budget.p95[arm]]
        .every(v=>Number.isSafeInteger(v)&&v>=0))return false;
    const cost=arm==='bounded'?1024:64;
    return budget.enabled&&budget.remainingCalls>0&&(arm!=='bounded'||budget.thinking)&&
        budget.prompt<=Math.floor(budget.window*0.75)&&budget.prompt+cost+budget.reserve<=budget.window&&
        budget.availableMs>=budget.p95[arm]&&budget.maxOutput>=cost;
}
