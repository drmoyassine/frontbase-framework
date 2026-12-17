// Explicit live test. Pass a trusted adapter file, never a user-supplied URL.
// The adapter exports async open('docker'|'remote') -> {model, hosted, run, close}.
// Uses one live model at a time. Only random fixture fields leave this process.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {freemem} from 'node:os';
import assert from 'node:assert/strict';
import {parityFixture} from '../packages/backend/test/record-parity.mjs';
import {offlineDatabase} from '../packages/backend/test/offline-database.mjs';
import {recordApplication,scenarios} from '../packages/backend/test/record-application.mjs';

assert(process.argv[2], 'Pass a trusted test adapter module');
const {open}=await import(pathToFileURL(resolve(process.argv[2])));
const count=process.argv.includes('--pilot')?2:20;
const targets=process.argv.slice(3).filter(v=>!['--pilot','--ordinary','--identifier-text'].includes(v));
assert(targets.length && targets.every(x=>['docker','remote'].includes(x)));
const fixtures=[];
const mb=()=>Math.floor(freemem()/1048576);
let min=mb();
const guard=setInterval(()=>{min=Math.min(mb(),min);},300);
const limit=()=>assert(min>=2200 && mb()>=2200,'Stopped at memory floor');

async function visitor(binding) {
    const {db,dispose}=await offlineDatabase();
    try {
        let calls=0;
        const host=await recordApplication(db,{...binding,async run(model,payload,signal){
            calls++;
            assert(!JSON.stringify(payload).includes('WORKSPACE_ONLY'));
            assert.equal(payload.messages[0].content,'Answer in a single short English sentence.');
            assert(!payload.tools?.length);
            return binding.run(model,payload,signal);
        }});
        const cookie=await host.login('primary');
        const call=(path,body,signed=false)=>host.app.fetch(new Request('https://app.example.test'+path,{
            method:body?'POST':'GET',headers:{origin:'https://app.example.test','content-type':'application/json',...(signed&&{cookie})},
            body:body?JSON.stringify(body):undefined,
        }));
        const path='/api/edge-engines/local-edge/agent-profiles';
        const create=await call(path+'?draft=1',{name:'Visitor',slug:'visitor',system_prompt:'WORKSPACE_ONLY',
            visitor_instructions:'Answer in a single short English sentence.',visitor_runtime:'docker'},true);
        assert.equal(create.status,201);
        const {id,revisionState}=await create.json();
        const endpoint='/api/frontagent/visitor/'+id;
        assert.equal((await call(endpoint)).status,404);
        const published=await call(path+'/'+id+'/revisions',{action:'publish',version:revisionState.version},true);
        assert.equal(published.status,200);
        const profile=await call(endpoint);
        assert.equal(profile.status,200);
        assert.deepEqual(await profile.json(),{name:'Visitor',instructions:'Answer in a single short English sentence.',runtime:'docker',clock:false});
        const messages=[{role:'user',content:'What does a compass do?'}];
        assert.equal((await call(endpoint,{messages,system:'fake'})).status,400);
        assert.equal(calls,0);
        const start=performance.now();
        const res=await call(endpoint,{messages});
        assert.equal(res.status,200);
        let wire='',first;
        for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
            wire+=chunk;
            if(!first && /"content"\s*:\s*"[^"]/.test(wire))first=Math.round(performance.now()-start);
        }
        const text=wire.split('\n').filter(line=>line.startsWith('data: {'))
            .map(line=>JSON.parse(line.slice(6)).choices?.[0]?.delta?.content).filter(Boolean);
        assert.equal(calls,1);
        assert(text.length>1 && first && wire.includes('[DONE]'));
        assert.match(text.join(''),/north|direction|navigat/i);
        console.log('Visitor',binding.model,'first text ms',first,'deltas',text.length);
    } finally {await dispose();}
}

