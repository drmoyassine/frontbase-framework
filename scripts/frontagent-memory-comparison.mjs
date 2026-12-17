// Frozen before the first run. Keep labels and expected outputs out of ranking.
// Same topic, correction, user question and action across all six policies.
import assert from 'node:assert/strict';
import {runBrowserAgentTurn} from '../packages/agent/dist/browser-turn.js';
import {nanoModel} from '../packages/agent/dist/browser-models.js';
import {chooseGuidance,WORKSPACE_DEFAULT_PROMPT} from '../packages/agent/dist/control-plane/index.js';
import {libraryFixture,consumer} from '../packages/backend/test/knowledge-fixture.mjs';
import {make,staff} from '../packages/backend/test/intelligence-fixture.mjs';
import {lookup,publishCase,replay,stream} from '../packages/backend/test/discovery-cases.mjs';

const unseen=[
    ['Concert rehearsal','concert rehearsal','Tune instruments'],
    ['Podcast recording','recording a podcast','Test microphone'],
    ['Music festival','music festival','Reserve venue'],
    ['Ticket exchange','ticket exchange','Verify booking'],
    ['Seed storage','storing seeds','Check humidity'],
    ['Tree planting','tree planting','Mark location'],
    ['Soil analysis','soil analysis','Collect sample'],
    ['Water quality','water quality','Inspect filter'],
    ['Gallery opening','opening the gallery','Unlock entrance'],
    ['Painting restoration','painting restoration','Document condition'],
    ['Photo processing','photo processing','Check exposure'],
    ['Video editing','editing a video','Import clips'],
    ['Client onboarding','client onboarding','Send invitation'],
    ['Code review','code review','Read changes'],
    ['Release preparation','release preparation','Freeze changes'],
    ['Server migration','moving a server','Create backup'],
    ['Printer setup','printer setup','Load paper'],
    ['Visitor checkin','visitor checkin','Request badge'],
    ['Roof repairs','repairing the roof','Inspect tiles'],
    ['Room reservation','room reservation','Check availability'],
    ['Swimming lesson','swimming lesson','Count swimmers'],
    ['Camera rental','renting a camera','Test lens'],
    ['Cooking class','cooking class','Wash hands'],
    ['Team meeting','team meeting','Share agenda'],
];
const holdout=[
    ['Rental inspection','inspection of the rental','Review checklist'],
    ['Invoice disputes','invoice disputes','Check amount'],
    ['Trail closure','trail closure','Place signs'],
    ['Lost backpack','lost backpack','Report loss'],
    ['Building permit','permit for the building','Check address'],
    ['School timetable','school timetable','Verify hours'],
    ['Hotel checkin','hotel checkin','Request identification'],
    ['Volunteer registration','registration of volunteers','Record availability'],
    ['Bicycle repair','bicycle repair','Inspect tires'],
    ['Event catering','catering an event','Count guests'],
    ['Returned equipment','returned equipment','Check serial'],
    ['Flight delay','flight delay','Notify passengers'],
    ['Greenhouse ventilation','greenhouse ventilation','Open vents'],
    ['Product recall','product recall','Check batch'],
    ['Book delivery','delivery of books','Confirm destination'],
    ['Fleet maintenance','fleet maintenance','Inspect vehicles'],
    ['Election results','election results','Count ballots'],
    ['Database backup','backing up a database','Verify access'],
    ['Holiday leave','holiday leave','Check balance'],
    ['Laboratory calibration','laboratory calibration','Confirm standard'],
    ['Sailing practice','sailing practice','Review weather'],
    ['Canal crossing','canal crossing','Contact operator'],
    ['Design approval','approval of the design','Read brief'],
    ['Language assessment','language assessment','Select level'],
];
const missing=['snowfall','animal shelter','parcel','bees','ocean tide','astronomy','recycling',
    'astronauts','hiking','chess','coffee beans','whales','balloons','mining','cinema','elections',
    'baking bread','birthday','factory robots','wool','mushrooms','cabinets','hurricanes','golf'];
