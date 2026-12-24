// Serial, disposable workspace. No wall clock waits or real customer records.
import assert from 'node:assert/strict';
import {freemem} from 'node:os';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sqliteRunner,postgresStateRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {recordApplication} from './record-application.mjs';
import {open} from '../../../scripts/research/frontagent-runtimes/provider.mjs';
import {memoryFloor} from '../../../scripts/research/frontagent-runtimes/memory-floor.mjs';

const model='qwen3.5-0.8b',api='/api/edge-workspace-models/',profiles='/api/edge-engines/local-edge/agent-profiles';
const fixture=word=>new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:word},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n').body;
const plain=process.argv.includes('--plain');
const verbatim=process.argv.includes('--verbatim');
if(verbatim)assert(plain);
const prompt=key=>verbatim
    ? 'Copy a single value verbatim from the record. Omit its label. Preserve the exact spelling and case. No additional text.'
    :plain?'Answer with the requested value only. No punctuation.':'Extract the '+key+' field. Respond with its value alone. Never include a label or punctuation.';
const child=process.argv[2]==='clock';
const docker=process.argv[2]==='docker',n=process.argv.includes('--pilot')?2:20;
const format=process.argv.includes('--json')?'json':process.argv.includes('--colon')?'colon':'lines';
const checked=process.argv.includes('--checked');
const final=process.argv.includes('--final');
if(final)assert(plain && checked && docker && !process.argv.includes('--unseen') && !process.argv.includes('--fresh'));
const unseen=process.argv.includes('--unseen');
const fresh=process.argv.includes('--fresh');
if(checked)assert(format==='colon');
if(plain)assert(checked);
if(unseen)assert(!fresh && docker && checked);
if(fresh)assert(docker && format==='colon');
const blind=process.argv.includes('--blind');
if(blind)assert(verbatim && checked && docker && !final && !fresh && !unseen);
const names=blind?'Brazil Chile Kenya Spain France Greece Norway Japan Poland Canada Peru Sweden Finland India China Italy Nepal Ghana Egypt Sudan'.split(' '):final?'Basin Cobalt Grove Shadow Lagoon Granite Ocean Cloud Snow Comet Sky Valley Cedar Sunset Echo Frost Harbor Spring Forest Mist'.split(' '):unseen?'Monday Tuesday Wednesday April March August October May June Thursday Friday Sunday Spring Winter Summer Autumn January February November December'.split(' '):fresh?'Madrid Athens Toronto Osaka Tokyo Zurich Cairo Denver Oslo Helsinki Dublin Seattle Sydney Chicago Berlin Rome Vienna Boston London Lisbon'.split(' '):'Sage Coral Violet Daisy Cherry Hazel Indigo Lilac Scarlet Almond Moss Clover Jade Tulip Ruby Plum Pearl Rose Bronze Mint'.split(' ');
const interval=900000;
let time=child?Number(process.argv[4]):Date.now(),tick,sends=0,wrong=0,provider,expected=[],hold,entered,signal,fail=false;
let floor=Infinity;
const guard=new AbortController();
const sample=()=>{floor=Math.min(floor,Math.floor(freemem()/1048576));if(floor<memoryFloor(2250))guard.abort();};
const monitor=setInterval(sample,200);
const now=()=>new Date(time).toISOString();
const ai={model,hosted:true,contextWindow:4096,reviewClock:cb=>{tick=cb},async run(id,payload,abort){
    sends++;
    const req=expected.shift();
    try{
        assert(req);
        assert.equal(model,id);
        assert.equal(payload.max_tokens,req.cap);
        assert.deepEqual(payload.messages,[{role:'system',content:prompt(req.key)},{role:'user',content:req.text}]);
        assert(!payload.tools?.length);
    }catch(error){wrong++;console.error(error.message.slice(0,140));throw error}
    signal=abort;
    entered?.resolve();
    if(hold)await hold.promise;
    if(fail)throw Error('uncertain transport');
    if(provider){
        const stream=await provider.run(id,payload,AbortSignal.any([guard.signal,abort]));
        if(!checked)return stream;
        // Only synthetic records. Measure the unfiltered text before the source check.
        const [answer,inspection]=stream.tee();
        const raw=await new Response(inspection).text();
        const text=raw.split('\n').filter(line=>line.startsWith('data: {'))
            .map(line=>JSON.parse(line.slice(6)).choices?.[0]?.delta?.content??'').join('').trim();
        if(text!==req.answer)console.log('Raw mismatch',req.key,req.answer,JSON.stringify(text.slice(0,80)));
        return answer;
    }
    return fixture(req.answer);
}};
function connect(url){
    if(url!=='pg-fixture')return sqliteRunner(url);
    const connectionString=process.env.TEST_REVIEW_PG;
    assert(/^postgres:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/.test(connectionString));
    return postgresStateRunner({connectionString});
}
if(child){
    const db=connect(process.argv[3]);
    try {
        expected=JSON.parse(process.argv[5]);
        await createApiApp({makeRunner:()=>db,now,resolvePrincipal:async()=>null,workspaceAI:ai});
        await tick();
        assert.equal(wrong,0);assert.equal(expected.length,0);
    }finally{db.close?.();clearInterval(monitor)}
}else if(!process.env.FRONTBASE_REVIEW_FIXTURE){
    clearInterval(monitor);
    const dir=await mkdtemp(join(tmpdir(),'review-clock-'));
    const pg=process.argv.includes('--postgres')?await (await import('./workspace-run-postgres.mjs')).openPostgres():null;
    const url=pg?'pg-fixture':'file:'+join(dir,'test.db').replaceAll('\\','/');
    try {
        const result=spawnSync(process.execPath,process.argv.slice(1),{
            stdio:'inherit',windowsHide:true,env:{...process.env,FRONTBASE_REVIEW_FIXTURE:url,TEST_REVIEW_PG:pg?.connectionString}});
        assert.ifError(result.error);assert.equal(result.status,0);
    }finally{pg?.close();await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:500})}
}else{
    const url=process.env.FRONTBASE_REVIEW_FIXTURE;
    assert(url==='pg-fixture'||url.startsWith('file:'+join(tmpdir(),'review-clock-').replaceAll('\\','/'))&&url.endsWith('/test.db'));
    const db=connect(url);
    try {
        sample();guard.signal.throwIfAborted();
        if(docker)provider=await open('docker');
        const host=await recordApplication(db,ai,undefined,now);
        const login=await host.login('primary'),other=await host.login('secondary');
        async function request(path,body,method='POST',cookie=login,headers={}){
            const response=await host.app.fetch(new Request('https://app.example.test'+path,{
                method,headers:{cookie,origin:'https://app.example.test','content-type':'application/json',...headers},
                body:body&&JSON.stringify(body)}));
            return response;
        }
        async function ok(...args){
            const r=await request(...args);
            if(!r.ok)throw Error(args[0]+': '+r.status+' '+(await r.text()).slice(0,120));
            return r.status===204?null:r.json();
        }
        const parent={name:'Supervisor',systemPrompt:'PRIVATE',tools:['pages_list','pages_update'],skills:[],
            loop:{mode:'tools',handoff:'ask',fallbackModels:[{source:'binding:local-edge',model}],browserThreads:6,turnBudgetMs:20000},
            generation:{temperature:0,topP:null,maxOutputTokens:32},context:{saveChats:true,budget:4096}};
        await ok(api+'profile',parent,'PUT');
        let tag=(await ok(api+'profile',null,'GET')).routingTag;
        const send=cmd=>ok(api+'chat',{hybrid:'schedule',...cmd},'POST',login,{'x-frontbase-routing-tag':tag});
        const status=()=>send({action:'status'});
        async function publish(key){
            const {id,revisionState}=await ok(profiles+'?draft=1',{name:key,slug:'field-'+key.toLowerCase(),
                system_prompt:'PRIVATE '+key,visitor_runtime:'docker',visitor_instructions:prompt(key)});
            const path=profiles+'/'+id+'/revisions';
            const state=(await ok(path,{version:revisionState.version,action:'publish'})).revisionState;
            return {key,path,state,ref:{id,revision:state.activeRevision}};
        }
        const fields=blind?['Warehouse','Depot','Office']:final?['Primary','Secondary','Archive']:unseen?['Start','End','Alternate']:fresh?['Origin','Destination','Reserve']:['Owner','Partner','Backup'];
        const left=await publish(fields[0]),right=await publish(fields[1]);
        const make=(i,size=2,policy='fixed',match=false)=>{
            const list=(i%2?[right,left]:[left,right]).slice(0,size);
            const index=blind?(i*13+7)%20:final?(i*9+11)%20:fresh?(i*7+3)%20:i;
            const values={[fields[0]]:names[index],[fields[1]]:names[match?index:(index+7)%20],[fields[2]]:names[(index+13)%20]};
            const lines=Object.entries(values).map(([k,v])=>k+' = '+v);
            for(let j=0;j<i%3;j++)lines.push(lines.shift());
            if(i%2)lines.reverse();
            if(fresh)lines.push(lines.shift());
            if(blind)lines.unshift(lines.pop());
            const text=(plain?'':'Report your assigned field only.\n')+(format==='json'
                ?JSON.stringify(Object.fromEntries(lines.map(l=>l.split(' = '))),null,2)
                :lines.join('\n').replaceAll(' = ',format==='colon'?': ':' = '));
            const plan={model,text,first:time+60000,timeZone:'Asia/Tokyo',intervalMinutes:15,limit:policy==='fixed'?1:2,
                policy,reviewers:list.map(r=>r.ref)};
            if(checked)plan.fields=list.map(({key})=>key);
            const calls=list.map(({key})=>({key,text:checked?text+'\n\nRepeat the line that begins with "'+key+':" exactly as written. Output nothing else.':text,
                cap:32/size,answer:values[key]}));
            return {plan,calls,values};
        };
        const approve=async plan=>(await send({action:'approve',after:(await status()).after,plan})).schedule;
        const adjust=async(action,s)=>(await send({action,version:s.version})).schedule;
        const clear=async s=>{assert.equal(await adjust('clear',s),null)};
        const snapshot=async()=> (await status()).schedule;
        const invalid=async (cmd,cookie=login,routing=tag)=>{
            const r=await request(api+'chat',{hybrid:'schedule',...cmd},'POST',cookie,{'x-frontbase-routing-tag':routing});
            assert([400,403,409].includes(r.status),'unexpected '+r.status);
        };
        for(const [size,policy,match] of [[1,'fixed',false],[2,'fixed',false],[2,'pause-on-difference',false],[2,'finish-on-agreement',true]]){
            let exact=0,decisions=0,wrongValue=0,withheld=0;
            for(let i=0;i<n;i++){
                guard.signal.throwIfAborted();
                const {plan,calls,values}=make(i,size,policy,match);
                const s=await approve(plan);
                assert.equal(s.state,'ready');
                assert(!JSON.stringify(s).includes('Report your'));
                const before=sends;expected=calls.slice();
                await tick();assert.equal(sends,before);
                time=plan.first;
                await Promise.all([tick(),tick()]);
                assert.equal(sends-before,size);
                assert.equal(wrong,0);
                const result=await snapshot();
                assert.equal(result.used,1);
                if(result.state==='unverified'){
                    assert(checked);assert.deepEqual(result.reviews,[]);
                    withheld++;console.log('Withheld',i,policy);
                    await clear(result);continue;
                }
                assert.equal(result.reviews.length,size);
                if(result.state===(policy==='pause-on-difference'?'paused':'completed'))decisions++;
                const replies=result.reviews.map(r=>r.reply?.trim().toLowerCase()??'');
                for(const [j,reply] of replies.entries()){
                    if(Object.values(values).some(v=>v!==calls[j].answer && reply.includes(v.toLowerCase())))wrongValue++;
                }
                if(replies.every((r,j)=>r===calls[j].answer.toLowerCase()))exact++;
                else console.log('Mismatch',i,policy,calls.map(c=>c.answer),replies);
                await tick();assert.equal(sends-before,size);
                if(['paused','ready'].includes(result.state))await clear(await adjust('cancel',result));
                else await clear(result);
            }
            console.log('RESULT',JSON.stringify({docker,format,fresh,unseen,checked,plain,final,verbatim,blind,size,policy,n,exact,decisions,wrong,wrongValue,withheld,sends,floor}));
        }
        if(!docker){
            // A tempting match from the wrong row must stop both policies.
            for(let i=0;i<n;i++){
                const {plan,calls}=make(i,2,i%2?'pause-on-difference':'finish-on-agreement');
                plan.fields=calls.map(c=>c.key);
                plan.text='Owner: Blue\nPartner: Red\nOther: Green';
                const cmd={action:'approve',after:(await status()).after,plan};
                await invalid({...cmd,plan:{...plan,fields:['Owner']}});
                await invalid({...cmd,plan:{...plan,fields:['Owner','Unknown']}});
                await invalid({...cmd,plan:{...plan,text:plan.text+'\nowner: Green'}});
                const item=await approve(plan);
                expected=calls.map(c=>({...c,text:plan.text+'\n\nRepeat the line that begins with "'+c.key+':" exactly as written. Output nothing else.',answer:'Green'}));
                time=item.next;await tick();
                const check=await snapshot();
                assert.equal(check.state,'unverified');
                assert.deepEqual(check.reviews,[]);
                assert(!JSON.stringify(check).includes('Green'));
                await clear(check);
            }
            console.log('PASS rejected competing-value matches',n);
            // Exhausting the final slot outranks a conditional pause; the opposite
            // outcome of each conditional rule leaves the schedule ready.
            for(const [policy,match,limit,state,event] of [
                ['pause-on-difference',false,1,'completed','differed · completed'],
                ['pause-on-difference',true,2,'ready','matched · ready'],
                ['finish-on-agreement',false,2,'ready','differed · ready'],
                ['fixed',false,2,'ready','differed · ready']
            ]){
                const {plan,calls}=make(0,2,policy,match);plan.limit=limit;
                await approve(plan);expected=calls.slice();time=plan.first;
                const before=sends;await tick();
                assert.equal(sends-before,2);
                const branch=await snapshot();
                assert.equal(branch.used,1);assert.equal(branch.state,state);assert.equal(branch.events.at(-1).event,event);
                if(['paused','ready'].includes(branch.state))await clear(await adjust('cancel',branch));
                else await clear(branch);
            }
            console.log('PASS final-slot precedence and non-triggering branches stay ready');
            // A labeled answer is accepted only as one complete original line whose
            // label the field picker also accepts, in any spacing it was written.
            for(const [answer,extra,accept,label='Owner',base='Owner: Blue\nPartner: Red'] of [
                ['Owner: Blue','',true],['Owner: Blue','\nOther: Owner: Blue',false],
                ['Other: Blue','',false],['Owner: blue','',false],['Owner: Red','',false],
                ['Owner: Blue\nPartner: Red','',false],['Blue.','',false],['Owner: Blue!','',false],
                ['Hub : Blue','',true,'Hub','Hub : Blue\nPartner: Red'],
                ['Hub:Blue','',true,'Hub','Hub:Blue\nPartner: Red'],
                ['Hub : Red','',false,'Hub','Hub : Blue\nPartner: Red'],
                ['Partner: Red','',false,'Hub','Hub : Blue\nPartner: Red']
            ]){
                const {plan}=make(0,1);
                plan.fields=[label];plan.text=base+extra;
                const item=await approve(plan);
                // The single reviewer is always the published Owner reviewer; the
                // question carries the assigned label.
                expected=[{key:'Owner',text:plan.text+'\n\nRepeat the line that begins with "'+label+':" exactly as written. Output nothing else.',cap:32,answer}];
                time=item.next;await tick();
                const result=await snapshot();
                assert.equal(result.state,accept?'completed':'unverified',answer);
                assert.equal(result.reviews[0]?.reply,accept?'Blue':undefined,answer);
                await clear(result);
            }
            console.log('PASS exact line in three spacings and nine adversarial label forms');
            function restart(calls=[]){
                const p=spawnSync(process.execPath,[process.argv[1],'clock',url,String(time),JSON.stringify(calls)],
                    {windowsHide:true,timeout:35000,encoding:'utf8'});
                assert.ifError(p.error);assert.equal(p.status,0,p.stderr.slice(-650));
            }
            const row=async()=>JSON.parse((await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',
                ['_root','frontagent-review-v1:primary']))[0].value);
            const before=sends;
            for(let i=0;i<n;i++){
                const {plan}=make(i);
                const cmd={action:'approve',plan,after:(await status()).after};
                for(const patch of [{reviewers:[left.ref,left.ref]},{first:time},{intervalMinutes:1},{limit:13},{model:'other'},
                    {reviewers:[{...right.ref,tools:['pages_list']}]},{reviewers:[{...right.ref,revision:42}]},
                    {timeZone:'nowhere'},{text:'  '},{policy:'writes'}])await invalid({...cmd,plan:{...plan,...patch}});
                await invalid(cmd,other);
                await invalid(cmd,login,'');
            }
            assert.equal(sends,before);
            console.log('PASS invalid approvals',n*12);
            // Two approvals of the same plan race on one row: one claim wins.
            const duplicate=make(0,1);
            const approveCmd={action:'approve',after:(await status()).after,plan:duplicate.plan};
            const raced=await Promise.all([1,2].map(()=>request(api+'chat',{hybrid:'schedule',...approveCmd},'POST',login,{'x-frontbase-routing-tag':tag})));
            assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
            const stored=await db.query('SELECT COUNT(*) AS n FROM settings WHERE tenant_slug=? AND key LIKE ?',['_root','frontagent-review-v1:%']);
            assert.equal(Number(stored[0].n),1);
            await clear(await adjust('cancel',await snapshot()));
            console.log('PASS duplicate approve stores exactly one schedule');
            let item=make(0,2,'pause-on-difference');
            item.plan.limit=3;
            const initial=await approve(item.plan);
            const paused=await adjust('pause',initial);
            assert.equal(paused.state,'paused');
            await invalid({action:'resume',version:initial.version});
            await invalid({action:'resume',version:paused.version},other);
            const otherStatus=await ok(api+'chat',{hybrid:'schedule',action:'status'},'POST',other);
            assert.deepEqual(otherStatus,{after:null,schedule:null});
            assert(!JSON.stringify(await row()).includes(login));
            time=item.plan.first+6*60000;
            restart();
            const skipped=await snapshot();
            assert.equal(skipped.state,'paused');assert.equal(skipped.next,item.plan.first+interval);
            const resumed=await adjust('resume',skipped);
            assert.equal(resumed.state,'ready');
            time=resumed.next;
            restart(item.calls);
            restart();
            const difference=await snapshot();
            assert.equal(difference.used,1);assert.equal(difference.state,'paused');
            assert.equal(difference.reviews[1].reply,item.calls[1].answer);
            await adjust('resume',difference);
            time+=interval;
            restart(item.calls);
            assert.equal((await snapshot()).state,'paused');
            const cancelled=await adjust('cancel',await snapshot());
            assert.equal(cancelled.state,'cancelled');
            assert(!(await row()).text);
            restart();await clear(cancelled);
            console.log('PASS isolated owner, stale controls, missed slot, pause/resume, no replay and cancellation across fresh processes');
            // Resuming inside the five-minute window still runs that slot.
            const win=make(0,2);
            const winReady=await approve(win.plan);
            const winPaused=await adjust('pause',winReady);
            time=win.plan.first;const winBefore=sends;
            await tick();
            assert.equal(sends,winBefore);assert.equal((await snapshot()).state,'paused');
            time=win.plan.first+60000;
            const winResumed=await adjust('resume',winPaused);
            assert.equal(winResumed.state,'ready');assert.equal(winResumed.next,win.plan.first);
            expected=win.calls.slice();await tick();
            assert.equal(sends-winBefore,2);
            const winDone=await snapshot();
            assert.equal(winDone.used,1);assert.equal(winDone.state,'completed');
            await clear(winDone);
            console.log('PASS resume inside the open window runs the slot');
            for(let i=0;i<n;i++){
                item=make(i);
                await approve(item.plan);time=item.plan.first;
                expected=item.calls.slice(0,1);
                hold=Promise.withResolvers();entered=Promise.withResolvers();
                const started=tick();
                await entered.promise;
                const running=await snapshot();
                assert.equal(running.state,'running');
                await tick();
                // A running claim cannot be cleared; only a cancel ends it.
                await invalid({action:'clear',version:running.version});
                assert.equal((await snapshot()).state,'running');
                await adjust('cancel',running);
                assert(signal.aborted);
                hold.resolve();hold=null;entered=null;
                await started;
                const stopped=await snapshot();
                assert.equal(stopped.state,'cancelled');assert.equal(stopped.reviews.length,0);
                await clear(stopped);
            }
            console.log('PASS in-flight cancellations',n);
            item=make(0);
            await approve(item.plan);time=item.plan.first;
            fail=true;expected=item.calls.slice(0,1);
            await tick();fail=false;
            assert.equal((await snapshot()).state,'interrupted');
            assert.equal((await snapshot()).used,1);
            restart();await clear(await snapshot());
            item=make(1);
            await approve(item.plan);time=item.plan.first;
            expected=item.calls.slice(0,1);hold=Promise.withResolvers();entered=Promise.withResolvers();
            const stalled=tick();
            await entered.promise;
            time+=21000;restart();
            hold.resolve();hold=null;entered=null;
            await stalled;
            assert.equal((await snapshot()).state,'interrupted');
            assert.equal((await snapshot()).used,1);
            await clear(await snapshot());
            item=make(0);
            await approve(item.plan);time=item.plan.first+300000;
            await tick();assert.equal((await snapshot()).state,'expired');
            assert(!(await row()).text);await clear(await snapshot());
            item=make(0,1,'fixed');
            item.plan.limit=2;
            const skipPlan=await approve(item.plan);
            const skipPaused=await adjust('pause',skipPlan);
            time=item.plan.first+6*60000;await tick();
            const skipAfter=await snapshot();
            assert.equal(skipAfter.next,item.plan.first+interval);
            await adjust('resume',skipAfter);
            time=skipAfter.next;expected=item.calls.slice(0,1);await tick();
            const skipRan=await snapshot();
            assert.equal(skipRan.state,'ready');assert.equal(skipRan.used,1);
            assert(skipRan.next>skipRan.expires);
            time=skipRan.expires;await tick();
            const rawExpired=await row();
            assert.equal(rawExpired.state,'expired','background tick must expire schedule at expires even when next > expires');
            assert.deepEqual(rawExpired.reviews,[]);
            assert(!rawExpired.text);
            await clear(await snapshot());
            item=make(0,2,'pause-on-difference');
            const stale=await approve(item.plan);
            time=item.plan.first+300000;
            assert.equal((await adjust('cancel',stale)).state,'cancelled');
            time+=interval;await tick();
            await clear(await snapshot());
            console.log('PASS failure, host recovery while running, expiry and no automatic retry');
            item=make(0);
            await approve(item.plan);time=item.plan.first;
            expected=item.calls.slice(0,1);entered=Promise.withResolvers();hold=Promise.withResolvers();
            const active=tick();
            await entered.promise;
            const draft=await ok(right.path,{version:right.state.version,profile:{visitor_instructions:'New',visitor_runtime:'docker'}},'PUT');
            await ok(right.path,{version:draft.revisionState.version,action:'publish'});
            hold.resolve();hold=null;entered=null;await active;
            assert.equal((await snapshot()).state,'interrupted');await clear(await snapshot());
            item=make(0,1);
            await approve(item.plan);
            await ok(api+'profile',{...parent,name:'Replaced'},'PUT');
            time=item.plan.first;await tick();
            assert.equal((await snapshot()).state,'revoked');await clear(await snapshot());
            tag=(await ok(api+'profile',null,'GET')).routingTag;
            // A role change without a generation bump still revokes before dispatch.
            item=make(0,1);
            await approve(item.plan);
            await db.exec('UPDATE users SET role = ? WHERE id = ?',['member','primary']);
            time=item.plan.first;const roleSends=sends;
            await tick();
            assert.equal(sends,roleSends,'a role change must stop dispatch');
            const roleChanged=await row();
            assert.equal(roleChanged.state,'revoked');assert(!roleChanged.text);
            await db.exec('UPDATE users SET role = ? WHERE id = ?',['owner','primary']);
            await clear(roleChanged);
            console.log('PASS role change revokes the schedule without dispatch');
            // An authority the clock cannot evaluate must not escape the loop,
            // dispatch, or put the approved text in the log.
            item=make(0,1);
            const corrupt=await approve(item.plan);
            const profileRow=['_root','agent-definition:workspace-frontagent-profile-v1:primary'];
            const [{value:profileRaw}]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',profileRow);
            await db.exec('UPDATE settings SET value = ? WHERE tenant_slug = ? AND key = ?',['{',...profileRow]);
            time=corrupt.expires+1000;const corruptSends=sends;
            const warnings=[],warn=console.warn;console.warn=(...args)=>warnings.push(args.map(String).join(' '));
            try{await tick()}finally{console.warn=warn}
            assert.equal(sends,corruptSends,'an unevaluable authority must not dispatch');
            assert(warnings.some(line=>line.includes('frontagent-review-v1:primary')),'the warning names the schedule key: '+JSON.stringify(warnings));
            assert(warnings.some(line=>line.includes('SyntaxError')),'the warning names the error: '+JSON.stringify(warnings));
            assert(!warnings.some(line=>Object.values(item.values).some(v=>line.includes(v))),'the warning never contains the record');
            await db.exec('UPDATE settings SET value = ? WHERE tenant_slug = ? AND key = ?',[profileRaw,...profileRow]);
            await clear(await snapshot());
            console.log('PASS unevaluable authority logs the key and error name without throwing');
            item=make(0,1);
            await approve(item.plan);
            await host.users('_root').updatePasswordAndInvalidateSessions('primary','disabled',now());
            time=item.plan.first;await tick();
            assert.equal((await row()).state,'revoked');assert(!(await row()).text);
            console.log('PASS reviewer, supervisor and credential revocation');
        }
        assert.equal(wrong,0);
    }finally{
        hold?.resolve();clearInterval(monitor);
        await provider?.close();
        db.close?.();
        console.log('minimum MiB',floor);
    }
}
