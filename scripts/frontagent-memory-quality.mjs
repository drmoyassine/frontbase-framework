// Local paired retrieval and end-to-end check. Keep labels outside the page.
// Only synthetic data. Replaying a bank is a regression test, not another sample.
import assert from 'node:assert/strict';
import {memoryFloor} from './research/frontagent-runtimes/memory-floor.mjs';
import {verifyMemoryFixtures} from './frontagent-memory-regressions.mjs';
import {disputes} from './frontagent-memory-challenge.mjs';
import {run} from './frontagent-catalog-benchmark.mjs';


// Replay the same synthetic questions without counting repeated coverage
// levels as new samples. Do not start Nano or put answers in the page.
async function sweep(page,size,fixtures,free){
    let reads=0;
    for(const [pct,reverse] of [[0,false],[25,false],[25,true],[100,true]]){
        for(const [i,[question,negative]] of fixtures.entries()){
            for(const q of [question,negative]){
                assert(free()>memoryFloor(1500),'Memory floor reached');
                const result=await page.evaluate(async({n,reverse,q})=>{
                    window.resetCoverage(n,reverse);
                    let conflict=false;
                    window.memoryPolicy.onConflict=()=>{conflict=true};
                    const {keys,encoded}=await window.lookup(q);
                    return {keys,conflict,encoded};
                },{q,n:Math.floor(size*pct/100),reverse});
                const conflict=disputes.focus.includes(q);
                assert.deepEqual(result,{keys:q===question?['target-'+i]:[],conflict,
                    encoded:Math.min(16,size-Math.floor(size*pct/100))},q+' at '+pct+'%, reverse='+reverse);
                reads++;
            }
        }
        console.log('Sweep',JSON.stringify({size,pct,reverse,reads,freeMiB:free()}));
    }
}

export async function quality(page,decoder,seed,sample,free,bank,cases,extra){
    const size=Number(process.env.FB_SIZES||1000);
    const pct=Number(process.env.FB_FILL||25);
    const sources=[...cases.map(t=>t[2]),...cases.map(t=>t[3]),...extra].filter(Boolean);
    verifyMemoryFixtures(bank,cases,sources);
    assert(sources.length<=size && size<=1024 && pct>=0 && pct<=100);
    assert.equal(new Set(sources).size,sources.length);
    assert.equal(new Set(cases.flatMap(t=>t.slice(0,2).filter(Boolean))).size,cases.flatMap(t=>t.slice(0,2).filter(Boolean)).length);
    assert(free()>memoryFloor(1800));
    let min=free();
    const timer=setInterval(()=>min=Math.min(min,free()),300);
    const log=r=>console.log('QA '+JSON.stringify({bank,size,pct,...r}));
    try{
        await seed(page,size,sources.map(s=>['',s]),true);
        const count=await page.evaluate(async()=>{
            const {releaseNoteIndex,prepareNoteIndex,captureFixture}=await window.loadNoteIndex();
            releaseNoteIndex(window.discoveryDb);
            window.memoryPolicy.index='grounded';
            window.memoryPolicy.format='extract';
            const n=await prepareNoteIndex(window.discoveryDb,AbortSignal.timeout(90000));
            window.resetCoverage=captureFixture();
            window.auditEnabled=true;
            return n;
        });
        assert.equal(count,size);
        if(process.env.FB_SWEEP==='1'){
            assert(bank==='focus'&&!decoder);
            await sweep(page,size,cases,free);
            console.log('Sweep complete',JSON.stringify({size,min,privateMiB:await sample(page)}));
            return;
        }
        const start=Math.floor(size*pct/100);
        const reverse=process.env.FB_QUALITY_ORDER!=='forward';
        if(decoder)decoder.registry.profile.context={notes:true,referenceLimit:1};
        for(const [i,[query,unknown,,,expected]] of cases.entries()){
            for(const q of [query,unknown].filter(Boolean)){
                const fact=q===query?expected:null;
                await page.evaluate(({n,reverse})=>{
                    window.noteAudit=null;
                    window.trace={};
                    window.io={};
                    window.selected=null;
                    return window.resetCoverage(n,reverse);
                },{n:start,reverse});
                let generated;
                if(decoder){
                    const row=await page.evaluate(run,{model:decoder.model,registry:decoder.registry,q,system1:true,source:'notes-only'});
                    assert(!row.error&&row.text,JSON.stringify(row).slice(-500));
                    assert.deepEqual(row.calls,[]);
                    const pass=row.passes[0];
                    if(pass)assert(row.threads===6&&/\/4096/.test(row.context)&&row.passes.length===1&&row.references&&!pass.tools.length);
                    else assert(row.noEvidence);
                    generated={text:row.text,abstain:!!row.noEvidence,context:row.context,first:row.firstTextMs,
                        timings:pass?.timings,input:pass?.input,quotes:pass?.quotes,elapsed:row.totalMs};
                }else await page.evaluate(q=>window.lookup(q),q);
                const trace=await page.evaluate(()=>({audit:window.noteAudit,selected:window.selected,stats:window.trace,io:window.io}));
                assert(trace.audit?.read===size&&trace.selected&&trace.stats.encoded===Math.min(16,size-start));
                const {audit,selected,stats}=trace;
                assert(audit.dimensions===384&&Math.abs(audit.norm-1)<0.001&&audit.embeddingMs>=0);
                const hit=fact?selected[0]==='target-'+i:!selected.length;
                if(decoder){
                    assert.equal(generated.abstain,selected.length===0);
                    if(!generated.abstain){
                        // The prompt planner now prices evidence separately from the question.
                        const index=selected[0].match(/^target-(\d+)$/);
                        assert(index,'A filler record entered the prompt');
                        assert.deepEqual(generated.quotes,[sources[Number(index[1])].slice(0,120)]);
                        assert(generated.input.endsWith('\n'+q));
                        assert(generated.timings.prompt_n>0 && generated.timings.predicted_n>0);
                    }
                }
                log({i,q,fact,hit,reverse,selected,best:stats.best,second:stats.second,confirmation:stats.confirmation,
                    listMs:trace.io.list,lookupMs:audit.indexMs,embeddingMs:audit.embeddingMs,encoded:stats.encoded,
                    top:audit.top.slice(0,4),...generated});
            }
        }
        if(decoder){
            const {full,model}=decoder;
            full.profile.context=decoder.registry.profile.context;
            for(const [q,name] of [['List my workspace pages.','pages_list'],['List my workspace styles.','styles_list']]){
                const row=await page.evaluate(run,{model,registry:full,q,system1:true});
                assert(!row.error&&!row.references);
                assert.deepEqual(row.calls,[name]);
                log({tool:name});
            }
        }
        log({min,privateMiB:await sample(page)});
    }finally{clearInterval(timer);}
}