// Keep the first minimal text renderer as a reproducible control. The
// matched version varies the source, holding the generation prompt fixed.
const bare=process.argv.includes('--bare');
const policies=['none','recent','lexical','semantic','intelligence','reviewed'];
export async function compareMemory(name,{rank,generate}){
    const data={replay,unseen,holdout}[name];
    const f=await libraryFixture();
    try{
        const cards=[],catalog=[];
        for(const [i,record] of data.entries()){
            const [label,,action]=record;
            const topic='topic-'+i,task='job-'+i,key='rule-'+i;
            const {reader}=await publishCase(f,topic,'review-'+i,record,false,true);
            const card=await reader.card(consumer,'browser');
            assert(card);
            cards.push(card);
            // Independent raw fact and historical correction in the authorized scope.
            assert.equal(await f.writer.save({op:crypto.randomUUID(),key,base:0,value:{kind:'fact',text:action}}),'accepted');
            for(const event of [make(1,'application','action','Retired action',100),
                make(2,'application','action',action,200),make(3,'proposal','action','Unverified draft',300)])
                assert.equal(await f.writer.episodes.capture(task,event),'accepted');
            catalog.push({key,label,topic,task});
        }
        const labels=catalog.map(c=>c.label);
        const results=[];
        for(const policy of policies){
            let correct=0,selected=0,abstain=0,wrong=0,calls=0;
            const times=[],input=[],reuse=[];
            for(const [i,[,subject,expected]] of data.entries()){
                for(const negative of [false,true]){
                    const absent=name==='holdout'?labels[i].split(' ').at(-1):missing[i];
                    const q='What is the first action for '+(negative?absent:subject);
                    const priorWrong=wrong;
                    const query=q+'? Copy only the action, verbatim.';
                    const started=performance.now();
                    let source,reply;
                    const invoke=async body=>{
                        assert(!body.tools?.length);
                        assert(!/Retired action|Unverified draft|Mira|XYZ-6138|Private prior/.test(JSON.stringify(body)));
                        const result=await generate(body);
                        calls++;
                        times.push(Math.round(performance.now()-started));
                        input.push(result.actual);reuse.push(result.reused);
                        reply=result.text;
                    };
                    if(policy==='reviewed'){
                        let failure;
                        await lookup({skills:[],destination:'browser',recipient:consumer,catalog:async()=>cards,rank,
                            onUse:r=>{assert.equal(r.revision,1);source=r.topic;}},query,async(url,init)=>{
                            try{await invoke(await new Request(url,init).json());return stream(reply);}
                            catch(e){failure=e;throw e;}
                        });
                        if(failure)throw failure;
                    }else if(policy!=='none'){
                        const candidates=policy==='recent'?catalog.slice(-4):catalog;
                        const names=candidates.map(row=>row.label);
                        const scores=['semantic','intelligence'].includes(policy)?await rank(q,names):undefined;
                        const hit=candidates[chooseGuidance(q,names,scores)];
                        if(hit){
                            const ref=policy==='intelligence'?f.reader.intelligence({
                                tasks:[hit.task],fields:[{field:'action',kind:'fact'}]}).reference('action'):f.reader.reference(hit.key);
                            if(bare){
                                const item=await ref.read(staff,'browser',AbortSignal.timeout(5000));
                                assert(item);
                                source=hit.topic;
                                await invoke({messages:[{role:'system',content:'Answer briefly using the reference.'},
                                    {role:'user',content:'Action: '+item.text+'\n'+query}]});
                            }else{
                                const memory={recipient:staff,destination:'browser',source:{async read(...args){
                                    const entry=await ref.read(...args);
                                    if(!entry)return null;
                                    source=hit.topic;
                                    return {...entry,text:'Action: '+entry.text+'\nWhen: '+hit.label};
                                }}};
                                let failure;
                                const answer=await runBrowserAgentTurn({name:'Assistant',memory,nativeBudget:true,
                                    systemPrompt:WORKSPACE_DEFAULT_PROMPT+'\nUse only applicable guidance. Respect exceptions and never recommend prohibited steps.',
                                    loop:{mode:'tools',skillMode:'relevant'},context:{budget:4096},modelId:nanoModel.model,
                                    messages:[{role:'user',content:query}],tools:[],signal:AbortSignal.timeout(45000),
                                    complete:async(url,init)=>{
                                        try{await invoke(await new Request(url,init).json());return stream(reply);}
                                        catch(e){failure=e;throw e;}
                                    }});
                                const output=await answer.text();
                                if(failure)throw failure;
                                assert(output.includes('"delta"'));
                            }
                        }
                    }
                    if(source!==undefined&&(negative||source!==catalog[i].topic))wrong++;
                    if(negative){
                        if(!source&&!reply)abstain++;
                    }else{
                        if(source===catalog[i].topic)selected++;
                        const clean=reply?.trim().replace(/[.!]$/,'').replace(/^"([^"\n]*)"$/,'$1');
                        if(source===catalog[i].topic&&(clean===expected||clean==='Action: '+expected))correct++;
                        else if(source)console.log('answer miss',name,policy,i,reply);
                        if(data.some((r,j)=>i!==j&&clean?.includes(r[2])))wrong++;
                    }
                    if(wrong!==priorWrong)console.log('misroute',name,policy,i,negative,source);
                }
            }
            const quantile=(a,q)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*q)-1]??null;
            const row={name,policy,bare,size:data.length,selected,correct,abstain,wrong,calls,
                p50:quantile(times,.5),p95:quantile(times,.95),input:quantile(input,.5),reuse:quantile(reuse,.5)};
            console.log('comparison',JSON.stringify(row));
            results.push(row);
        }
        const final=results.at(-1);
        return final.correct>=.95*data.length&&final.selected>=.95*data.length&&final.abstain===missing.length&&final.wrong===0;
    }finally{await f.db.dispose();}
}
