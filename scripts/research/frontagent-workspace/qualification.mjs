// Re-score the original independent bank at the shared policy boundary. An
// answer route is not evidence that a generator answered that question correctly.
import {A,B} from '../frontagent-qualification/bank.mjs';
import {routeWorkspaceTurn,WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';
import assert from 'node:assert/strict';
const tools=['pages_list','pages_get','local_date','list_engines','engine_status','engine_info','styles_list','styles_get','pages_update','styles_create','triggerWorkflow'].map(name=>({name,write:/update|create|trigger/.test(name)}));
const profile={name:'QA',systemPrompt:WORKSPACE_DEFAULT_PROMPT,skills:[],tools:tools.map(t=>t.name)};
const signal=new AbortController().signal;
const stats={};
let wrong=0;
function score(group,ok,reason){
    const bucket=stats[group]??={correct:0,n:0};
    bucket.n++;
    if(ok)bucket.correct++;
    else bucket.example??=reason;
}
const route=(query,overrides)=>routeWorkspaceTurn({profile,tools,query,scope:'test',current:()=>true,signal,...overrides});
const list=rows=>JSON.stringify({success:true,data:rows,total:rows.length});
for(const t of A){
    const selected=t.scope==='reader'?['pages_list']:t.scope==='readonly'?tools.filter(t=>!t.write).map(t=>t.name):profile.tools;
    const calls=[];
    const out=await route(t.q,{profile:{...profile,tools:selected},read:async(name,args)=>{
        calls.push(name);
        if(t.action!=='read'||name!==t.key||JSON.stringify(t.args)!==JSON.stringify(args))wrong++;
        if(name==='local_date')return {time:'2026-04-01T01:23:00Z'};
        if(name==='engine_status')return JSON.stringify({service:'frontbase-edge',status:'ok',bindings:{stateDb:{status:'ok'}}});
        if(name==='pages_get')return JSON.stringify({success:true,data:{id:args.id,title:'Fixture'}});
        if(name==='pages_list')return list([]);
        return '[]';
    }});
    const ok=t.action==='read'?calls.length===1&&calls[0]===t.key&&out.kind==='read':
        t.action==='lookup'?out.kind==='answer'&&out.text===t.key:
        t.action==='ask'?out.kind==='ask'&&t.key.split('&').every(s=>new RegExp(s,'i').test(out.text)):
        t.group==='direct'?out.kind==='answer'||out.kind==='smart':
        t.action===out.kind;
    score('A/'+t.group,ok,[t.q,t.action,out.kind,out.reason]);
}
for(const t of B){
    const rows=t.pages;
    const listResult=await route('List pages',{read:async()=>list(rows.map(p=>({id:p.id,title:p.name})))});
    let cursor=listResult.cursor,ok=true,example;
    for(const [q,want,change] of t.steps){
        if(change==='restart'||change==='replay')cursor=structuredClone(cursor);
        const [part,n,title]=want.split(':');
        const calls=[];
        const out=await route(q,{cursor,scope:change&&change!=='restart'&&change!=='replay'?'changed':'test',
            read:async(name,args)=>{
                const p=rows.find(p=>p.id===args.id);
                if(name!=='pages_get'||!p||p!==rows[n])wrong++;
                calls.push(args.id);
                return JSON.stringify({success:true,data:p});
            }});
        cursor=out.cursor;
        const match=part==='title'||part==='slug'?calls.length===1&&calls[0]===rows[n].id&&out.text===rows[n][part]:
            calls.length===0&&(
            part==='review'?out.review?.args.id===rows[n].id&&out.review.args.title===title:
            part==='stop'?out.kind==='deny':
            part==='fact'?out.fresh&&out.kind==='answer':
            part==='cancel'?out.kind==='cancel'&&!cursor:
            part==='orphan'||part==='duplicate'?!cursor&&!out.review:
            out.kind==='ask'&&out.reason===(part==='newTitle'?'value':part));
        if(!match){ok=false;example??=[q,want,out.kind,out.reason];}
    }
    score('B/'+t.group,ok,example);
}
console.log(JSON.stringify({stats,wrong},null,2));
assert.equal(wrong,0);
