import assert from 'node:assert/strict';
import {intelligenceQuery} from '../../agent/dist/control-plane/index.js';
import {setup,staff,make} from './intelligence-fixture.mjs';

// Keep scoring data here. Send only the selected reference and question to
// the browser. Alternate the authority and delivery order for each field.
const schema=[
    ['city','preference','my city'],['budget','fact','my budget'],['case','fact','the case ID'],
    ['pending','decision','the next step'],['program','decision','my program'],['goal','goal','my goal'],
];
const rows={
    pilot:[
        ['York','GBP 21400','QA-822','passport','Math','Secure funding'],
    ],
    first:[
        ['Cambridge','GBP 19350','KT-329','registration','Finance','Book housing'],
        ['Durham','CAD 28400','SJ-481','portfolio','Nursing','Apply early'],
        ['Derby','USD 33600','AV-741','translation','Design','Study abroad'],
        ['Ghent','EUR 14500','FE-273','confirmation','History','Find work'],
    ],
    replay:[
        ['Cardiff','GBP 16800','ZA-652','interview','Education','Pass exams'],
        ['Dundee','CAD 28000','LV-103','deposit','Zoology','Study law'],
        ['Bath','USD 24250','UC-726','references','Philosophy','Get funding'],
        ['Verona','EUR 17350','GH-450','transcript','Literature','Start college'],
    ],
};
const others=['Oslo','GBP 90700','XA-907','arrival','Medicine','Buy tickets'];
const clock=day=>Date.UTC(2025,2,day);
export async function intelligenceCases(name){
    const {writer,reader,db}=await setup();
    const signal=new AbortController().signal;
    try{
        const tests=[];
        let matches=0,wrong=0,abstained=0,blocked=0,history=0;
        for(const [n,values] of rows[name].entries()){
            const key=name+'-'+n;
            const plan={tasks:[key],fields:schema.map(([field,kind])=>({field,kind}))};
            const profile=reader.intelligence(plan);
            const probes=[],events=[];
            const add=(...args)=>{
                const event=make(events.length+1,...args);
                events.push(event);
                return event;
            };
            for(const [index,[field,kind,label]] of schema.entries()){
                const expected=values[index],previous=others[index];
                const historical=(index+n+(name==='replay'?1:0))%2===1;
                const type=(index+2*n)%3;
                const basis=['user','application','tool'][type];
                const request=type===2?add('user',undefined,'Check the register',clock(1)):undefined;
                const observation=(text,time)=>add(basis,field,text,clock(time),type===2?
                    {replyTo:request.id,outcome:'ok'}:{});
                const before=observation(historical?expected:previous,5);
                const after=observation(historical?previous:expected,20);
                add('proposal',field,'Unverified '+previous,clock(25));
                // A delayed observation has a newer sequence but an older
                // effective date. It must not rewrite either answer.
                observation(previous,2);
                if(request)add('assistant',undefined,previous,clock(26),{replyTo:request.id,outcome:'ok'});
                const question=historical?'What was '+label+' as of 2025-03-10?':'What is '+label+'?';
                probes.push({question,field,kind,expected,previous,historical,target:historical?before:after});
            }
            const put=async e=>assert.equal(await writer.episodes.capture(key,e),'accepted');
            if(name==='replay'){
                for(const e of [...events].reverse().slice(0,-1))await put(e);
                assert.equal(await profile.summary(),null);
                await put(events[0]);
                for(const e of events.slice(0,3))await put(e);
            }else for(const e of events)await put(e);
            const selected=[];
            for(const {question,field,kind,expected,previous,historical,target} of probes){
                const query=intelligenceQuery(question);
                assert.equal(query?.field,field);
                if(historical)history++;
                const answer=await profile.lookup(query.field,query.asOf);
                const ref=profile.reference(query.field,query.asOf);
                const value=await ref.read(staff,'browser',signal);
                if(answer?.status==='known'||value){
                    if(answer?.entry?.source.id===target.id&&answer.entry.source.task===key&&
                        answer.entry.text===expected&&value?.kind===kind&&value.text===expected)matches++;
                    else wrong++;
                }
                if(!await ref.read(staff,'remote',signal))blocked++;else wrong++;
                tests.push({question,field,expected,previous,selected:value?.text});
                selected.push(profile.reference(field));
            }
            // Contradict each current field from the opposite origin.
            for(const [i,{field,target}] of probes.entries())
                await put(add(target.kind==='user'?'application':'user',field,'Contradiction '+i,clock(27)));
            for(const [i,ref] of selected.entries()){
                if((await profile.lookup(probes[i].field))?.status==='conflict'&&!await ref.read(staff,'browser',signal))abstained++;
                else wrong++;
            }
            assert.equal(await profile.summary(),'');
        }
        const total=tests.length;
        console.log('Intelligence gate',JSON.stringify({name,total,history,matches,wrong,abstained,blocked}));
        assert.equal(blocked,total);
        assert.equal(wrong,0);
        assert(matches/total>=.95&&abstained/total>=.95);
        return tests;
    }finally{await db.dispose();}
}
