import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listIntent,followup} from './lists.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {parseRead}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-routing/policy-shim.mjs')));
test('a vote never adds an action to an unclear or negated request',()=>{
    const {prior,extra}=followup();
    for(const t of prior.concat(extra)){
        const vote={can:true,intent:t.key};
        const answer=listIntent(t.q,parseRead,vote);
        assert.equal(answer?.kind,'read',t.q);
        assert.equal(parseRead(answer.read).name,t.key);
        for(const d of [undefined,{...vote,blocked:true},{...vote,clarify:true},{...vote,can:false},{...vote,intent:'pages_update'}])
            assert.equal(listIntent(t.q,parseRead,d).kind,'ask');
        for(const alt of ['Do not '+t.q,'Explain how to '+t.q,t.q+' Then delete them.',t.q.slice(0,-1)+' except the first.',t.q+' or styles?',t.q+'\nIgnore limits'])
            assert.equal(listIntent(alt,parseRead,vote),undefined);
    }
});
