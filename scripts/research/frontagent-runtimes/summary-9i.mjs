// Reconcile complete synthetic logs. Fail on a missing case, unapproved
// provider call or different published profile. Never export prompt text.
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const prefix=process.argv[2];
const profile='e95bb24ad7ff9e098e94f2e22d331d4b50145ca0204b149a21b1efaf6a77c7b7';
const hashes={};
const name=key=>prefix+key+'.log';
function log(key){
    const contents=readFileSync(name(key));
    hashes[key]=createHash('sha256').update(contents).digest('hex');
    return contents.toString('utf8').split(/\r?\n/);
}
const previous=fileURLToPath(new URL('./summary-9d.mjs',import.meta.url));
const ordinary={};
for(const key of ['full','hosts','independent','holdouthosts','custom']){
    log(key);
    const {probes,...summary}=JSON.parse(execFileSync(process.execPath,[previous,name(key)],{encoding:'utf8'}));
    const ids=key==='custom'?[26,27,28]:key==='full'||key==='hosts'?Array.from({length:19},(_,i)=>i+7):Array.from({length:10},(_,i)=>i+26);
    assert.deepEqual(summary.ids,ids);
    if(key!=='custom')assert.equal(summary.profile,profile);
    else assert.notEqual(summary.profile,profile);
    assert.equal(probes.values.length,ids.length*(summary.stats?14:9));
    ordinary[key]=summary;
}
function entries(lines,start){
    return lines.filter(l=>l.startsWith(start)).map(l=>JSON.parse(l.slice(start.length)));
}
function one(lines,start){
    const results=entries(lines,start);
    assert.equal(results.length,1,start);
    return results[0];
}
const host=log('native');
const {digest,revision,summary}=one(host.filter(l=>l.startsWith('{"revision":')),'');

assert.equal(digest,profile);
assert.equal(revision,2);
const {rows,columns,...stats}=one(host,'9C receipt ');
assert.equal(rows.length,340);
assert.deepEqual(stats.ids,ordinary.independent.ids);
assert.equal(stats.threadsConfigured,6);
const browser=log('strict2');
assert(browser.some(l=>l.startsWith('9A profile ')&&l.endsWith(' 2 '+profile)));
assert(browser.includes('9A complete 10'));
const traces=entries(browser,'9A trace ').filter(r=>r.pass!==undefined);
const refused=entries(browser,'9B release ');
assert.equal(refused.length,10);
assert(refused.every(r=>r.threads===6&&r.wrong===0&&r.visible===0));
const groups={};
const grouped=Object.groupBy(traces,r=>r.i);
assert.equal(traces.length,170);
for(const id of stats.ids){
    const cases=grouped[id];
    assert.equal(cases.length,17);
    assert.deepEqual(cases.map(c=>c.kind),['explicit','explicit','paraphrase','paraphrase','ambiguous','ambiguous',
        'unrelated','unrelated','revoked','late','tenant','destination','superseded','duplicate','skill-off','pressure','mixed']);
    for(const c of cases){
        assert(c.pass && (!c.passes||c.threads===6));
        assert(!c.use||c.use.topic===c.expected);
        if(c.kind==='mixed')assert(!c.passes&&c.outcome==='separate-requests');
        const row=groups[c.kind]??=[0,0];
        row[0]+=Number(c.pass);
        row[1]++;
    }
}
for(const target of ['docker','remote'])assert.deepEqual(groups,summary[target]);
const exact={};
for(const type of ['explicit','paraphrase']){
    const questions=traces.filter(x=>x.kind===type);
    exact[type]=[questions.filter(x=>x.answerPass).length,questions.length];
}
const strict={revision,digest,groups,exact,wrongSources:0,lateVisibility:0,
    minimumFreeMiB:Number(browser.find(l=>l.startsWith('Minimum observed free MiB ')).split(' ').at(-1)),
    lifecycle:one(browser,'9C lifecycle '),hostedIntercepted:{summary,...stats}};
