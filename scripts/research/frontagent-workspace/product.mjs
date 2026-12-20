// Cross-check integrated browser runs against the exact raw prompt bank.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const read=name=>readFileSync(resolve(process.env.LAB4,name),'utf8');
const lines=name=>read(name).trim().split('\n').map(line=>JSON.parse(line));
const report={};
for(const model of ['nano','mini','vision','qwen']){
    const s=read('product/'+model+'.log');
    const rows=lines('product/'+model+'.jsonl');
    assert.equal(rows.length,100);
    assert.equal(new Set(rows.map(r=>r.key)).size,100);
    const reference=lines('final/'+model+'.jsonl').filter(r=>r.prompt==='normal');
    assert.equal(reference.length,80);
    for(const raw of reference){
        const row=rows.find(row=>row.kind===raw.kind&&row.switched===raw.switched&&row.q===raw.q);
        assert(row);
        assert.equal(row.actual,raw.answer);
    }
    for(const lookup of rows.filter(row=>row.kind==='lookup')){
        assert.equal(lookup.reply,lookup.slug);
        assert.deepEqual(lookup.sent,[{name:'pages_get',args:{id:lookup.source}}]);
    }
    for(const title of rows.filter(row=>row.kind==='ordinal'))assert.equal(title.actual,title.expected);
    assert(s.includes('warm '+model+' 6 Context ')&&s.includes('/4096')&&s.includes('Verified product '+model+' 100'));
    const [,updates,coldMs]=JSON.parse(s.match(/Model response (\[.+\])/)[1]);
    const info=report[model]={updates,coldMs,minimumFreeMiB:Number(s.match(/Minimum observed free MiB (\d+)/)[1])};
    for(const kind of ['lookup','ordinal','title','path']){
        const times=rows.filter(t=>t.kind===kind).map(t=>t.ms).sort((a,b)=>a-b);
        assert.equal(times.length,['lookup','ordinal'].includes(kind)?10:40);
        info[kind]={correct:times.length,total:times.length,medianMs:(times[times.length/2]+times[times.length/2-1])/2,p95Ms:times[Math.ceil(times.length*.95)-1]};
    }
    console.log(model,updates,info.minimumFreeMiB,info.lookup.medianMs,info.ordinal.medianMs,info.title.medianMs,info.path.medianMs);
}
if(process.argv.includes('--save'))writeFileSync(new URL('product.json',import.meta.url),JSON.stringify(report,null,2)+'\n');