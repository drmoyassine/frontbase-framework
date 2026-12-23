// Sprint 3E. Replay final answers and numeric events without starting any models.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {bank} from './qualify.mjs';
const file=new URL('observations.json',import.meta.url);
const names=['quick','pilot','tune',...bank.map(([id])=>id)];
const read=key=>readFileSync(join(process.env.LAB4,key+'.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
const data=process.argv.includes('--measure')?Object.fromEntries(names.map(k=>[k,read(k)])):JSON.parse(readFileSync(file,'utf8'));
const row=(key,name)=>{
    const found=data[key].filter(x=>x.kind===name);
    assert.equal(found.length,1,key+' '+name);
    return found[0];
};
const metrics={},categories={};
for(const key of names){
    const ram=row(key,'ram');
    assert(ram.low>=2650&&ram.peakPrivate>0&&ram.peakRSS>0&&ram.n>1);
    if(key==='quick'){
        const guard=data[key].filter(r=>r.kind==='guard');
        assert.equal(guard.length,3);
        assert(guard.every(r=>r.native==='bounded'&&r.via==='defer'&&r.estimateMs>25000));
        assert(row(key,'kept').warm&&row(key,'kept').started===0);
        assert.equal(row(key,'offlineReload').text,'Berlin');
        continue;
    }
    let last=0;
    for(const r of data[key]){
        if(r.context!==undefined)assert.equal(r.context,4096);
        if(r.threads!==undefined)assert.equal(r.threads,6);
        if(r.started===undefined)continue;
        assert.equal(r.peak,1);
        assert.equal(r.live,r.loads-r.exits);
        assert.equal(r.late,0);
        if(r.kind==='offlineReload')last=0;
        assert.equal(r.loads,last+r.started);
        last=r.loads;
    }
    const finish=row(key,'closed');
    assert.equal(finish.live,0);
    assert.equal(finish.downloads.length,2);
    if(key==='pilot')continue;
    const load=row(key,'interrupt'),stop=row(key,'stream');
    assert(load.status==='aborted'&&!load.live&&load.updates===0);
    assert(stop.status==='aborted'&&stop.updates===2&&stop.queued==='AbortError');
    assert.equal(row(key,'missing').status,'unavailable');
    assert(row(key,'retained').warm);
    if(key==='tune')continue;
    const [,city,,expected]=bank.find(r=>r[0]===key);
    const scores=row(key,'source');
    assert.equal(scores.requests,48);
    for(const k of ['ordinal','name','correction','ambiguous','cancel','revoked']){
        assert.equal(scores.scores[k],8);
        categories[k]=(categories[k]??0)+scores.scores[k];
    }
    const times={};
    for(const k of ['cold','retained','return','recovered','resume','offlineReload','reason']){
        const r=row(key,k);
        assert.equal(r.context,4096);assert.equal(r.threads,6);
        assert.equal(r.id,k==='reason'?'horizon':key);
        assert.equal(r.started,k==='retained'?0:1);
        if(k==='reason')assert(r.reason>0);
        const value=k==='reason'?String(expected):city;
        categories[k]=(categories[k]??0)+Number(r.status==='ok'&&r.text===value);
        times[k]=r.ms;
    }
    assert(finish.postReload.live===0&&finish.unexpected===0);
    metrics[key]={...times,abortLoad:load.abortMs,abortStream:stop.abortMs,ready:row(key,'reason').readyMs,
        peakPrivate:ram.peakPrivate,peakRSS:ram.peakRSS,free:ram.low};
}
assert(row('pilot','missing').live===0&&!row('pilot','recover').warm);
console.table(metrics);
console.log('Workspace /24, generation /3',categories);
if(process.argv.includes('--save')){
    assert(process.argv.includes('--measure'));
    writeFileSync(file,'{\n'+names.map(k=>JSON.stringify(k)+':[\n'+data[k].map(r=>JSON.stringify(r)).join(',\n')+'\n]').join(',\n')+'\n}\n',{flag:'wx'});
}
