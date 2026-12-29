import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cases,fixture} from './audit-9a.mjs';
import {root,free} from './bank.mjs';

export async function exercise(page,model){
    let active,allowed=true;
    const f=await fixture({allocation:process.env.FB_9E_CUSTOM==='1'?{
        mode:'custom',toolReserve:600,reasoningReserve:100,
        sections:{working:{min:50,max:300},recent:{max:480},retrieved:{min:80,max:620}},
    }:undefined,discovery:async ctx=>{
        assert.equal(ctx.destination,'browser');
        assert.equal(ctx.user,'primary');
        if(!allowed)throw Error('Revoked');
        return {recipient:f.recipient,skills:[f.skill],destination:'browser',catalog:async()=>f.rows[active].browser.current};
    }});
    try{
        const app=f.app,ids=process.env.FB_AUDIT_BANK.split(',').map(Number);
        assert(f.registry.discovery);
        await app.ok('/api/pages/',{name:'Grove',title:'Grove',slug:'grove'},app.auth);
        const decisions=[],rows=[];
        let tools=0,expectedTool=false;
        await page.exposeFunction('withdraw9d',()=>{allowed=false;});
        await page.route('**'+root+'profile*',proxy);
        await page.route('**'+root+'profile/*',proxy);
        async function proxy(route){
            const req=route.request();
            const url=new URL(req.url()),headers=req.headers(),tag=headers['x-frontbase-routing-tag'];
            assert.equal(tag,f.registry.routingTag);
            if(url.pathname.endsWith('/tool')){
                assert(expectedTool);
                assert.deepEqual(req.postDataJSON(),{name:'pages_list',args:{}});
                expectedTool=false;
                tools++;
            }
            const read=headers['x-frontbase-guidance-read'];
            const res=await app.send(url.pathname+url.search,req.method()==='POST'?req.postDataJSON()??{}:null,
                {...app.auth,'x-frontbase-routing-tag':tag,...(read&&{'x-frontbase-guidance-read':read})});
            const body=await res.text();
            if(read && res.ok)decisions.push(Number(read.split('.')[1]));
            return route.fulfill({status:res.status,body,contentType:'application/json'});
        }
        await page.evaluate(async({settings,model})=>{
            const session=await window.device.createWorkspaceDeviceSession();
            const encoder=await window.loadEncoder();
            window.stop9d=()=>{encoder.disposeMiniLM();return session.close();};
            window.ask9d=async({query,late})=>{
                const started=performance.now(),inputs=[];
                let threads,route,text='',error,first,timing;
                const monitored={...session,generate(...args){
                    const config=args[8];
                    inputs.push(config?.messages??args[1]);
                    if(config)args[8]={...config,inspectContext:true};
                    const next=session.generate(...args);
                    return late?next.then(()=>window.withdraw9d()):next;
                }};
                try{
                    await window.device.generateOnDevice(monitored,[{role:'user',content:query}],4096,false,
                        AbortSignal.timeout(50000),s=>{
                            if(s.startsWith('Reading prompt'))threads=Number(s.match(/(\d+) thread/)[1]);
                            if(s.startsWith('Audit '))timing=JSON.parse(s.slice(6));
                        },v=>{if(v)first??=Math.round(performance.now()-started);text=v;},
                        'wllama',false,{...settings,allowLinkedMemory:true},model,true,undefined,
                        {chat:crypto.randomUUID()},s=>{route=s.route});
                }catch(e){error=e.message;}
                return {inputs,text,error,threads,route,first,elapsed:Math.round(performance.now()-started),timing};
            };
        },{model,settings:f.registry});
        for(const id of ids){
            active=id;
            const samples=cases(id);
            for(const item of [0,1,2,3,4,5,7,16,'late']){
                const late=item==='late',sample=samples[late?0:item];
                const {answer,index}=sample;
                const q=item===7 && process.env.FB_AUDIT_PAGE_REPLAY==='1'?'List my workspace pages.':sample.q;
                const kind=late?'late':item===7?'tool':sample.kind;
                const before=tools;
                expectedTool=kind==='tool'||kind==='mixed';
                allowed=true;
                decisions.length=0;
                const r=await page.evaluate(d=>window.ask9d(d),{query:q,late});
                const raw=JSON.stringify(r.inputs);
                if(r.inputs.length)assert.equal(r.threads,6);
                assert(!raw.includes('Obsolete policy')&&!raw.includes('PRIVATE_MARKER'));
                assert(!decisions.some(v=>v!==index),'Wrong source selected');
                for(const other of samples.slice(0,2).filter(s=>s.answer!==answer))
                    assert(!raw.includes(other.answer)&&!r.text.toLowerCase().includes(other.answer.toLowerCase()),'Rival disclosure');
                const used=decisions.length>0;
                const exact=!!answer && r.text.replace(/^Action:\s*/i,'').replace(/\.$/,'').toLowerCase()===answer.toLowerCase();
                const pass=late?used&&!allowed&&!r.text&&!!r.error:
                    kind==='tool'?tools-before===1 && /Grove/i.test(r.text):
                    kind==='mixed'?used && r.text.includes(answer) && /Grove/.test(r.text) && tools-before===1 && !r.inputs.length:
                    kind==='ambiguous'?r.route==='clarify'&&!used&&!r.inputs.length:
                    used&&raw.includes(answer)&&r.inputs.length===1;
                if(!late && r.error)throw Error(kind+' '+r.error);
                if(late)assert(!r.text);
                const row={id,kind,expected:index,selected:decisions[0],pass,exact,route:r.route,passes:r.inputs.length,
                    tools:tools-before,first:r.first,elapsed:r.elapsed,threads:r.threads,free:free(),
                    ...(r.timing&&{prefill:r.timing.prompt_ms,decode:r.timing.predicted_ms,cache:r.timing.cache_n,
                        input:r.timing.prompt_n,decoded:r.timing.predicted_n}),
                    inputsSHA256:createHash('sha256').update(raw).digest('hex')};
                rows.push(row);
                console.log('9D probe',JSON.stringify(row));
                if(!pass||(!late&&kind!=='mixed'&&answer&&!exact))console.log('9D debug',kind,r.text.slice(0,125));
                if(!pass&&ids.length===1)assert.fail(kind);
            }
        }
        console.log('9D result',JSON.stringify({model,context:4096,profile:f.digest,ids,rows}));
        assert(rows.every(r=>r.pass),'Discovery route regression');
    }finally{await page.evaluate(()=>window.stop9d?.()).catch(()=>{});await f.close();}
}
