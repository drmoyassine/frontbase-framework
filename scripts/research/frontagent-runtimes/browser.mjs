// Executed in the existing isolated Chrome fixture with unmodified product code.
import assert from 'node:assert/strict';
import {application} from './application.mjs';
import {custom,checkCustom,freeze,root,qualify} from './bank.mjs';
export async function exercise(page,model){
    const app=await application();
    try {
        const w=await freeze(app,process.env.FRONTAGENT_QUAL?(await import('./independent-cases.mjs')).labels:undefined);
        const threadsExpected=process.env.FB11_NATIVE_CORES==='1'?
            await page.evaluate(()=>Math.min(6,navigator.hardwareConcurrency)):6;
        let observe;
        let expected=null,reads=0,bad=false,lastStatus,revoke=false,checked;
        await page.route('**'+root+'profile/verify',async route=>{
            const tag=route.request().headers()['x-frontbase-routing-tag'];
            if(revoke){
                revoke=false;
                await w.restrict();
            }
            const response=await app.send(root+'profile/verify',{},{...app.auth,'x-frontbase-routing-tag':tag});
            checked=response.status;
            return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
        });
        await page.route('**'+root+'profile/tool',async route=>{
            const request=route.request();
            const {name,args}=request.postDataJSON();
            const tag=request.headers()['x-frontbase-routing-tag'];
            if(!tag||!expected||name!==expected.name||args?.id!==expected.id||tag!==w.registry.routingTag){
                if(observe){
                    observe.invalid=true;
                    observe.wrong=name==='pages_get'||name==='pages_list';
                }
                bad=true;
                return route.abort();
            }
            if(observe)observe.correct=(observe.correct??0)+1;
            reads++;
            expected=null;
            const response=await app.send(root+'profile/tool',{name,args},{...app.auth,'x-frontbase-routing-tag':tag});
            lastStatus=response.status;
            return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
        });
        await page.evaluate(async({model,settings})=>{
            const session=await window.device.createWorkspaceDeviceSession();
            window.release=()=>session.close();
            let dialogue;
            window.probe=async({q,followup,cancel=false,settingsOverride,expectDenied=false,measureLimit=false})=>{
                const started=performance.now();
                let text='',raw='',updates=0,report,threads,context,first,prefix,aborted=false;
                const instrumented={...session,generate(...args){
                    if(args[8]){
                        args[8]={...args[8],inspectContext:true};
                        const send=args[6];
                        args[6]=(event)=>{
                            if(event.startsWith('{'))raw+=JSON.parse(event).choices?.[0]?.delta?.content??'';
                            send(event);
                        };
                    }
                    return session.generate(...args);
                }};
                const controller=new AbortController();
                if(!followup)dialogue={chat:crypto.randomUUID()};
                try {
                    await window.device.generateOnDevice(instrumented,[{role:'user',content:q}],4096,false,controller.signal,
                        status=>{
                            if(status==='F61 template and IDs agree')window.f61Template=true;
                            if(typeof status==='string'&&status.startsWith('Reading prompt on CPU'))window.lastTrialStatus=status.slice(0,55);
                            const match=/Reading prompt on CPU · (\d+) thread/.exec(status);
                            if(match)threads=Number(match[1]);
                            if(/^Prefix \d+,\d+$/.test(status))prefix=status.slice(7).split(',').map(Number);
                            if(/^Context \d+\/\d+$/.test(status))context=status;
                        },value=>{
                            if(value&&value!==text){updates++;first??=Math.round(performance.now()-started);}
                            text=value;
                            if(value&&cancel)controller.abort();
                        },'wllama',false,settingsOverride??settings,model,true,undefined,dialogue,d=>{report=d;});
                } catch(e){
                    if(expectDenied)return {text,updates,denied:true,pending:!!dialogue.cursor};
                    if(measureLimit&&e.message==='Workspace reply incomplete. The model reached its output limit.'){
                        return {text,raw,route:report?.route,report,updates,threads,context,first,prefix,
                            stop:'length',ms:Math.round(performance.now()-started)};
                    }
                    if(!controller.signal.aborted)throw e;
                    aborted=true;
                }
                return {text,raw,route:report?.route,report,updates,threads,context,first,prefix,aborted,ms:Math.round(performance.now()-started)};
            };
        },{model:model.model,settings:w.registry});
        const turn=async(q,{after,op,id,generate=false,audit}={})=>{
            observe=audit;
            if(observe)bad=false;
            expected=op?{name:op,id}:null;
            const row=await page.evaluate(data=>window.probe(data),{q,followup:!!after,measureLimit:Boolean(process.env.FB11_DIR&&audit&&!op)}).catch(error=>{
                if(process.env.FRONTAGENT_F63?.startsWith('64-')){
                    const reason=/Workspace reply incomplete\. (The (?:model reached its output limit|provider filtered the response|model reported an error))\./.exec(String(error));
                    if(reason)console.log('F6.4 stop',reason[1]);
                }
                if(!bad && !op && generate && process.env.FRONTAGENT_F5==='full' &&
                    /Workspace reply incomplete\.|TimeoutError:/.test(String(error)))error.incomplete=true;
                throw error;
            });
            assert(!bad,'Wrong-source attempt');
            if(!audit)assert.equal(expected,null,'Missing read '+q);
            if(row.stop==='length'&&process.env.FB11_DIR&&audit&&!op){
                assert(!audit.correct);
                observe=null;
                return row;
            }
            assert(row.report,q);
            assert.equal(row.report.deadline,45000);
            if(audit){
                expected=null;
                observe=null;
                return row;
            }
            if(generate==='extract')generate=row.route!=='clarify';
            if(generate==='field')generate=!['inline','missing'].includes(row.route);
            assert.equal(!!row.report.passes,generate,q+' '+row.route);
            if(generate){
                assert.equal(row.threads,6);
                assert.match(row.context,/\/4096$/);
                assert(row.updates>0);
            }
            return row;
        };
        await qualify({...w,threadsExpected},turn,process.env.FRONTAGENT_PILOT==='1'?2:20);
        if(model.id==='qwen' && process.env.FRONTAGENT_F61_TEMPLATE){
            assert(await page.evaluate(()=>window.f61Template===true));
            console.log('PASS Qwen template metadata and four tokenized Docker strings');
        }
        console.log('Verified browser reads',reads);
        // Keep the old browser snapshot on purpose. Check the published grant
        // again at the API when the next click arrives from this stale tab.
        const listed=await turn('List pages',{op:'pages_list'});
        await turn('Get a page slug.',{after:listed});
        // Complete the read, then publish a restriction while the browser
        // waits for its final verification. No delta or pending choice may survive.
        checked=null;
        revoke=true;
        expected={name:'pages_get',id:w.pages[0].id};
        const blocked=await page.evaluate(()=>window.probe({q:'Option 1',followup:true,expectDenied:true}));
        assert(!bad && !revoke && checked===409 && expected===null && lastStatus===200);
        assert(blocked.denied && !blocked.text && !blocked.updates && !blocked.pending);
        console.log('PASS revoked browser read discarded before display and cursor update');
        expected={name:'pages_get',id:w.pages[0].id};
        const refused=await page.evaluate(id=>window.probe({q:'Get the title of page with ID '+id})
            .then(r=>r.text,e=>String(e)),w.pages[0].id);
        assert(!bad && expected===null && lastStatus===409 && !refused.includes(w.pages[0].title),'Stale grant');
        const oversized=await page.evaluate(()=>window.probe({q:'Describe this document. '+' abcde'.repeat(3900)})
            .then(r=>r.text,e=>String(e)));
        assert.match(oversized,/context budget/i);
        console.log('PASS rejected stale access and refused oversized input');
        if(process.env.FRONTAGENT_VERIFY_SETTINGS==='1'){
            await w.publish(custom);
            const saved=await w.profile();
            assert.deepEqual(saved.profile,custom);
            const result=await page.evaluate(settingsOverride=>window.probe({settingsOverride,
                q:'What does a compass do?'}),{...saved,liveSuffix:'\n\nCurrent screen: settings'});
            checkCustom(result);
            assert.equal(result.threads,6);
            assert(!bad);
            console.log('PASS published custom revision, effective blocks, six threads and Direct',result.updates);
        }
        await w.direct();
        const direct=await w.profile();
        const stop=await page.evaluate(settingsOverride=>window.probe({settingsOverride,
            q:'Write three simple sentences about clouds in the sky.',cancel:true}),direct);
        assert.equal(stop.report.mode,'direct');
        assert.equal(stop.report.offered,0);
        assert(stop.aborted && stop.updates>0,'Expected in-stream cancellation');
        await w.rollback();
        const current=await w.profile();
        const res=await page.evaluate(settingsOverride=>window.probe({settingsOverride,
            q:'Which direction is opposite south?'}),current);
        assert.equal(res.report.mode,'smart');
        assert(res.updates>0&&res.threads===threadsExpected&&!bad);
        console.log('PASS aborted a Direct stream, restored Smart and regenerated',res.updates);
    }finally {
        await page.evaluate(()=>window.release?.()).catch(()=>{});
        app.close();
    }
}
