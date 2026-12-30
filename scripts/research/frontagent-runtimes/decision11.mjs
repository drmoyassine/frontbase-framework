// Offline research. No weight export, dispatch, or access to real records.
// Use Node 22.18+ with native TS import support. One MiniLM forward pass per input.
import {decisionProfile} from '../../../packages/agent/dist/model-registry.js';
import {pooledEmbedding} from '../../../packages/agent/dist/browser-models.js';
import {classifyEnglish} from '../../../packages/console/src/components/agent/system1Classifier.ts';
import {createRequire} from 'node:module';
import {freemem} from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const digest=b=>createHash('sha256').update(b).digest('hex');
const check=a=>{
    const b=readFileSync(join(process.argv[2],a.name));
    assert.equal(digest(b),a.sha256);
    return b;
};
let floor=Infinity;
function guard(min=2310){
    floor=Math.min(floor,Math.floor(freemem()/1048576));
    assert(floor>=min,'RAM reserve');
}
guard(2680);
const ort=createRequire(resolve('packages/liteparse/package.json'))('onnxruntime-node');
const {Tokenizer}=createRequire(resolve('packages/console/package.json'))('@huggingface/tokenizers');
const tokenizer=new Tokenizer(JSON.parse(check(decisionProfile.tokenizer)),{});
const session=await ort.InferenceSession.create(check(decisionProfile.encoder),{
    executionProviders:['cpu'],intraOpNumThreads:6,interOpNumThreads:1
});
let tokens=0;
const elapsed=[];
const unit=x=>{const n=Math.hypot(...x)||1;return Float32Array.from(x,v=>v/n);};
const dot=(a,b)=>{let sum=0;for(let j=0;j<a.length;j++)sum+=a[j]*b[j];return sum;};
async function encode(text,spans=false){
    guard();
    const {ids}=tokenizer.encode(text,{add_special_tokens:true});
    if(ids.length>128)return null;
    const t=performance.now();
    const ints=x=>new ort.Tensor('int64',x,[1,ids.length]);
    const result=await session.run({input_ids:ints(BigInt64Array.from(ids,BigInt)),
        attention_mask:ints(new BigInt64Array(ids.length).fill(1n)),token_type_ids:ints(new BigInt64Array(ids.length))});
    const hidden=result[session.outputNames[0]].data;
    assert.equal(hidden.length,ids.length*384);
    const vector=pooledEmbedding(hidden,ids.length);
    tokens+=ids.length;
    elapsed.push(performance.now()-t);
    if(!spans)return vector;
    // Restricted ASCII token boundaries. Check word-piece alignment before reading offsets.
    const words=[...text.matchAll(/\w+|[^\w\s]/g)];
    const pieces=words.map(m=>tokenizer.encode(m[0],{add_special_tokens:false}).ids);
    assert.deepEqual(pieces.flat(),ids.slice(1,-1));
    let i=1;
    return words.map((m,k)=>{
        const input=unit(hidden.subarray(384*i,384*(i+1)));
        i+=pieces[k].length;
        return {input,start:m.index,end:m.index+m[0].length};
    });
}
// Frozen features and small multiclass online margin heads. Select only on development data.
function fit(rows,epochs){
    const labels=[...new Set(rows.map(r=>r.y))];
    const weights=labels.map(()=>new Float32Array(rows[0].x.length));
    const score=x=>weights.map((w,i)=>({y:labels[i],v:dot(w,x),w})).sort((a,b)=>b.v-a.v);
    for(let epoch=0;epoch<epochs;epoch++)for(let i=0;i<rows.length;i++){
        const {x,y}=rows[(i+epoch*11)%rows.length];
        const ranked=score(x),gold=ranked.find(r=>r.y===y),rival=ranked.find(r=>r.y!==y);
        const delta=Math.max(0,1-gold.v+rival.v)*0.5;
        for(let j=0;j<x.length;j++){gold.w[j]+=x[j]*delta;rival.w[j]-=x[j]*delta;}
    }
    return x=>score(x);
}
const texts=[
 // Eight training, two development, four held-out inputs per label.
 ['pages_list','Show pages|List pages|Get the pages|All page titles|List the available pages|What are the pages?|Find all site pages|Give a list of pages|Enumerate my site pages|Display my pages|Which pages exist here?|Show the complete page inventory|Names of each page please|Fetch the site page directory'],
 ['styles_list','List styles|Show styles|All style names|Get my styles|List the saved styles|What styles exist?|Find all site styles|Style inventory|Tell me my styles|Display current styles|Which styles can I reuse?|Retrieve each style name|Give me the list of design styles|Show the style directory'],
 ['local_date','What time is it?|Current date|Show today’s date|What day is it?|Tell the time|Date today please|Give me the current time|Local time now|Read the clock|Today is what date?|Do you know the time here?|Which date is today?|What is my local time?|Tell me today’s weekday'],
 ['none','Hello|Thanks for helping|A poem about rain|Explain a style|What is a page?|Tell me a joke|How are you?|Goodnight|What do you mean by styles?|Thanks for your time|What makes a good page?|Define the term stylesheet|Hello can you help?|What is a time zone?']
];
const decisions=[
 ['yes','Yes, do it|I confirm|Agreed|Please go ahead|Proceed now|I accept|Yes please|That is fine|Okay proceed|I approve|Go ahead with the proposal|I am in favor|You have my permission|That works for me'],
 ['no','No|Stop it|Please cancel|Do not proceed|I decline|No thanks|Reject the change|Absolutely not|No way|Cancel that|Please leave it alone|I would rather not|Do not do that|I refuse'],
 ['unknown','Maybe|I am undecided|Which one?|Not sure yet|Can you explain?|Wait a moment|Is that final?|Tell me more|What does this mean?|I am uncertain|Could you clarify?|Let me think|What about the other choice?|I need more details']
];
const memory=[
 ['add','Remember I prefer tea|Save my new address|Remember my hours|Note my preference for red|Keep this fact|Store my new project|Record my goal|Remember my language|Keep my name for later|Save the following fact|Memorize my timezone|Note down that I cycle|Retain my choice of seats|My favorite color is blue, remember it'],
 ['correct','Replace my old number|Update my preference|Correction, I meant Monday|Change my saved city|Actually use green instead|Edit my old choice|Correct my previous note|My address has changed|Revise the name I gave|Switch my language to Greek|My new choice replaces the last one|I meant June, not May|Please amend the earlier date|Use this budget instead'],
 ['none','Tell me about tea|What is my name?|Find a seat|Which city is nearby?|How is the weather?|Show the notes|Hi there|What are my hours?|What did I prefer?|Tell me about cycling|Which language did I pick?|Remind me of my last choice|What is the capital of Finland?|Did I save a timezone?']
];
const complexity=[
 ['simple','Say hi|Define logistics|Reverse this string|Read a memo|List the products|Get one record|What is a form?|Show all records|Name this color|Show the receipt|Fetch all the invoices|Locate my profile|Give the title only|What does shipping mean?'],
 ['compound','Sort and count orders|Compare two files then explain|List entries and find duplicates|Read both reports then reconcile|Calculate each change then rank|Check dates and group visits|Find gaps then make a plan|Read invoices and sum totals|Filter and compare prices|Identify and resolve conflicts|Check both rosters and summarize differences|Group by date then find the highest cost|Review the list and prioritize errors|First calculate totals then produce a graph'],
 ['ambiguous','Which one?|Change it|Open that|Fix the thing|Show me that one|Do it again|Send this to him|Handle it|Use the other option|Try that instead|Give me the right one|Please deal with this|Move the same stuff|Do something with it']
];
// Explicit option references and handoff preferences are research labels only.
// They are never grants or permission to dispatch.
const choices=[
 ['first','First|Option one|Number 1|The top one|Pick the first|I choose A|Select 1|The first option|Item 1|Go with A|Choose the top item|Choice one|The first entry please|Take A'],
 ['second','Second|Option two|Number 2|The middle one|Pick the second|I choose B|Select 2|The second option|Item 2|Go with B|Choose the middle item|Choice two|The second entry please|Take B'],
 ['third','Third|Option three|Number 3|The last one|Pick the third|I choose C|Select 3|The third option|Item 3|Go with C|Choose the last item|Choice three|The third entry please|Take C'],
 ['unresolved','Any of them|I am unsure|Both|Whichever|No selection|I cannot decide|Not sure|Either one|Which is better|Something else|None of them|I like all options|I have no preference|May I see more?']
];
const handoff=[
 ['local','Keep this on my device|Do not go online|Do this locally|Work offline|Use my browser|Never send this out|Keep it here|Only this laptop|Local processing please|No network|Please stay offline|Leave the data here|This must stay private on this PC|No remote services'],
 ['request','Ask the server instead|Please offload|Send to my hosted agent|Request cloud help|Use the other machine|Ask for remote help|Use the server model|Run on the cluster|Process in the cloud|Send to the server|Move this job to the server|Can you ask the cloud model|Run remotely|Hand this to another machine'],
 ['uncertain','What is a server?|Is remote available?|Help|What would it cost?|Should we switch?|Where will it run?|How is my data handled?|I need advice|What models are installed?|Tell me about options|Explain how this works|Is a transfer needed?|Where is the server?|How much time would it take?']
];
function overlap(a,b){
    const set=x=>new Set(x.toLowerCase().match(/[a-z]+/g));
    const p=set(a),q=set(b);
    return [...p].filter(w=>q.has(w)).length/Math.sqrt(p.size*q.size);
}
// Follow-up wording never enters the development split. No new weights persist.
const followup={
    first:['Please take the first','Pick number one','I choose the top entry','I want option A'],
    second:['Please take the second','Pick number two','I choose the middle entry','I want option B'],
    third:['Please take the third','Pick number three','I choose the last entry','I want option C'],
    unresolved:['Please show more','Still deciding','Both are good','I have no idea'],
    local:['Keep all of this on my phone','Avoid network requests','Do not ask the cloud','No offloading allowed'],
    request:['Go to my remote agent','Hand off to the cluster','Please switch over to the cloud','Execute on our server'],
    uncertain:['How does cloud mode work?','Are you able to do this offline?','What are my choices?','Why would we go remote?'],
    pages_list:['Report all page names','Which web pages are in this project?','Get a directory of workspace pages','Can I see my site pages?'],
    styles_list:['Print my styles','What design styles are saved?','Get the style names','Can I see all site styles?'],
    local_date:['What date is it?','Please give the time','Which day are we on?','Local clock please'],
    none:['Explain what pages mean','What is a date format?','How do styles work?','Nice to meet you'],
    yes:['Fine by me','I agree with that','Absolutely yes','Please continue'],
    no:['That is a no','Keep it as it was','I do not approve','Do not continue'],
    unknown:['I need to consider it','Is that possible?','Not decided','Give me a minute'],
    add:['Remember I live in Budapest','Save this as a preference','Learn that I like pears','File my shipping preference'],
    correct:['Replace the date with today','Edit that last note','Actually I live in Rome','No, correct it to Friday'],
    recall:['Read the profile','Where do I live?','Do you recall my schedule?','What is my current preference?'],
    simple:['Describe shipping','Summarize this note','Find the order','View a page'],
    compound:['Check sales and compare regions','Read two notes then produce a table','Calculate a rate and sort it','Combine the files then audit them'],
    ambiguous:['Make it better','Take care of that','Open whichever','Send it there']
};
async function study(bank,name,second){
    const train=[],dev=[],test=[];
    for(const [y,list] of bank)for(const [i,text] of list.split('|').entries()){
        const x=await encode(text);
        (i<8?train:i<10?dev:test).push({text,y,x});
    }
    if(second){
        test.length=0;
        for(const [y] of bank)for(const text of followup[y==='none'&&name==='memory'?'recall':y])
            test.push({text,y,x:await encode(text)});
    }
    // Select on development data only, even when the first experiment failed.
    const heads=(second?[1,8,20]:[1,8]).map(e=>({e,predict:fit(train,e)}));
    const evaluate=(rows,predict)=>{
        let pass=0,brier=0,top3=0;
        const counts={},confusion={};
        for(const row of rows){
            const scores=predict(row);
            const ok=+(scores[0].y===row.y);
            const actual=confusion[row.y]??={};
            actual[scores[0].y]=(actual[scores[0].y]??0)+1;
            pass+=ok;
            const tally=counts[row.y]??=[0,0];tally[0]+=ok;tally[1]++;
            const confidence=1/scores.reduce((s,a)=>s+Math.exp(a.v-scores[0].v),0);
            brier+=(confidence-ok)**2;
            top3+=+scores.slice(0,3).some(a=>a.y===row.y);
        }
        return {pass,n:rows.length,counts,confusion,top3,brier:+(brier/rows.length).toFixed(3)};
    };
    for(const h of heads)h.dev=evaluate(dev,r=>h.predict(r.x)).pass;
    heads.sort((a,b)=>b.dev-a.dev||a.e-b.e);
    const rank=(r,metric)=>bank.map(([y])=>({y,v:Math.max(...train.filter(t=>t.y===y).map(t=>metric(r,t)))})).sort((a,b)=>b.v-a.v);
    const out={lexical:evaluate(test,r=>rank(r,(a,b)=>overlap(a.text,b.text))).pass,
        semantic:evaluate(test,r=>rank(r,(a,b)=>dot(a.x,b.x))).pass,
        blend:evaluate(test,r=>rank(r,(a,b)=>0.8*dot(a.x,b.x)+0.2*overlap(a.text,b.text))).pass,
        dev:heads.map(({e,dev})=>[e,dev]),selected:heads[0].e,linear:evaluate(test,r=>heads[0].predict(r.x))};
    if(name==='intent')out.production=test.filter(r=>classifyEnglish(r.x,r.text).intent===r.y).length;
    return out;
}
async function ner(second){
    const frames=['Assign PERSON to LOCATION by DATE.','On DATE meet PERSON in LOCATION.',
        'LOCATION welcomes PERSON on DATE.','PERSON leaves LOCATION after DATE.',
        'On DATE, PERSON travels to LOCATION.','By DATE please send PERSON to LOCATION.',
        'Schedule PERSON in LOCATION before DATE.','Meet PERSON on DATE near LOCATION.'];
    const people=['Evan Ross','David King','Sofia Lee','Jane White','Liam Moore','Anna Green','Leon Hart','Rose Grant'];
    const places=['New York','Berlin','Paris','Dublin','Madrid','New Delhi','Cape Town','San Diego'];
    const dates=['May 1','July 4','April 12','June 3','October 11','January 20','March 19','August 22'];
    const train=[],dev=[],test=[];
    if(second){
        people.splice(6,2,'Ivy Park','Mark Cole');
        places.splice(6,2,'Hong Kong','Los Angeles');
        dates.splice(6,2,'September 9','February 6');
        frames.splice(6,2,'PERSON will visit LOCATION on DATE.','On DATE we will welcome PERSON in LOCATION.');
    }
    for(let i=0;i<8;i++)for(let offset=0;offset<(second&&i<5?5:1);offset++){
        const values={PERSON:people[i],LOCATION:places[i<5?(i+offset)%5:i],DATE:dates[i<5?(i+2*offset)%5:i]};
        const text=frames[i].replace(/PERSON|LOCATION|DATE/g,key=>values[key]);
        const words=await encode(text,true);
        const truth=Object.entries(values).map(([label,value])=>({label,start:text.indexOf(value),end:text.indexOf(value)+value.length})).sort((a,b)=>a.start-b.start);
        for(const word of words){
            const span=truth.find(t=>word.start>=t.start&&word.end<=t.end);
            word.y=span?(span.start===word.start?'B':'I')+span.label:'O';
            word.x=word.input;
        }
        if(i<5)train.push(...words);
        else (i===5?dev:test).push({words,truth});
    }
    function assess(rows,predict){
        let tp=0,fp=0,fn=0;
        for(const {words,truth} of rows){
            const found=[];
            for(const w of words){
                const y=predict(w.x)[0].y;
                if(y==='O')continue;
                const prev=found.at(-1);
                if(y[0]==='I'&&prev?.label===y.slice(1)&&prev.end+1===w.start)prev.end=w.end;
                else found.push({label:y.slice(1),start:w.start,end:w.end});
            }
            const matched=found.filter(f=>truth.some(t=>f.start===t.start&&f.end===t.end&&f.label===t.label)).length;
            tp+=matched;fp+=found.length-matched;fn+=truth.length-matched;
        }
        return {tp,fp,fn,f1:2*tp/(2*tp+fp+fn)};
    }
    const heads=[1,8].map(e=>{const predict=fit(train,e);return {e,predict,dev:assess(dev,predict).f1};}).sort((a,b)=>b.dev-a.dev);
    assert.equal(await encode('placeholder '.repeat(130),true),null);
    return {selected:heads[0].e,...assess(test,heads[0].predict)};
}
try{
    const data={encoder:decisionProfile.encoder.sha256,script:digest(readFileSync(new URL(import.meta.url))),threads:6};
    for(const second of [false,true]){
        const out=data[second?'followup':'pilot']={};
        for(const [name,bank] of Object.entries({intent:texts,decision:decisions,memory,complexity,choices,handoff}))out[name]=await study(bank,name,second);
        out.spans=await ner(second);
    }
    elapsed.sort((a,b)=>a-b);
    guard();
    console.log(JSON.stringify({...data,tokens,samples:elapsed.length,medianMs:elapsed[Math.floor(elapsed.length/2)],minFreeMiB:floor,peakRSSKiB:process.resourceUsage().maxRSS}));
}finally{await session.release();}
