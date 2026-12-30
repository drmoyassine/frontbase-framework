import assert from 'node:assert/strict';
import test from 'node:test';
import {generationProfiles,decisionProfile,pinnedArtifacts,stockProfile,importStockManifest} from '../dist/model-registry.js';
import {browserModels} from '../dist/browser-models.js';
import {mediaFiles} from '../../../scripts/self-host/model-media.mjs';
test('Stock IDs survive immutable manifest import on a fresh device',()=>{
    assert.deepEqual(generationProfiles.map(p=>p.id),['nano','mini','vision','qwen']);
    assert.deepEqual(mediaFiles,pinnedArtifacts);
    assert.equal(new Set(mediaFiles.map(f=>f.sha256)).size,8);
    for(const pin of [...generationProfiles,decisionProfile]){
        assert.equal(importStockManifest(JSON.stringify(pin)),pin);
        assert(Object.isFrozen(pin));
        for(const override of [{version:2},{tool:'untrusted'},{role:'admin'},{id:'unknown'},{decoder:null}]){
            assert.throws(()=>importStockManifest(JSON.stringify({...pin,...override})));
        }
    }
    for(const base of browserModels){
        const p=stockProfile(base.id);
        assert.equal(p.model,base.model);
        assert.equal(p.decoder.upstreamUrl,base.upstreamUrl);
        assert.equal(p.projector?.upstreamUrl,base.projectorUpstreamUrl);
        for(const override of [{sha256:'0'.repeat(64)},{bytes:base.bytes+1},{upstreamUrl:'file:///private'}]){
            assert.throws(()=>importStockManifest(JSON.stringify({...p,decoder:{...p.decoder,...override}})));
        }
        assert.throws(()=>importStockManifest(JSON.stringify({...p,projector:stockProfile(base.id==='vision'?'qwen':'vision').projector})));
    }
    assert.throws(()=>stockProfile('__proto__'));
    assert.throws(()=>importStockManifest(' '.repeat(16385)));
});
