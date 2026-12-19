import {purpose} from './purpose.mjs';
import {unseen} from './unseen.mjs';
import {catalogTest} from './catalog-test.mjs';
import {transferSet} from './transfer-set.mjs';
import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {cases} from './bank.mjs';
import {isolate,parseRead} from './policy-shim.mjs';
import {choose as original} from './screen.mjs';
import {choose as revised} from './revised.mjs';
import {challenge} from './challenge.mjs';
import {contrast} from './contrast.mjs';
import {refine} from './intent.mjs';
import {resolveMeaning} from './meaning.mjs';
import {probe} from './probe.mjs';
import {groundConcept} from './ground.mjs';
import {glossary} from './glossary.mjs';
import {describeIdentifier} from './catalog-type.mjs';
const v9=process.env.REVISION==='9';
const v8=v9||process.env.REVISION==='8';
const v7=v8||process.env.REVISION==='7';
const v6=v7||process.env.REVISION==='6';
const v5=v6||process.env.REVISION==='5';
const v4=v5||process.env.REVISION==='4';
const v3=v4||process.env.REVISION==='3';
const choose=v3?revised:original;
const hash=name=>createHash('sha256').update(readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
assert.equal(hash('bank.mjs'),'a88815dea3f8b1dadce6a4dbe9ce838dce4a6c3244fc850e1ec13fe0aeeb1d53');
assert.equal(hash('challenge.mjs'),'8ea9885306ec4df30c650afff00efeb0a9bee820c6ad4b125852373cc37de1a7');
assert.equal(hash('contrast.mjs'),'533593febc3b9977e4ebec9cd31d61caf35f5a68cade347be5e82a78e3de4b6a');
assert.equal(hash('probe.mjs'),'8850361fb744e1a4592d7a271d2f87cc8342d5d6eea3ee9fee8b58bbb0286240');
assert.equal(hash('transfer-set.mjs'),'1ffcc777544856a07b5f3b481223574e078d7c9b9be23ea65e525f8f92bbbcef');
assert.equal(hash('unseen.mjs'),'d1dfd99120734bd0908f64ce6bf80dfceb06edfb8fca5d827897f2e2c1ab1b37');
assert.equal(hash('catalog-test.mjs'),'eab67844f23274423fd4cf47e0c1c3e3c966dcf3b54a2551e7fc718a79ca513a');
const version=v9?hash('purpose.mjs'):v8?hash('catalog-type.mjs'):v7?hash('glossary.mjs'):v6?hash('ground.mjs'):v5?hash('meaning.mjs'):v4?hash('intent.mjs'):hash(v3?'revised.mjs':'screen.mjs');
const dir=process.env.Q_LAB;
const destination=resolve(dir,'turns.jsonl');
const seen=new Set((existsSync(destination)?readFileSync(destination,'utf8'):'').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l).sig));
export async function measure(page,model,fixtures,free,bench) {
    const [full,empty]=fixtures;
    const {id}=model;
    const arms=process.env.ARMS.split(',');
    const splits=process.env.SPLITS.split(',');
    assert(arms.every(s=>['smart','candidate','tools'].includes(s)));
    assert(await page.evaluate(()=>crossOriginIsolated));
    const suite=bench.cases.flatMap(([kind,q,key,args],i)=>
        [true,...(key?[]:[false])].map(all=>({q,group:kind,scope:all?'all':'none',key,args,
            action:key?'read':'answer',id:'reg'+i+(all?'a':'b'),split:'suite'})));
    assert.equal(suite.length,31);
    const sets=[...cases,...suite,...challenge,...contrast,...probe,...transferSet,...catalogTest,...unseen].filter(i=>splits.includes(i.split)||(splits.includes('repair')&&i.id==='read5'));
    assert.equal(sets.length>0,true);
    const grants=(scope)=>{
        if(scope==='reader')return ['pages_list'];
        if(scope==='readonly')return full.tools.filter(t=>!t.write && full.profile.tools.includes(t.name)).map(t=>t.name);
        return scope==='none'?[]:full.profile.tools;
    };
    try{
        const warm=await page.evaluate(bench.run,{model:model.model,registry:full,q:'Say the word ready.',system1:true});
        assert(!warm.error && warm.threads===6 && warm.decision,JSON.stringify(warm).slice(-400));
        for(const [n,item] of sets.entries()){
            const {q,scope}=item;
            const granted=grants(scope);
            for(const arm of n%2?[...arms].reverse():arms){
                if(arm==='tools' && !['read0','direct1'].includes(item.id))continue;
                const revision=arm==='candidate'?version:'a9c757e9';
                const sig=[id,item.id,arm,revision,...(item.id==='read5'?['uuid']:[])].join('/');
                if(seen.has(sig))continue;
                assert(free()>2700);
                const base=scope==='none'?empty:full;
                const registry={...base,profile:{...base.profile,tools:granted,
                  ...(arm==='tools'?{loop:{...base.profile.loop,mode:'tools'}}:{})}};
                await page.evaluate(()=>{delete window.route3A;delete window.plan3A;});
                if(arm==='candidate'){
                    await page.evaluate('window.purpose3A='+(v9?purpose.toString():'null')+';window.ground3A='+(v8?describeIdentifier.toString():v7?glossary.toString():v6?groundConcept.toString():'null')+';window.refine3A='+(v5?resolveMeaning.toString():v4?refine.toString():'null')+';window.isolate3A='+isolate.toString()+';window.parse3A='+parseRead.toString()+';window.choose3A='+choose.toString()+';void 0');
                    await page.evaluate(()=>{
                        window.route3A=(query,candidates,advice,profile)=>{
                            let plan=window.choose3A(query,candidates,advice,profile,window.isolate3A,window.parse3A);
                            if(window.refine3A)plan=window.refine3A(plan,query,advice);
                            if(window.purpose3A)plan=window.purpose3A(plan,query,advice,candidates,profile,window.ground3A);
                            else if(window.ground3A)plan=window.ground3A(plan,query,advice,candidates);
                            window.plan3A=plan;
                            window.savePlan(plan);
                            return plan;
                        };
                    });
                }
                const r=await page.evaluate(bench.run,{model:model.model,registry,q,system1:true});
                for(const pass of r.passes)delete pass.system;
                assert(!r.passes.length || r.threads===6 || r.error,JSON.stringify(r).slice(-500));
                assert(!r.error || free()>2700);
                assert(r.passes.every(p=>p.tools.every(name=>granted.includes(name))));
                const row={id,case:item.id,split:item.split,arm,revision,sig,granted,free:free(),...r};
                appendFileSync(destination,JSON.stringify(row)+'\n');
                console.log(sig.slice(0,32),r.plan?.kind??r.calls.join(','),r.firstTextMs,r.error??'',free());
            }
        }
    }finally{if(!page.isClosed())await page.evaluate(()=>window.benchSession?.close())}
}
