// Serial, disposable workspace, no model. The exact-field check on an
// interactive child run: start-time refusals, one question per reviewer, and
// withholding of the whole set when one reply misses its assigned field.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {sqliteRunner} from '@frontbase/edge-infra';
import {recordApplication} from './record-application.mjs';

const origin='https://app.example.test',model='qwen3.5-0.8b';
const api='/api/edge-workspace-models/',profiles='/api/edge-engines/local-edge/agent-profiles';
const destination={source:'binding:local-edge',model};
const parent={name:'Test supervisor',systemPrompt:'PRIVATE SUPERVISOR',tools:['pages_list','pages_update'],skills:[],
    loop:{mode:'tools',handoff:'ask',fallbackModels:[destination],recoveryModels:[destination],browserThreads:6,turnBudgetMs:20000},
    generation:{temperature:0,topP:null,maxOutputTokens:32},context:{saveChats:true,budget:4096}};
const question=label=>'Repeat the line that begins with "'+label+':" exactly as written. Output nothing else.';
const text='Report your assigned field only.\nSender: Elm\nRecipient: Palm\nObserver: Olivewood';
// Scripted replies come first. Otherwise the reviewer answers its asked field.
const script=[],sent=[];
const binding={model,hosted:true,contextWindow:4096,async run(id,input){
    assert.equal(model,id);
    const content=input.messages.at(-1).content;
    sent.push({content,system:input.messages[0].content,tools:input.tools?.length??0,tokens:input.max_tokens});
    const ask=new RegExp('\\n\\n('+question('([^\\n]+)')+')$').exec(content);
    const line=ask && new RegExp('^'+ask[2]+': (.+)$','m').exec(content);
    const reply=script.length?script.shift():line?line[1]:'no field';
    return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:reply},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n').body;
}};
const db=sqliteRunner(':memory:');
const tally={refused:0,withheld:0,accepted:0};
try{
    const host=await recordApplication(db,binding);
    const login=async id=>({cookie:await host.login(id)});
    const auth=await login('primary');
    const send=(path,body,extra=auth,method='POST')=>host.app.fetch(new Request(origin+path,{method:body?method:'GET',
        headers:{origin,'content-type':'application/json',...extra},body:body?JSON.stringify(body):undefined}));
    const ok=async(...args)=>{const res=await send(...args),body=await res.text();
        assert(res.ok,args[0]+' '+res.status+' '+body.slice(0,300));return res.status===204?null:JSON.parse(body)};
    await ok(api+'profile',parent,auth,'PUT');
    const publish=async word=>{
        const {id,revisionState}=await ok(profiles+'?draft=1',{name:word+' reviewer',slug:'test-'+word.toLowerCase(),
            system_prompt:'PRIVATE '+word,visitor_runtime:'docker',
            visitor_instructions:'Extract the '+word+' field. Respond with its value alone.'},auth);
        const path=profiles+'/'+id+'/revisions';
        const state=(await ok(path,{version:revisionState.version,action:'publish'},auth)).revisionState;
        return {path,state,ref:{id,revision:state.activeRevision}};
    };
    const a=await publish('Sender'),b=await publish('Recipient');
    const tag=(await ok(api+'profile',null,auth)).routingTag;
    const submit=(cmd,who=auth)=>send(api+'chat',cmd,who);
    // A status that is not JSON (an error page) simply has no run yet.
    const status=async who=>{const body=await (await submit({hybrid:'status'},who)).text();try{return JSON.parse(body)}catch{return {}}};
    const done=async()=>{const until=Date.now()+8000;
        for(;;){const {run}=await status();if(run&&run.state!=='running')return run;
            assert(Date.now()<until,'Expected checkpoint missing');await sleep(10)}};
    const start=async(list,fields,more={})=>({hybrid:'start',mode:'handoff',id:crypto.randomUUID(),after:(await status()).after,
        targets:[destination],text,reviewers:list.map(r=>r.ref),tag,...(fields&&{fields}),...more});
    const hidden=run=>!/Elm|Palm|Olivewood/.test(JSON.stringify(run));

    // A check is refused before anything is sent. It can never become an
    // unchecked handoff, a recovery chain, or a field the text does not hold.
    let before=sent.length;
    const cmd=await start([a],['Sender']);
    const head='Sender: Elm\n',long=head+'x'.repeat(32000-head.length);
    assert.equal(long.length,32000);
    for(const [patch,want] of [
        [{fields:['Sender','Recipient']},400],[{fields:['NoSuch']},400],[{fields:['sender']},400],[{fields:[]},400],
        [{fields:['Sender'],reviewers:undefined},400],[{fields:['Sender'],mode:'recovery'},403],
        [{fields:['Sender'],reviewers:[{...a.ref,field:'Sender'}]},400],
        [{fields:['Sender'],text:'Report only.\nSender = Elm'},400],
        [{fields:['Observer'],text:'Report only.\nSender: Elm\nObserver:'},400],
        [{fields:['Sender'],text:long},400],
    ]){
        const r=await submit({...cmd,...patch});
        assert.equal(r.status,want,JSON.stringify(patch)+' '+await r.text());
        tally.refused++;
    }
    assert.equal(sent.length,before);
    assert.equal((await submit({...cmd,tag:'0'.repeat(64)})).status,403);
    // Another owner with the same parent profile has no run and cannot start one.
    const stranger=await login('secondary');
    assert.equal((await submit({hybrid:'status'},stranger)).status,403);
    await ok(api+'profile',parent,stranger,'PUT');
    assert.equal((await status(stranger)).run,null);
    assert.equal((await submit(cmd,stranger)).status,403);
    assert.equal(sent.length,before);
    tally.refused+=3;

    // One competing reply withholds the set. Nothing is retried or filled in.
    for(const reply of ['Palm','Olivewood','elm','El','Sender: Palm','The Sender is Elm']){
        script.push(reply);
        before=sent.length;
        const checked=await start([a],['Sender']);
        assert.equal((await submit(checked)).status,200);
        const run=await done();
        assert.equal(run.state,'unverified',JSON.stringify({reply,run}));
        assert.equal(run.reviews,undefined);assert.equal(run.reply,undefined);
        assert.equal(run.attempt,1);
        assert.equal(sent.length,before+1);
        assert(hidden(run));
        // The same request replays the same withheld run and sends nothing.
        const replay=await (await submit(checked)).text();
        assert.deepEqual(JSON.parse(replay).run,run,replay);
        assert.equal(sent.length,before+1);
        tally.withheld++;
    }

    // The reviewer is asked for its own field, under the user's full text.
    script.push('Sender: Elm');
    const exact=await start([a],['Sender']);
    assert.equal((await submit(exact)).status,200);
    const run=await done();
    assert.equal(run.state,'completed');
    assert.deepEqual(run.reviews.map(r=>[r.id,r.revision,r.reply]),[[a.ref.id,a.ref.revision,'Elm']]);
    // Only the reviewer's published visitor instructions travel, never its
    // private workspace prompt.
    assert.deepEqual(sent.at(-1),{content:text+'\n\n'+question('Sender'),
        system:'Extract the Sender field. Respond with its value alone.',tools:0,tokens:32});
    tally.accepted++;
    // A bare value with surrounding space is stored trimmed.
    script.push(' Elm ');
    assert.equal((await submit(await start([a],['Sender']))).status,200);
    assert.equal((await done()).reviews[0].reply,'Elm');
    tally.accepted++;

    // Two reviewers: separate questions, a shared budget, and all or nothing.
    const pair=await start([b,a],['Recipient','Sender']);
    assert.equal((await submit(pair)).status,200);
    const both=await done();
    assert.equal(both.state,'completed');
    assert.deepEqual(both.reviews.map(r=>r.reply),['Palm','Elm']);
    assert.equal(both.attempt,2);
    assert.deepEqual(sent.slice(-2).map(s=>[s.system,s.tokens]),[['Extract the Recipient field. Respond with its value alone.',16],
        ['Extract the Sender field. Respond with its value alone.',16]]);
    assert.equal(sent.at(-2).content,text+'\n\n'+question('Recipient'));
    assert.equal(sent.at(-1).content,text+'\n\n'+question('Sender'));
    tally.accepted++;
    for(const replies of [['Elm','Olivewood'],['Palm','sender: elm']]){
        script.push(...replies);
        before=sent.length;
        const checked=await start([a,b],['Sender','Recipient']);
        assert.equal((await submit(checked)).status,200);
        const withheld=await done();
        assert.equal(withheld.state,'unverified',JSON.stringify(withheld));
        assert.equal(withheld.reviews,undefined);
        assert.equal(withheld.attempt,2);
        assert.equal(sent.length,before+2);
        assert(hidden(withheld));
        tally.withheld++;
    }
    // A full-length text is accepted on its own. With a check it is refused
    // only when the appended question would not fit (above) and is accepted at
    // the limit. The fixture model's 4,096-token context cannot hold a
    // 32,000-character message, so only the start is asserted here.
    const begin=async cmd=>JSON.parse(await (await submit(cmd)).text());
    const alone=await begin(await start([a],undefined,{text:long}));
    assert.equal(alone.run?.state,'running',JSON.stringify(alone));
    await done();
    const fits=await begin(await start([a],['Sender'],{text:long.slice(0,long.length-question('Sender').length-2)}));
    assert.equal(fits.run?.state,'running',JSON.stringify(fits));
    assert(['interrupted','completed'].includes((await done()).state));
    // Without a check nothing changes: an unchecked run stores what was said.
    script.push('Palm');
    const unchecked=await start([a]);
    assert.equal((await submit(unchecked)).status,200);
    const raw=await done();
    assert.equal(raw.state,'completed');
    assert.equal(raw.reviews[0].reply,'Palm');
    assert.equal(sent.at(-1).content,text);
    tally.accepted++;
    // A later reviewer change leaves a withheld run withheld.
    script.push('Palm');
    await submit(await start([a],['Sender']));
    const kept=await done();
    assert.equal(kept.state,'unverified');
    tally.withheld++;
        const draft=await ok(a.path,{version:a.state.version,profile:{visitor_instructions:'Replacement',visitor_runtime:'docker'}},auth,'PUT');
    await ok(a.path,{version:draft.revisionState.version,action:'publish'},auth);
    assert.deepEqual((await status()).run,kept);
    console.log('PASS',JSON.stringify({refused:tally.refused,withheld:tally.withheld,accepted:tally.accepted,sends:sent.length}));
}finally{
    db.close();
}
