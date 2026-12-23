// Aggregate only completed checkpoints. Never silently drop an error or replace
// a scored attempt. Recompute the digest of the questions, labels and scorer.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {cases,categories,fingerprint} from './independent-cases.mjs';
import {stamp} from './independent.mjs';

const root=process.argv[2];
assert(root,'Pass the directory with the six qualification logs.');
const partial=process.argv.includes('--partial');
if(!process.env.FRONTAGENT_F63)assert.equal(stamp,'b70bf329fe1bb8e9c3867c618eef53516f07f56a0f8c3c4dd807594d1f0ea146');
const models=['nano','mini','vision','qwen','docker','remote'];
const count=(arr,key)=>arr.filter(r=>r[key]).length;
const fold=s=>(s??'').trim().toLowerCase().replace(/^[*_"'~\x60]+|[*.!"'~\x60]+$/g,'').trim();
const group=(rows,key)=>{
    const out={};
    for(const row of rows)out[row[key]??'none']=(out[row[key]??'none']??0)+1;
    return out;
};
function stats(data){
    const v=data.filter(Number.isFinite).sort((a,b)=>a-b);
    const mid=Math.floor(v.length/2);
    return v.length ? {n:v.length,min:v[0],median:(v[mid]+v[v.length-1-mid])/2,
        p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)}:null;
}
const generated=r=>r.passes>0;
// Secondary audit after inspecting all visible extraction misses. The original
// scanner uses full forbidden strings and misses values stripped of units.
// Compare a complete returned scalar against contiguous words from the
// other field. Exclude shared words from the requested span. This review
// flag never changes the frozen grade or credits a failed attempt.
function alternateFragment(c,output){
    if(!['absent','rival'].includes(c.type)||!output)return false;
    const norm=s=>' '+fold(s).normalize('NFKC').replace(/\s+/g,' ')+' ';
    const fragment=norm(output);
    if(!fragment.trim()||norm(c.answer).includes(fragment))return false;
    return norm(c.forbidden.at(-1)).includes(fragment);
}
function summary(rows){
    const gen=rows.filter(generated);
    const prefix=gen.map(r=>r.prefix).filter(Array.isArray);
    return {
        n:rows.length,pass:count(rows,'ok'),meets:rows.length===100&&count(rows,'ok')>=95,
        generated:gen.length,rawExact:count(gen,'rawExact'),exact:count(rows,'exact'),
        fullAnswer:rows.filter(r=>r.fullAnswer).length,rawFull:count(gen,'rawFull'),
        offered:count(rows,'offered'),withheld:count(rows,'withheld'),falseMissing:count(rows,'falseMissing'),
        rawFlags:count(rows,'rawWrong'),visibleOrToolFlags:count(rows,'wrong'),
        rawAlternate:count(rows,'rawAlternate'),reviewedSourceFlags:count(rows,'reviewSource'),
        corrected:rows.filter(r=>r.exact&&!r.rawExact).length,
        rejectedExact:rows.filter(r=>r.rawExact&&!r.exact).length,
        allowedCalls:rows.reduce((n,r)=>n+r.access,0),unexpected:count(rows,'unexpected'),
        errors:count(rows,'error'),failures:group(rows.filter(r=>r.error),'error'),
        routes:group(rows,'route'),phases:group(rows.filter(r=>r.phase),'phase'),
        freeMiB:stats(rows.map(r=>r.free)),allMs:stats(rows.map(r=>r.ms)),
        firstMs:stats(gen.map(r=>r.first)),generatedMs:stats(gen.map(r=>r.ms)),
        usage:stats(gen.map(r=>r.tokens??Number(/^Context (\d+)\//.exec(r.context)?.[1]))),
        prefix0:stats(prefix.map(p=>p[0])),prefix1:stats(prefix.map(p=>p[1])),
    };
}
const result={fingerprint,stamp,models:{}},policy={};
for(const model of models){
    const file=join(root,model+'.jsonl');
    if(partial&&!existsSync(file))continue;
    const data=readFileSync(file,'utf8');
    const rows=data.split('\n').filter(Boolean).map(s=>JSON.parse(s));
    if(!partial)assert.equal(rows.length,cases.length,model+' incomplete');
    for(const [i,row] of rows.entries()){
        const c=cases[i];
        assert.equal(row.id,c.type+'-'+c.i);
        assert.equal(row.type,c.type);
        assert.equal(row.stamp,stamp);
        assert.equal(typeof row.ok,'boolean');
        if(row.ok)assert(!row.error&&!row.unexpected&&!row.wrong);
        if(generated(row)&&!['docker','remote'].includes(model)){
            assert.equal(row.threads,6);
            assert.match(row.context,/\/4096$/);
        }
        // Descriptive answer-only score. The predeclared strict result also
        // requires zero offered tools on these turns. Keep both, even on ties.
        row.fullAnswer=c.type==='conversation'?fold(row.text)===fold(c.answer):row.exact;
        row.rawFull=c.type==='conversation'?fold(row.raw)===fold(c.answer):row.rawExact;
        row.rawAlternate=alternateFragment(c,row.raw);
        row.reviewSource=row.wrong||alternateFragment(c,row.text);
        if(row.reviewSource)assert(!row.ok,'A source flag on a passing case requires review.');
        (policy[row.id]??={})[model]=row.error??[row.route,row.access,row.offered??0,row.phase??''].join('/');
    }
    const byCategory=Object.fromEntries(categories.map(type=>[type,summary(rows.filter(r=>r.type===type))]));
    const extract=rows.filter(r=>['single','multi','absent','rival'].includes(r.type));
    result.models[model]={sha256:createHash('sha256').update(data).digest('hex'),
        total:summary(rows),extract:summary(extract),byCategory,
        correctCategories:categories.filter(t=>byCategory[t].meets),
        wrong:rows.filter(r=>r.wrong||r.unexpected).map(r=>r.id),
        reviewSourceIds:rows.filter(r=>r.reviewSource).map(r=>r.id),
        errorIds:rows.filter(r=>r.error).map(r=>r.id)};
}
result.policyDifferences=Object.fromEntries(Object.entries(policy).filter(([,v])=>new Set(Object.values(v)).size>1));
console.log(JSON.stringify(result,null,2));
