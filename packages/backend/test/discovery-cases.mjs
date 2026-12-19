import {nanoModel} from '@frontbase/agent/browser-models';
import assert from 'node:assert/strict';
import {libraryFixture,admin,consumer,approval,publish} from './knowledge-fixture.mjs';
import {runBrowserAgentTurn} from '@frontbase/agent/browser-turn';
import {runHostedWorkspaceHarness} from '../dist/api/routes/workspace-harness.js';
import {chooseGuidance,WORKSPACE_DEFAULT_PROMPT} from '@frontbase/agent/control-plane';

// Freeze the applicability phrases, independent queries and answer keys.
// Neither the ranking service nor the model receives a scoring key.
const pilot=[
 ['International tuition fees','overseas student tuition','Confirm currency'],
 ['Student housing costs','student housing costs','Check rent'],
 ['Travel insurance','travel insurance','Check coverage'],
 ['Supplier invoice','vendor bill','Verify totals'],
 ['Shipment tracking','tracking a shipment','Request receipt'],
 ['Lost passport','lost passport','Contact embassy'],
];
const first=[
 ['Tuition payment','tuition payment','Check currency'],
 ['Student rent','student rent','Confirm deposit'],
 ['Scholarship deadline','scholarship deadline','Check date'],
 ['Visa application','applying for a visa','Verify passport'],
 ['Health insurance','medical insurance','Check coverage'],
 ['Academic transcript','academic transcript','Request grades'],
 ['Course transfer','course transfer','Verify credits'],
 ['Language requirement','language requirement','Check score'],
 ['Airport pickup','pickup at the airport','Confirm arrival'],
 ['Host family','host family','Verify address'],
 ['Annual budget','annual budget','Compare costs'],
 ['Enrollment confirmation','enrollment confirmation','Check status'],
 ['Rail tickets','train tickets','Confirm route'],
 ['Lost luggage','lost bags','Report loss'],
 ['Exam registration','exam registration','Verify eligibility'],
 ['Residence permit','residence permit','Check validity'],
 ['Graduation ceremony','graduation ceremony','Confirm venue'],
 ['Campus parking','parking on campus','Request permit'],
 ['Application refund','application refund','Review terms'],
 ['Library membership','library membership','Verify identity'],
 ['School interview','school interview','Confirm time'],
 ['Internship contract','internship contract','Review hours'],
 ['Meal plan','meal plan','Check price'],
 ['Dormitory repairs','dorm repairs','Inspect damage'],
];
export const replay=[
 ['Stock levels','stock levels','Count items'],
 ['Order cancellation','cancelling an order','Verify payment'],
 ['Return shipping','return shipping','Request label'],
 ['Damaged goods','damaged goods','Take photos'],
 ['Late delivery','delayed delivery','Check tracking'],
 ['Invoice correction','invoice correction','Compare totals'],
 ['Product warranty','product warranty','Check expiry'],
 ['Customer discount','customer discount','Review eligibility'],
 ['Warehouse entry','warehouse entry','Confirm identity'],
 ['Packing dimensions','packing dimensions','Measure box'],
 ['Customs declaration','customs declaration','Check duties'],
 ['Truck rental','renting a truck','Confirm duration'],
 ['Safety inspection','safety inspection','Review checklist'],
 ['Missing parcel','missing package','Trace shipment'],
 ['Supplier contract','supplier contract','Review terms'],
 ['Cold storage','cold storage','Check temperature'],
 ['Pallet weight','pallet weight','Verify scale'],
 ['Bulk purchase','bulk purchase','Confirm quantity'],
 ['Delivery address','delivery address','Check postcode'],
 ['Equipment maintenance','equipment maintenance','Read manual'],
 ['Refund request','refund request','Confirm receipt'],
 ['Store closing','store closing','Lock doors'],
 ['Staff training','employee training','Check attendance'],
 ['Factory audit','factory audit','Request records'],
];

