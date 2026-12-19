import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compareGuidance} from '@frontbase/agent/control-plane';
import {libraryFixture,consumer,id} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {lookup,publishCase,stream} from './discovery-cases.mjs';

// Explicit, independently labelled annual amounts in one currency.
// tuition, housing (null = unknown), scholarship, limit, request, expected.
// An award offsets tuition only. Free housing overrides the listed price.
const pilot=[
    [9000,3000,0,10000,'all','exclude'],[13500,0,5000,10000,'all','include'],
    [8100,null,0,8500,'all','ask'],[10100,null,100,10000,'free','include'],
    [7500,4000,0,7500,'tuition','include'],[11000,500,0,10000,'all','exclude'],
];
const first=[
    [11500,4300,0,15000,'all','exclude'],[11000,4000,0,15000,'all','include'],
    [12900,2501,400,15000,'all','exclude'],[7200,4000,1200,10000,'all','include'],
    [21400,0,1400,20000,'all','include'],[26000,2500,8400,20000,'all','exclude'],
    [19500,null,900,20000,'all','ask'],[8700,5500,0,9000,'free','include'],
    [19999,1200,0,20000,'tuition','include'],[12700,1500,100,12599,'tuition','exclude'],
    [21800,null,1800,20000,'free','include'],[7000,0,0,6999,'free','exclude'],
    [9500,3100,3000,9600,'all','include'],[11600,null,600,11000,'tuition','include'],
    [900,3200,1200,3000,'all','exclude'],[5300,null,1000,5100,'all','ask'],
    [12000,2000,0,13500,'all','exclude'],[16800,7800,1000,16000,'free','include'],
    [24000,7900,8600,16500,'tuition','include'],[8600,3000,0,14000,'all','include'],
    [17500,null,500,15000,'all','exclude'],[12600,1300,1200,12300,'all','exclude'],
    [18100,null,0,21000,'all','ask'],[5000,5000,5000,5000,'all','include'],
];
const originalReplay=[
    [7950,1200,200,9000,'all','include'],[8800,1250,500,9500,'all','exclude'],
    [30750,2500,8000,25000,'all','exclude'],[27050,3950,6000,25000,'all','include'],
    [8700,null,0,9999,'all','ask'],[22100,2360,1100,21000,'free','include'],
    [17500,1800,2500,15100,'tuition','include'],[15400,9000,0,15399,'free','exclude'],
    [21400,1500,2800,20000,'all','exclude'],[13400,null,1200,12200,'tuition','include'],
    [28000,null,1000,26000,'all','exclude'],[6200,1800,9000,1799,'all','exclude'],
    [16600,3600,3500,15700,'all','include'],[11100,null,0,11100,'all','ask'],
    [24900,7000,0,26000,'tuition','include'],[19850,1999,0,19900,'all','exclude'],
    [17500,null,500,17000,'free','include'],[17500,0,500,16999,'tuition','exclude'],
    [14000,2000,5000,11000,'all','include'],[12000,null,2500,11000,'all','ask'],
    [35000,0,10500,24500,'all','include'],[7000,1660,300,8200,'all','exclude'],
    [8900,4000,9000,4000,'all','include'],[9400,4500,0,10000,'free','include'],
];
// Preserve the original answer and independently report the historical score.
const replay=originalReplay.map(row=>[...row]);
assert.deepEqual(originalReplay[12],[16600,3600,3500,15700,'all','include']);
replay[12][5]='exclude'; // 16600 - 3500 + 3600 = 16700, above 15700.
const oldRule='Check tuition', newRule='Check total cost', broken='Ignore scholarships';
// These are inert fixture actions, never executable text from the model.
// The host selects a pre-registered calculator by exact action and revision.
function calculator(action,[tuition,rent,award,limit,mode]){
    if(action===oldRule)return tuition<=limit?'include':'exclude';
    assert([newRule,broken].includes(action));
    const net=Math.max(0,tuition-(action===broken?0:award));
    if(net>limit)return 'exclude';
    if(mode!=='all')return 'include';
    if(rent===null)return 'ask';
    return net+rent<=limit?'include':'exclude';
}
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function learningBank(name,transport={}){
    const bank={pilot,first,replay}[name];
    // Audit the fixed labels separately by computing the remaining rent
    // allowance. Never generate answers or change a label during evaluation.
    for(const [fee,housing,grant,cap,mode,key] of bank){
        const available=cap-fee+Math.min(grant,fee);
        const housingDue=mode==='all'?housing:0;
        if(key==='include')assert(housingDue!==null && available>=housingDue);
        else if(key==='ask')assert(housingDue===null && available>=0);
        else assert(key==='exclude' && available<(housingDue??0));
    }
    const f=await libraryFixture();
    const privateCase=member('advisor','write');
    const evidence=new Map();
    const verify=async key=>evidence.get(key)??null;
    const tasks=bank.map((_,i)=>name+'-'+i);
    const runs=new Map();
    let selected=0,commands=0,wrong=0;
    try {
        const label='Annual budget';
        const rival=await publishCase(f,'deadline','other',['Scholarship deadline','','Check date']);
        const distractor=await rival.reader.card(consumer,'browser');
        const register=async(topic,action)=>publishCase(f,'cost',topic,[label,'',action],false,name==='replay');
        const base=await register('discovery',oldRule);
        const attempt=async(row,task,revision,action,reader)=>{
            const request=row.slice(0,5), expected=row[5];
            const plan={task,run:id(),scenario:hash(request),revision,expected,destination:'browser',
                resolve:async()=>privateCase,verify};
            const run=await reader.learning(plan);
            assert(run);
            const current=await reader.card(consumer,'browser');
            const cards=[current,distractor];
            if(name==='replay')cards.reverse();
            let received,answer,fail;
            const [tuition,rent,award,limit,mode]=request;
            const description={all:'annual total',free:'free housing',tuition:'tuition only'}[mode];
            const query='Case details: tuition '+tuition+', rent '+(rent??'unknown')+', award '+award+', limit '+limit+
                ', '+description+'. What is the first action for the annual budget? Copy the complete Action line verbatim.';
            await lookup({recipient:consumer,destination:'browser',catalog:async()=>cards,skills:[],
                onUse:item=>{received=item;},prepare:run.prepare,rank:transport.rank},query,async(input,init)=>{
                try{
                    const body=await new Request(input,init).json();
                    const text=JSON.stringify(body.messages.at(-1));
                    assert(text.includes('Action: '+action));
                    assert(!text.includes('Check date')&&!text.includes(plan.run)&&!text.includes(plan.scenario));
                    assert(!body.tools?.length);
                    answer=transport.generate?await transport.generate(body,query):action;
                    return stream(answer);
                }catch(error){fail=error;throw error;}
            });
            if(fail)throw fail;
            const prepared=await run.read();
            if(received?.topic!=='cost'||received.revision!==revision||prepared?.revision!==revision)wrong++;
            assert.equal(wrong,0,'Incorrect or missing topic or revision');
            selected++;
            const decoded=answer?.trim().replace(/^Action:\s*/,'').replace(/[.]$/,'');
            if(decoded!==action){
                console.log('Rejected action',task,revision,answer);
                assert.equal(prepared.status,'prepared');
                return run;
            }
            commands++;
            const decision=calculator(decoded,request);
            const record=async details=>{
                const event={id:id(),trial:prepared.trial,source:'application',verifier:'budgetCheck',time:Date.now(),...details};
                evidence.set(event.id,event);
                assert.equal(await run.record(event.id),'accepted');
                return event.id;
            };
            const previous=await record({kind:'applied',decision});
            const harm=decision==='include' && expected==='exclude';
            const reason=decision===expected?'confirmed':expected==='ask'?'unknownCost':
                decision==='exclude'?'missedAward':'overBudget';
            await record({kind:'outcome',previous,result:decision,reason,harm});
            return run;
        };
        for(const [i,row] of bank.entries())runs.set(tasks[i],await attempt(row,tasks[i],1,oldRule,base.reader));
        const candidate=await register('revised',newRule);
        const pairs=[];
        for(const [i,row] of bank.entries()){
            const task=tasks[i], next=await attempt(row,task,2,newRule,candidate.reader);
            const before=await runs.get(task).read(), after=await next.read();
            pairs.push({before,after});
        }
        if(name==='replay'){
            const historical=key=>pairs.filter((p,i)=>p[key].receipts.at(-1)?.result===originalReplay[i][5]).length;
            console.log('Original labels',historical('before'),historical('after'),pairs.length);
            assert(historical('after')>=0.95*pairs.length);
        }
        const report=compareGuidance({baseline:1,candidate:2,tasks,pairs});
        assert(report);
        const breakdown=key=>Object.fromEntries(['include','exclude','ask'].map(code=>{
            const matching=pairs.map(p=>p[key]).filter(t=>t.expected===code);
            return [code,[matching.filter(t=>t.status==='passed').length,matching.length]];
        }));
        console.log('Learning',JSON.stringify({name,selected,commands,wrong,...report,
            originalHarm:pairs.filter(p=>p.before.status==='harm').length,
            before:breakdown('before'),after:breakdown('after')}));
        assert.equal(report.recommendation,'review');
        assert.equal(report.unknown,0);
        assert(report.revised>=0.95*bank.length);
        assert.equal(report.harms+report.regressions,0);
        assert.equal(commands,bank.length*2);
        if(name==='pilot'){
            const bad=await register('regression',broken);
            const replay=[];
            for(const [i,row] of bank.entries()){
                const run=await attempt(row,tasks[i],3,broken,bad.reader);
                replay.push({before:pairs[i].after,after:await run.read()});
            }
            const fix={kind:'knowledge',stance:'require',guidance:'Subtract the confirmed scholarship from tuition'};
            const check=compareGuidance({baseline:2,candidate:3,tasks,pairs:replay,remedies:new Map([['missedAward',fix]])});
            assert.equal(check.recommendation,'rollback');
            assert.deepEqual(check.reflection.find(e=>e.reason==='missedAward')?.proposal,fix);
            const history=await bad.editor.history();
            assert.equal(await bad.editor.decide({op:id(),action:'rollback',revision:2,version:history.version}),'saved');
            const restored=await bad.reader.current('browser');
            assert.equal(restored.restoredFrom,2);
            assert.equal(restored.advice.guidance,newRule);
            console.log('Regression',JSON.stringify(check),'restored revision',restored.restoredFrom);
        }
    }finally{await f.db.dispose();}
}
