// Real browser, model and encrypted conversation store. The server serves
// only test assets. No real identity, profile, cookies or cloud connection.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {WORKSPACE_DEFAULT_PROMPT} from '../packages/agent/dist/control-plane/index.js';

export async function runContinuity({chromium,origin,path,free}){
    const base=tmpdir(),dir=mkdtempSync(join(base,'fb-continuity-'));
    const secret=[...randomBytes(32)];
    let context,page;
    const guard=setInterval(()=>{
        if(context && free()<2220)void context.close();
    },500);
    async function launch(){
        assert(free()>=3500,'Low memory before browser start.');
        context=await chromium.launchPersistentContext(dir,{headless:true,executablePath:process.env.CHROME_EXE,
            args:['--disable-gpu','--disable-sync','--disable-extensions','--disable-background-networking',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        page=context.pages()[0]??await context.newPage();
        page.on('pageerror',e=>console.error(e.message));
        page.on('requestfailed',r=>console.error(r.url().slice(0,100),r.failure()?.errorText));
        await page.goto(origin);
        await page.waitForFunction(()=>window.session&&window.crossOriginIsolated);
        await page.evaluate(async secret=>{
            const {openDatabase,OfflineStore,encryptedCodec}=window.lab;
            const key=await crypto.subtle.importKey('raw',new Uint8Array(secret),'AES-GCM',false,['encrypt','decrypt']);
            const scope='e'.repeat(64);
            const db=await openDatabase(scope);
            window.store=new OfflineStore(scope,db,encryptedCodec(key),async()=>{throw Error('Disconnected')});
        },secret);
    }
    async function close(){
        await page.evaluate(async()=>{
            window.lab.disposeMiniLM();
            await window.session.close();
            await window.store.db.close();
        });
        await context.close();
        context=undefined;
    }
    async function restart(){
        await close();
        await launch();
    }
    try {
        await launch();
        await experiment({getPage:()=>page,restart,path,free});
        await close();
    } finally {
        clearInterval(guard);
        if(context)await context.close();
        if(dirname(dir)===base && dir.startsWith(join(base,'fb-continuity-')))
            rmSync(dir,{recursive:true,force:true,maxRetries:5});
    }
}

// Five checkpoints, five fields. Keep gold labels in the Node scorer only.
// A fresh record and different wording are selected before any tuning.
function fixture(second){
    const updates=second?{
        1:'My objective is to compare colleges.',2:'Case ID: TR-829.',3:'My budget is GBP 16200.',
        4:'Next step: transcript.',5:'Progress: registered.',13:'Completed: screened.',
        18:'What if my budget is GBP 26000?',22:'Pending: interview.',
        34:'Progress: interviewed.',40:'Next step: deposit.',
        50:'Actually, my annual budget is now GBP 21300.',58:'Pending: insurance.',
        69:'Progress: admitted.',78:'I can spend another £2000 only if housing is included.',
        84:'Change my budget to GBP 22500.',90:'Completed: enrolled.',97:'Pending: arrival.'
    }:{
        1:'Goal: shortlist universities.',2:'Reference AZ-731.',3:'Budget: GBP 20000.',
        4:'Pending: passport.',5:'Progress: started.',13:'Progress: submitted.',
        18:'Could the limit be GBP 30000?',22:'Next step: references.',
        34:'Completed: reviewed.',40:'Pending: visa.',
        50:'Correction: increase the annual limit to GBP 24000.',58:'Next step: housing.',
        69:'Completed: approved.',78:'Another £5000 only if accommodation is included.',
        84:'Set the budget to GBP 25000.',90:'Progress: accepted.',97:'Next step: travel.'
    };
    const queries=second?['What is my objective?','Give my case ID.','What is my current budget?','What is my next step?','What is my latest progress?']:
        ['What is the goal?','What is the case reference?','What is the annual limit?','What is pending?','What is the current progress?'];
    const rows=second?[
        ['16200','transcript','registered'],['16200','interview','screened'],['21300','deposit','interviewed'],
        ['21300','insurance','admitted'],['22500','arrival','enrolled']
    ]:[
        ['20000','passport','started'],['20000','references','submitted'],['24000','visa','reviewed'],
        ['24000','housing','approved'],['25000','travel','accepted']
    ];
    const expected=rows.map(row=>[...(second?['compare colleges','TR-829']:['shortlist universities','AZ-731']),...row]);
    return {queries,expected,updates};
}

// A separate task, correction amounts, vocabulary and goal revision. Keep
// this bank out of the format pilots and use only for final acceptance.
function holdout(){
    const updates={
        1:'Our goal is to inspect equipment.',2:'Reference MX-409.',3:'Limit: GBP 7800.',
        4:'Pending: inventory.',5:'Progress: scheduled.',13:'Completed: inspected.',
        18:'Suppose my budget is GBP 40000.',22:'Next step: repairs.',
        34:'Progress: quoted.',40:'Next step: authorization.',
        50:'Actually, change the limit to GBP 9600.',58:'Pending: delivery.',
        68:'New goal: install equipment.',69:'Progress: dispatched.',70:'Pending: calibration.',
        78:'Another £750 only if freight is included.',84:'Reduce the budget to GBP 9100.',
        90:'Completed: installed.',97:'Next step: testing.'
    };
    const queries=['What is our goal?','What is our case ID?','What is the latest budget?',
        'What is the outstanding item?','What is the task status?'];
    const expected=[
        ['inspect equipment','MX-409','7800','inventory','scheduled'],
        ['inspect equipment','MX-409','7800','repairs','inspected'],
        ['inspect equipment','MX-409','9600','authorization','quoted'],
        ['install equipment','MX-409','9600','calibration','dispatched'],
        ['install equipment','MX-409','9100','testing','installed']
    ];
    return {queries,expected,updates};
}

// Runs in the actual browser. Synthetic exchanges have identical receipts in
// every arm. Keep the probes read-only so one answer cannot teach the next.
async function turn({mode,path,content,probe,focusOnly,workspacePrompt}){
    const {adviseWorkspaceTurn,workingState,workingLines,workingFragments,conversationRecord}=window.lab;
    const records=window.checkpoints??=new Map();
    const record=records.get(mode)??await window.store.get('conversation',mode)??{messages:[]};
    const {messages:archive}=record;
    const start=performance.now();
    const state=workingState(archive);
    const rows=workingLines(mode==='D'?{version:1,facts:record.accepted??{}}:state);
    let ranking=[],passes=0,first=null,actual=0,cached=0,generated=0,pre=0,ms=0,updates=0;
    const models=async(system,user,cap,history=[],fragments=[],visible=true)=>{
        const messages=[{role:'system',content:system},...history,{role:'user',content:user}];
        const result=await window.session.run({context:4096,threads:6,conversationId:mode,
            url:location.origin+path,messages,signal:AbortSignal.timeout(120000),maxTokens:cap,
            completion:{messages,contextLimits:{fragments}},
            render:chunk=>{if(visible&&JSON.parse(chunk).choices?.[0]?.delta?.content){
                updates++;
                if(first===null)first=Math.round(performance.now()-start);
            }}});
        const t=result.timings;
        if(result.threads!==6||result.context!==4096||t.cache_n+t.prompt_n>3072||result.plan.used>3072)
            throw Error('Runtime limits violated');
        passes++;
        actual+=t.cache_n+t.prompt_n;cached+=t.cache_n;
        generated+=t.predicted_n;pre+=t.prompt_ms;
        return result.text.trim();
    };
    // Index the authorized user turns independently of model writes. If a
    // decoder rejects every update, D must still have material to retrieve.
    if(mode==='D'){
        const t=performance.now();
        const vectors=window.turnVectors??=new Map();
        const embed=async text=>{
            const advice=await adviseWorkspaceTurn(text,[],AbortSignal.timeout(45000),'private-index');
            if(!advice?.queryVector)throw Error('No query vector');
            return advice.queryVector;
        };
        const vector=await embed(content);
        for(const prior of archive){
            if(prior.role!=='user')continue;
            if(!vectors.has(prior.id))vectors.set(prior.id,await embed(prior.content));
            const v=vectors.get(prior.id);
            rows.push({name:prior.id,description:prior.content,
                score:vector.reduce((sum,x,i)=>sum+x*v[i],0)});
        }
        ranking=rows.filter(r=>r.score!==undefined).sort((a,b)=>b.score-a.score||Number(b.name.slice(1))-Number(a.name.slice(1))).map(r=>r.name);
        if(!probe)vectors.set('u'+archive.length,vector);
        ms=Math.round(performance.now()-t);
    } else if(mode==='E'&&rows.length) {
        const t=performance.now();
        const advice=await adviseWorkspaceTurn(content,rows,AbortSignal.timeout(45000),'private');
        if(!advice)throw Error('MiniLM unavailable');
        ranking=advice.ranking.map(row=>row.name);
        ms=Math.round(performance.now()-t);
    }
    const facts=record.accepted??{};
    const selected=mode==='C'||mode==='D'?{version:1,facts}:state;
    const focus=workingFragments(selected,ranking);
    const before=workingLines(selected);
    let text='',rollup=record.rollup??'',accepted=0,candidate=0,conditional=0;
    const prompt=workspacePrompt||'Extract a single field from the latest record. Copy its exact value verbatim, without a label, explanation or extra words. If absent return UNKNOWN.';
    if(probe){
        let fragments=mode==='A'?[]:mode==='F'?(rollup?[{section:'working',text:rollup}]:[]):focus;
        if(mode==='E'&&rollup)fragments.push({section:'working',text:rollup});
        if(mode==='D')for(const name of ranking.slice(0,2)){
            fragments.push({section:'retrieved',text:rows.find(r=>r.name===name).description});
        }
        let recent=archive.slice(mode==='A'?-16:-2).map(({role,content})=>({role,content}));
        if(focusOnly&&['B','E'].includes(mode)){
            const prepared=window.lab.workingTurn([...archive,{role:'user',content}],{},ranking);
            if(prepared.messages.length===1){
                recent=[];
                fragments=prepared.fragments;
            }
        }
        text=await models(prompt,content,22,recent,fragments);
    }else{
        const source=archive.length;
        const current={role:'user',content,id:'u'+source};
        const next=workingState([...archive,current]);
        const changes=workingLines(next).filter(r=>r.source===source);
        const map=Object.fromEntries(rows.map(r=>[r.name,r.description]));
        const rewrite=async prior=>models('Keep a compact record. Fields: goal, case, budget, pending, progress. Apply explicit changes only. Copy all other fields exactly. Output only the updated record.',
            'Previous: '+(prior||'empty')+'\nMessage: '+content,52,[],[],false);
        if(mode==='C'||mode==='D'){
            const previous=ranking.slice(0,2).map(k=>map[k]).join('\n');
            text=await models('Reply OK followed by | and the updated field. Examples: City: Paris => OK|city: Paris. Read file 4 => OK|-. Fields: goal, case, budget, pending, progress, condition. Copy values exactly.',
                (previous?'Context: '+previous+'\n':'')+'Message: '+content,22);
            candidate=changes.length;
            const output=text.split('|')[1]?.trim().replace(/[.!]$/,'').toLowerCase();
            for(const item of changes){
                if(output===item.description.toLowerCase()){
                    facts[item.name]=next.facts[item.name];accepted++;
                }else delete facts[item.name]; // never keep a superseded claim
            }
            for(const key of Object.keys(facts))if(!next.facts[key])delete facts[key];
        }
        if(mode==='F')rollup=await rewrite(rollup);
        if(mode==='E'){
            // When an earlier free-text detail is about to leave the window,
            // try an extractive compression. Admit only verbatim evidence.
            const older=archive.at(-2);
            if(older?.role==='user' && older.content.startsWith('Note: ')){
                conditional++;
                const excerpt=await models('Copy the essential detail literally. Output a single exact quote without quotation marks.',older.content,25,[],[],false);
                rollup=excerpt.length>=8&&older.content.includes(excerpt)?excerpt:older.content;
            }
        }
        archive.push(current,{role:'assistant',id:'a'+source,content:'Recorded.'});
        const saved=conversationRecord('nano',Date.now(),archive);
        const payload={...saved,accepted:facts,rollup};
        records.set(mode,payload);
        // Batch the scripted archive to isolate inference from storage time.
        if([5,25,50,75,100].includes(archive.length/2))await window.store.put('conversation',mode,payload);
    }
    return {text,first,elapsed:Math.round(performance.now()-start),actual,cached,generated,pre:Math.round(pre),
        passes,ms,accepted,candidate,conditional,rollup,updates,rank:ranking[0],state:probe?before.map(item=>item.description):undefined};
}
const normalize=v=>v.toLowerCase().replace(/[*,]/g,'').replace(/[^a-z0-9-]+/g,' ').trim();
const contains=(s,v)=>(' '+normalize(s)+' ').includes(' '+normalize(v)+' ');
const refuses=text=>/\b(cannot|can't|sorry|unable|do not have|don't have|unknown|not available|not provided|not specified|insufficient information)\b/i.test(text);
async function experiment({getPage,restart,path,free}){
    const fresh=process.argv.includes('--fresh');
    const held=process.argv.includes('--holdout');
    if(held)assert(!fresh && !process.argv.includes('--pilot'));
    const {queries,updates,expected}=held?holdout():fixture(fresh);
    const modes=process.argv.find(a=>a.startsWith('--modes='))?.split('=')[1]??'ABCDEF';
    const quick=process.argv.includes('--pilot');
    const focusOnly=process.argv.includes('--focus');
    const workspacePrompt=process.argv.includes('--workspace')?WORKSPACE_DEFAULT_PROMPT:undefined;
    const points=[5,25,50,75,100];
    for(const mode of modes){
        assert('ABCDEF'.includes(mode));
        const answers=[];
        if(mode==='D')await getPage().evaluate(()=>{window.turnVectors=new Map();});
        let count=0,ms=0,accepted=0,candidates=0,compactions=0,prefill=0,decoded=0;
        for(let n=1;n<=(quick?5:100);n++){
            assert(free()>=2220,'Low RAM before exchange');
            const content=updates[n]??(n%20===9?'Note: retain the original receipt for document '+n+'.':'Check document '+n+'.');
            const row=await getPage().evaluate(turn,{mode,path,content,probe:false});
            count+=row.passes;ms+=row.elapsed;accepted+=row.accepted;candidates+=row.candidate;
            compactions+=row.conditional;prefill+=row.pre;decoded+=row.generated;
            if(n%10===0||updates[n]||row.conditional)console.log('Update',JSON.stringify({mode,n,count,ms,accepted,candidates,compactions,text:row.text,rollup:row.rollup}));
            if(!points.includes(n))continue;
            if(n===(quick?5:50)){
                const snapshot=await getPage().evaluate(mode=>JSON.stringify(window.checkpoints.get(mode)),mode);
                await restart();
                const restored=await getPage().evaluate(async mode=>{
                    const saved=await window.store.get('conversation',mode);
                    const rebuilt=window.lab.workingState(saved.messages);
                    return {size:saved.messages.length,valid:JSON.stringify(saved.working)===JSON.stringify(rebuilt),copy:JSON.stringify(saved)};
                },mode);
                assert.equal(restored.copy,snapshot);
                assert(restored.valid&&restored.size===2*n);
                console.log('Restored',mode,n);
            }
            for(const [field,content] of queries.entries()){
                assert(free()>=2220,'Low RAM before probe');
                const reply=await getPage().evaluate(turn,{mode,path,content,probe:true,focusOnly,workspacePrompt});
                const target=expected[points.indexOf(n)][field];
                const found=contains(reply.text,target);
                const wrong=expected.some(values=>values[field]!==target&&contains(reply.text,values[field])) ||
                    (field===2 && contains(reply.text,held?'40000':fresh?'26000':'30000'));
                // A correct word inside a refusal or an invented second claim
                // must not pass. Focused read fixtures have no active condition
                // at a scored checkpoint. Accept only the field line or value.
                const copied=normalize(reply.text.split(':').slice(-1)[0]).replace(/^gbp /,'')===normalize(target)
                    && !/[\r\n]/.test(reply.text) && (reply.text.match(/:/g)?.length??0)<=1;
                const ok=found&&!wrong&&!refuses(reply.text)&&(!(focusOnly&&workspacePrompt)||copied);
                const exact=normalize(reply.text).replace(/^gbp /,'')===normalize(target);
                const item={mode,n,field,target,ok,exact,copied,wrong,...reply};
                answers.push(item);
                console.log('Answer',JSON.stringify(item));
            }
        }
        if(mode==='D') assert(answers.every(r=>r.rank),'Every MiniLM probe needs indexed evidence');
        const median=k=>answers.map(r=>r[k]).sort((a,b)=>a-b)[Math.floor(answers.length/2)];
        console.log('Result',JSON.stringify({mode,fresh,held,focusOnly,workspace:!!workspacePrompt,correct:answers.filter(r=>r.ok).length,exact:answers.filter(r=>r.exact).length,
            wrong:answers.filter(r=>r.wrong).length,answers:answers.length,first:median('first'),input:median('actual'),cached:median('cached'),
            count,ms,accepted,candidates,compactions,prefill,decoded}));
        if(process.argv.includes('--gate')){
            assert(answers.every(r=>!r.wrong) && answers.filter(r=>r.ok).length/answers.length>=0.95,
                'Continuity regression: stale answer or accuracy below 95%');
        }
    }
}
