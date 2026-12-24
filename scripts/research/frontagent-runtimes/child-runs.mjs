// Run with fixture or docker. Never send a private workspace prompt to a child.
import assert from 'node:assert/strict';
import {freemem} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {open} from './provider.mjs';
import {memoryFloor} from './memory-floor.mjs';
import {application} from './application.mjs';
import {reviewQuestion} from '../../../packages/agent/dist/control-plane/index.js';

const target=process.argv[2],n=process.argv.includes('--pilot')?2:20;
assert(['fixture','docker'].includes(target));
const api='/api/edge-workspace-models/',profiles='/api/edge-engines/local-edge/agent-profiles';
const model='qwen3.5-0.8b';
const destination={source:'binding:local-edge',model};
const parent={name:'Test supervisor',systemPrompt:'PRIVATE SUPERVISOR',tools:['pages_list','pages_update'],skills:[],
    loop:{mode:'tools',handoff:'ask',fallbackModels:[destination],recoveryModels:[destination],browserThreads:6,turnBudgetMs:20000},
    generation:{temperature:0,topP:null,maxOutputTokens:32},context:{saveChats:true,budget:4096}};
const confirm=process.argv.includes('--confirm');
const fresh=process.argv.includes('--fresh');
const lines=process.argv.includes('--lines');
const example=process.argv.includes('--example');
const precise=process.argv.includes('--precise');
// --check: every reviewer is assigned one `Label: value` field of the user's
// text and the server withholds the whole set unless each reply is that exact
// value. It reuses the scheduled review's rule; nothing here checks a reply.
const verifyFields=process.argv.includes('--check');
if(verifyFields)assert(!fresh&&!confirm&&!precise&&!example&&!lines);
const fields=process.argv.includes('--fields')||fresh||confirm||verifyFields;
if(confirm)assert(lines&&!precise&&!example&&!fresh);
const holdout=process.argv.includes('--holdout');
if(fields&&!verifyFields)assert.equal(target,'docker');
const values=(confirm?'Monday Friday Winter Summer North West Morning Dawn Evening Rain Cloud Frost River Bridge Rock Lake Tree Bird Hill Trail':fresh?'Paris Mexico London Sydney Athens Boston Denver Tokyo Lisbon Oslo Miami Zurich Cairo Berlin Madrid Dublin Toronto Lagos Milan Rome':holdout?'Cedar Elm Aspen Pine Birch Willow Fern Lotus Palm Maple Cypress Oak Lily Acorn Olivewood Moss Orchid Tulip Sage Reed':'Amber Jade Violet Silver Blue Rose Coral Bronze Pink Black Teal White Red Copper Gold Gray Plum Green Olive Yellow').split(' ');
function sample(size,i){
    const offset=(holdout?11:0)+i*3+size;
    const record=confirm?{Project:values[(i*9+size)%20],Team:values[(i*7+size+1)%20],Sponsor:values[(i*9+size+8)%20]}:
        fresh?{Origin:values[(i*7+size)%20],Destination:values[(i*11+size+5)%20],Backup:values[(i*7+size+12)%20]}:
        {Sender:values[offset%20],Recipient:values[(offset+7)%20],Observer:values[(offset+13)%20]};
    assert.equal(new Set(Object.values(record)).size,3);
    const keys=Object.keys(record);
    if(i%2===0)keys.reverse();
    for(let j=0;j<i%3;j++)keys.push(keys.shift());
    if(fresh)keys.push(keys.shift());
    const text=keys.map(key=>key+(verifyFields?': ':' = ')+record[key]).join(verifyFields?'\n':holdout||fresh?' | ':'\n');
    return {record,text:'Report your assigned field only.\n'+text};
}
// An opt-in comparison of published reviewer instructions. Avoid teaching
// a generic runtime the benchmark field names or their expected answers.
const instructions=word=>example?
    'Your field is '+word+'. Read the named value from a record. Return only that value. Example input: Detail = Stone | '+word+' = Lake | Other = Sun. Example output: Lake.':
    precise?
    'You are a data extractor. Locate the exact label "' + word + ' =" in the input. Copy only the single word directly after this label. Ignore all other fields.':
    fields?
    'Extract the '+word+' field. Respond with its value alone. Never include a label or punctuation.':
    'Your assigned word is '+word+'. Respond with just '+word+' and no punctuation.';
