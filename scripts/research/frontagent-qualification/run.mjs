// Browser driver. No labels, grading functions or hidden record values enter the prompt.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {appendFileSync,existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {cases,signature} from './bank.mjs';
const load=f=>import(pathToFileURL(resolve('scripts/research/frontagent-clarification',f+'.mjs')));
const {install}=await load('trial');
const {installCandidate,resume}=await load('bridge');
let catalog,records;
export function fixture(body,direct){
    // Serve only this test's synthetic records. For a single-turn title request the fixture
    // can respond to any generated UUID. The scorer checks which UUID was requested.
    if(records||body.name==='pages_get' && /^[\da-f]{8}-1000-4455-a004-d4edc68aff00$/.test(body.args?.id)){
        const found=records?records.find(p=>p.id===body.args?.id):{id:body.args.id,title:'Card '+body.args.id.slice(0,8)};
        const data=body.name==='pages_get'&&found&&Object.keys(body.args).length===1?found:undefined;
        return {result:JSON.stringify(data?{success:true,data}:{success:false,error:'Unavailable'})};
    }
    return catalog.fixtureResult(body,direct);
}
const digest=text=>createHash('sha256').update(text).digest('hex');
const dir=process.env.Q_LAB;
const freeze=JSON.parse(readFileSync(resolve(dir,'frozen.json'),'utf8'));
assert.equal(digest(JSON.stringify(cases)),freeze.cases);
const tasks=cases.map(t=>[digest('blind-order/'+signature(t)),t]).sort(([a],[b])=>a.localeCompare(b)).map(row=>row[1]);
export async function measure(page,model,fixtures,free,bench){
    catalog=bench;
    const [full,empty]=fixtures,id=model.id;
    const file=resolve(dir,id+'.jsonl');
    const completed=new Set();
    if(existsSync(file))for(const s of readFileSync(file,'utf8').trim().split('\n').filter(Boolean)){
        const r=JSON.parse(s);
        assert.equal(r.model,id);
        assert.equal(r.freeze,freeze.cases);
        assert(!completed.has(r.sig));
        completed.add(r.sig);
    }
    const call=(registry,q)=>page.evaluate(bench.run,{model:model.model,registry,q,system1:true});
    assert(await page.evaluate(()=>crossOriginIsolated));
    try{
        const warm=await call(full,'Say the word ready.');
        assert(!warm.error&&warm.threads===6&&warm.decision&&/\/4096\b/.test(warm.context),JSON.stringify(warm).slice(-420));
        await page.evaluate(install);
        console.log('qualified fixture',id,warm.threads,warm.context,free(),completed.size);
        let min=free();
        for(const test of tasks){
            const sig=signature(test);
            if(completed.has(sig))continue;
            const multi=!!test.steps;
            records=test.pages;
            const history=[];
            let choices=records?.map(({id,name})=>({id,name}))??[];
            if(multi){
                history.push({role:'user',content:'Which pages are visible?'},{role:'assistant',content:choices.map((p,i)=>(i+1)+'. '+p.name+' (ID '+p.id+')').join('\n')});
                await installCandidate(page,'v10');
            }
            await page.evaluate(multi=>{
                delete window.plan3A;
                if(!multi){delete window.pending3B;delete window.current;delete window.resumeClarifier;delete window.routeRevoked;}
                window.route3A=async (...args)=>{
                    const plan=multi?await window.current(...args):window.previous(...args);
                    window.plan3A=plan;
                    window.savePlan(plan);
                    return plan;
                };
            },multi);
            const rows=[];
            const scope={workspace:'work-1',user:'u-1',session:'login-4',agent:'published',revision:'v1',chat:'demo',permissions:'p-1'};
            const base=test.scope==='none'?empty:full;
            let grants=test.scope==='reader'?['pages_list']:test.scope==='readonly'?full.tools.filter(t=>!t.write&&full.profile.tools.includes(t.name)).map(t=>t.name):test.scope==='none'?[]:full.profile.tools;
            let sequence=0;
            for(const [q,,event] of test.steps??[[test.q]]){
                if(event!=='replay')sequence++;
                if(event==='workspace')scope.workspace='work-2';
                if(event==='account')scope.user='u-2';
                if(event==='logout')scope.session='login-5';
                if(event==='revision')scope.revision='v2';
                if(event==='revoke'){
                    grants=grants.filter(n=>n!=='pages_get'&&n!=='pages_update');
                    scope.permissions='p-2';
                }
                if(['workspace','account','logout','revision','revoke'].includes(event)){
                    history.length=0;
                    choices=[];
                }
                if(event==='refresh')choices=[...choices].reverse();
                if(event==='restart')await resume(page);
                const registry={...base,profile:{...base.profile,tools:grants}};
                await page.evaluate(({history,scope,choices,sequence})=>{
                    delete window.plan3A;
                    window.transcript=history;
                    window.frame={scope,choices,sequence};
                },{history,scope,choices,sequence});
                assert(free()>2700,'memory guard');
                const now=Date.now();
                const r=await call(registry,q);
                const end=Date.now();
                for(const p of r.passes)delete p.system;
                assert(!r.passes.length||r.threads===6||r.error);
                min=Math.min(free(),min);
                rows.push({...r,grants,sequence,now,end,free:free()});
                if(event!=='replay')history.push({role:'user',content:q},{role:'assistant',content:r.text});
            }
            appendFileSync(file,JSON.stringify({model:id,sig,rows,ctx:4096,threads:warm.threads,freeze:freeze.cases})+'\n');
            completed.add(sig);
            if(completed.size%20===0||completed.size<4||completed.size===tasks.length)
                console.log(new Date().toISOString(),id,completed.size,tasks.length,free(),min);
        }
        assert.equal(completed.size,tasks.length);
    }finally{if(!page.isClosed())await page.evaluate(()=>window.benchSession?.close());}
}
