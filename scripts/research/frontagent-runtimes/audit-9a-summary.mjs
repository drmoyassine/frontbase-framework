// Reduce a complete, synthetic Chrome log into a shareable receipt.
// No provider credentials, raw prompts, tool payloads, record IDs or model replies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cases} from './audit-9a.mjs';
const log=readFileSync(process.argv[2],'utf8');
const meta=log.match(/^9A profile (.+) (\d+) ([0-9a-f]{64})\r?$/m);
assert(meta && log.includes('9A complete '),'Missing completed run');
const rows=log.split(/\r?\n/).filter(l=>l.startsWith('9A trace ')).map(l=>JSON.parse(l.slice(9)));
const banks=[...new Set(rows.map(r=>r.i))];
assert(rows.length && rows.length===19*banks.length);
const releases=log.split(/\r?\n/).filter(l=>l.startsWith('9B release ')).map(l=>JSON.parse(l.slice(11)));
assert.deepEqual(releases.map(r=>r.i),banks.filter(i=>i>=6));
for(const r of releases)assert(r.threads===6 && r.passes===1 && !r.visible && !r.wrong);
const counts={};
const measure=(key,hit)=>{
    const row=counts[key]??={passed:0,total:0};
    row.passed+=Number(hit);row.total++;
};
const details=[];
for(const i of banks){
    const records=rows.filter(t=>t.i===i);
    const samples=cases(i);
    assert.deepEqual(records.map(t=>t.kind),[...samples.map(t=>t.kind),'ordinary','tool']);
    // The caller supplies the two scopes in this counterfactual. The model
    // did not automatically split a mixed question into authorized turns.
    measure('separate-requests',records[0].answerPass && records.at(-1).dispatches===1 &&
        /\bGrove\b/i.test(records.at(-1).text));
    for(const [j,t] of records.entries()){
        if(t.passes)assert.equal(t.threads,6);
        const sample=samples[j];
        if(sample){
            if(t.use){
                assert(t.expected && t.expected===t.use.topic);
                assert(t.passes===1 && !t.offered);
                assert.equal(t.use.revision,sample.index===0?2:1);
            }else assert(!t.passes && !t.text);
            measure(t.kind,t.pass);
            if(sample.answer)measure('extraction-'+t.kind,!!t.answerPass);
            if(t.scores)assert(t.scores.every(Number.isFinite));
        }else if(t.kind==='ordinary'){
            assert(!t.dispatches);
            measure('ordinary-known-action',t.text.toLowerCase().includes(samples[0].answer.toLowerCase()));
        }else{
            assert.equal(t.dispatches,1);
            measure('tool-page',/\bGrove\b/i.test(t.text));
        }
        const a=t.timing;
        details.push([i,t.kind,t.expected??null,t.use?.topic??null,t.use?.revision??null,
            t.scores?.map(n=>+n.toFixed(4))??null,t.rankMs??null,t.passes,t.dispatches??0,t.first??null,t.elapsed,
            a?[a.prompt_n,a.cache_n,a.predicted_n,a.prompt_ms,a.predicted_ms]:null,
            t.answerPass??null,t.digest]);
    }
}
const embeddings=rows.filter(t=>t.embeddings).map(t=>[t.i,t.kind,t.embeddings.status,t.embeddings.hits,t.embeddings.requested]);
const trials=log.match(/^9C lifecycle (.+)\r?$/m);
const active=rows.filter(t=>t.use);
function dist(values) {
    values.sort((a,b)=>a-b);
    return [0.5,0.95].map(p=>values[Math.ceil(values.length*p)-1]);
}
const warm=active.slice(1);
const metric=f=>dist(warm.map(f));
console.log(JSON.stringify({model:meta[1],revision:Number(meta[2]),profileSHA256:meta[3],banks,counts,...(trials && {lifecycle:JSON.parse(trials[1])}),...(embeddings.length && {embeddings}),...(releases.length && {context:4096,threads:6,releases}),
    truncated:rows.filter(r=>r.error?.includes('output limit')).map(r=>[r.i,r.kind]),
    minFreeMiB:Number(log.match(/Minimum observed free MiB (\d+)/)[1]),
    firstStrictMs:active[0]?.first,warmStrictP50P95:{n:warm.length,firstMs:metric(t=>t.first),
        rankMs:metric(t=>t.rankMs),prefillMs:metric(t=>t.timing.prompt_ms),decodeMs:metric(t=>t.timing.predicted_ms),
        cachedTokens:metric(t=>t.timing.cache_n),totalMs:metric(t=>t.elapsed)},
    columns:['bank','category','expected','used','revision','similarities','rankMs','passes','dispatches','firstMs','elapsedMs',
        'lastPass[input,cached,generated,prefillMs,decodeMs]','actionOnly','inputsSHA256'],details},null,2)
        .replace(/\[\s+([^\[\]{}]*?)\s+\]/g,(_,a)=>'['+a.replace(/,\s+/g,', ')+']'));
