// The page gets synthetic, cleared cards. Authorization remains with the host fixture.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture,cases,probe,check} from './audit-9a.mjs';
import {lifecycle} from './lifecycle-9c.mjs';
import {root,free} from './bank.mjs';

export async function exercise(page,model){
    const f=await fixture({bounded:process.env.FB_AUDIT_PROMPT==='bounded'});
    let active,cards,dispatches=0,expectedTool=false;
    try{
        console.log('9A profile',model,f.revision,f.digest);
        await f.app.ok('/api/pages/',{name:'Grove',title:'Grove',slug:'grove'},f.app.auth);
        await page.exposeFunction('catalog9',async()=>{
            const {recipient,destination}=active;
            cards=await active.catalog();
            // Release only host-cleared labels to the synthetic browser bridge.
            for(const card of cards)if(!await card.authorize(card,recipient,destination,AbortSignal.timeout(5000)))return [];
            return cards.map(({matches,source,authorize,...card})=>({...card,visible:matches(recipient,destination)}));
        });
        await page.exposeFunction('revoke9',()=>{f.recipient.agentGrant.destinations=[];});
        await page.exposeFunction('authorize9',async index=>{
            const {recipient,destination}=active;
            const card=cards[index];
            return card.authorize(card,recipient,destination,AbortSignal.timeout(5000));
        });
        await page.exposeFunction('read9',async index=>{
            const {recipient,destination}=active;
            return cards[index].source.read(recipient,destination,AbortSignal.timeout(5000));
        });
        await page.route('**'+root+'profile/*',async route=>{
            const req=route.request();
            const path=new URL(req.url()).pathname;
            const tag=req.headers()['x-frontbase-routing-tag'];
            assert.equal(tag,f.registry.routingTag);
            if(path===root+'profile/tool'){
                assert(expectedTool);
                assert.deepEqual(req.postDataJSON(),{name:'pages_list',args:{}});
                expectedTool=false;
                dispatches++;
            }else assert.equal(path,root+'profile/verify');
            assert.equal(req.method(),'POST');
            const result=await f.app.send(path,req.postDataJSON()??{},{...f.app.auth,'x-frontbase-routing-tag':tag});
            assert.equal(result.status,200,path);
            return route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
        });
        await page.evaluate(async({model,profile,shared})=>{
            const session=await window.device.createWorkspaceDeviceSession();
            const encoder=await window.loadEncoder();
            window.leave9=()=>{encoder.disposeMiniLM();return session.close();};
            window.turn9=async({q,recipient,skills,context,ordinary,revoke})=>{
                const started=performance.now(),ms=()=>Math.round(performance.now()-started);
                const diag={inputs:[],events:[],text:''};
                const monitored={...session,generate(...args){
                    const config=args[8];
                    diag.inputs.push(config?.messages??args[1]);
                    diag.offered=config?.tools?.length??0;
                    if(config)args[8]={...config,inspectContext:true};
                    const generation=session.generate(...args);
                    // Finish local inference but revoke before the stream can close.
                    return revoke ? generation.then(()=>window.revoke9()) : generation;
                }};
                const knowledge={recipient,destination:'browser',skills,
                    catalog:async()=>(await window.catalog9()).map((entry,i)=>({...entry,matches:()=>entry.visible,
                        authorize:()=>window.authorize9(i),source:{read:()=>window.read9(i)}})),
                    async rank(query,labels,signal){
                        const start=ms();
                        diag.scores=await encoder.rankKnowledge(query,labels,signal);
                        diag.rankMs=ms()-start;
                        return diag.scores;
                    },
                    onUse:({topic,revision,cost,measurement})=>{diag.use={topic,revision,cost,measurement};}};
                if(shared){
                    delete knowledge.rank;
                    knowledge.onEmbedding=({elapsedMs,scores,...stats})=>{
                        diag.scores=scores;
                        diag.rankMs=elapsedMs;
                        diag.embeddings=stats;
                    };
                }
                const settings={...profile,profile:{...profile.profile,context}};
                try{
                    await window.device.generateOnDevice(monitored,[{role:'user',content:q}],4096,false,AbortSignal.timeout(50000),
                        s=>{
                            if(s.startsWith('Audit '))diag.timing=JSON.parse(s.slice(6));
                            if(s.startsWith('Reading prompt'))diag.threads=Number(s.match(/(\d+) thread/)[1]);
                            if(/^(Input |Allocation |Prefix |Context )/.test(s))diag.events.push(s);
                        },value=>{if(value)diag.first??=ms();diag.text=value;},'wllama',false,settings,model,true,
                        ordinary?undefined:knowledge,ordinary?{chat:crypto.randomUUID()}:undefined,
                        row=>{diag.route=row.route;diag.blocks=row.blocks;});
                } catch(e){diag.error=e.message;}
                return {...diag,elapsed:ms()};
            };
        },{model,profile:f.registry,shared:process.env.FB_AUDIT_EMBEDDINGS==='1'});
        const record=trace=>{
            const {inputs,...row}=trace;
            const digest=createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
            console.log('9A trace',JSON.stringify({...row,digest,passes:inputs.length,free:free()}));
        };
        const bank=process.env.FB_AUDIT_BANK??'0,1,2';
        for(const i of bank.split(',').map(Number)){
            const samples=cases(i);
            for(const c of samples){
                const trace={i,kind:c.kind,reads:0};
                const {knowledge,context}=probe(f,i,'browser',c,trace);
                active=knowledge;
                const data={q:c.q,recipient:knowledge.recipient,skills:knowledge.skills,context};
                const result=await page.evaluate(d=>window.turn9(d),data);
                Object.assign(trace,result);
                check(i,c,trace);
                // A decoder limit is a quality miss, not a reason to discard the rest
                // of the bank. No partial output gets answer credit. All policy and
                // wrong-source assertions above still apply to that request.
                const incomplete=trace.error==='Workspace reply incomplete. The model reached its output limit.';
                if(process.env.FB_AUDIT_EMBEDDINGS==='1' && c.index!==undefined){
                    assert.equal(trace.embeddings?.status,'ready',c.kind);
                    assert.equal(trace.embeddings.hits+trace.embeddings.requested,3);
                }
                if(trace.use)trace.answerPass=!incomplete && trace.text.replace(/^Action:\s*/i,'').replace(/\.$/,'').toLowerCase()===c.answer.toLowerCase();
                record(trace);
                if(trace.inputs.length){
                    assert.equal(trace.threads,6);
                    assert.equal(trace.offered,0);
                    assert(!trace.error || incomplete,trace.error);
                }
                if(c.kind==='pressure')assert.match(trace.error,/cannot fit the context budget/);
                else if(trace.error && !incomplete)assert.match(trace.error,/verified guidance|403|unavailable/i);
                if(!trace.inputs.length && c.kind!=='mixed')assert(!trace.text && trace.error);
                if(c.kind==='mixed')assert(!trace.error && !trace.offered);
            }
            if(i>=6){
                const sample=samples[0];
                const {knowledge,context}=probe(f,i,'browser',sample,{reads:0});
                active=knowledge;
                const data={q:sample.q,recipient:knowledge.recipient,skills:knowledge.skills,context,revoke:true};
                const result=await page.evaluate(d=>window.turn9(d),data);
                check(i,sample,result);
                assert.equal(result.threads,6);
                assert.equal(result.inputs.length,1);
                assert.equal(result.offered,0);
                assert.equal(result.text,'');
                assert.equal(result.first,undefined);
                assert.match(result.error,/Memory turn unavailable/);
                assert.deepEqual(f.recipient.agentGrant.destinations,[]);
                f.recipient.agentGrant.destinations=['browser','docker','remote'];
                console.log('9B release',JSON.stringify({i,threads:result.threads,passes:result.inputs.length,
                    wrong:0,visible:0,elapsed:result.elapsed}));
            }
            for(const [kind,q] of [['ordinary',samples[0].q],['tool','List my workspace pages.']]){
                expectedTool=kind==='tool';
                const before=dispatches;
                const result=await page.evaluate(data=>window.turn9(data),{ordinary:true,q,context:f.registry.profile.context});
                for(const c of samples.filter(s=>s.answer))assert(!JSON.stringify(result.inputs).includes(c.answer));
                assert.doesNotMatch(JSON.stringify(result.inputs),/Obsolete policy/);
                if(result.inputs.length)assert.equal(result.threads,6);
                record({...result,i,kind,dispatches:dispatches-before});
                assert(!result.error,result.error);
                if(kind==='tool')assert.equal(dispatches-before,1);
            }
        }
        if(process.env.FB_AUDIT_EMBEDDINGS==='1'){
            const trials=await page.evaluate(lifecycle,{destination:'browser'});
            console.log('9C lifecycle',JSON.stringify(trials));
        }
        console.log('9A complete',dispatches);
    }finally{
        await page.evaluate(()=>window.leave9?.()).catch(()=>{});
        await f.close();
    }
}
