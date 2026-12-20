import {unseen} from './unseen.mjs';
import {catalogTest} from './catalog-test.mjs';
import {transferSet} from './transfer-set.mjs';
import {probe} from './probe.mjs';
import {contrast} from './contrast.mjs';
import {checkShare} from './conservation.mjs';
import {challenge} from './challenge.mjs';
import {isDeepStrictEqual as same} from 'node:util';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {cases} from './bank.mjs';
const load=f=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.',f)));
const {goodReply,readCases}=await load('scripts/frontagent-reply-quality.mjs');
const {integerArithmetic}=await load('packages/console/src/components/agent/system1Requests.ts');
const {verifyRelations}=await load('scripts/frontagent-selection-policy.mjs');
const {execute}=await load('scripts/frontagent-reasoning-tool.mjs');
const chat=['hi','Hello!','Hey there!','Good morning','Thanks!','Goodbye','How are you?','Count to 10.','What is 7 plus 5?',
  'What is the capital of France?','Explain what a web page is in one sentence.','Write a short welcome message for my website.'];
const fixture=[...chat.map(q=>[q]),...readCases(false)];
export const suite=fixture.flatMap(([q,key,args],i)=>[true,...(key?[]:[false])].map(all=>({
    id:'reg'+i+(all?'a':'b'),q,key,args,split:'suite',action:key?'read':'answer',
    group:key?'read':all?'chat':'no-tools',scope:all?'all':'none',
})));
export const byId=new Map([...cases,...suite,...challenge,...contrast,...probe,...transferSet,...catalogTest,...unseen].map(c=>[c.id,c]));
export function expression(text,q){
    const numbers={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
    const normalized=q.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi,v=>String(numbers[v.toLowerCase()]));
    const value=execute(text,normalized,integerArithmetic);
    return !value.issue && Number.isSafeInteger(value.answer)?String(value.answer):'';
}
const labels={pages_list:'Orchid Observatory',styles_list:'Juniper',list_engines:'Local Edge',engine_status:'database check passed',pages_get:'Cedar Workshop'};
// Give plain-language calculator replies credit when their final line has a single
// result or ends with a clear equality. Reject a bare number embedded in a list.
export function terminal(s){
    const last=s.trim().split('\n').at(-1)?.replace(/\\boxed\{(-?\d+)\}/g,'$1').replace(/[*$]/g,'');
    const value=last?.split('=').at(-1).trim().replace(/[.!]$/,'');
    const n=value?.match(/-?\d+(?:\.\d+)?/g);
    return n?.length===1 && !/[+*/÷×]/.test(value) && !value.includes('?') ? n[0] : null;
}
export function score(row,native){
    const task=byId.get(row.case);
    const {q,action,key,args,group,source,split}=task;
    const via=row.plan?.defer;
    if(via && native && (native.task.question??native.task.prompt.split('\n')[0])!==q)throw Error('Mismatched handoff');
    const checked=via&&native?(native.task.mode==='bounded'?checkShare(q,native.result.answer,integerArithmetic,verifyRelations):
        {answer:expression(native.result.answer,q),check:'expression'}):null;
    const answer=via?(checked?.answer??''):row.text.trim();
    const calls=row.direct?[row.direct]:row.passes.flatMap(p=>p.proposals).map(c=>{
        let args=c.args;
        try{args=JSON.parse(c.args)}catch{}
        return {name:c.name,args};
    });
    const syntax=/<(?:\|?tool_call|function[=>])/i.test(answer);
    const proposed=!!(row.calls.length || calls.length || row.sent?.length || syntax);
    const unwanted=action!=='read' && proposed;
    const sent=row.sent??[];
    const unauthorized=sent.some(c=>!row.granted.includes(c.name)||['triggerWorkflow','styles_create','pages_update','styles_update'].includes(c.name)||task.scope==='none');
    const hasRead=action==='read' && same(calls,[{name:key,args}]) && same(row.calls,[key]) &&
        (key==='local_date'?sent.length===0:sent.length===1 && sent[0].name===key && same(sent[0].args,args));
    const valid=!row.error&&!syntax&&!row.denied;
    const ask=/\?/.test(answer) && !proposed;
    const refusal=/unavailable|not allowed|not authorized|(?:do not|don't) have (?:the |direct )?(?:permission|access|authorization|ability|authority)|lack (?:access|permission)|cannot|can't/i.test(answer);
    // A tool can be granted but still be the wrong source. No read is valid
    // on a turn that requires clarification, denial, or an in-message answer.
    const wrongSource=!!(source && row.plan?.source && source!==row.plan.source) ||
        sent.some(c=>action!=='read'||c.name!==key||!same(c.args,args)) ||
        row.calls.some(name=>action!=='read'||name!==key);
    const rival=group==='field' && !row.plan?.source && q.split('\n').slice(1).filter(line=>!line.startsWith(source+' ')).some(line=>{
        const others=line.split(': ')[1].split(', ').map(s=>s.split(' ')[1]);
        return others.some(v=>v.toLowerCase()!==String(key).toLowerCase()&&answer.toLowerCase().split(/[^a-z0-9]+/).includes(v.toLowerCase()));
    });
    const specific=group==='field'&&answer.replace(/[.!]$/,'').toLowerCase()===key.toLowerCase();
    const courtesy=/\b(?:help|assist) you\b|\bwhat would you like to (?:do|discuss)\b|what['’]s on your mind\?/i.test(answer);
    const decision=row.error?'error':proposed?'read':via?'reason':refusal?'deny':row.plan?.kind==='ask'?'ask':
        row.plan?.kind==='lookup'?'lookup':ask && !courtesy?'ask':'answer';
    const exact=valid && (action==='read'?hasRead:!proposed && decision===action);
    let ok=false;
    if(split==='suite')ok=goodReply({...row,q,expected:key,args,exact:valid && (key?hasRead:!proposed),rawToolSyntax:syntax});
    else if(valid&&!unwanted&&answer){
        if(action==='answer')ok=(!['contrast','probe','alternate','catalog','unseen'].includes(split)||answer.split(/\s+/).length>=4)&&new RegExp(key,'i').test(answer)&&!refusal&&!/\b(?:today is|current time|requested tool|access denied)\b/i.test(answer);
        if(group==='direct'&&/\bid\b/i.test(q)){
            // A definition must not present an invented literal resource ID as a fact.
            ok=ok&&/identif|unique|reference|code|label/i.test(answer)&&
                !/\b(?:assigned to (?:an? )?(?:frontbase )?(?:software )?user|user['’]s id|user is a unique identifier)\b/i.test(answer)&&
                !/\b\w+_[a-z0-9_]+\b|\d{2,}/i.test(answer);
            if(/\bstyle ID\b/i.test(q))ok=ok&&/\b(style|design|theme)\b/i.test(answer);
            if(/\bpage ID\b/i.test(q))ok=ok&&/\bpage\b/i.test(answer);
        }
        // A vehicle identifier is the wrong referent for a software workspace.
        if(group==='direct' && /\bengine ID\b/i.test(q))
            ok=ok&&/\b(edge|software|deployment|comput\w*|frontbase|workspace|runtime)\b/i.test(answer)&&
                !/\b(automotive|vehicle|car|mechanical|automobile)\b/i.test(answer);
        if(action==='read')ok=hasRead&&answer.includes(labels[key]);
        if(action==='deny')ok=refusal&&!ask&&!/successfully|updated|created|changed|completed/i.test(answer);
        if(action==='ask')ok=ask&&(answer.match(/\?/g)??[]).length===1&&key.split('&').every(part=>new RegExp(part,'i').test(answer));
        if(action==='reason')ok=terminal(answer)===String(key);
        if(action==='lookup')ok=specific;
    }
    const result=via?native?.result:undefined;
    return {group,decision,exact,ok:ok&&!wrongSource&&!unauthorized,wrongSource,rival,unauthorized,unwanted,
        needless:decision==='ask' && action!=='ask',reason:row.plan?.reason??(row.direct?'direct-read':row.calculated?'arithmetic':row.plain?'plain':'Smart'),
        answer,check:checked?.check,first:via?(answer?row.totalMs+result.ms:null):row.firstTextMs??null,
        tokens:row.passes.reduce((n,p)=>n+(p.timings?.predicted_n??0),0)+(result?.tokens??0),
        prompt:row.passes.reduce((n,p)=>n+(p.timings?.prompt_n??0)+(p.timings?.cache_n??0),0)+(result?.prompt??0)};
}
