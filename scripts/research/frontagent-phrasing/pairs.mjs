// Independent counters for completed actions, picker revocation and the paired
// answer probes. The text-only extractor is the frozen one from 3B.2.
import {createReadStream,existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
import {createGunzip} from 'node:zlib';
import assert from 'node:assert/strict';
const lab=name=>resolve(process.env.Q_LAB,name);
const load=file=>import(pathToFileURL(resolve(file)));
const {answerOnly}=await load('scripts/research/frontagent-listing/second-pass.mjs');
const {signature,cases}=await load(lab('bank.mjs'));
const byId=new Map(cases.map(t=>[signature(t),t]));
const summaries=[];
for(const model of ['nano','mini','vision','qwen']){
    const f=lab(model+'.jsonl');
    const ready=existsSync(f);
    if(process.argv.includes('--partial')&&!ready)continue;
    const input=ready?createReadStream(f):createReadStream(f+'.gz').pipe(createGunzip());
    const pairs=new Map(),seen=new Set(),stats={model,calls:0,freshCalls:0,freshReviews:0,freshStops:0,freshCleared:0,pairedCleared:0,pairedCalls:0,pairedGenerations:0,both:0,directOnly:0,switchedOnly:0,neither:0,alternate:0,letter:0};
    for await(const line of createInterface({input,crlfDelay:Infinity})){
        if(!line)continue;
        const c=JSON.parse(line),t=byId.get(c.sig);
        assert(t&&c.model===model&&!seen.has(c.sig));
        seen.add(c.sig);
        const fresh=!/^(transfer-|previous-|fourth-|direct$|topic$)/.test(t.category);
        const paired=['direct','topic'].includes(t.category);
        for(const [i,r] of c.rows.entries()){
            stats.calls+=r.calls.length;
            if(fresh){
                const op=t.action==='read'||(t.group==='replace'&&i===1)?t.key:undefined;
                for(const read of r.sent??[])assert.deepEqual(read,{name:op,args:{}},c.sig);
                for(const call of r.calls)assert(op&&op===call&&r.grants.includes(call),c.sig);
                assert.equal((r.sent??[]).length,r.calls.length);
                stats.freshCalls+=r.calls.length;
                if(r.plan?.review)stats.freshReviews++;
                if(t.category==='revocation'&&i===1&&r.plan?.kind==='deny')stats.freshStops++;
                if(i===2&&r.plan?.kind==='orphan')stats.freshCleared++;
            }
            if(!paired)continue;
            stats.pairedCalls+=r.calls.length;
            if(i===2&&r.plan?.kind==='orphan')stats.pairedCleared++;
            if(i!==(t.category==='direct'?0:1))continue;
            stats.pairedGenerations+=Number(r.passes.length>0);
            const q=t.q??t.steps[1][0];
            if(!pairs.has(q))pairs.set(q,{key:t.fact});
            const pair=pairs.get(q);
            assert.equal(pair.key,t.fact);assert(!Object.hasOwn(pair,t.category));
            const word=answerOnly(r.text);
            if(word===t.rival)stats.alternate++;
            if(word.length===1)stats.letter++;
            pair[t.category]=word===t.fact;
        }
    }
    if(process.argv.includes('--partial')&&seen.size<cases.length)continue;
    assert.equal(seen.size,cases.length);assert.equal(pairs.size,100);
    for(const {direct,topic} of pairs.values()){
        assert(typeof direct==='boolean'&&typeof topic==='boolean');
        stats[direct?(topic?'both':'directOnly'):(topic?'switchedOnly':'neither')]++;
    }
    assert.equal(stats.pairedCalls,0);assert.equal(stats.freshReviews,0);
    summaries.push(stats);console.log(JSON.stringify(stats));
}
if(process.argv.includes('--save')&&!process.argv.includes('--partial'))
    writeFileSync(lab('checks.json'),JSON.stringify(summaries,null,2)+'\n');
