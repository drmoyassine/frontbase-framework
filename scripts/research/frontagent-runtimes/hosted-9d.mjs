// Authenticated application chat with a disposable database, plus a separate
// remote adapter capture. Inference is intercepted. Never send user data.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {freemem} from 'node:os';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {cases,fixture} from './audit-9a.mjs';
import {root} from './bank.mjs';
import {stream} from '../../../packages/backend/test/discovery-cases.mjs';
import {runHostedWorkspaceHarness} from '../../../packages/backend/dist/api/routes/workspace-harness.js';
import {chooseGuidance,createEmbeddingIndex,openNativeMiniLM,guidanceSubject} from '../../../packages/agent/dist/control-plane/index.js';
const media=process.argv[2];
const native=createRequire(new URL('../../../packages/liteparse/package.json',import.meta.url));
const browser=createRequire(new URL('../../../packages/console/package.json',import.meta.url));
const ids=process.env.FB_AUDIT_BANK.split(',').map(Number);
let floor=Infinity;
const guard=()=>{floor=Math.min(floor,Math.floor(freemem()/1048576));assert(floor>=2220);};
guard();
const adapter=await openNativeMiniLM({runtime:native('onnxruntime-node'),Tokenizer:browser('@huggingface/tokenizers').Tokenizer,
    encoder:readFileSync(join(media,'model_int8.onnx')),tokenizer:readFileSync(join(media,'tokenizer.json')),threads:6});
let active,selected,mode='allow',report,encoded=0;
const index=createEmbeddingIndex({...adapter,async encode(texts,signal){
    guard();
    encoded+=texts.length;
    return adapter.encode(texts,signal);
}});
const resolve=async({destination})=>{
    const {current,old}=f.rows[active][destination];
    const recipient=structuredClone(f.recipient);
    if(mode==='tenant')recipient.scope.tenant='another';
    if(mode==='account')recipient.actor.id='another';
    if(mode==='revision')recipient.agent.revision='stale';
    return {recipient,destination:mode==='destination'?'invalid':destination,embeddings:index,
        skills:[f.skill],catalog:async()=>mode==='stale'?[old,current[1]]:current,
        onEmbedding:r=>{report=r;},onUse:x=>{selected=x.topic;}};
};
const f=await fixture({discovery:resolve});
const {host,auth,send}=f.app;
await f.app.ok('/api/pages/',{name:'Grove',title:'Grove',slug:'grove'},auth);
async function chat(q,destination){
    const messages=[{role:'user',content:'PRIVATE_MARKER'},{role:'assistant',content:'Earlier private'},{role:'user',content:q}];
    const before=host.requests.length;
    const result=destination==='docker'?await send(root+'chat',{model:'qwen3.5-0.8b',source:'binding:local-edge',harness:true,messages},auth):
        await runHostedWorkspaceHarness({
            request:new Request('https://app.example.test/audit'),modelId:'fixture',
            inferenceDestination:'remote',toolCalling:true,messages,
            identity:{owner:'primary',tenant:'fixture',model:'fixture',source:'fixture'},
            dispatch:async req=>send(new URL(req.url).pathname,req.method==='POST'?(req.body?await req.json():{}):null,
                {...auth,'x-frontbase-routing-tag':req.headers.get('x-frontbase-routing-tag')??''}),
            discovery:()=>resolve({destination}),complete:async(url,init)=>{
                host.requests.push(await new Request(url,init).json());
                return stream();
            },
        });
    const response=await result.text();
    const inputs=host.requests.slice(before);
    return {status:result.status,response,inputs};
}
const rows=[];
try{
    active=ids[0];
    const path=root+'profile?guidance=1';
    const headers={...auth,'x-frontbase-routing-tag':f.registry.routingTag};
    const read=async(extra={})=>send(path,null,{...headers,...extra});
    const ok=await read();
    assert.equal(ok.status,200);
    assert.match(ok.headers.get('cache-control'),/no-store/);
    const catalog=await ok.json();
    assert.equal(catalog.labels.length,2);
    assert.doesNotMatch(JSON.stringify(catalog),/Grant|Obsolete policy|Action:|When:/);
    assert.equal((await read({'x-frontbase-routing-tag':'old'})).status,403);
    assert.equal((await read({'x-frontbase-guidance-read':'bogus.0'})).status,403);
    assert.equal((await read({cookie:await host.login('secondary')})).status,403);
    for(const change of ['tenant','account','destination','revision','stale']){
        mode=change;
        const count=encoded;
        assert.equal((await read({'x-frontbase-guidance-read':catalog.pool+'.0'})).status,403,change);
        const rejected=await chat(cases(active)[0].q,'docker');
        assert.equal(rejected.status,403,change);
        assert.equal(rejected.inputs.length,0);
        assert.equal(encoded,count);
    }
    mode='allow';
    for(const destination of ['docker','remote'])for(const i of ids){
        active=i;
        const samples=cases(i);
        const cards=f.rows[i][destination].current;
        for(const [j,sample] of samples.entries()){
            if(j>5&&j!==16)continue;
            guard();
            report=undefined;
            selected=null;
            const result=await chat(sample.q,destination);
            const raw=JSON.stringify(result.inputs);
            assert.equal(result.status,200);
            const expected=j<4||j===16?cards[sample.index].topic:null;
            assert(report?.status==='ready',destination+' '+i+' '+j);
            const q=guidanceSubject(sample.q);
            const labels=cards.map(c=>c.appliesWhen);
            const lex=chooseGuidance(q,labels);
            const scores=report.scores;
            const first=scores[0]>scores[1]?0:1;
            // Reference policy for comparison only. Enforce the same qualifiers before counting a semantic match.
            const semantic=scores[first]>=0.45 && scores[first]-scores[1-first]>=0.08 &&
                cards[first].qualifiers.every(w=>q.toLowerCase().split(/[^a-z0-9]+/).includes(w))?first:-1;
            if(selected!==null)assert.equal(selected,expected,'Wrong source');
            assert.doesNotMatch(raw,/PRIVATE_MARKER|Earlier private|Obsolete policy/);
            if(j===16){
                assert.equal(result.inputs.length,0);
                assert.equal(selected,expected);
                assert(result.response.includes(sample.answer) && result.response.includes('Grove'),destination+' combined');
                assert(!result.response.includes(samples[1].answer));
            }else if(expected){
                assert.equal(result.inputs.length,1);
                assert(raw.includes(sample.answer));
                assert(!result.inputs[0].tools?.length);
                assert(!raw.includes(samples[1-sample.index].answer));
                assert(!raw.includes(labels[1-sample.index]));
            }else{
                assert.equal(result.inputs.length,0,'Ambiguous or mixed request reached provider');
                assert.match(result.response,/Which topic|separately/);
            }
            rows.push({destination,i,kind:sample.kind,expected,selected,lexical:cards[lex]?.topic??null,
                semantic:cards[semantic]?.topic??null,ms:+report.elapsedMs.toFixed(2)});
        }
    }
    console.log('9D hosted',JSON.stringify({ids,profile:f.digest,encoderRevision:adapter.revision,threadsConfigured:6,context:4096,minimumFreeMiB:floor,encoded,rows}));
}finally{await f.close();index.clear();await adapter.close();}
