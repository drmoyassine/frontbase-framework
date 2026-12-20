// Sprint 3D. The workspace supplies permissions and a real routing baseline.
import {workspace} from '../frontagent-workspace/workspace.mjs';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {hostFor} from '../frontagent-capabilities/operators.test.mjs';
import {resolve} from './policy.mjs';
import {pilot} from './bank.mjs';
import {tuning} from './tuning.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

// The synthetic app's column names are defined before processing a request.
const schema={
    pilot:{4:'code',5:'format',7:'code',10:'capacity',11:'capacity'},
    tune:{8:'code',9:'version',10:'color',11:'zone',13:'size',14:'rate',15:'capacity',20:'capacity',21:'capacity',22:'capacity',23:'capacity'}
};
export const right=(answer,expected)=>String(answer??'').trim().replace(/\.$/,'').toLowerCase()===String(expected).toLowerCase();
export async function prepare(cases,extended={}){
    const {registry}=await workspace(8);
    const signals=new AbortController();
    const out=[];
    for(const row of cases){
        const {id,query,info:table,prompt}=row;
        const [,bank,idx]=/^([a-z]+)(\d+)$/.exec(id);
        const field=(schema[bank]??extended[bank])[idx];
        assert.equal(!!table,!!field,id);
        const host={field,valid:()=>!signals.signal.aborted,forRows:rows=>hostFor({rows},Number(idx))};
        const opts={query:prompt,profile:registry.profile,tools:registry.tools,signal:signals.signal,
            scope:'local',current:host.valid,read:async()=>assert.fail('no model-directed reads')};
        const start=performance.now();
        const base=await routeWorkspaceTurn(opts);
        const elapsed=performance.now()-start;
        out.push({row,elapsed,input:{query,host,table,base}});
    }
    return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    const inputs=await prepare([...pilot,...tuning]);
    for(const v of [1,2]){
        const failed=inputs.filter(({row,input})=>!right(resolve(input,v).value,row.expected));
        console.log('revision',v,inputs.length-failed.length,'/',inputs.length,failed.map(x=>x.row.id));
    }
}
