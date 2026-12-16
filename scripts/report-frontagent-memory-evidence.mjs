// Summarize synthetic CASE, QA or FILL logs without loading the models again. Keep the
// judgment of wrong answers separate from retrieval and literal fact matches.
import assert from 'node:assert/strict';
import {memoryRegressions} from './frontagent-memory-regressions.mjs';
import {disputes} from './frontagent-memory-challenge.mjs';
import {readFileSync} from 'node:fs';

const gate=process.argv.includes('--require-95');
const logs=process.argv.slice(2).filter(arg=>arg!=='--require-95');
assert(logs.length,'Pass one or more scale-evidence or scale-partial logs');
const median=values=>{
    const a=values.slice().sort((a,b)=>a-b);
    return a.length?Math.round((a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])*5)/10:null;
};
function by(rows,key){
    const groups=new Map();
    for(const r of rows){
        const k=key(r);
        if(!groups.has(k))groups.set(k,[]);
        groups.get(k).push(r);
    }
    return groups;
}

// Compare top-one identity across all observed cache states, including
// the shared empty and full endpoints. Do not count a safe miss as a hit.
function reportCoverage(records){
    for(const [key,rows] of by(records,r=>r.bank+'/'+r.size).entries()){
        const [end]=rows.filter(r=>'privateMiB' in r);
        assert(end,'Incomplete coverage sweep: '+key);
        const probes=rows.filter(r=>r.keys);
        assert(probes.length>0);
        const states=by(probes,r=>r.order+'/'+r.pct);
        for(const state of states.values()){
            assert.equal(new Set(state.map(r=>r.q)).size,16);
            assert.equal(state.length,16);
        }
        const score=column=>{
            const supported=probes.filter(r=>r.fact);
            const hit=r=>r[column][0]==='target-'+r.i;
            const lost=new Set();
            for(const [i,variants] of by(supported,r=>r.i)){
                if(variants.some(a=>hit(a)&&variants.some(b=>b.initial>a.initial&&!hit(b))))lost.add(i);
            }
            return {
                correct:supported.filter(hit).length,
                wrong:supported.filter(r=>!hit(r)&&r[column].length).length,
                unnecessary:probes.filter(r=>!r.fact&&r[column].length).length,
                lost:[...lost],
            };
        };
        const replies=rows.filter(r=>r.reply);
        if(replies.length){
            assert.equal(replies.length,16);
            assert.deepEqual(rows.filter(r=>r.tool).map(r=>r.tool),['pages_list','styles_list']);
        }
        const growth=rows.filter(r=>'step' in r);
        if(end.size===64)assert.deepEqual(growth.map(r=>r.retained),[16,32,48,64,64]);
        console.log(JSON.stringify({key,states:states.size,perClass:probes.length/2,
            previous:score('old'),current:score('keys'),medianMs:median(probes.map(r=>r.ms)),
            ...(replies.length?{literalMatches:replies.filter(r=>r.fact&&r.reply.toLowerCase()
                .includes(r.fact.toLowerCase())).length,firstMs:median(replies.filter(r=>r.ms!=null).map(r=>r.ms)),clarified:replies.filter(r=>!r.fact&&r.abstain).length}:{}),
            minFreeMiB:end.low,privateMiB:end.privateMiB}));
    }
}

