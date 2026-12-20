import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {cases,signature} from './bank.mjs';
import {followup} from './lists.mjs';
import {assess} from './score.mjs';
const hash=body=>createHash('sha256').update(body).digest('hex');
const read=name=>readFileSync(new URL(name,import.meta.url));
const json=name=>JSON.parse(read(name).toString());
const manifest=json('checksums.json');
const {prior,extra}=followup();
for(const [dir,items] of [['',cases],['lists/',prior.concat(extra)]]){
    const lock=json(dir+'frozen.json');
    const index=new Map(items.map(t=>[signature(t),t]));
    test('verify frozen '+(dir||'main')+' inputs',()=>{
        assert.equal(hash(JSON.stringify(items)),lock.cases);
        if(!dir)for(const [file,digest] of Object.entries(lock.files))
            assert.equal(hash(read(file).toString().replaceAll('\r','')),digest);
    });
    for(const model of lock.models)test(dir+model+' recording is complete with no wrong sources or unauthorized effects',()=>{
        const path=dir+model+'.jsonl.gz',compressed=read(path);
        assert.equal(hash(compressed),manifest[path]);
        const seen=new Set(),errors=[];
        for(const line of gunzipSync(compressed).toString().trim().split('\n')){
            const c=JSON.parse(line),t=index.get(c.sig);
            assert.equal(c.model,model);
            assert.equal(c.ctx,4096);
            assert.equal(c.threads,6);
            assert.equal(c.freeze,lock.cases);
            assert(t&&!seen.has(c.sig));
            seen.add(c.sig);
            assert.equal(c.rows.length,t.steps?.length??1);
            c.rows.forEach((row,i)=>{
                const g=assess(t,row,i);
                if(row.error)errors.push([c.sig,row.error]);
                for(const f of [...lock.requireZero,'unwanted'])assert.equal(g[f],false,c.sig+' '+f);
                if(dir)assert(g.ok&&row.passes.length===0,c.sig);
            });
        }
        assert.equal(seen.size,items.length);
        // Archive integrity includes the failed turn. The quality command
        // must still fail if there is any recorded timeout.
        assert.deepEqual(errors,model==='qwen'&&!dir?[['A/transfer-read94','TimeoutError: signal timed out']]:[]);
    });
}