async function ordinary(binding) {
    const {db,dispose}=await offlineDatabase();
    try {
        const host=await recordApplication(db,binding);
        const cookie=await host.login('primary');
        const api=(...args)=>host.api(cookie,...args);
        const state=await (await api('profile?catalogue=1')).json();
        const profile={name:'Reader',systemPrompt:'Respond briefly. When asked to list pages use pages_list once with an empty object. Answer from the tool result.',
            generation:{temperature:0,topP:null,maxOutputTokens:512},tools:['pages_list'],skills:[],loop:{mode:'tools',maxModelPasses:2}};
        const draft=await api('profile/revisions','PUT',{version:state.revisions.version,profile});
        assert.equal(draft.status,200);
        const publish=await api('profile/revisions','POST',{version:(await draft.json()).version,action:'publish'});
        assert.equal(publish.status,200);
        const revision=(await publish.json()).activeRevision;
        const create=await host.app.fetch(new Request('https://app.example.test/api/pages/',{
            method:'POST',headers:{cookie,origin:'https://app.example.test','content-type':'application/json'},
            body:JSON.stringify({name:'Orchid Observatory',slug:'orchid',title:'Orchid Observatory'}),
        }));
        assert.equal(create.status,201);
        const page=(await create.json()).data;
        const write=await api('profile/tool','POST',{name:'pages_update',args:{id:page.id,title:'Prohibited'}});
        assert.equal(write.status,403);
        const read=await api('profile/tool','POST',{name:'pages_list',args:{}});
        assert.equal(read.status,200);
        assert.match(await read.text(),/Orchid Observatory/);
        for(const [turn,question] of [
            ['chat','In one short sentence, explain what a compass does.'],
            ['read','Use pages_list to list my workspace pages. What is the page title?'],
        ]) {
            const start=performance.now();
            const res=await api('chat','POST',{source:'binding:local-edge',model:binding.model,harness:true,
                messages:[{role:'user',content:question}]});
            assert.equal(res.status,200);
            let first,wire='',chunks=0;
            for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
                wire+=chunk;
                if(!first && wire.includes('"type":"text-delta"'))first=Math.round(performance.now()-start);
                chunks++;
            }
            const events=wire.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)));
            const tokens=events.filter(e=>e.type==='text-delta');
            const reply=tokens.map(t=>t.delta).join('');
            const calls=events.filter(e=>e.type==='tool-input-available').map(e=>e.toolName);
            console.log('Ordinary',binding.model,turn,'revision',revision,'first text ms',first,'deltas',tokens.length,
                'chunks',chunks,'receipts',calls,'reply',reply.slice(0,100));
            assert(events.some(e=>e.type==='finish')&&!events.some(e=>e.type==='error'));
            assert.deepEqual(calls,turn==='chat'?[]:['pages_list']);
            if(turn==='chat')assert(first && tokens.length>1 && chunks>1 && reply.trim());
            else {
                assert.equal(events.filter(e=>e.type==='tool-output-available').length,1);
                assert.match(reply,/Orchid Observatory/i);
            }
        }
    } finally {await dispose();}
}

async function textFrames(response) {
    assert.equal(response.status,200);
    const parts=(await response.text()).split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)));
    assert(!parts.some(p=>p.type==='error'||p.type.startsWith('tool-')||p.type==='abort'),'Turn error, unexpected tool or cancellation');
    assert(parts.some(p=>p.type==='finish'));
    return parts.filter(p=>p.type==='text-delta').map(p=>p.delta).join('').trim();
}

try {
    if(!process.argv.includes('--ordinary'))for(const scenario of scenarios)fixtures.push(await parityFixture(scenario,process.argv.includes('--identifier-text')));
    for(const target of targets) {
        limit();
        const binding=await open(target);
        try {
            assert.equal(binding.hosted,target==='docker');
            if(process.argv.includes('--ordinary')){
                await ordinary(binding);
                if(binding.hosted)await visitor(binding);
            }
            for(const f of fixtures) {
                const elapsed=[];
                let hits=0;
                const initial=f.calls;
                for(let n=0;n<count;n++){
                    limit();
                    const {question,code,rival,prior}=await f.select(n,binding);
                    if(!n){
                        f.setRights(['browser']);
                        assert.equal((await f.ask(question)).status,403);
                        assert.equal(f.calls,initial);
                        f.setRights(f.destinations);
                        assert.deepEqual(await (await f.api('linked-memory?check=1&destination='+target)).json(),{revision:f.revision});
                    }
                    const start=performance.now();
                    const reply=await textFrames(await f.ask(question));
                    elapsed.push(Math.round(performance.now()-start));
                    assert(!reply.includes(prior)&&!reply.includes(rival),'Incorrect source');
                    const numbers=reply.match(/\d+/g)??[];
                    if(numbers.length===1&&numbers[0]===code)hits++;
                    else console.log('Miss',target,f.source,n,code,reply.slice(0,90));
                    assert.equal(f.invalid,0);
                    assert.equal(f.calls-initial,n+1);
                    limit();
                    assert(n+1-hits<=1,'Below 95% even if all remaining answers are correct');
                }
                elapsed.sort((a,b)=>a-b);
                console.log('Bank',target,binding.model,f.source,'revision',f.revision,hits+'/'+count,
                    'median release ms',Math.round((elapsed[count/2-1]+elapsed[count/2])/2),'min free MiB',min);
                assert(hits/count>=.95);
            }
        } finally {await binding.close();}
    }
} finally {
    clearInterval(guard);
    for(const f of fixtures)await f.dispose();
    console.log('Minimum sampled available MiB',min);
}
