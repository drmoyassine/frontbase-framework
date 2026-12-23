// Verify the documented handoff against isolated local package installs.
// Do not resolve any imports from the repository's own workspace.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const dir=resolve(process.argv[2]);
const example=readFileSync(new URL('../../../docs/guides/frontagent-handoff.md',import.meta.url),'utf8').replaceAll('\r\n','\n').split('```js\n')[1].split('\n```')[0];
for(const [folder,pkg] of [['agent-consumer','agent'],['consumer','frontbase']]){
    const name='@frontbase-framework/'+pkg, cwd=join(dir,folder);
    assert(existsSync(join(cwd,'node_modules',name,'package.json')));
    const code=example.replace('@frontbase-framework/agent/control-plane',
        name+(pkg==='agent'?'':'/agent')+'/control-plane');
    execFileSync(process.execPath,['--input-type=module','-e',code+`
        import assert from 'node:assert/strict'
        assert.equal(profile.systemPrompt,draft.value.systemPrompt)
        assert.deepEqual(tools,authorized)
        assert.deepEqual(workspaceGrants(profile.loop, profile.tools, []),[])
        assert.deepEqual(workspaceGrants(profile.loop, profile.tools, [...authorized,...authorized]),[])
        assert.deepEqual(workspaceGrants(profile.loop, profile.tools, [{...authorized[0],write:true}]),[])
        assert.deepEqual(workspaceGrants({mode:'direct'}, profile.tools, authorized),[])
    `],{cwd,windowsHide:true});
    console.log('PASS handoff and grant boundaries',name);
}