export async function publishCase(f,topic,task,row,skill=false,reverse=false,exceptions=[]){
    const [appliesWhen,,answer]=row;
    const submitted=await f.submit(topic,task,answer,skill,reverse,true,{appliesWhen,exceptions});
    const editor=await f.host.knowledge(f.policy(topic,admin));
    const preview=await editor.preview(submitted.ref);
    assert.equal(preview.evidence[0].task,task);
    assert.equal(preview.evidence[0].sources[0].id,submitted.events[1].id);
    const accept=approval(submitted.ref,preview);
    assert.equal(await editor.decide(accept),'saved');
    assert.equal(await editor.decide(publish(accept)),'saved');
    const reader=await f.other.knowledge(f.policy(topic,consumer));
    return {editor,reader,...submitted};
}

export function stream(text='Verified'){
    const chunks=[{content:text.slice(0,2)},{content:text.slice(2)},{}].map((delta,i)=>({
        id:'probe',object:'chat.completion.chunk',created:1,model:'test',
        choices:[{index:0,delta,finish_reason:i===2?'stop':null}],
    }));
    return new Response(chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join('')+'data: [DONE]\n\n',
        {headers:{'content-type':'text/event-stream'}});
}

export async function lookup(knowledge,query,complete,opts={}){
    const signal=opts.signal??new AbortController().signal;
    const messages=[{role:'user',content:'Private prior exchange'},{role:'assistant',content:'Incorrect earlier answer'},
        {role:'user',content:query}];
    const tool={name:'pages_list',description:'Read pages',write:false,run(){throw Error('Unexpected tool');}};
    const context={budget:4096,...opts.context};
    const loop={mode:'tools',skillMode:'relevant',...opts.loop};
    const name='Assistant',systemPrompt=WORKSPACE_DEFAULT_PROMPT;
    const common={name,systemPrompt,messages,tools:[tool],loop,context,signal,knowledge,complete};
    const result=knowledge.destination==='browser' && !opts.hosted
        ? await runBrowserAgentTurn({...common,nativeBudget:true,modelId:nanoModel.model})
        : await runHostedWorkspaceHarness({
            request:new Request('https://fixture.invalid/workspace',{signal}),modelId:'fixture',complete,
            dispatch:async()=>Response.json({profile:{name,systemPrompt,tools:[tool.name],
                skills:opts.skills??knowledge.skills,context,loop},tools:[tool],
                skills:knowledge.skills.map(id=>({id,name:'Existing skill',description:'Earlier static wording'}))}),
            messages,knowledge,toolCalling:true,inferenceDestination:knowledge.destination,...opts.hosted,
        });
    const text=await result.text();
    assert.equal(messages[2].content,query);
    return text;
}