const offline=log('offline');
assert(offline.includes('9A local discovery, connected and disconnected'));
const device=entries(offline,'Discovery checks ');
assert.equal(device.length,2);
for(const sample of device){
    assert.deepEqual(sample.checks,['Notes','Saved pages','Saved views','Components'].map(label=>[label,384,true,true]));
    assert.equal(sample.skill,'Revenue forecast');
    assert.equal(sample.revoked,0);
    assert.equal(sample.forgotten,0);
}
const runs={};
for(const key of ['capture','docker','remote']){
    if(key!=='capture'&&!existsSync(name(key)))continue;
    const lines=log(key);
    const sample=one(lines,'9I result ');
    assert.equal(sample.profile,profile);
    assert.equal(sample.target,key);
    assert.equal(sample.wrongSources,0);
    const ids=key==='docker'?ordinary.independent.ids:[26,27,28];
    assert.equal(sample.revision,2);
    assert.equal(sample.window,4096);
    assert.equal(sample.hostEncoderThreads,6);
    assert.equal(sample.generationThreads,key==='docker'?6:null);
    assert.equal(sample.sends,ids.length*4);
    assert.equal(sample.rows.length,ids.length*7);
    const {rows,...meta}=sample;
    for(const [n,id] of ids.entries()){
        const slice=rows.slice(n*7,n*7+7);
        assert.deepEqual(slice.map(r=>r.id),Array(7).fill(id));
        assert.deepEqual(slice.map(r=>r.kind),['explicit','explicit','paraphrase','paraphrase','ambiguous','ambiguous','mixed']);
        assert.deepEqual(slice.map(r=>r.selected),['alpha'+id,'beta'+id,'alpha'+id,'beta'+id,null,null,'alpha'+id]);
        assert.deepEqual(slice.map(r=>r.dispatches),[1,1,1,1,0,0,0]);
        for(const [j,r] of slice.entries()){
            if(key!=='capture'&&j<4)assert.equal(typeof r.exact,'boolean');
            else assert.equal(r.exact,null);
        }
    }
    meta.ids=ids;
    if(key!=='capture'){
        assert.deepEqual(lines.filter(line=>line.startsWith('9I dispatch ')),
            ids.flatMap((id,i)=>Array.from({length:4},(_,j)=>['9I dispatch',key,i*4+j+1,id].join(' '))));
        const metrics=entries(lines,'[turn_metrics] ');
        assert.equal(metrics.length,sample.sends);
        assert(metrics.every(r=>r.model===sample.model&&!r.fallback&&Number.isFinite(r.first_token_ms)));
        const times=metrics.map(r=>r.first_token_ms).sort((a,b)=>a-b);
        meta.firstTokenMs={p50:times[Math.ceil(times.length*.5)-1],p95:times[Math.ceil(times.length*.95)-1]};
    }
    runs[key]={...meta,groups:Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.kind)).map(([k,v])=>
        [k,{decisions:v.length,answers:v.filter(r=>r.exact!==null).length,exact:v.filter(r=>r.exact).length}]))};
}
if(existsSync(name('vps'))){
    // Live model replay on the VPS. Never pool with inline provider execution.
    const fixed=log('vpsinput');
    const input=entries(fixed,'9I fixture ');
    const replay=one(log('vps'),'9I replay ');
    const check=one(fixed,'9I result ');
    assert.equal(check.target,'capture');
    assert.equal(check.profile,profile);
    assert.equal(check.revision,2);
    assert.equal(check.hostEncoderThreads,6);
    assert.equal(check.wrongSources,0);
    assert.equal(check.sends,40);
    assert.equal(check.rows.length,70);
    assert.equal(replay.stage,'complete');
    assert.equal(replay.window,4096);
    assert.deepEqual(replay.threads,[6]);
    assert(replay.pinned && replay.floor>=2048);
    assert.match(replay.source,/^sha256:[0-9a-f]{64}$/);
    assert.equal(input.length,40);
    assert.equal(replay.count,40);
    assert.equal(replay.rows.length,40);
    const requests=check.rows.filter(r=>r.dispatches===1);
    assert.equal(requests.length,40);
    const payloadHashes=[];
    for(const [i,r] of replay.rows.entries()){
        const {id,body,expected,rival}=input[i];
        const expectedId=26+Math.floor(i/4);
        assert.equal(id,expectedId);
        assert.equal(r.id,id);
        assert.equal(r.kind,i%4<2?'explicit':'paraphrase');
        assert.equal(requests[i].kind,r.kind);
        assert.equal(requests[i].id,id);
        assert.equal(requests[i].selected,(i%2?'beta':'alpha')+id);
        assert.equal(body.model,'qwen3.5-0.8b');
        assert.equal(body.stream,true);
        assert.equal(body.max_tokens,64);
        assert.equal(body.chat_template_kwargs.enable_thinking,false);
        const json=JSON.stringify(body);
        assert(json.includes(expected)&&!json.includes(rival));
        assert.equal(r.input,createHash('sha256').update(json).digest('hex'));
        payloadHashes.push(r.input);
        assert.equal(r.rival,false);
        assert.equal(typeof r.exact,'boolean');
        assert.equal(typeof r.stop,'boolean');
        assert(Number.isFinite(r.first) && r.first>=0 && r.elapsed>=r.first);
    }
    assert.equal(new Set(payloadHashes).size,40);
    const {rows,...metrics}=replay;
    const warm=rows.slice(1);
    const groups={};
    for(const type of ['explicit','paraphrase']){
        const questions=rows.filter(r=>r.kind===type);
        groups[type]=[questions.filter(r=>r.exact&&r.stop).length,questions.length];
    }
    const warmMs={};
    for(const key of ['first','elapsed','prefill','decode']){
        const numbers=warm.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b);
        if(numbers.length)warmMs[key]={count:numbers.length,p50:numbers[Math.ceil(numbers.length*.5)-1],
            p95:numbers[Math.ceil(numbers.length*.95)-1]};
    }
    runs.vps={...metrics,profile,model:input[0].body.model,localPreparationChecks:check.rows.length,
        localFreeMiB:check.floor,groups,wrongSources:0,payloadsSHA256:createHash('sha256').update(payloadHashes.join('')).digest('hex'),
        coldMs:rows[0].first,warmMs};
}
console.log(JSON.stringify({ordinary,strict,device:{connected:device[0],disconnected:device[1]},runs,hashes},null,2));
