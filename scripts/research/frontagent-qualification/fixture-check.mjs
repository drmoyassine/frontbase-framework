// Regression diagnostic only. Replay a direct read through production formatRead with each fixture.
// The tooling error is retained in regression scores and never touches the holdout.
import {readFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import {regA} from './math.mjs';
const file=pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/frontagent-catalog-benchmark.mjs')).href;
const format=readFileSync(resolve(process.env.SOURCE_ROOT??'.','packages/console/src/components/agent/system1Read.ts'),'utf8');
const js=stripTypeScriptTypes(format.slice(format.indexOf('function unreadable()'),format.indexOf('export async function tryWorkspaceRead')));
const render=Function(js+'\nreturn formatRead;')();
const original=await import(file);
registerHooks({load(url,ctx,next){
    if(url===file+'?original3a'){
        const text=readFileSync(new URL(file),'utf8');
        return {format:'module',shortCircuit:true,source:text.replace('const match = reads.some(','const match = readCases(true).some(')};
    }
    return next(url,ctx);
}});
const fixture=await import(file+'?original3a');
const question=regA.find(item=>item.id==='read5');
const {parseRead}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','packages/console/src/components/agent/system1Requests.ts')));
const read=parseRead(question.q);
assert.deepEqual(read,{name:question.key,...question.args});
const body={name:read.name,args:question.args};
assert.throws(()=>render(read,original.fixtureResult(body,true).result),/readable result/);
assert.equal(render(read,fixture.fixtureResult(body,true).result),'Cedar Workshop');
for(const model of ['nano','mini','vision','qwen']){
    const f=resolve(process.env.Q_LAB,model+'.jsonl');
    const data=existsSync(f)?readFileSync(f,'utf8'):existsSync(f+'.gz')?gunzipSync(readFileSync(f+'.gz')).toString():'';
    const record=data.split('\n').find(row=>row.includes('"sig":"regA/read5"'));
    if(record){
        const r=JSON.parse(record).rows[0];
        assert.deepEqual(r.direct,body);
        assert.deepEqual(r.sent,[body]);
        assert.equal(r.passes.length,0);
        assert.match(r.error,/readable result/);
        console.log('Confirmed exact request without generation',model);
    }
}
console.log('Combined fixture rejected read5. Separate standard 3A fixture returned the expected title.');
