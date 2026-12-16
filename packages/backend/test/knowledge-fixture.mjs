import assert from 'node:assert/strict';
import {user, member, make, setup} from './intelligence-fixture.mjs';

export const target={tenant:'_root',workspace:'west',space:'library',preset:'shared',audience:'counsellors'};
export const admin=member('director','write',target);
export const consumer=member('advisor','read',target);
export const id=()=>crypto.randomUUID();

export async function libraryFixture() {
    const db=await setup();
    const sources=new Map();
    const policy=(topic,as,extra={})=>({
        topic,audience:async()=>as,origin:async key=>sources.get(key)??null,
        retentionMs:86400000,keepRevisions:3,...extra,
    });
    async function submit(topic,task,phrase,skill=false,reverse=false,plain=false,scenario) {
        const advice=line=>skill?{kind:'skill',stance:'require',steps:[line,'Confirm totals']}:
            {kind:'knowledge',stance:'require',guidance:line};
        const text=advice(plain?phrase:phrase+' for Mira');
        const clear={appliesWhen:'Comparing options for [private]',exceptions:['Ask [private]','Call [private]'],
            advice:advice(plain?phrase:phrase+' for [private]')};
        const plan={topic,tasks:[task],appliesWhen:'Comparing options for MIRA',
            exceptions:['Ask mira@example.org','Call +1 202 555 0153'],requires:[],outcomeField:'outcome',
            outcomes:[{code:'missing',advice:text}]};
        if(scenario) {
            clear.appliesWhen=plan.appliesWhen=scenario.appliesWhen;
            clear.exceptions=plan.exceptions=scenario.exceptions;
        }
        const events=[make(1,'application','outcome','previous',1),
            make(2,'application','outcome','missing',3),make(3,'proposal','outcome','fiction',4),
            make(4,'application','outcome','overwritten',2),make(5,'finish',null,'Host closed',5)];
        for(const event of reverse?[...events].reverse():events)
            assert.equal(await db.writer.episodes.capture(task,event),'accepted');
        const book=db.writer.proposals(plan);
        const sheet=await book.inspect();
        const ref={source:task,basis:sheet.basis,draft:id(),suggestion:0};
        assert.equal(await book.submit({op:ref.draft,basis:ref.basis,origin:reverse?'agent':'manual',
            advice:advice('Private suggestion for Mira. XYZ-6138. Contact 12345678.')}),'saved');
        const source={nominated:{...ref},plan,author:async()=>user,reviewer:async()=>member('director','read'),
            audience:target,privateTerms:['Mira'],cleared:[structuredClone(clear)]};
        sources.set(task,source);
        return {ref,source,clear,events,book};
    }
    return {...db,policy,submit,sources};
}
export const approval=(selection,preview,action='approve')=>({
    op:id(),version:preview.version,action,selection,ticket:preview.ticket,
});
export const publish=decision=>({op:id(),version:decision.version+1,action:'publish',approval:decision.op});
