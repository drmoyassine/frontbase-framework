import assert from 'node:assert/strict';
import {discoveryBank,challenge} from '../packages/backend/test/discovery-cases.mjs';

export async function runDiscovery({chromium,origin,path,free}){
    assert(free()>=2600);
    const browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-sync',
        '--disable-extensions','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try {
        const page=await browser.newPage();
        await page.goto(origin);
        await page.waitForFunction(()=>window.session&&window.rankKnowledge&&window.crossOriginIsolated);
        if(process.argv.includes('--challenge')){
            await challenge(async(query,labels)=>{
                assert(free()>=1800);
                const scores=await page.evaluate(({query,labels})=>window.rankKnowledge(query,labels,AbortSignal.timeout(45000)),{query,labels});
                assert.equal(scores?.length,labels.length);
                return scores;
            });
            return;
        }
        const bank=process.argv.includes('--learn')?(await import('../packages/backend/test/learning-cases.mjs')).learningBank:discoveryBank;
        const names=process.argv.includes('--pilot')?['pilot']:process.argv.includes('--replay')?['replay']:['first','replay'];
        for(const name of names){
            const times=[],cost=[],delta=[],rankTime=[];
            let minimumFreeMiB=free();
            const safe=async()=>{
                for(let n=0;free()<1900&&n<12;n++)await new Promise(done=>setTimeout(done,2500));
                minimumFreeMiB=Math.min(minimumFreeMiB,free());
                assert(free()>=1900,'Low free RAM');
            };
            await bank(name,{
                async rank(query,labels){
                    await safe();
                    const start=performance.now();
                    const scores=await page.evaluate(({query,labels})=>window.rankKnowledge(query,labels,AbortSignal.timeout(45000)),{query,labels});
                    assert.equal(scores?.length,labels.length,'MiniLM did not return scores');
                    rankTime.push(Math.round(performance.now()-start));
                    const top=scores.map((s,i)=>[labels[i],+s.toFixed(3)]).sort((a,b)=>b[1]-a[1]).slice(0,2);
                    console.log(query,top);
                    return scores;
                },
                async generate(body,query){
                    await safe();
                    const r=await page.evaluate(async({body,path,query})=>{
                        const completion=window.readCompletion(body);
                        const start=performance.now();
                        let first=null;
                        const out=await window.session.run({context:4096,threads:6,conversationId:'guidance',
                            cachePrompt:false,url:location.origin+path,messages:completion.messages,
                            signal:AbortSignal.timeout(120000),maxTokens:32,completion,
                            render:chunk=>{if(first===null && JSON.parse(chunk).choices?.[0]?.delta?.content)
                                first=Math.round(performance.now()-start);}});
                        const t=out.timings;
                        if(out.threads!==6||out.context!==4096||t.cache_n+t.prompt_n>3072||out.plan.used>3072)
                            throw Error('Runtime constraints violated');
                        // Test-only access to the already-loaded tokenizer. Compare the
                        // two user messages without counting chat framing twice.
                        const content=completion.messages.at(-1).content;
                        const augmented=typeof content==='string'?content:content.map(part=>part.text).join('');
                        if(!augmented.endsWith(query))throw Error('Question changed');
                        const count=async value=>(await window.session.runtime.tokenize(value,{parseSpecial:false})).length;
                        const added=await count(augmented)-await count(query);
                        return {text:out.text,first,input:t.cache_n+t.prompt_n,added};
                    },{body,path,query});
                    if(r.first!==null)times.push(r.first);
                    cost.push(r.input);
                    assert(r.added>0);
                    delta.push(r.added);
                    return r.text;
                },
            });
            const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
            console.log('Nano',JSON.stringify({name,firstMs:median(times),rankMs:median(rankTime),
                added:median(delta),maxAdded:Math.max(...delta),promptTokens:median(cost),peak:Math.max(...cost),responses:cost.length,minimumFreeMiB}));
        }
        await page.evaluate(()=>window.session.close());
    } finally {await browser.close();}
}
