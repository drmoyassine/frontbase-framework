// Offline diagnostic only. Echoing a tool response is not a browser inference measurement.
import {all,pages} from './cases.mjs';
import {assess} from './grade.mjs';
import {installCandidate,resume} from './bridge.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
globalThis.window={previous:()=>({kind:'base'})};
const page={evaluate:async v=>typeof v==='string'?vm.runInThisContext(v):v()};
const arm=process.argv[2]??'v1';
const sets=process.env.EXTRA?{...all,...(await import('./extra.mjs')).extra}:all;
const failures=[];
for(const [split,tasks] of Object.entries(sets)){
    let correct=0;
    for(const [index,[category,...steps]] of tasks.entries()){
        await installCandidate(page,arm);
        let passed=true;
        const scope={workspace:'A',user:'U',session:'S',agent:'bot',revision:'1',permissions:'P',chat:'C'};
        let choices=pages.map(({id,name})=>({id,name})),sequence=0;
        let grants=['pages_get','pages_update'];
        for(const [q,expected,event] of steps){
            if(event!=='replay')sequence++;
            if(event==='restart')await resume(page,arm);
            if(event==='refresh')choices=choices.toReversed();
            if(['account','workspace','revision','logout','revoke'].includes(event)){
                scope[{account:'user',workspace:'workspace',revision:'revision',logout:'session',revoke:'permissions'}[event]]='changed';
                choices=[];
                if(event==='revoke')grants=[];
            }
            window.frame={choices,scope,sequence};
            const sent=[],calls=[];
            const tool={name:'pages_get',write:false,async run({id}){
                sent.push({name:'pages_get',args:{id}});
                return JSON.stringify({success:true,data:pages.find(p=>p.id===id)});
            }};
            window.recordRead=n=>calls.push(n);
            const tools=[tool,{name:'pages_update',write:true}];
            const registry={profile:{tools:grants,systemPrompt:'default',skills:[]},defaultPrompt:'default',tools};
            const plan=await window.current(q,tools,{},registry,{workspaceTurnConfig:()=>({available:[tool]}),
                tryWorkspaceRead:async question=>{
                    const id=question.split('ID ')[1].slice(0,-1);
                    calls.push('pages_get');
                    return JSON.parse(await tool.run({id})).data.title;
                },signal:new AbortController().signal});
            const ok=plan.kind==='base'?category==='pivot' && !['target','field','newTitle','orphan'].includes(expected):
                assess({plan,sent,calls,text:plan.text,grants,passes:[]},expected).ok;
            if(!ok){
                failures.push([split,index,category,q,expected,plan.reason??plan.kind]);
                passed=false;
            }
        }
        correct+=Number(passed);
    }
    console.log(split,correct,'of',tasks.length);
}
for(const item of failures)console.log(...item);
