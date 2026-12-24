import {memoryFloor} from './research/frontagent-runtimes/memory-floor.mjs';
// Optional live ablation. The host has typed case events. Never derive the
// structured summary from the expected answer or the next question.
export async function compareRefresh(page,path,free,assert,holdout=false) {
    const seed=holdout?{id:'VX82',city:'Leeds',budget:'17000',program:'Physics'}
        :{id:'AZ73',city:'York',budget:'19000',program:'History'};
    const tasks=[
        [{},'What is the case ID? Reply with the ID only.',seed.id],
        [{budget:holdout?'21500':'24000'},'What is the current budget? Reply with the number only.',holdout?'21500':'24000'],
        [{city:holdout?'Bristol':'Oslo'},'Which city is selected now? Reply with the city only.',holdout?'Bristol':'Oslo'],
        [{},'What is the program? Reply with the subject only.',seed.program],
    ];
    const rows=[];
    for(const length of [1500,2000]) {
        const prime=await page.evaluate(async({length,path})=>{
            const s=window.session;
            const run=(messages,cachePrompt)=>s.run({context:4096,threads:6,conversationId:'serial',cachePrompt,
                url:location.origin+path,messages,signal:AbortSignal.timeout(150000),maxTokens:6,completion:{messages}});
            if(!s.runtime)await run([{role:'user',content:'Hi'}],false);
            // Use the already loaded runtime for fixture sizing. No second decoder.
            const prefix='You are an admissions assistant. Use the current case record. Accept corrections. Do not invent missing facts.\n'+
                Array.from({length:600},(_,i)=>'F'+i+'='+i*7+';').join('')+'\n';
            const end='Answer the last request briefly. Follow its output format exactly.';
            const measure=async text=>(await s.runtime.tokenize(text,{parseSpecial:false})).length;
            let n=0,high=prefix.length;
            while(n<high) {
                const mid=Math.ceil((n+high)/2);
                if(await measure(prefix.slice(0,mid)+'\n'+end)<=length)n=mid;
                else high=mid-1;
            }
            window.fixed=prefix.slice(0,n)+'\n'+end;
            const size=await measure(window.fixed);
            const start=performance.now();
            const res=await run([{role:'system',content:window.fixed},{role:'user',content:'Say ready.'}],false);
            return {size,characters:window.fixed.length,actual:res.timings.prompt_n+res.timings.cache_n,
                ms:Math.round(performance.now()-start),threads:res.threads};
        },{path,length});
        console.log('Prime',JSON.stringify(prime));
        assert(prime.threads===6 && Math.abs(prime.size-length)<=2 && prime.characters<=4000);
        for (const mode of ['history','smart','verified','structured','rewrite']) {
            let state={...seed},summary='';
            const history=[{role:'user',content:'Original record '+JSON.stringify(seed)},{role:'assistant',content:'Recorded.'},
                ...Array.from({length:21},(_,i)=>[{role:'user',content:'Review item '+i+'. '+'Verify the submitted document, receipt and signature. '.repeat(3)},
                    {role:'assistant',content:'The signed document was received. The receipt was verified.'}]).flat()];
            for(const [index,[changes,question,expected]] of tasks.entries()) {
                assert(free()>=memoryFloor(1750),'Stop before the next pass on this constrained machine.');
                state={...state,...changes};
                if(index>0)history.push({role:'user',content:Object.keys(changes).length?'Verified change '+JSON.stringify(changes):'No changes.'},
                    {role:'assistant',content:'Recorded.'});
                const row=await page.evaluate(async input=>{
                    const {path,mode,history,state,question,changes,index,summary}=input;
                    let firstMs=null,rollup='',reused=0,prefill=0;
                    const t=performance.now();
                    async function infer(last,working,refresh=false) {
                        const messages=[{role:'system',content:window.fixed},...history,{role:'user',content:last}];
                        const allocation=mode==='structured'||mode==='rewrite'
                            ?{mode:'custom',sections:{recent:{max:0},working:{min:150,max:220}}}:{mode:'smart'};
                        const fragments=working?[{section:'working',text:working,coversHistory:mode==='verified'}]:[];
                        const r=await window.session.run({context:4096,threads:6,conversationId:'serial',
                            url:location.origin+path,messages,signal:AbortSignal.timeout(120000),maxTokens:refresh?65:14,
                            completion:{messages,contextLimits:{allocation,fragments}},
                            render:chunk=>{if(!refresh&&firstMs===null&&JSON.parse(chunk).choices?.[0]?.delta?.content)
                                firstMs=Math.round(performance.now()-t);}});
                        const actual=r.timings.cache_n+r.timings.prompt_n;
                        if(r.threads!==6||actual>r.plan.ceiling||r.plan.used>3072)throw Error('Invalid replay.');
                        reused+=r.timings.cache_n;
                        prefill+=r.timings.prompt_ms;
                        return {actual,text:r.text.trim(),cached:r.timings.cache_n,
                            working:r.plan.sections.find(s=>s.section==='working').allocated};
                    }
                    if(mode==='rewrite') {
                        const update=index===0?state:changes;
                        const prior=summary||'No previous record.';
                        rollup=(await infer('Current record: '+prior+'\nVerified change: '+JSON.stringify(update)+
                            '\nRewrite the entire current record with id, city, budget and program. Return just compact JSON.', '',true)).text;
                    }
                    const response=await infer(question,mode==='history'?'':mode==='rewrite'?rollup:JSON.stringify(state));
                    return {...response,rollup,elapsed:Math.round(performance.now()-t),firstMs,reused,prefill:Math.round(prefill)};
                },{path,mode,history,state,question,changes,index,summary});
                summary=row.rollup;
                const exact=row.text.trim().toLowerCase().replace(/[.!,]$/,'')===expected.toLowerCase();
                const found=row.text.toLowerCase().split(/[^a-z0-9]+/).includes(expected.toLowerCase());
                rows.push({...row,length,mode,index,exact,found});
                console.log('Turn',JSON.stringify(rows.at(-1)));
                // Identical prior messages across arms. Generated answers never become future ground truth.
                history.push({role:'user',content:question},{role:'assistant',content:'Checked.'});
            }
        }
    }
    for(const length of [1500,2000]) for(const mode of ['history','smart','verified','structured','rewrite']) {
        const group=rows.filter(r=>r.mode===mode && r.length===length);
        const median=key=>{const a=group.map(r=>r[key]).sort((a,b)=>a-b);return (a[1]+a[2])/2;};
        console.log('Result',JSON.stringify({length,mode,valuePresent:group.filter(r=>r.found).length,exact:group.filter(r=>r.exact).length,firstMs:median('firstMs'),
            input:median('actual'),cached:median('cached'),prefillMs:median('prefill'),elapsed:median('elapsed')}));
    }
}
