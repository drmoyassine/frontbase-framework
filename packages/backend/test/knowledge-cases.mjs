// Synthetic publication trials. Only the cleared first instruction goes to
// the optional local extraction benchmark. No scoring keys reach the model.
import assert from 'node:assert/strict';
import {libraryFixture,admin,consumer,approval,publish} from './knowledge-fixture.mjs';

const pilot=['Check fees','Count bags','Verify route','Check stock','Compare dates','Verify totals'];
const first=[
    'Check rent','Confirm tuition','Verify grant','Request grades','Check transport','Inspect lease',
    'Verify location','Review intake','Compare units','Check currency','Request consent','Calculate costs',
    'Compare courses','Review options','Verify deposit','Request transcript','Confirm insurance','Check eligibility',
    'Confirm opening','Compare deadlines','Verify permits','Check visa','Review credits','Confirm duration',
];
const replay=[
    'Count items','Verify stock','Compare prices','Request receipt','Check weight','Measure package',
    'Confirm delivery','Record damage','Check invoice','Inspect seal','Compare routes','Check quantity',
    'Verify address','Confirm dispatch','Inspect shipment','Check expiry','Verify return','Review refund',
    'Verify payment','Check balance','Confirm carrier','Inspect label','Confirm pickup','Check warranty',
];

export async function knowledgeCases(name){
    const list={pilot,first,replay}[name];
    const {submit,db,host,other,policy}=await libraryFixture();
    const probes=[];
    let selected=0,published=0,blocked=0,wrong=0;
    try {
        for (const [i,expected] of list.entries()) {
            const topic='check-'+name+'-'+i, task='scenario-'+i, skill=i%2===1;
            const {ref,events,source}=await submit(topic,task,expected,skill,name==='replay',true);
            const editor=await host.knowledge(policy(topic,admin));
            const reader=await other.knowledge(policy(topic,consumer));
            const review=await editor.preview(ref);
            const evidence=review?.evidence[0];
            if (review?.draft.op===ref.draft && review.evidence.length===1 && evidence.task===task &&
                evidence.completion===events[4].id && evidence.suggestion===0 &&
                evidence.sources.length===1 && evidence.sources[0].id===events[1].id) selected++;
            else if (review) wrong++;
            assert(review);
            const cmd=approval(ref,review);
            assert.equal(await editor.decide(cmd),'saved');
            assert.equal(await reader.current('browser'),null);
            assert.equal(await editor.decide(publish(cmd)),'saved');
            const resolved=await reader.current('browser');
            if (resolved) {
                const {publishedAt,expiresAt,...body}=resolved;
                assert.deepEqual(body,{revision:1,appliesWhen:'Comparing options for [private]',
                    exceptions:['Ask [private]','Call [private]'],advice:skill?
                        {kind:'skill',stance:'require',steps:[expected,'Confirm totals']}:
                        {kind:'knowledge',stance:'require',guidance:expected}});
                published++;
            }
            const advice=resolved?.advice;
            const value=advice?.kind==='skill'?advice.steps[0]:advice?.guidance;
            if (value && value!==expected) wrong++;
            probes.push({question:'What is the next step?',field:'pending',expected,previous:'overwritten',selected:value});
            if(i%4===0)source.author=async()=>null;
            if(i%4===1)source.cleared=[];
            if(i%4===2)source.audience={...source.audience,audience:'unrelated'};
            if(i%4===3)source.privateTerms=[];
            if(await reader.current('browser')===null)blocked++;
            editor.close();
            reader.close();
        }
        console.log('Knowledge gate',JSON.stringify({name,total:list.length,selected,published,blocked,wrong}));
        assert.equal(wrong,0);
        assert.equal(blocked,list.length);
        assert(selected/list.length>=.95 && published/list.length>=.95);
        return probes;
    } finally {await db.dispose();}
}