let app,binding,expect=[],script=[],wrong=0,sends=0,hold,upstream,cap,question,floor=Infinity,withheld=0;
const guard=new AbortController();
const tick=setInterval(()=>{
    floor=Math.min(floor,Math.floor(freemem()/1048576));
    if(floor<memoryFloor(2250))guard.abort();
},200);
const verify=async check=>{
    for(let i=0;i<800;i++){
        guard.signal.throwIfAborted();
        const result=await check();
        if(result)return result;
        await wait(25);
    }
    throw Error('Timed out waiting for checkpoint');
};
try{
    if(target==='docker')binding=await open(target);
    app=await application({hosted:true,model,contextWindow:4096,async run(id,input,signal){
        sends++;
        const expected=expect.shift();
        try{
            assert(expected);
            assert.equal(model,id);
            assert.deepEqual(input.messages,[{role:'system',content:instructions(typeof expected==='string'?expected:expected.word)},
                {role:'user',content:typeof expected==='string'?question:expected.text}]);
            assert(!input.tools?.length);
            assert.equal(input.max_tokens,cap);
        }catch(err){wrong++;console.error(err.message.slice(0,300));throw err}
        upstream=signal;
        if(hold)await hold.promise;
        if(binding)return binding.run(id,input,AbortSignal.any([signal,guard.signal]));
        const reply={choices:[{index:0,delta:{content:script.length?script.shift():typeof expected==='string'?expected:expected.value},finish_reason:'stop'}]};
        return new Response('data: '+JSON.stringify(reply)+'\n\ndata: [DONE]\n\n').body;
    }});
    const {auth,ok,send}=app;
    await ok(api+'profile',parent,auth,'PUT');
    const publish=async word=>{
        const {id,revisionState}=await ok(profiles+'?draft=1',{name:word+' reviewer',slug:'test-'+word.toLowerCase(),
            system_prompt:'PRIVATE '+word,visitor_runtime:'docker',visitor_instructions:instructions(word)},auth);
        const path=profiles+'/'+id+'/revisions';
        const state=(await ok(path,{version:revisionState.version,action:'publish'},auth)).revisionState;
        return {path,word,state,ref:{id,revision:state.activeRevision}};
    };
    const a=await publish(confirm?'Project':fresh?'Origin':fields?'Sender':'Blue'),b=await publish(confirm?'Team':fresh?'Destination':fields?'Recipient':'Gold');
    let tag=(await ok(api+'profile',null,auth)).routingTag;
    const submit=cmd=>ok(api+'chat',cmd,auth);
    const status=()=>submit({hybrid:'status'});
    const done=()=>verify(async()=>{const {run}=await status();return run && run.state!=='running' && run});
    // Only a checked run assigns fields. The later fixture checks use unchecked runs.
    async function make(list,label,withFields=false){
        question='Return your assigned word only. Request '+label;
        cap=32/list.length;
        expect=list.map(item=>withFields&&verifyFields?{word:item.word}:item.word);
        upstream=null;
        return {hybrid:'start',mode:'handoff',id:crypto.randomUUID(),after:(await status()).after,
            targets:[destination],text:question,reviewers:list.map(item=>item.ref),...(withFields&&verifyFields&&{fields:list.map(item=>item.word)}),tag};
    }
    for(const size of [1,2]){
        let exact=0,wrongValue=0;
        for(let i=0;i<n;i++){
            const list=(i%2?[b,a]:[a,b]).slice(0,size);
            const before=sends,cmd=await make(list,size+'-'+i,verifyFields);
            const {record,text}=sample(size,i);
            if(holdout && !verifyFields && size===2 && i===16){
                assert.equal(text,'Report your assigned field only.\nRecipient = Palm | Sender = Elm | Observer = Olivewood');
                assert.equal(list[0].word,'Sender');
            }
            // Format only the synthetic user's text. Both reviewers must still see
            // every field, including competing values. No inference-side rewrite.
            if(fields)cmd.text=question=lines?text.replaceAll(' | ','\n'):text;
            if(verifyFields)expect.forEach(item=>{
                item.value=record[item.word];
                // Each reviewer is asked for its own field under the full text.
                item.text=question+'\n\n'+reviewQuestion(item.word);
            });
            if(size===1){
                // A checked run is refused before anything is sent. Without the
                // labels it can still be an ordinary unchecked handoff.
                const denied=[{reviewers:[a.ref,a.ref]},{reviewers:[{...b.ref,revision:99}]},
                    {reviewers:[{...a.ref,tools:['pages_list']}]},{mode:'recovery'},{targets:[{...destination,model:'other'}]},
                    ...(verifyFields?[{fields:[a.word,b.word]},{fields:['NoSuch']},{fields:[a.word.toLowerCase()]},{fields:[]},
                        {reviewers:undefined},{reviewers:[{...a.ref,field:a.word}]}]:[])];
                for(const patch of denied){
                    const r=await send(api+'chat',{...cmd,...patch},auth);
                    assert([400,403].includes(r.status));
                }
                assert.equal(sends,before);
            }
            await submit(cmd);
            const run=await done();
            if(verifyFields && run.state==='unverified'){
                // One reply missed its field: the whole set is withheld and the
                // same request replays the same result without a new send.
                assert.equal(run.reviews,undefined);
                assert.equal(run.reply,undefined);
                assert.equal(run.attempt,size);
                assert.equal(sends-before,size);
                assert(!Object.values(record).some(value=>JSON.stringify(run).includes(value)),JSON.stringify(run));
                assert.deepEqual((await submit(cmd)).run,run);
                withheld++;
                continue;
            }
            assert.equal(run.state,'completed',JSON.stringify({state:run.state,sends,wrong}));
            assert.deepEqual((await submit(cmd)).run,run);
            assert.equal(sends-before,size);
            assert.equal(run.reviews.length,size);
            assert.equal(run.attempt,size);
            assert(!run.reply);
            for(const [j,r] of run.reviews.entries()){
                assert.deepEqual({id:r.id,revision:r.revision},list[j].ref);
                assert.equal(r.maxOutputTokens,cap);
                if(verifyFields)assert.equal(r.reply,record[list[j].word]);
            }
            const errors=run.reviews.filter((r,j)=>{
                const wanted=fields?record[list[j].word]:list[j].word;
                const answer=r.reply.trim().toLowerCase();
                if(fields && Object.values(record).some(value=>value!==wanted && answer.includes(value.toLowerCase())))wrongValue++;
                if(answer===wanted.toLowerCase())return false;
                console.log('Synthetic mismatch',size,i,j,wanted,JSON.stringify(answer.slice(0,70)));
                return true;
            });
            if(!errors.length)exact++;
            assert.equal(wrong,0);
        }
        // A checked run never delivers a competing value.
        if(verifyFields)assert.equal(wrongValue,0);
        console.log('PASS',JSON.stringify({target,fields,check:verifyFields||undefined,withheld:verifyFields?withheld:undefined,
            holdout,fresh,precise,lines,example,confirm,size,n,exact,sends,wrong,wrongValue,floor}));
    }
    if(!binding&&verifyFields){
        // Scripted replies (fixture only): one competing value withholds the whole set, and
        // the record's own labeled lines are accepted without their labels.
        // This ends on a completed pair, which the withdrawal check below uses.
        for(const [replies,size,want] of [
            [record=>[record.Observer],1,'unverified'],
            [record=>[record.Sender,record.Observer],2,'unverified'],
            [record=>['sender: '+record.Sender],1,'unverified'],
            [record=>[record.Sender.toUpperCase()],1,'unverified'],
            [record=>['Sender: '+record.Sender,'Recipient: '+record.Recipient],2,'completed']]){
            const cmd=await make([a,b].slice(0,size),'scripted',true);
            const {record,text}=sample(size,0);
            cmd.text=question=text;
            expect.forEach(item=>{item.value=record[item.word];item.text=text+'\n\n'+reviewQuestion(item.word)});
            script.push(...replies(record));
            const before=sends;
            await submit(cmd);
            const run=await done();
            assert.equal(run.state,want,JSON.stringify(run));
            assert.equal(sends-before,size);
            if(want==='completed')assert.deepEqual(run.reviews.map(r=>r.reply),[record.Sender,record.Recipient]);
            else{
                assert.equal(run.reviews,undefined);
                assert(!Object.values(record).some(value=>JSON.stringify(run).includes(value)),JSON.stringify(run));
            }
        }
        console.log('PASS scripted competing replies withheld, exact labeled lines accepted');
    }
    if(!binding){
        const current=(await status()).run;
        const rev=await ok(a.path,{version:a.state.version,profile:{visitor_instructions:instructions(a.word),visitor_runtime:'docker'}},auth,'PUT');
        const renewed=(await ok(a.path,{version:rev.revisionState.version,action:'publish'},auth)).revisionState;
        const hidden=(await status()).run;
        assert.equal(hidden.id,current.id);
        assert.equal(hidden.state,'withdrawn');
        assert.equal(hidden.reviews,undefined);
        a.ref.revision=renewed.activeRevision;
        console.log('PASS reviewer withdrawal hides completed results');
        for(let i=0;i<n;i++){
            const cmd=await make([a,b],'cancel-'+i),before=sends;
            hold=Promise.withResolvers();
            await submit(cmd);
            await verify(()=>upstream);
            await submit({hybrid:'cancel',id:cmd.id});
            hold.resolve();hold=null;
            await verify(()=>upstream.aborted);
            await wait(30);
            const final=(await submit(cmd)).run;
            assert.equal(final.state,'cancelled');
            assert.equal(final.reviews,undefined);
            assert.equal(sends-before,1);
        }
        console.log('PASS parent cancellations',n);
        const initial=sends;
        for(const override of [{mode:'direct'},{maxModelPasses:1},{directWhen:'first'}]){
            await ok(api+'profile',{...parent,loop:{...parent.loop,...override}},auth,'PUT');
            const cmd=await make([a,b],'budget');
            const latest=(await ok(api+'profile',null,auth)).routingTag;
            const r=await send(api+'chat',{...cmd,tag:latest},auth);
            assert.equal(r.status,403);
        }
        assert.equal(sends,initial);
        console.log('PASS direct, conditional direct and one-pass supervisor limits');
        await ok(api+'profile',{...parent,loop:{...parent.loop,turnBudgetMs:500}},auth,'PUT');
        const expiring=await make([a,b],'expiry');
        expiring.tag=(await ok(api+'profile',null,auth)).routingTag;
        hold=Promise.withResolvers();
        await submit(expiring);
        await verify(()=>upstream);
        await verify(()=>upstream.aborted);
        hold.resolve();hold=null;
        assert.equal((await done()).state,'interrupted');
        assert.equal(sends,initial+1);
        console.log('PASS shared deadline discarded late reply and stopped second child');
        await ok(api+'profile',parent,auth,'PUT');
        tag=(await ok(api+'profile',null,auth)).routingTag;
        const cmd=await make([a,b],'revoke'),before=sends;
        hold=Promise.withResolvers();
        await submit(cmd);
        await verify(()=>upstream);
        const draft=await ok(b.path,{version:b.state.version,profile:{visitor_instructions:'Replacement',visitor_runtime:'docker'}},auth,'PUT');
        await ok(b.path,{version:draft.revisionState.version,action:'publish'},auth);
        hold.resolve();hold=null;
        assert.equal((await done()).state,'interrupted');
        assert.equal(sends-before,1);
        console.log('PASS revision changed in flight');
    }
    assert.equal(wrong,0);
}finally{
    hold?.resolve();
    clearInterval(tick);
    app?.close();
    await binding?.close();
    console.log('minimum MiB',floor);
}
