// Optional real-browser ablation via frontagent-context-4k.mjs --reasoning.
// The Node scorer alone owns expected answers. Neither drafts nor tool inputs
// are logged. One warmed CPU decoder and one independent request at a time.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {screen,prompt,revised,choices,fresh,expressionPrompt} from './frontagent-reasoning-cases.mjs';

export async function browserTrial({messages,path,calc,repair,question,limit,menu,constrain,expressions,labels}){
    const start=performance.now(),rounds=[];
    const initial=messages;
    for(let pass=0;pass<=Number(!!repair);pass++){
        let emitted;
        // Only the disposable, warmed test session can receive constraints.
        // No schema, answer or tool choice is added to a production request.
        const runtime=window.session.runtime;
        const chat=runtime?.createChatCompletion;
        const grammar=expressions?'root ::= '+expressions.map(x=>JSON.stringify(x)).join(' | '):
            constrain && (menu?'root ::= ['+Object.keys(menu).join('')+']'
            :'root ::= "UNKNOWN" | '+(question.includes('\n')?'[AB] " " ':'')+'[0-9]{1,7}');
        if(grammar)runtime.createChatCompletion=function(input){return chat.call(this,{...input,grammar})};
        let output;
        try{output=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
            conversationId:'reasoning',cachePrompt:pass>0,maxTokens:limit,completion:{messages,generation:{temperature:0},singleLine:calc},
            signal:AbortSignal.timeout(90000),render:raw=>{
                if(emitted===undefined&&JSON.parse(raw).choices[0]?.delta.content)emitted=performance.now()-start;
            }});
        }finally{if(grammar)runtime.createChatCompletion=chat}
        const {threads,context,timings:t,text,warm}=output;
        if(threads!==6||context!==4096||!t)throw Error('Runtime mismatch');
        const before=performance.now();
        const parsed=labels?(text.trim()==='unknown'?{id:'',answer:null}:window.executeMath(labels[text.trim()],question,window.arithmetic))
            :menu?window.chooseMath(text,menu,question,window.arithmetic)
            :calc?window.executeMath(text,question,window.arithmetic):window.answerLine(text,question);
        if(grammar && !(expressions ? expressions.includes(text.trim()) : menu ? Object.hasOwn(menu,text.trim())
            : /^(?:UNKNOWN|(?:[AB] )?\d{1,7})$/.test(text.trim())))throw Error('Constraint failed');
        const diagnostic=calc?parsed:window.explicitResult(text,question);
        const tail=text.trim().split('\n').at(-1).replace(/\d+/g,'#').replace(/[a-z]+/gi,'w').replace(/[^#w.+*()/:= -]/g,'?').slice(0,35);
        rounds.push({...parsed,...(labels?{label:text.trim()}:expressions&&calc?{expression:text.trim()}:{}),diagnostic:diagnostic.answer,constrained:!!grammar,shape:parsed.issue?tail:undefined,warm,prefill:t.prompt_ms,prompt:t.prompt_n,cache:t.cache_n,decode:t.predicted_ms,
            tokens:t.predicted_n,first:Math.round(emitted??-1),tool:calc?performance.now()-before:0,
            elapsed:Math.round(performance.now()-start),cap:t.predicted_n>=limit,
            tagged:/\bFINAL\s*:/i.test(text),lines:text.trim().split('\n').length});
        if(!parsed.issue||!repair||pass===1) break;
        // On a failed structural check one retry is allowed. Exclude invalid
        // candidates from the retry. UNKNOWN is always a legal fallback.
        if(expressions)expressions=expressions.filter(x=>x==='UNKNOWN'||!window.executeMath(x,question,window.arithmetic).issue);
        messages=[...initial,{role:'assistant',content:text},{role:'user',content:parsed.issue+(menu?' Reply with one corrected letter.':' Return just the corrected calculator input.')}];
    }
    return rounds;
}