// Keep positives and negatives separate. Repeating a query at more fill
// levels must not increase the denominator for distinct questions.
function reportQuality(records){
    const end=records.at(-1);
    assert(end && 'privateMiB' in end,'Incomplete quality run');
    const cases=records.filter(r=>r.q);
    const supported=cases.filter(r=>r.fact);
    const absent=cases.filter(r=>!r.fact);
    const {bank,size,pct}=end;
    const [total,positives]=({validation:[48,24],holdout:[24,12],focus:[24,12],dev:[112,56],blind:[73,48],independent:[48,24],acceptance:[80,40],transferCheck:[48,24]})[bank];
    assert.equal(cases.length,total);
    assert.equal(new Set(cases.map(r=>r.q)).size,cases.length);
    assert.equal(supported.length,positives);
    assert(cases.every(r=>r.bank===bank&&r.size===size&&r.pct===pct));
    const hit=r=>r.selected[0]==='target-'+r.i;
    const out={bank,size,pct,questions:cases.length,supported:supported.length,
        correct:supported.filter(hit).length,
        wrong:supported.filter(r=>!hit(r)&&r.selected.length>0).length,
        unsupported:absent.length,unnecessary:absent.filter(r=>r.selected.length).length,
        confirmed:cases.filter(r=>r.confirmation?.agreed).length,
        minFreeMiB:end.min,privateMiB:end.privateMiB};
    if(cases.every(r=>Number.isFinite(r.lookupMs))){
        out.medianMs={read:median(cases.map(r=>r.listMs)),index:median(cases.map(r=>r.lookupMs)),
            embeddingWithinIndex:median(cases.map(r=>r.embeddingMs))};
    }
    if(cases.some(r=>r.text)){
        assert(cases.every(r=>r.text&&r.abstain===!r.selected.length));
        assert.deepEqual(records.filter(r=>r.tool).map(r=>r.tool),['pages_list','styles_list']);
        // Do not count a substring of an ID, an amount or another word.
        // Even exact matches need review for negation and invented extra claims.
        const match=r=>new RegExp('(?:^|\\W)'+r.fact.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')+'(?:$|\\W)','i').test(r.text);
        out.regressions=memoryRegressions(bank,cases,hit,match,gate);
        const real=supported.filter(r=>!r.abstain);
        out.answers={generated:real.length,literalOnCorrectSource:real.filter(r=>hit(r)&&match(r)).length,
            clarified:absent.filter(r=>r.abstain).length,
            medianFirstMs:median(real.map(r=>r.first)),prefillMs:median(real.map(r=>r.timings.prompt_ms)),
            decodeMs:median(real.map(r=>r.timings.predicted_ms))};
    }
    console.log(JSON.stringify(out));
    if(gate){
        // Check each bank and denominator separately. A correct abstention
        // cannot compensate for a supported question that went unanswered.
        assert(out.answers,'The accuracy gate needs --memory-nano replies');
        if(disputes[bank]){
            const conflicts=cases.filter(r=>r.abstain&&/conflicting durations.*\?/i.test(r.text));
            assert.deepEqual(conflicts.map(r=>r.q),disputes[bank],bank+' must distinguish a conflict from missing evidence');
        }
        assert(out.correct*100>=95*out.supported,bank+' retrieval below 95%');
        assert.equal(out.wrong,0,bank+' returned an unrelated first source');
        assert.equal(out.unnecessary,0,bank+' selected evidence for an unsupported question');
        assert(cases.every(r=>r.selected.length<=1),bank+' included extra evidence in a single-source lookup');
        assert(out.answers.literalOnCorrectSource*100>=95*out.supported,bank+' answers below 95%');
        assert(out.answers.clarified*100>=95*out.unsupported,bank+' abstention below 95%');
    }
}

for(const path of logs){
    const data=readFileSync(path);
    const lines=data.toString(data[0]===255&&data[1]===254?'utf16le':'utf8').replace(/^\uFEFF/,'').split(/\r?\n/);
    const qa=lines.filter(l=>l.startsWith('QA ')).map(l=>JSON.parse(l.slice(3)));
    if(qa.length){
        reportQuality(qa);
        continue;
    }
    assert(!gate,'Use --require-95 only with complete FB_QUALITY runs');
    const coverage=lines.filter(l=>l.startsWith('FILL ')).map(l=>JSON.parse(l.slice(5)));
    if(coverage.length){
        const controls=coverage.filter(r=>r.phase==='copy');
        for(const [instruction,items] of by(controls,r=>r.instruction)){
            console.log(JSON.stringify({control:'prompt',instruction,count:items.length,
                matches:items.filter(r=>r.text.includes(r.fact)).length}));
        }
        const runs=coverage.filter(r=>!r.phase);
        if(runs.length)reportCoverage(runs);
        for(const r of coverage.filter(r=>r.phase==='decode')){
            console.log(JSON.stringify({control:r.arm,question:r.question,used:r.used,
                times:r.times,reply:r.reply}));
        }
        continue;
    }
    const cases=lines.filter(l=>l.startsWith('CASE ')).map(l=>JSON.parse(l.slice(5)));
    assert(cases.length,'No CASE records in '+path);
    for(const rows of by(cases,r=>[r.bank,r.policy,r.size].join('/')).values()){
        const phase=p=>rows.filter(r=>r.phase===p);
        const [gate]=phase('gate');
        assert(gate,'Missing gate. Check whether this run completed.');
        const {bank,size,policy,first,warm,rejected}=gate;
        const cold=phase('cold'), prepared=phase('warm');
        const hit=r=>r.keys.includes('target-'+r.i);
        const supported=prepared.filter(r=>r.fact);
        const unknown=prepared.filter(r=>!r.fact);
        assert.equal(cold.length,8);
        assert.equal(supported.length,8);
        assert.equal(unknown.length,8);
        assert.equal(cold.filter(hit).length,first);
        assert.equal(supported.filter(hit).length,warm);
        assert.equal(unknown.filter(r=>!r.keys.length).length,rejected);
        const lost=cold.filter(hit).filter(r=>!supported.some(t=>t.q===r.q&&hit(t))).map(t=>t.i);
        const replies=[];
        for(const [format,group] of by(phase('answer'),r=>r.format)){
            const known=group.filter(r=>r.fact);
            assert.equal(known.length,8);
            assert.equal(phase('end').length,1,'Interrupted generation');
            const tools=phase('tool');
            assert.deepEqual(tools.map(r=>r.tools),[['pages_list'],['styles_list']]);
            assert(tools.every(r=>!r.refs&&!r.error));
            assert(group.every(r=>r.tools.length===0));
            replies.push({format,total:group.length,
                literalMatches:known.filter(r=>r.text.toLowerCase().includes(r.fact.toLowerCase())).length,
                rawToolSyntax:group.filter(r=>r.text.includes('<|tool_call_start|>')).length,
                medianFirstMs:median(known.map(r=>r.first))});
        }
        console.log(JSON.stringify({bank,size,policy,first,warm,rejected,lost,
            coldMs:median(cold.map(r=>r.ms)),warmMs:median(prepared.map(r=>r.ms)),
            prepareMs:phase('prepare')[0].ms,replies}));
    }
}
