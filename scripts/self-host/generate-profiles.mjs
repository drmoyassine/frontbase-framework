// Docker's CPU-only base has no Node dependency. Generate the closed shell
// allowlist from the same immutable artifact registry used by offline media.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {generationProfiles} from '../../packages/agent/dist/model-registry.js';

export function selection() {
    const lines=['# BEGIN pinned profiles','case "${FRONTAGENT_PROFILE:-qwen}" in'];
    const assign=(key,value)=>{
        if(!/^[A-Za-z0-9_:/.-]+$/.test(value))throw Error('Invalid model literal');
        lines.push('        '+key+'='+value);
    };
    for(const profile of generationProfiles){
        lines.push('    '+profile.id+')');
        assign('alias',profile.alias);
        for(const [id,asset] of [['model',profile.decoder],['projector',profile.projector]]){
            if(!asset)continue;
            assign(id,'/models/'+asset.name);
            assign(id+'_url',asset.upstreamUrl);
            assign(id+'_hash',asset.sha256);
        }
        lines.push('        ;;');
    }
    lines.push('    *) echo "Unsupported FRONTAGENT_PROFILE" >&2; exit 1 ;;','esac','# END pinned profiles');
    return lines.join('\n');
}
const path=fileURLToPath(new URL('./start-frontagent.sh',import.meta.url));
const src=readFileSync(path,'utf8').replaceAll('\r','');
const region=/# BEGIN pinned profiles[\s\S]*?# END pinned profiles/;
if(!region.test(src))throw Error('Missing profile region');
const next=src.replace(region,()=>selection());
if(src!==next){
    if(process.argv[2]!=='--write')throw Error('Stale Docker profile list. Regenerate with --write.');
    writeFileSync(path,next);
}
