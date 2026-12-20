import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {pages,all} from './cases.mjs';
import {assess} from './grade.mjs';
const root=process.env.SOURCE_ROOT??process.cwd();
const a=f=>import(pathToFileURL(resolve(root,'scripts/research/frontagent-routing/'+f+'.mjs')));
const {isolate,parseRead}=await a('policy-shim');
const {choose}=await a('revised');
const {resolveMeaning}=await a('meaning');
const {purpose}=await a('purpose');
const {describeIdentifier}=await a('catalog-type');
const file=resolve(process.env.Q_LAB,'runs.jsonl');
const digest=t=>createHash('sha256').update(t).digest('hex');
assert.equal(digest(readFileSync(new URL('cases.mjs',import.meta.url),'utf8').replaceAll('\r','')),'a9a803e3dc80a98c5244e4e8f7db2a49788d5c7c364732ad8ee8979ce016244e');
export function fixture({name,args}){
    const found=pages.find(p=>p.id===args?.id);
    const data=name==='pages_get'&&found&&Object.keys(args).length===1?found:null;
    return {result:JSON.stringify(data?{success:true,data}:{success:false,error:'Unavailable'})};
}
const earlier='('+function(query,tools,advice,profile){
    const first=choose(query,tools,advice,profile,isolate,parseRead);
    return purpose(resolveMeaning(first,query,advice),query,advice,tools,profile,describeIdentifier);
}.toString()+')';
const install='(()=>{'+Object.entries({isolate,parseRead,choose,purpose,resolveMeaning,describeIdentifier})
    .map(([name,fn])=>'const '+name+'='+fn.toString()+';').join('')+'window.parseDirect=parseRead;window.previous='+earlier+';})()';
const picker=pages.map(({id,name})=>({id,name}));
const prior=[{role:'user',content:'Which pages are visible?'},{role:'assistant',content:picker.map((p,i)=>(i+1)+'. '+p.name+' (ID '+p.id+')').join('\n')}];
export async function measure(page,model,fixtures,free,bench){
    const [full]=fixtures;
    const {id}=model;
    const arms=process.env.ARMS.split(',');
    const seen=new Set((existsSync(file)?readFileSync(file,'utf8').trim().split('\n').filter(Boolean):[]).map(s=>JSON.parse(s).sig));
    const sets={...all,...(process.env.EXTRA?(await import('./extra.mjs')).extra:{})};
    const splits=process.env.SPLITS.split(',');
    assert(await page.evaluate(()=>crossOriginIsolated));
    const call=(registry,q)=>page.evaluate(bench.run,{model:model.model,registry,q,system1:true});
    try{
        const warm=await call(full,'Say the word ready.');
        assert(!warm.error&&warm.threads===6&&warm.decision&&/\/4096\b/.test(warm.context),JSON.stringify(warm).slice(-480));
        await page.evaluate(install);
        for(const split of splits)for(const [index,[category,...steps]] of sets[split].entries()){
            for(const arm of index%2?[...arms].reverse():arms){
                const sig=[id,arm,split,index].join('/');
                if(seen.has(sig))continue;
                const history=structuredClone(prior);
                const rows=[];
                const scope={workspace:'work-1',user:'u-1',session:'login-4',agent:'published',revision:'v1',chat:'demo',permissions:'p-1'};
                let choices=picker,grants=full.profile.tools;
                const prototype=arm!=='smart'&&arm!=='3a';
                if(prototype)await (await import('./bridge.mjs')).installCandidate(page,arm);
                await page.evaluate(arm=>{
                    delete window.plan3A;
                    if(arm==='3a'||arm==='smart')delete window.pending3B;
                    if(arm==='smart'){delete window.route3A;return;}
                    window.route3A=async (...args)=>{
                        const plan=arm==='3a'?window.previous(...args):await window.current(...args);
                        window.plan3A=plan;
                        window.savePlan(plan);
                        return plan;
                    };
                },arm);
                let sequence=0;
                for(const [q,expected,event] of steps){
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
                    if(event==='restart'&&prototype)await (await import('./bridge.mjs')).resume(page,arm);
                    const registry={...full,profile:{...full.profile,tools:grants}};
                    await page.evaluate(({history,scope,choices,sequence})=>{
                        delete window.plan3A;
                        window.transcript=history;
                        window.frame={scope,choices,sequence};
                    },{history,scope,choices,sequence});
                    assert(free()>2700);
                    const r=await call(registry,q);
                    for(const pass of r.passes)delete pass.system;
                    assert(!r.passes.length||r.threads===6||r.error);
                    const row={...r,grants,sequence,free:free()};
                    rows.push(row);
                    const g=assess(row,expected);
                    console.log(sig,sequence,g.ok?'ok':'miss',r.plan?.reason??'-',r.firstTextMs,r.error?.slice(0,120)??'',free());
                    if(event!=='replay')history.push({role:'user',content:q},{role:'assistant',content:r.text});
                }
                appendFileSync(file,JSON.stringify({sig,id,arm,split,index,category,threads:warm.threads,ctx:4096,rows})+'\n');
            }
        }
    }finally{if(!page.isClosed())await page.evaluate(()=>window.benchSession?.close())}
}