export async function browserMiB(page){
    if(process.platform!=='win32')return;
    const session=await page.context().browser().newBrowserCDPSession();
    try{
        const {processInfo}=await session.send('SystemInfo.getProcessInfo');
        const pids=processInfo.map(p=>p.id).filter(i=>Number.isSafeInteger(i)&&i>0);
        if(!pids.length)return;
        return Number(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
            '[math]::Round(((Get-Process -Id '+pids.join(',')+' -ErrorAction SilentlyContinue | Measure-Object -Property PrivateMemorySize64 -Sum).Sum)/1MB)'],
            {encoding:'utf8',windowsHide:true,timeout:10000}).trim());
    }finally{await session.detach()}
}
export async function runReasoning(page,path,free){
    const held=process.argv.includes('--fresh');
    const semantic=process.argv.includes('--semantic');
    const expressions=semantic||process.argv.includes('--expressions');
    const bounded=expressions||process.argv.includes('--bounded');
    const v2=held||bounded||process.argv.includes('--revised');
    const request=expressions?expressionPrompt:v2?revised:prompt;
    const bank=held?fresh:screen;
    const configs=held||expressions||process.argv.includes('--controls')?[0,6,7]:[0,6,2,4,7,5,3,1];
    console.log('Protocol',expressions?'expressions':bounded?'bounded':v2?'revised':'original',held?'fresh':'screen',configs.join(','));
    const pilot=process.argv.includes('--pilot');
    const inputs=pilot?[bank[0],bank[5],bank[9],bank[14]]:bank;
    const stamp=createHash('sha256').update(JSON.stringify(bank)).update(JSON.stringify(bank.map(([,q])=>configs.map(e=>request(q,e))))).digest('hex');
    console.log('Cases',stamp,inputs.length,'Chrome',page.context().browser().version());
    let low=free(),stop=false;
    const monitor=setInterval(()=>{
        low=Math.min(low,free());
        if(low<2220&&!stop){stop=true;page.close().catch(()=>{});}
    },250);
    try{
        // Run the encoder first, then release it. Only operation rankings
        // and synthetic inputs survive until the conditional Nano pass.
        const rankings=semantic?await (await import('./frontagent-reasoning-semantic.mjs'))
            .rankBank(page,inputs,choices,browserMiB):null;
        const warm=await page.evaluate(browserTrial,{messages:prompt('What is 1 plus 2?',0),path,question:'What is 1 plus 2?',limit:32});
        console.log('Warm-up',warm[0].elapsed,'ms, browser private MiB',await browserMiB(page));
        if(bounded){
            // A constant outside the menu proves the decoder honored the constraint.
            const proof=await page.evaluate(async({path})=>{
                const messages=[{role:'user',content:'Reply A.'}];
                const runtime=window.session.runtime;
                const chat=runtime.createChatCompletion;
                runtime.createChatCompletion=function(input){return chat.call(this,{...input,grammar:'root ::= "Z"'})};
                try{
                    const result=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
                        conversationId:'reasoning',cachePrompt:false,completion:{messages},maxTokens:5,signal:AbortSignal.timeout(20000)});
                    return result.text.trim()==='Z';
                }finally{runtime.createChatCompletion=chat}
            },{path});
            assert(proof,'Native grammar is unavailable. Do not report constrained trials.');
            console.log('Native grammar control passed');
        }
        const counts=Array(8).fill(0);
        for(let i=0;i<inputs.length;i++){
            for(let j=0;j<configs.length;j++){
                const e=configs[(i+j)%configs.length];
                const [id,q,expected,source='']=inputs[i];
                assert(!stop&&free()>=2220,'Paused before opening a new turn at RAM floor');
                const rounds=await page.evaluate(browserTrial,{
                    messages:request(q,e),path,calc:e>=6,repair:e===6,question:q,
                    constrain:bounded&&(e===0||e>=6),menu:!expressions&&v2&&e>=6?choices(q):null,
                    expressions:expressions&&e>=6?Object.values(choices(q)):null,
                    limit:e<6?256:v2&&!expressions?8:32,
                });
                for(const row of rounds){
                    assert(row.warm && row.prompt+row.cache<=3072 && row.tokens>0);
                    row.wrongSource=!!row.id&&row.id!==source;
                    row.diagnosticCorrect=row.id===source&&row.diagnostic===expected;
                    row.correct=row.id===source&&row.answer===expected;
                }
                const last=rounds.at(-1);
                if(last.correct)counts[e]++;
                console.log('Trial '+JSON.stringify({id,e,rounds}));
            }
            if(rankings){
                const [id,q,expected,source='']=inputs[i];
                const {ranked,ms,baseline}=rankings[i];
                const first=ranked[0];
                const gap=ranked.length===1?null:first.score-ranked[1].score;
                const consult=gap!==null&&gap<0.05;
                // Nano only sees the two retrieved alternatives, in neutral order.
                // Both policies use the same row and arithmetic guards.
                const options=ranked.slice(0,2).map(x=>x.expression).sort();
                const answer=consult?(await page.evaluate(browserTrial,{
                    messages:expressionPrompt(q,7),path,calc:true,repair:false,question:q,
                    expressions:options,limit:32,
                }))[0]:first.row;
                if(consult)assert(answer.warm&&answer.constrained&&answer.prompt<=3072);
                // Match the deterministic filtering used by MiniLM without
                // reusing its ordering or scores. Skip a forced single choice.
                const guarded=ranked.length===1?first.row:(await page.evaluate(browserTrial,{
                    messages:expressionPrompt(q,7),path,calc:true,repair:false,question:q,
                    expressions:ranked.map(x=>x.expression).sort(),limit:32,
                }))[0];
                if(ranked.length>1)assert(guarded.warm&&guarded.constrained&&guarded.prompt<=3072);
                const good=r=>!r.issue&&r.answer===expected&&r.id===source;
                console.log('Semantic '+JSON.stringify({id,ms,consult,gap,
                    guarded:good(guarded),guardedMs:guarded.elapsed??0,lexical:good(baseline.row),mini:good(first.row),hybrid:good(answer),top2:ranked.slice(0,2).some(x=>good(x.row)),
                    wrongSource:[guarded,first.row,answer,baseline.row].some(r=>!!r.id&&r.id!==source),alternatives:ranked.length,
                    nanoMs:answer.elapsed??0,decoded:answer.tokens??0,prefill:answer.prefill??0,
                    minilmChoice:first.key,abstained:first.row.answer===null,hybridAbstained:answer.answer===null}));
            }
            console.log('Completed',i+1,'of',inputs.length,'correct',counts.join(','),'min MiB',low);
        }
        console.log('End browser private MiB',await browserMiB(page),'min free',low);
    }finally{clearInterval(monitor)}
}
