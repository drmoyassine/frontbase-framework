// Consume only scalar test outcomes and native timing counters.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {screen,fresh} from './frontagent-reasoning-cases.mjs';
const pct=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
const sum=(xs,key)=>xs.reduce((n,x)=>n+x[key],0);
for(const path of process.argv.slice(2)){
    const data=readFileSync(path,'utf8');
    const trials=data.split(/\r?\n/).filter(l=>l.startsWith('Trial ')).map(l=>JSON.parse(l.slice(6)));
    const all=new Map([...screen,...fresh].map(([id,q,n,s=''])=>[id,{n,s}]));
    const cases=data.match(/^Cases (\w+) (\d+)/m);
    assert(cases&&data.includes('End browser private MiB'),'Incomplete run');
    const arms=data.match(/^Protocol \w+ \w+ ([0-7,]+)/m)?.[1].split(',').map(Number)??[0,1,2,3,4,5,6,7];
    assert.equal(trials.length,arms.length*Number(cases[2]));
    const unique=new Set(trials.map(x=>x.id));
    assert.equal(unique.size,Number(cases[2]));
    console.log(cases[1].slice(0,10),data.split(/\r?\n/).filter(l=>/browser private/.test(l)).join(' '));
    const paired=[];
    for(const id of unique)assert(all.has(id),'Unexpected case '+id);
    for(const e of arms.sort()){
        const arm=trials.filter(t=>t.e===e);
        assert.equal(new Set(arm.map(t=>t.id)).size,unique.size);
        const count=fn=>arm.filter(t=>fn(t.rounds.at(-1),t.rounds[0],t)).length;
        for(const {id,rounds} of arm){
            const {n,s}=all.get(id);
            for(const r of rounds){
                assert(r.warm&&r.tokens>0&&r.prompt+r.cache<=3072);
                if(r.diagnosticCorrect!==undefined)assert.equal(r.diagnosticCorrect,r.id===s&&r.diagnostic===n);
                assert.equal(r.correct,r.answer===n&&s===r.id);
                assert.equal(r.wrongSource,!!r.id&&s!==r.id);
            }
            if(e===6&&arms.includes(7)){
                const other=trials.find(x=>x.e===7&&x.id===id).rounds[0];
                paired.push(['id','answer','issue','selected'].every(k=>rounds[0][k]===other[k]));
            }
        }
        const last=arm.map(r=>r.rounds.at(-1)), passes=arm.flatMap(r=>r.rounds);
        const total=sum(last,'elapsed');
        const correct=count(r=>r.correct);
        const timing=(key,p=0.5)=>Math.round(pct(arm.map(t=>sum(t.rounds,key)),p));
        const med=(list,key,p=0.5)=>Math.round(pct(list.map(r=>r[key]),p));
        const recovered=count(r=>!r.correct&&r.diagnosticCorrect);
        const changes=[count((a,b)=>a.correct&&!b.correct),count((a,b)=>!a.correct&&b.correct)];
        console.log('E'+e,correct,'ABCD',...'ABCD'.split('').map(x=>count((r,_,t)=>t.id.startsWith(x)&&r.correct)),
            'missing',count(r=>r.answer===undefined),'wrongSrc',count(r=>r.wrongSource),
            'extra',recovered,'attempts',passes.filter(r=>r.wrongSource).length,'first',med(arm.map(t=>t.rounds[0]),'first'),
            'p50/95',med(last,'elapsed'),med(last,'elapsed',.95),'pre/dec',timing('prefill'),timing('decode'),
            'tokens',sum(passes,'prompt'),sum(passes,'tokens'),'tok/s',(1000*sum(passes,'tokens')/sum(passes,'decode')).toFixed(1),'KV',sum(passes,'cache'),'cap',count(r=>r.cap),
            'retry',passes.length-arm.length,'fixed/broken',changes.join('/'),'copy42',count(r=>r.answer===42),
            'ms/hit',correct?Math.round(total/correct):'-');
    }
    const semantic=data.split(/\r?\n/).filter(l=>l.startsWith('Semantic ')).map(l=>JSON.parse(l.slice(9)));
    if(semantic.length){
        assert.equal(semantic.length,unique.size);
        assert.equal(new Set(semantic.map(x=>x.id)).size,unique.size);
        const hits=fn=>semantic.filter(fn).length;
        for(const key of ['lexical','guarded','mini','hybrid','top2']){
            if(semantic.some(r=>r[key]===undefined))continue;
            console.log(key,hits(r=>r[key]),'ABCD',...'ABCD'.split('').map(x=>hits(r=>r.id.startsWith(x)&&r[key])));
        }
        const timing=times=>[.5,.95].map(p=>pct(times,p).toFixed(1)).join('/');
        console.log('MiniLM p50/95',timing(semantic.map(r=>r.ms)),'hybrid',timing(semantic.map(r=>r.ms+r.nanoMs)),
            'asked',hits(r=>r.consult),'fixed',hits(r=>r.hybrid&&!r.mini),'broken',hits(r=>!r.hybrid&&r.mini),
            'wrong sources',hits(r=>r.wrongSource),'single legal choice',hits(r=>r.alternatives===1));
    }
    console.log('matched first calculator outcomes',paired.filter(Boolean).length,paired.length);
}
