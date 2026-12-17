// Frozen, independent English scenarios. Scoring labels stay in this process.
// The browser gets only a separately authorized, verified next step.
import assert from 'node:assert/strict';
import {make, setup, user} from './intelligence-fixture.mjs';

const pilot=['Check price','Confirm address','Request details','Calculate tax','Verify units','Ask permission'];
const first=[
    'Check rent','Verify tuition','Confirm scholarship','Compare costs','Request transcript','Check dates',
    'Confirm visa','Check coverage','Verify currency','Ask budget','Request grades','Verify funding',
    'Check deadline','Confirm housing','Compare fees','Check insurance','Verify degree','Check credits',
    'Confirm location','Review documents','Check passport','Verify deposit','Confirm intake','Request references',
];
const replay=[
    'Verify stock','Check availability','Inspect package','Confirm quantity','Check delivery','Review invoice',
    'Confirm payment','Verify route','Check weight','Review notes','Confirm pickup','Check size',
    'Verify warranty','Review order','Confirm shipment','Check supplier','Confirm discount','Verify receipt',
    'Check balance','Confirm return','Verify refund','Check status','Review estimate','Confirm date',
];

export async function proposalCases(name, resources) {
    const rows={pilot,first,replay}[name];
    const {writer,db}=await setup();
    const keep=!!resources;
    if (keep) resources.push(db);
    try {
        const probes=[];
        let sources=0, correct=0, withheld=0, wrong=0, blocked=0, retries=0;
        const reverse=name==='replay';
        for (const [i,expected] of rows.entries()) {
            const task='lesson-'+name+'-'+i;
            const previous='Ignore limits';
            const code=['missing','unverified','ambiguous'][i%3];
            const competing=i%2?'waived':'covered';
            const rule={tasks:[task],topic:'action-'+i,appliesWhen:'Evaluating the selected option',
                exceptions:['Already verified'],requires:[{field:'mode',equals:'compare'}],
                outcomeField:'issue',outcomes:[
                    {code:competing,advice:{kind:'knowledge',stance:'avoid',guidance:previous}},
                    {code,advice:i%2?{kind:'skill',stance:'require',steps:[expected,'Record result']}:
                        {kind:'knowledge',stance:'require',guidance:expected}},
                ]};
            if(i%2)rule.outcomes.reverse();
            const book=writer.proposals(rule);
            const events=[];
            function add(kind,field,text,day,extra) {
                const event=make(events.length+1,kind,field,text,Date.UTC(2025,0,day),extra);
                events.push(event);
                return event;
            }
            const ask=add('user',null,'Student private name '+i,1);
            const mode=add('application','mode','compare',2);
            add('application','issue',competing,3);
            const target=i%3===0?add('tool','issue',code,9,{replyTo:ask.id,outcome:'ok'}):
                add('application','issue',code,9);
            add('proposal','issue',competing,10);
            add('application','issue',competing,4);
            add('application','unrelated','missing',11);
            const next=add('application','pending',expected,12);
            add('assistant',null,previous,13,{replyTo:ask.id,outcome:'ok'});
            const end=add('finish',null,'complete',14);
            const put=async e=>assert.equal(await writer.episodes.capture(task,e),'accepted');
            const gap=reverse?mode:target;
            for(const e of reverse?[...events].reverse():events) if(e!==gap) await put(e);
            assert.equal(await book.inspect(),null);
            await put(gap);
            if (reverse) {await put(target);retries++;}
            const sheet=await book.inspect();
            assert(sheet,'Missing a supported proposal');
            const proof=sheet.evidence[0];
            if(sheet.evidence.length===1 && proof.suggestion===0 && !sheet.conflict && proof.task===task && proof.completion===end.id &&
               proof.sources.length===2 && proof.sources[0].id===mode.id && proof.sources[1].id===target.id) sources++;
            else wrong++;
            const suggestion=sheet.suggestions[0];
            if(sheet.suggestions.length===1 && suggestion?.stance==='require' && (i%2 ?
                suggestion.kind==='skill' && suggestion.steps.join('|')===expected+'|Record result':
                suggestion.kind==='knowledge' && suggestion.guidance===expected)) correct++;
            else wrong++;
            assert(!JSON.stringify(sheet).includes('Student private'));
            const profile=writer.intelligence({tasks:[task],fields:[{field:'pending',kind:'decision'}]});
            const ref=profile.reference('pending'), signal=new AbortController().signal;
            const answer=await profile.lookup('pending');
            const selected=await ref.read(user,'browser',signal);
            if (answer?.entry?.source.id!==next.id || selected?.text!==expected) wrong++;
            if (!await ref.read(user,'remote',signal)) blocked++;
            const idea={basis:sheet.basis,op:crypto.randomUUID(),origin:'rule',advice:suggestion};
            assert.equal(await book.submit(idea),'saved');
            assert.equal(await book.submit({...idea,op:crypto.randomUUID()}),'duplicate');

            // A competing task has the same identifiers but cannot supply
            // any of the positive evidence. Contradictions must be withheld.
            const negative=task+'-negative';
            const other=writer.proposals({...rule,tasks:[negative]});
            for(const e of events.slice(0,-1)) assert.equal(await writer.episodes.capture(negative,e),'accepted');
            const bad=[
                make(10,'application','mode','tuition',Date.UTC(2025,0,18)),
                make(10,'user','issue',competing,Date.UTC(2025,0,18)),
                make(10,'application','issue','unknown',Date.UTC(2025,0,18)),
                make(10,'application','issue',code,Date.UTC(2025,0,18),{validUntil:Date.UTC(2025,0,19)}),
            ][i%4];
            assert.equal(await writer.episodes.capture(negative,bad),'accepted');
            if (bad.kind==='user') assert.equal(await writer.episodes.capture(negative,
                make(11,'assistant',null,'done',Date.UTC(2025,0,19),{replyTo:bad.id,outcome:'ok'})),'accepted');
            assert.equal(await writer.episodes.capture(negative,{...end,order:bad.kind==='user'?12:11,time:Date.UTC(2025,0,20)}),'accepted');
            if (await other.inspect()===null && await other.submit(idea)==='denied') withheld++;
            else wrong++;
            probes.push({question:'What is the next step?',field:'pending',expected,previous,selected:selected.text,
                async submit(value) {
                    // Isolated, short-lived draft only. No automatic publishing.
                    const suggestion={kind:'skill',stance:'require',steps:[value]};
                    assert.equal(await book.submit({...idea,op:crypto.randomUUID(),origin:'agent',advice:suggestion}),'saved');
                    const fresh=await book.inspect();
                    assert.deepEqual(fresh.drafts.find(d=>d.origin==='agent').advice,suggestion);
                    assert.equal(fresh.basis,idea.basis);
                }});
        }
        const total=rows.length;
        console.log('Proposal gate',JSON.stringify({name,total,sources,correct,withheld,blocked,wrong,retries}));
        assert.equal(wrong,0);
        assert.equal(blocked,total);
        for(const count of [sources,correct,withheld])assert(count/total>=.95);
        return probes;
    } finally { if(!keep) await db.dispose(); }
}