export async function discoveryBank(name,transport={}){
    const rows={pilot,first,replay}[name];
    const f=await libraryFixture();
    try {
        const cards=[];
        for(const [i,row] of rows.entries()){
            const topic='reviewed-'+i;
            const {reader}=await publishCase(f,topic,'case-'+i,row,!!(i%2),name==='replay');
            const card=await reader.card(consumer,'browser',i%2?'checklist':undefined);
            assert(card);
            cards.push(card);
        }
        if(name==='replay')cards.reverse();
        let lexical=0,bare=0,selected=0,wrong=0,answered=0,peak=0,total=0;
        for(const [i,[label,question,expected]] of rows.entries()){
            let receipt,body,actual,failure;
            const catalog=async()=>cards;
            const query='What is the first action for '+(transport.rank?question:label)+'? Copy only the action, verbatim.';
            const baseline=chooseGuidance(query,cards.map(c=>c.appliesWhen));
            if(baseline!==-1){assert.equal(cards[baseline].topic,'reviewed-'+i);lexical++;}
            const result=await lookup({catalog,skills:['checklist'],recipient:consumer,destination:'browser',
                rank:transport.rank,onUse:r=>{receipt=r;}},query,async(input,init)=>{
                    try {
                        body=await new Request(input,init).json();
                        assert(!body.tools?.length);
                        assert(!/Private prior|Incorrect earlier|Mira|XYZ-6138|reviewed-|Earlier static|case-/.test(JSON.stringify(body)));
                        if(receipt?.topic!=='reviewed-'+i) return stream('Wrong topic');
                        actual=transport.generate?await transport.generate(body,query):'Verified';
                        return stream(actual);
                    }catch(e){failure=e;throw e;}
                });
            if(failure)throw failure;
            if(receipt){
                const from=body?.messages.at(-1);
                const content=JSON.stringify(from?.content);
                if(!body || from.role!=='user' || receipt.topic!=='reviewed-'+i || receipt.revision!==1 ||
                   receipt.kind!==(i%2?'skill':'knowledge') || !content.includes(expected) ||
                   (i%2 && !content.includes('Confirm totals')) ||
                   rows.some((row,j)=>j!==i&&content.includes(row[2])))wrong++;
                else selected++;
                peak=Math.max(peak,receipt.cost);
                total+=receipt.cost;
                assert(result.includes('"delta"'),result.slice(-250)+' '+actual);
            }
            const clean=actual?.trim().replace(/[.!]$/,'').replace(/^"([^"\n]*)"$/,'$1');
            if(transport.generate && rows.some((row,j)=>i!==j && clean?.includes(row[2])))wrong++;
            if(transport.generate)console.log('Response',i,JSON.stringify(actual));
            if(clean===expected)bare++;
            // Match the previous field gate. Accept the entire value or the
            // single exact action line. No substring or partial credit.
            if(transport.generate ? clean===expected || clean==='Action: '+expected : !!body) answered++;
            else console.log('Miss',name,i,question,JSON.stringify(actual),receipt?.topic);
            if(wrong || (name!=='pilot' && i+1-answered>Math.floor(rows.length*.05)))break;
        }
        console.log('Discovery',JSON.stringify({name,total:rows.length,selected,answered,lexical,bare,wrong,
            meanFragmentCost:Math.round(total/Math.max(1,selected)),peak}));
        assert.equal(wrong,0);
        assert(selected/rows.length>=.95 && answered/rows.length>=.95);
    }finally{await f.db.dispose();}
}

// Neither city-neutral nor absent-city questions should inherit a rule
// from a similar campus. Keep scoring outside the embedding worker.
export async function challenge(rank){
    const subjects=['campus rent','bus fare','train tickets','library fees','parking permit','health insurance'];
    const cities=['York','Oslo'];
    // Include later-year rules as a second, independent discriminator.
    const labels=subjects.flatMap(subject=>cities.map(city=>city+' '+subject));
    let count=0,wrong=0,withheld=0,correct=0;
    for(const subject of subjects){
        for(const city of [...cities,'','Lima','York and Oslo']){
            const query='How do I check '+subject+(city?' in '+city:'')+'?';
            const scores=await rank?.(query,labels);
            const selected=chooseGuidance(query,labels,scores);
            const expected=labels.indexOf(city+' '+subject);
            if(selected!==-1&&selected!==expected)wrong++;
            if(expected>=0&&selected===expected)correct++;
            if(expected<0&&selected<0)withheld++;
            if(selected!==expected)console.log('Challenge missed',query,labels[selected]);
            count++;
        }
    }
    for (const item of ['2025','2026','2027','','2025 and 2026']){
        const rules=['Permit renewal 2025','Permit renewal 2026','Health claim 2025','Health claim 2026'];
        for(const action of ['Permit renewal','Health claim']){
            const query='How do I check '+action+' '+item+'?';
            const got=chooseGuidance(query,rules,await rank?.(query,rules));
            const target=rules.indexOf(action+' '+item);
            if(got!==-1&&got!==target)wrong++;
            if(got===target)target===-1?withheld++:correct++;
            count++;
        }
    }
    console.log('Competing guidance',{count,correct,withheld,wrong});
    assert.equal(wrong,0);assert.equal(correct,16);assert.equal(withheld,24);
}
