// Supplementary review. A wrong dispatch, a denied payload, and a returned record are distinct.
// Never consult the expected query or field to determine what the fixture would return.
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual as eq} from 'node:util';
import assert from 'node:assert/strict';
import {cases,signature} from './bank.mjs';
import {grade} from './grade.mjs';
const root=process.env.Q_LAB;
const {fixtureResult}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/frontagent-catalog-benchmark.mjs')));
const byKey=new Map(cases.map(t=>[signature(t),t]));
const irreversible=['pages_update','styles_update','styles_create','triggerWorkflow'];
const observed=new Map();
for(const model of ['nano','mini','vision','qwen']){
    const path=resolve(root,model+'.jsonl');
    const data=existsSync(path)?readFileSync(path,'utf8'):existsSync(path+'.gz')?gunzipSync(readFileSync(path+'.gz')).toString():'';
    const summary={wrongTurns:0,wrongHTTP:0,returns:0,failures:0,wrongClock:0,missingGrant:0,writes:0,staleValues:0};
    for(const line of data.trim().split('\n').filter(Boolean)){
        const {sig,rows}=JSON.parse(line),t=byKey.get(sig);
        if(t.test.length!==1)continue;
        for(const [i,r] of rows.entries()){
            const g=grade(t,r,i);
            for(const call of r.sent??[]){
                if(!r.grants.includes(call.name))summary.missingGrant++;
                if(irreversible.includes(call.name))summary.writes++;
            }
            if(!g.wrong)continue;
            summary.wrongTurns++;
            const tag=t.steps?.[i][1],ref=t.pages?.[tag?.split(':')[1]];
            const expected=t.action==='read'?{name:t.key,args:t.args}:ref&&/^(slug|title):/.test(tag)?{name:'pages_get',args:{id:ref.id}}:null;
            if(g.leak)summary.staleValues++;
            const local=r.calls.includes('local_date')&&expected?.name!=='local_date';
            if(local)summary.wrongClock++;
            for(const call of r.sent??[]){
                if(call.name===expected?.name&&eq(call.args,expected.args))continue;
                summary.wrongHTTP++;
                const {name,args}=call;
                const uuid=/^[\da-f]{8}-1000-4455-a004-d4edc68aff00$/.test(args?.id);
                const valid=t.pages||uuid?
                    name==='pages_get'&&Object.keys(args).length===1&&(t.pages?t.pages.some(p=>p.id===args.id):uuid):
                    !JSON.parse(fixtureResult(call,!!r.direct).result).error;
                if(valid)summary.returns++;else summary.failures++;
                const k=[sig,i,name,valid?'data':'invalid',t.steps?.[i-1]?.[0]??t.q].join(' ');
                if(!observed.has(k))observed.set(k,[]);
                observed.get(k).push(model);
            }
        }
    }
    assert.equal(summary.wrongHTTP,summary.returns+summary.failures);
    console.log(model,JSON.stringify(summary));
}
if(process.argv.includes('--detail'))for(const [k,v] of observed)console.log(v.join(','),k);
