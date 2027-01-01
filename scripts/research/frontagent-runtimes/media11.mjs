// Fetch only immutable public stock assets on the opt-in benchmark runner.
// Nothing here distributes model media in a build, cache or result.
import {pinnedArtifacts} from '../../../packages/agent/dist/model-registry.js';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream,statSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
for(const a of pinnedArtifacts.filter(a=>a.key!=='qwen-projector')){
    const dest=join(process.env.FB_AUDIT_MEDIA,a.name);
    assert(/^https:\/\/huggingface\.co\/[^?]+\/resolve\/[a-f0-9]{40}\//.test(a.upstreamUrl));
    if(process.argv.includes('--fetch')){
        assert.equal(process.env.GITHUB_ACTIONS,'true');
        execFileSync('curl',['--proto','=https','-fsSL','--retry','3','--max-time','180','-o',dest,a.upstreamUrl],{stdio:'inherit'});
    }
    assert.equal(statSync(dest).size,a.bytes,a.name);
    const digest=createHash('sha256');
    for await(const chunk of createReadStream(dest))digest.update(chunk);
    assert.equal(digest.digest('hex'),a.sha256,a.name);
    console.log('Verified',a.name,a.sha256);
}
