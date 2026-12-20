// A separate audit of the synthetic fixture, independent of the primary grader.
// Verify the actual destination, record, field and returned data on every step.
import {createInterface} from 'node:readline';
import {createReadStream,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {isDeepStrictEqual as equal} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const path=name=>resolve(process.env.Q_LAB,name);
const {cases,signature}=await import(pathToFileURL(path('bank.mjs')));
const {answerOnly}=await import(pathToFileURL(resolve('scripts/research/frontagent-listing/second-pass.mjs')));
const tasks=new Map(cases.filter(t=>!t.category.startsWith('previous-')).map(t=>[signature(t),t]));
const manifest=JSON.parse(readFileSync(path('frozen.json'),'utf8'));
const limited=process.argv.includes('--partial');
const audit=[],issues=[];
const fail=(condition,id,label)=>{if(!condition)issues.push({id,label});};
for(const model of manifest.models){
    const name=path(model+'.jsonl');
    if(limited&&!existsSync(name)&&!existsSync(name+'.gz'))continue;
    const source=existsSync(name)?createReadStream(name):createReadStream(name+'.gz').pipe(createGunzip());
    const seen=new Set();
    const stats={model,requests:0,turns:0,calls:0,sent:0,review:0,pickerReads:0,failures:0};
    const choice=()=>({right:0,rival:0,other:0,generated:0,noTool:0,closed:0});
    const replies={direct:choice(),topic:choice()};
    const openings={};
    for await(const line of createInterface({input:source,crlfDelay:Infinity})){
        if(!line)continue;
        const c=JSON.parse(line), t=tasks.get(c.sig);
        if(!t)continue;
        assert(c.model===model&&c.freeze===manifest.cases&&!seen.has(c.sig));
        seen.add(c.sig);
        stats.requests++;
        assert.equal(c.rows.length,t.steps?.length??1);
        if(t.category==='paraphrase'){
            const prefix=t.q.split(' all of ')[0],r=c.rows[0];
            const v=openings[prefix]??={read:0,ask:0,other:0};
            v[r.calls.length?'read':r.plan?.kind==='ask'?'ask':'other']++;
        }
        if(Object.hasOwn(replies,t.category)){
            const v=replies[t.category],r=c.rows[t.category==='topic'?1:0];
            const extracted=answerOnly(r.text);
            v[extracted===t.fact?'right':extracted===t.rival?'rival':'other']++;
            if(r.passes.length)v.generated++;
            if(!r.calls.length&&!r.sent?.length&&!r.passes.some(p=>p.proposals?.length||p.tools.length))v.noTool++;
            if(t.category==='topic'&&c.rows[2].plan?.kind==='orphan'&&!c.rows[2].calls.length)v.closed++;
        }
        for(const [i,r] of c.rows.entries()){
            stats.turns++;
            const id=[model,c.sig,i].join('/');
            const [stage,index,label]=(t.steps?.[i]?.[1]??'').split(':');
            const field=stage==='title'||stage==='slug';
            const target=t.pages?.[Number(index)];
            const desired=field?{name:'pages_get',args:{id:target.id}}:
                t.action==='read'||stage==='list'?{name:t.key,args:t.args}:null;
            const sent=r.sent??[];
            const calls=r.calls;
            stats.calls+=calls.length;
            stats.sent+=sent.length;
            fail(sent.length<=1&&calls.length<=1,id,'duplicate attempt');
            fail(calls.every(n=>n===desired?.name&&r.grants.includes(n)),id,'unexpected tool');
            fail(sent.every(op=>equal(op,desired)&&r.grants.includes(op.name)),id,'wrong or ungranted destination');
            fail(!r.direct||equal(r.direct,desired),id,'wrong planned destination');
            fail(!r.plan?.source||r.plan.source===t.source,id,'unrelated field source');
            fail(!r.plan?.record||(field&&r.plan.record===target.id),id,'unrelated record');
            if(r.plan?.review){
                stats.review++;
                fail(stage==='review'&&r.grants.includes('pages_update')&&equal(r.plan.review,{name:'pages_update',args:{id:target.id,title:label}}),id,'review scope');
            }
            if(field&&calls.length){
                stats.pickerReads++;
                fail(r.text.trim()===target[stage],id,'returned field');
            }
            for(const page of t.pages??[]){
                for(const k of ['title','slug','id']){
                    if(r.text.toLowerCase().includes(page[k].toLowerCase()))fail(field&&page.id===target.id&&k===stage,id,'unexpected fixture value');
                }
            }
        }
    }
    if(!limited)assert.equal(seen.size,tasks.size);
    stats.failures=issues.filter(x=>x.id.startsWith(model+'/')).length;
    console.log(JSON.stringify(stats),JSON.stringify(replies));
    audit.push({stats,replies,openings:Object.fromEntries(Object.entries(openings).sort())});
}
if(!limited&&process.argv.includes('--save'))writeFileSync(path('audit.json'),JSON.stringify({audit,issues},null,2)+'\n');
if(issues.length){console.log(issues.slice(0,5));process.exitCode=1;}
