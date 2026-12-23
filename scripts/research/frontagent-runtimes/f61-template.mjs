// Controlled, public synthetic inputs only. The Wllama API exposes the
// template and tokenizer, not the native renderer's internal token sequence.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';
const digest=text=>createHash('sha256').update(text).digest('hex');
const turn={role:'user',content:'What is the printed label?'};
const tool={type:'function',function:{name:'lookup',description:'Read a label.',parameters:{type:'object',properties:{}}}};
export async function tokenizeDocker(url,template,path){
    const rows=[];
    const post=async(route,input)=>{
        const res=await fetch(url+route,{method:'POST',signal:AbortSignal.timeout(10000),redirect:'error',
            headers:{'content-type':'application/json'},body:JSON.stringify(input)});
        assert(res.ok,route+' HTTP '+res.status);
        return res.json();
    };
    for(const mode of ['plain','thinking','tools','result']){
        const messages=[{role:'system',content:WORKSPACE_DEFAULT_PROMPT},turn];
        if(mode==='result')messages.push({role:'assistant',content:null,tool_calls:[{id:'call_1',type:'function',
            function:{name:'lookup',arguments:'{}'}}]},{role:'tool',tool_call_id:'call_1',content:'label: amber'});
        const {prompt}=await post('/apply-template',{messages,add_generation_prompt:true,
            ...(['tools','result'].includes(mode)&&{tools:[tool]}),chat_template_kwargs:{enable_thinking:mode==='thinking'}});
        assert(typeof prompt==='string'&&prompt.includes(turn.content));
        const {tokens}=await post('/tokenize',{content:prompt,add_special:false,parse_special:true});
        assert(tokens.length && tokens.every(Number.isInteger));
        rows.push({mode,prompt,tokens});
        console.log('F61 template',mode,tokens.length,digest(JSON.stringify(tokens)));
    }
    assert.equal(typeof template,'string');
    console.log('F61 template hash',digest(template),'thinking changes prefix',rows[0].prompt!==rows[1].prompt);
    writeFileSync(path,JSON.stringify({template:digest(template),rows}));
}

export function fixturePlugin(file){
    const data=JSON.parse(readFileSync(file,'utf8'));
    assert.equal(data.rows.length,4);
    return {
        name:'synthetic-template-compatibility',enforce:'pre',
        transform(code,id){
            if(!id.endsWith('/agent/wllamaSession.ts'))return;
            const marker='const runtime = this.runtime!;';
            assert(code.includes(marker));
            // Test-only code in a disposable build. Do not dump or hash private user messages.
            const test=marker+' if(!(runtime as any).__f61){'+
                'const fixed=JSON.parse('+JSON.stringify(JSON.stringify(data))+');'+
                'const t=runtime.getChatTemplate();'+
                'const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t))),n=>n.toString(16).padStart(2,"0")).join("");'+
                'if(hash!==fixed.template)throw Error("Template metadata differs");'+
                'for(const row of fixed.rows){ const actual=await runtime.tokenize(row.prompt,{addSpecial:false,parseSpecial:true});'+
                'if(JSON.stringify(actual)!==JSON.stringify(row.tokens))throw Error("Different tokenizer output"); }'+
                '(runtime as any).__f61=true;options.status?.("F61 template and IDs agree");}';
            return code.replace(marker,test);
        },
    };
}
