import assert from 'node:assert/strict';
import {memoryFloor} from './research/frontagent-runtimes/memory-floor.mjs';
import {cases} from '../packages/backend/test/episode-cases.mjs';
import {WORKSPACE_DEFAULT_PROMPT} from '../packages/agent/dist/control-plane/index.js';

export async function runEpisodes(options){
    const resources=[];
    try { await run(options,resources); }
    finally { for(const db of resources)await db.dispose(); }
}

async function run({chromium,origin,path,free},resources){
    const banks=process.argv.includes('--pilot')?['pilot']:['first','replay'];
    const collect=process.argv.includes('--knowledge')?
        (await import('../packages/backend/test/knowledge-cases.mjs')).knowledgeCases:
        process.argv.includes('--proposals')?
        name=>import('../packages/backend/test/proposal-cases.mjs').then(m=>m.proposalCases(name,resources)):
        process.argv.includes('--intelligence')?
        (await import('../packages/backend/test/intelligence-cases.mjs')).intelligenceCases:cases;
    const inputs=[];
    for(const name of banks)inputs.push([name,await collect(name)]);
    assert(free()>=2300,'Low physical memory before Chrome');
    const browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-sync',
        '--disable-extensions','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try{
        const page=await browser.newPage();
        await page.goto(origin);
        await page.waitForFunction(()=>window.session&&window.crossOriginIsolated);
        for(const [name,rows] of inputs){
            let correct=0,bare=0,substitutions=0,maximum=0;
            const latency=[];
            for(const [index,test] of rows.entries()){
                // Allow a brief fluctuation to recover with the engine idle.
                for(let pause=0;free()<memoryFloor(1750)&&pause<12;pause++)await new Promise(done=>setTimeout(done,2500));
                assert(free()>=memoryFloor(1750),'Low physical memory before next probe');
                const {question,field,selected}=test;
                if(!selected)continue;
                const r=await page.evaluate(async({content,fragment,path,system,conversationId})=>{
                    const start=performance.now();
                    const messages=[{role:'system',content:system},{role:'user',content}];
                    const fragments=[{section:'working',text:fragment,required:true,fieldRead:true}];
                    let first=null;
                    const out=await window.session.run({context:4096,threads:6,conversationId,cachePrompt:false,
                        url:location.origin+path,messages,signal:AbortSignal.timeout(120000),maxTokens:22,
                        completion:{messages,contextLimits:{fragments}},render:chunk=>{
                            if(first===null&&JSON.parse(chunk).choices?.[0]?.delta?.content)
                                first=Math.round(performance.now()-start);
                        }});
                    const t=out.timings;
                    if(out.threads!==6||out.context!==4096||t.cache_n+t.prompt_n>3072||out.plan.used>3072)
                        throw Error('Runtime constraints violated');
                    return {text:out.text.trim(),first,input:t.cache_n+t.prompt_n};
                },{content:question,fragment:field+': '+selected,path,system:WORKSPACE_DEFAULT_PROMPT,conversationId:'single-unshared-slot'});
                const clean=r.text.trim().replace(/[.!]$/,'').trim();
                // Count a single, exact field line or a bare value as in the 2C
                // continuity gate. Track strict bare copies separately.
                const value=clean.replace(/^"([^"\n]*)"$/,'$1');
                if(clean===test.expected)bare++;
                if(value===test.expected||value===field+': '+test.expected){
                    correct++;
                    if(test.submit)await test.submit(value.startsWith(field+': ')?value.slice(field.length+2):value);
                }
                else console.log('Mismatch',name,index,{actual:r.text,expected:test.expected});
                if(clean.includes(test.previous)||rows.some(other=>other!==test&&clean.includes(other.expected)))substitutions++;
                if(r.first!==null)latency.push(r.first);
                maximum=Math.max(maximum,r.input);
                if((index+1)%6===0)console.log(name,index+1,correct,substitutions);
            }
            latency.sort((a,b)=>a-b);
            console.log('Nano field accuracy',JSON.stringify({name,total:rows.length,correct,bare,substitutions,
                medianFirstMs:latency[Math.floor(latency.length/2)],maximum}));
            assert.equal(substitutions,0);
            assert(correct/rows.length>=.95);
        }
        await page.evaluate(()=>window.session.close());
    }finally{await browser.close();}
}
