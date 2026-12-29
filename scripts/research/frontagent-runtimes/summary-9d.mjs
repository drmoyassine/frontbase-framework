// Convert a complete synthetic benchmark log to a compact receipt.
// The runners check inputs and tool calls before emitting any result.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const lines=readFileSync(process.argv[2],'utf8').split(/\r?\n/);
const entries=prefix=>lines.filter(l=>l.startsWith(prefix)).map(l=>JSON.parse(l.slice(prefix.length)));
const [browser]=entries('9D result ');
const [host]=entries('9D hosted ');
const catalog=entries('F3 ');
assert.equal([browser,host,catalog.length].filter(Boolean).length,1,'Use one complete log per receipt');
function compact(rows,fields){
    return {fields,values:rows.map(row=>fields.map(k=>row[k]??null))};
}
function measure(rows,field){
    const vals=rows.map(r=>r[field]).filter(Number.isFinite).sort((a,b)=>a-b);
    if(!vals.length)return;
    return [0.5,0.95].map(p=>vals[Math.ceil(vals.length*p)-1]);
}
function count(rows,key){
    const groups=Object.groupBy(rows,row=>row.kind);
    return Object.fromEntries(Object.entries(groups).map(([kind,items])=>[kind,
        [items.filter(r=>key(r)).length,items.length]]));
}
function report(){
    if(catalog.length){
        assert.equal(catalog.length,24);
        assert(lines.includes('Selected wrong source 0'));
        assert(catalog.every(r=>r.wrong===0));
        return {catalog};
    }
    const {rows,ids,...meta}=browser??host;
    assert(new Set(ids).size===ids.length && ids.length);
    assert.equal(meta.context,4096);
    if(browser){
        const floor=lines.find(l=>l.startsWith('Minimum observed free MiB '));
        assert(floor);
        for(const id of ids){
            const sample=rows.filter(r=>r.id===id);
            assert.deepEqual(sample.map(r=>r.kind),['explicit','explicit','paraphrase','paraphrase','ambiguous','ambiguous','tool','mixed','late']);
            assert(sample.every(r=>r.pass && (!r.passes || r.threads===6) &&
                (r.selected===undefined || r.selected===r.expected)));
        }
        const questions=rows.filter(r=>['explicit','paraphrase'].includes(r.kind));
        const warm=questions.slice(1);
        return {...meta,ids,minFreeMiB:Number(floor.split(' ').at(-1)),routes:count(rows,r=>r.pass),
            exact:count(questions,r=>r.exact),wrongSources:0,
            firstColdMs:questions[0].first,
            warmP50P95:Object.fromEntries(['first','prefill','decode','cache','input','decoded'].map(k=>[k,measure(warm,k)])),
            probes:compact(rows,['id','kind','expected','selected','pass','exact','route','passes','tools','first','elapsed',
                'prefill','decode','cache','input','decoded','free','inputsSHA256'])};
    }
    const stats={};
    for(const destination of ['docker','remote']){
        const sample=rows.filter(r=>r.destination===destination);
        for(const id of ids)assert.deepEqual(sample.filter(r=>r.i===id).map(r=>r.kind),
            ['explicit','explicit','paraphrase','paraphrase','ambiguous','ambiguous','mixed']);
        assert(sample.every(r=>r.expected===r.selected));
        // Raw rankers are diagnostic. Neither implements the mixed-action policy.
        const simple=sample.filter(r=>r.kind!=='mixed');
        stats[destination]={rankMsP50P95:measure(sample,'ms'),wrongSources:0,
            selected:count(sample,r=>r.expected===r.selected),
            lexical:count(simple,r=>r.expected===r.lexical),semantic:count(simple,r=>r.expected===r.semantic)};
    }
    return {...meta,ids,stats,probes:compact(rows,['destination','i','kind','expected','selected','lexical','semantic','ms'])};
}
console.log(JSON.stringify(report()));
