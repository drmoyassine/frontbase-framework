import assert from 'node:assert/strict';
import {createEmbeddingIndex,discoverKnowledge,openNativeMiniLM} from '@frontbase/agent/control-plane';
import {consumer} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';

const actor=structuredClone(consumer);
const signal=new AbortController().signal;
const query='collect luggage';
const a={topic:'x',revision:1,stamp:'a',appliesWhen:'bag pickup'};
const b={topic:'y',revision:2,stamp:'b',appliesWhen:'car service'};
const calls=[];
const adapter={revision:'v1',dimensions:2,async encode(texts){
    calls.push([...texts]);
    return texts.map(t=>new Float32Array(t===query||t.startsWith('bag')?[3,0]:[0,4]));
}};
const index=createEmbeddingIndex(adapter);
const turn=(recipient=actor,where='browser')=>index.turn(recipient,where,signal);
const initial=turn();
assert.deepEqual(await initial(query,[a]),{status:'ready',hits:0,requested:2,scores:[1]});
assert.deepEqual(await initial(query,[a,b]),{status:'ready',hits:1,requested:1,scores:[1,0]});
assert.deepEqual(await initial(query,[b,a]),{status:'ready',hits:2,requested:0,scores:[0,1]});
assert.deepEqual(calls,[[query,a.appliesWhen],[b.appliesWhen]]);
await assert.rejects(initial('another question',[a]));
assert.equal((await turn()(query,[a,b])).requested,1);
assert.deepEqual(calls.at(-1),[query]);
for(const edit of [{revision:2},{stamp:'new'},{appliesWhen:'bag return'},{topic:'other'}]){
    assert.equal((await turn()(query,[{...a,...edit},b])).hits,1);
    assert.equal((await turn()(query,[a,b])).hits,1);
}
const mutable={...a,stamp:'cold'};
const encoding=turn()(query,[mutable]);
mutable.appliesWhen='private replacement';
assert.equal((await encoding).scores[0],1);
assert.deepEqual(calls.at(-1),[query,a.appliesWhen]);
await turn()(query,[a,b]);
adapter.revision='v2';
assert.equal((await turn()(query,[a,b])).hits,0);
for(const other of [
    {...actor,actor:{...actor.actor,id:'another'}},
    {...actor,actor:{...actor.actor,issuer:'elsewhere'}},
    {...actor,agent:{...actor.agent,id:'agent2'}},
    {...actor,agent:{...actor.agent,revision:'next'}},
    ...['workspace','tenant','audience','space'].map(k=>({...actor,scope:{...actor.scope,[k]:'another'}})),
    member('operator'),member('operator','read',{...member('operator').scope,record:'another'}),
]){
    assert.equal((await turn(other)(query,[a,b])).hits,0);
    assert.equal((await turn()(query,[a,b])).hits,0);
}
for(const destination of ['docker','remote','browser'])
    assert.equal((await turn(actor,destination)(query,[a,b])).hits,0);
index.clear();
assert.equal((await turn()(query,[a,b])).hits,0);
for(const invalid of [undefined,[],[[1,2]],[new Float32Array(1),new Float32Array(2)],
    [new Float32Array([1,0]),new Float32Array([NaN,0])],[new Float32Array([1,0]),new Float32Array(2)]]){
    const corrupt=createEmbeddingIndex({...adapter,encode:async()=>invalid});
    const r=await corrupt.turn(actor,'browser',signal)(query,[a]);
    assert.equal(r.status,invalid?'invalid':'unavailable');
    assert.equal(r.scores,undefined);
}
for(const change of ['cancel','clear','recipient','encoder']){
    const who=structuredClone(actor),abort=new AbortController();
    const delayed={...adapter,async encode(texts){
        if(change==='cancel')abort.abort();
        if(change==='clear')cache.clear();
        if(change==='recipient')who.actor.id='next';
        if(change==='encoder')delayed.revision='v3';
        return adapter.encode(texts);
    }};
    const cache=createEmbeddingIndex(delayed);
    await assert.rejects(cache.turn(who,'browser',abort.signal)(query,[a]));
}
const reference={...a,kind:'knowledge',matches:()=>true,qualifiers:[],
    authorize:async()=>allowed,source:{read:async()=>allowed?{kind:'fact',text:'Authorized'}:null}};
let allowed=true;
const knowledge={recipient:actor,destination:'browser',skills:[],catalog:async()=>[reference],embeddings:index};
const ask=()=>discoverKnowledge(knowledge,query,false,signal);
assert(await ask());
const before=calls.length;
allowed=false;
assert.equal(await ask(),null);
assert.equal(calls.length,before);
allowed=true;
const retained=await ask();
assert(retained);
assert.deepEqual(calls.at(-1),[query,a.appliesWhen]);
allowed=false;
assert.equal(await retained.source.read(actor,'browser',signal),null);
allowed=true;
assert(await ask());
assert.deepEqual(calls.at(-1),[query,a.appliesWhen]);
// Permission lookup failure must evict the cache even if the grant returns later.
for(const stage of ['catalog','authorize','source']){
    const fault=async()=>{throw Error('authority unavailable');};
    const card=stage==='source'?{...reference,source:{read:fault}}:{...reference,authorize:fault};
    const failed={...knowledge,catalog:stage==='catalog'?fault:async()=>[card]};
    await assert.rejects(async()=>{
        const result=await discoverKnowledge(failed,query,false,signal);
        await result?.source.read(actor,'browser',signal);
    },/authority unavailable/);
    assert(await ask());
    assert.deepEqual(calls.at(-1),[query,a.appliesWhen],stage);
}
for(const [status,encode] of [
    ['unavailable',async()=>undefined],
    ['invalid',async()=>[new Float32Array([1,0])]],
    ['ready',async texts=>texts.map((_,i)=>new Float32Array(i?[1,0]:[0,1]))],
]){
    const reports=[];
    const options={...knowledge,embeddings:createEmbeddingIndex({...adapter,encode}),onEmbedding:r=>reports.push(r)};
    assert.equal(await discoverKnowledge(options,query,false,signal),null);
    assert(await discoverKnowledge(options,a.appliesWhen,false,signal));
    assert.deepEqual(reports.map(r=>r.status),[status,status]);
    assert.deepEqual(reports[0].scores,status==='ready'?[0]:undefined);
}
await assert.rejects(openNativeMiniLM({encoder:new Uint8Array(2)}),/asset size/);
console.log('Embedding cache, scope, partial coverage, authority, malformed rows, abort and encoder invalidation passed.');
