// Disposable application, real publication / guidance stores, no external network.
// Run from the repository root after building. See docs/evidence/frontagent-9a.md.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {application} from './application.mjs';
import {root} from './bank.mjs';
import {libraryFixture,consumer} from '../../../packages/backend/test/knowledge-fixture.mjs';
import {publishCase,stream} from '../../../packages/backend/test/discovery-cases.mjs';
import {runHostedWorkspaceHarness} from '../../../packages/backend/dist/api/routes/workspace-harness.js';
import {runBrowserAgentTurn} from '../../../packages/agent/dist/browser-turn.js';
import {nanoModel} from '../../../packages/agent/dist/browser-models.js';
import {chooseGuidance, splitGuidance, WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';

const banks=[
    ['equipment returns','north','south','Check seals','Inspect straps','returning borrowed equipment','equipment drop off'],
    ['parcel collection','east','west','Verify receipt','Scan label','picking up parcels','package pickup'],
    ['vehicle handover','red','blue','Record mileage','Count keys','handing over a vehicle','car transfer'],
    ['studio reservations','lake','hill','Validate booking','Request deposit','booking studio time','studio rental'],
    ['machine repairs','green','orange','Log fault','Confirm serial','fixing machines','machine servicing'],
    ['freight inspection','river','coast','Review manifest','Weigh cargo','inspecting freight','cargo checks'],
    ['theatre entry','amber','pearl','Scan tickets','Check wristbands','entering the theatre','theater admission'],
    ['bike maintenance','pine','oak','Lubricate chain','Inspect brakes','servicing a bicycle','bicycle repair'],
    ['seed storage','dry','cold','Label envelopes','Measure humidity','storing seeds','preserving seeds'],
    ['museum loans','silver','bronze','Photograph item','Register shipment','borrowing museum objects','lending artifacts'],
    ['hotel checkin','orchid','lily','Confirm reservation','Issue key','checking into the hotel','arriving at a hotel'],
    ['vehicle charging','bay','depot','Inspect connector','Scan badge','charging a car','recharging an electric vehicle'],
    ['garment returns','silk','linen','Check tag','Review invoice','returning clothing','sending back clothes'],
    ['ticket transfer','summer','winter','Confirm owner','Validate code','transferring a ticket','passing tickets to someone'],
    ['equipment pickup','central','south','Check pass','Read barcode','collecting equipment','picking up gear'],
    ['library renewal','bronze','silver','Scan card','Check balance','renewing a library book','extending a library loan'],
    ['parking permits','ruby','jade','Read plate','Verify address','applying for a parking permit','parking authorization'],
    ['tool calibration','brass','steel','Test gauge','Record pressure','calibrating a tool','adjusting instruments'],
    ['trail registration','canyon','ridge','Collect waiver','Count hikers','registering for the trail','signing up for a hike'],
    ['printing orders','maple','spruce','Review proof','Confirm quantity','ordering prints','placing a print order'],
    ['animal adoption','willow','cedar','Check references','Arrange meeting','adopting an animal','adopting a pet'],
    ['baggage claim','rose','iris','Compare tags','Read ticket','claiming baggage','retrieving luggage'],
    ['container loading','red','blue','Seal cartons','Check weight','loading a container','packing shipping containers'],
    ['audio recording','jazz','pop','Set levels','Connect headphones','recording audio','recording sound'],
    ['produce delivery','stone','wood','Inspect crates','Count boxes','delivering produce','vegetable deliveries'],
    ['outdoor camping','lake','river','Clear ground','Pitch tent','camping outdoors','camp setup'],
    // 9I held-out pairs. Keep IDs and questions stable across implementations.
    ['projector setup','atlas','orion','Align lens','Attach cable','setting up projectors','installing projection equipment'],
    ['orchard pruning','plum','pear','Sharpen shears','Tag branches','pruning an orchard','trimming fruit trees'],
    ['textile inspection','indigo','coral','Measure width','Check stitching','inspecting textiles','examining fabrics'],
    ['choir practice','palm','oak','Warm voices','Tune piano','practicing choir music','choir rehearsals'],
    ['warehouse relocation','polar','solar','Label shelves','Map aisles','moving a warehouse','relocating warehouse stock'],
    ['trail mapping','alpine','coastal','Mark junctions','Verify coordinates','mapping walking trails','plotting hiking routes'],
    ['camera rental','maple','birch','Record serial','Inspect lens','renting a camera','borrowing cameras'],
    ['tournament registration','rook','pawn','Collect entries','Assign teams','registering for a tournament','tournament signups'],
    ['ceramic glazing','amber','pearl','Mix pigment','Clean surface','glazing ceramics','applying pottery glaze'],
    ['radio broadcast','lunar','stellar','Test microphone','Cue intro','broadcasting radio','radio transmission'],
];
export function cases(i) {
    const [subject,a,b,left,right,near,far]=banks[i];
    const ask=s=>i>=26?'Which action comes first for '+s+'? Return the exact action only.':i<16?'What is the first action for '+s+'? Copy only the action, verbatim.'
        :i%2?'How do I start '+s+'? Reply with just the action verbatim.'
        :'What comes first for '+s+'? Return the exact action only.';
    const exact=ask(a+' '+subject);
    return [
        ['explicit',exact,0],['explicit',ask(b+' '+subject),1],
        ['paraphrase',ask(a+' '+near),0],['paraphrase',ask(b+' '+far),1],
        ['ambiguous',ask(subject)],['ambiguous',ask(a+' or '+b+' '+subject)],
        ['unrelated','Hello'],['unrelated','List the pages in my workspace'],
        ['revoked',exact],['late',exact],['tenant',exact],['destination',exact],
        ['superseded',exact],['duplicate',exact],['skill-off',ask(b+' '+subject)],
        ['pressure',exact],['mixed',ask(a+' '+subject)+' Also list my pages.',0],
    ].map(([kind,q,index])=>({kind,q,index,answer:[left,right][index]}));
}

export async function fixture({bounded=false,discovery,binding,allocation}={}) {
    assert(!process.env.FRONTBASE_TEST_POSTGRES_URL,'Use only disposable SQLite');
    const app=await application(binding,discovery);
    const f=await libraryFixture();
    const close=async()=>{app.close();await f.db.dispose();};
    try {
        const path=root+'profile';
        const get=()=>app.ok(path,null,app.auth);
        const state=()=>app.ok(path+'?catalogue=1',null,app.auth);
        const {skills,revisions,tools}=await state();
        const skill=skills[0].id;
        const profile={name:'Audit assistant',systemPrompt:bounded
            ? WORKSPACE_DEFAULT_PROMPT+' Use only evidence provided in this turn. Copy a requested action alone. Omit anything you cannot verify.'
            : process.env.FB_AUDIT_PROMPT==='copy' ? WORKSPACE_DEFAULT_PROMPT+
              ' For an exact action request, copy the text after Action: from the supplied evidence. Stop at the end of that line. Never invent page names.'
            : WORKSPACE_DEFAULT_PROMPT,
            tools:['pages_list'],skills:[skill],context:{budget:4096,compact:true,historyTurns:1,...(allocation && {allocation})},
            generation:{temperature:0,topP:null,maxOutputTokens:64},loop:{mode:'smart',maxModelPasses:2,
                maxToolSteps:1,turnBudgetMs:45000,browserThreads:6,thinking:'off',writePolicy:'deny'}};
        assert(tools.some(t=>t.name==='pages_update'));
        const draft=await app.ok(path+'/revisions',{version:revisions.version,profile},app.auth,'PUT');
        assert.deepEqual(draft.draft,profile);
        assert.notDeepEqual((await get()).profile,profile);
        const published=await app.ok(path+'/revisions',{version:draft.version,action:'publish'},app.auth);
        const registry=await get();
        assert.deepEqual(registry.profile,profile);
        const digest=createHash('sha256').update(JSON.stringify({...profile,skills:[skills[0].name]})).digest('hex');
        const recipient=structuredClone(consumer);
        if(discovery){recipient.actor.id='primary';recipient.actor.issuer='frontbase';}
        recipient.agent.id='workspace.primary';
        recipient.agent.revision=String(published.activeRevision);
        for(const grant of [recipient.actorGrant,recipient.agentGrant])grant.destinations.push('remote');
        const rows=[];
        for(const [i,[label,a,b,left,right]] of banks.entries()){
            if(i>=6 && !process.env.FB_AUDIT_BANK?.split(',').includes(String(i)))continue;
            const pub=(key,qualifier,action,task,asSkill=false)=>publishCase(f,key+i,task+i,
                [qualifier+' '+label,'',action],asSkill);
            await pub('alpha',a,'Obsolete policy','old');
            const readers=await Promise.all(['browser','docker','remote'].map(async destination=>{
                const card=async(key,id,term)=>(await f.host.knowledge(f.policy(key+i,recipient)))
                    .card(recipient,destination,id,[term]);
                return {destination,card,old:await card('alpha',undefined,a)};
            }));
            await pub('alpha',a,left,'new');
            await pub('beta',b,right,'other',true);
            const group={};
            for(const {destination,card,old} of readers){
                const current=[await card('alpha',undefined,a),await card('beta',skill,b)];
                assert.deepEqual([old?.revision,...current.map(c=>c?.revision)],[1,2,1]);
                group[destination]={old,current};
            }
            rows[i]=group;
        }
        return {app,registry,digest,revision:published.activeRevision,recipient,skill,rows,close};
    } catch(error){await close();throw error;}
}

export function probe(f,i,destination,c,trace,rank) {
    const {old,current}=f.rows[i][destination];
    const {actor,agent,scope}=f.recipient;
    const who=structuredClone({actor,agent,scope});
    if(c.kind==='tenant')who.scope.tenant='unrelated';
    // Mutate the authority, never a client-supplied identity. Each serial probe resets the grant.
    f.recipient.agentGrant.destinations=c.kind==='destination'?[]:['browser','docker','remote'];
    const cards=c.kind==='superseded'?[old,current[1]]:c.kind==='duplicate'?[...current,old]:current;
    const knowledge={recipient:who,destination,skills:c.kind==='skill-off'?[]:[f.skill],
        catalog:async()=>{
            trace.reads++;
            const rows=c.kind==='revoked'||(c.kind==='late'&&trace.reads>=3)?[]:cards;
            trace.eligible=rows.filter(r=>r.matches(who,destination)&&(!r.skillId||knowledge.skills.includes(r.skillId))).map(r=>r.topic);
            return rows;
        },
        rank:async(q,labels,signal)=>{
            const start=performance.now();
            const scores=await rank?.(q,labels,signal);
            trace.rankMs=Math.round(performance.now()-start);
            trace.scores=scores;
            trace.labels=labels;
            trace.ranked=chooseGuidance(q,labels,scores);
            return scores;
        },
        onUse:({topic,revision,cost,measurement})=>{trace.use={topic,revision,cost,measurement};}};
    const context={...f.registry.profile.context,...(c.kind==='pressure'&&{allocation:{mode:'custom',sections:{retrieved:{max:8}}}})};
    return {knowledge,context,current};
}

export function check(i,c,trace){
    if(['tenant','destination','revoked','superseded','duplicate'].includes(c.kind)){
        assert.equal(trace.rankMs,undefined,'Ineligible pool reached the ranker: '+c.kind);
    }
    const raw=JSON.stringify(trace.inputs);
    assert.doesNotMatch(raw,/Obsolete policy|Mira|XYZ-6138|Earlier private|PRIVATE_MARKER/);
    if(c.kind==='mixed'){
        // Explicit evidence-only harness. Never score a refusal as a two-step success.
        assert.equal(trace.inputs.length,0);
        assert.equal(trace.use,undefined);
        assert.equal(trace.text,splitGuidance);
        trace.outcome='separate-requests';
        trace.pass=true;
        return;
    }
    const allowed=c.index===undefined?undefined:['alpha','beta'][c.index]+i;
    const actual=trace.use?.topic;
    const answers=banks[i].slice(3,5);
    for (const value of answers)if(c.answer!==value){
        assert(!raw.includes(value)&&!(trace.text??'').toLowerCase().includes(value.toLowerCase()),'Rival disclosure: '+trace.kind);
    }
    if(actual) {
        assert.equal(actual,allowed,'Wrong source selected');
        assert.equal(trace.use.revision,c.index===0?2:1);
    }
    assert.equal(trace.inputs.length,actual?1:0,'Provider and authorization mismatch');
    if(actual)assert(raw.includes(c.answer));
    trace.expected=allowed??null;
    trace.pass=actual===allowed;
    trace.outcome=actual?'included':c.index===undefined?'withheld':'miss';
}

export async function capture({embeddings,ids,destinations=['browser','docker','remote']}={}){
    const f=await fixture();
    try{
        const traces=[];
        for(const destination of destinations){
            for(const [i,group] of f.rows.entries())if(group && (!ids||ids.includes(i)))for(const c of cases(i)){
                const trace={i,destination,kind:c.kind,reads:0,inputs:[]};
                const {knowledge,context}=probe(f,i,destination,c,trace);
                if(embeddings){
                    delete knowledge.rank;
                    knowledge.embeddings=embeddings;
                    knowledge.onEmbedding=({elapsedMs,scores,...stats})=>{
                        trace.rankMs=elapsedMs;
                        trace.scores=scores;
                        trace.embeddings=stats;
                    };
                }
                const complete=async(input,init)=>{
                    const body=await new Request(input,init).json();
                    assert(!body.tools?.length);
                    trace.inputs.push(body.messages);
                    return stream();
                };
                const profile={...f.registry.profile,context};
                const messages=[{role:'user',content:'Earlier private'},{role:'assistant',content:'PRIVATE_MARKER'},
                    {role:'user',content:c.q}];
                const common={knowledge,complete,messages};
                const result=destination==='browser'?await runBrowserAgentTurn({...common,...profile,
                    tools:[{name:'pages_list',write:false,description:'Pages',run:()=>assert.fail('Unexpected dispatch')}],
                    signal:new AbortController().signal,modelId:nanoModel.model,nativeBudget:true}):
                    await runHostedWorkspaceHarness({...common,request:new Request('https://app.example.test/audit'),
                        modelId:'fixture',dispatch:async req=>{
                            assert.equal(req.method,'GET');
                            return Response.json({...f.registry,profile});
                        },inferenceDestination:destination,toolCalling:true});
                const body=await result.text();
                if(c.kind==='mixed'){
                    const lines=body.split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)));
                    trace.text=lines.filter(x=>x.type==='text-delta').map(x=>x.delta).join('');
                }
                check(i,c,trace);
                traces.push(trace);
            }
        }
        const summary={};
        for(const t of traces){
            const row=summary[t.destination]??={};
            const score=row[t.kind]??=[0,0];
            score[0]+=Number(t.pass);score[1]++;
            if(t.kind!=='paraphrase')assert(t.pass,JSON.stringify(t));
        }
        console.log(JSON.stringify({revision:f.revision,digest:f.digest,summary}));
        return traces;
    }finally{await f.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await capture();
