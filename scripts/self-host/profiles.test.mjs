import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {generationProfiles} from '../../packages/agent/dist/model-registry.js';
import './generate-profiles.mjs';
const sh=readFileSync(new URL('./start-frontagent.sh',import.meta.url),'utf8');
const compose=readFileSync(new URL('../../docker-compose.yml',import.meta.url),'utf8');
test('one release profile drives Compose identity, decoder and optional projector',()=>{
    assert.equal(compose.split('FRONTAGENT_PROFILE: ${FRONTAGENT_PROFILE:-qwen}').length,3);
    assert.match(sh,/FRONTAGENT_OFFLINE/);
    assert.match(sh,/--alias "\$alias"/);
    for(const p of generationProfiles){
        const arm=sh.split('    '+p.id+')')[1].split(';;')[0];
        assert(arm.includes('alias='+p.alias));
        assert(arm.includes('model_hash='+p.decoder.sha256));
        assert.equal(arm.includes('projector_hash='),!!p.projector);
        if(p.projector)assert(arm.includes('projector_hash='+p.projector.sha256));
    }
    assert(sh.indexOf('Unsupported FRONTAGENT_PROFILE')<sh.indexOf('ensure_model "$model"'));
    assert(sh.indexOf('Selected profile has no projector')<sh.indexOf('ensure_model "$model"'));
});
