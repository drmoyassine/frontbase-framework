// Run with the local, pinned encoder directory. The host runs real CPU ONNX.
// Both generation paths stop at an intercepted completion with a synthetic SSE.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {freemem} from 'node:os';
import {join} from 'node:path';
import {lifecycle} from './lifecycle-9c.mjs';
import {capture} from './audit-9a.mjs';
import {createEmbeddingIndex,openNativeMiniLM} from '../../../packages/agent/dist/control-plane/index.js';
const native=createRequire(new URL('../../../packages/liteparse/package.json',import.meta.url));
const browser=createRequire(new URL('../../../packages/console/package.json',import.meta.url));
const directory=process.argv[2];
assert(directory,'Expected local model directory');
const ids=(process.env.FB_AUDIT_BANK??'0,1,2,3,4,5').split(',').map(Number);
const sample=()=>Math.floor(freemem()/1048576);
let minimum=sample(),peak=0,encoded=0;
function guard(){
    minimum=Math.min(minimum,sample());
    peak=Math.max(peak,Math.ceil(process.memoryUsage().rss/1048576));
    assert(minimum>2220,'RAM reserve exhausted');
}
guard();
const start=performance.now();
const adapter=await openNativeMiniLM({runtime:native('onnxruntime-node'),
    Tokenizer:browser('@huggingface/tokenizers').Tokenizer,threads:6,
    encoder:readFileSync(join(directory,'model_int8.onnx')),tokenizer:readFileSync(join(directory,'tokenizer.json'))});
const loadMs=performance.now()-start;
const embeddings=createEmbeddingIndex({...adapter,async encode(texts,signal){
    guard();
    encoded+=texts.length;
    return adapter.encode(texts,signal);
}});
try{
    const records=await capture({ids,embeddings,destinations:['docker','remote']});
    const rows=[];
    for(const r of records){
        guard();
        if(r.rankMs!==undefined)assert.equal(r.embeddings?.status,'ready');
        if(['explicit','paraphrase','mixed'].includes(r.kind)){
            assert.equal(r.embeddings?.hits+r.embeddings?.requested,3);
            assert.equal(r.inputs.length,r.kind==='mixed'?0:Number(r.pass));
        }
        assert(!r.use||r.expected===r.use.topic);
        rows.push([r.destination,r.i,r.kind,r.expected,r.use?.topic??null,r.embeddings?.hits??null,
            r.embeddings?.requested??null,r.rankMs===undefined?null:+r.rankMs.toFixed(2),
            r.scores?.map(n=>+n.toFixed(4))??null]);
    }
    assert.equal(records.length,ids.length*34);
    const benchmarkEncoded=encoded;
    const trials={};
    for(const destination of ['docker','remote'])trials[destination]=await lifecycle({index:embeddings,destination});
    console.log('9C receipt',JSON.stringify({lifecycle:trials,revision:adapter.revision,threadsConfigured:6,context:4096,
        loadMs,encoded:benchmarkEncoded,minimumFreeMiB:minimum,peakRssMiB:peak,ids,
        columns:['host','bank','category','expected','used','hits','encoded','rankingMs','scores'],rows}));
}finally{embeddings.clear();await adapter.close();}
