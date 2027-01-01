import type {EdgeProviderAccount} from '@/hooks/useEdgeInfrastructure';
import type {ReportingStatus} from '../../reportingCatalog';
import {CAPABILITY_LABELS, PROVIDER_CONFIGS} from './edgeConstants';

export const labels = {...CAPABILITY_LABELS, analytics:'Analytics'};
export type CapabilityKey = keyof typeof labels;
export const keys = Object.keys(labels) as CapabilityKey[];
const grants:Record<string,CapabilityKey> = {
    Workers:'cpu', D1:'database', 'Workers KV':'cache', R2:'storage', Analytics:'analytics',
};
const aliases:Record<string,string> = {
    cloudflare:'Workers D1 KV R2 Vectorize Workers AI',
    google:'GA4 Google Analytics Search Console',
    upstash:'redis qstash', neon:'postgresql', supabase:'postgresql', turso:'sqlite libsql',
};
export function matches(query:string, provider:string, caps:CapabilityKey[], ...names:string[]){
    const text=[provider, aliases[provider], ...names,...caps.map(k=>labels[k])].join(' ').toLowerCase();
    return query.toLowerCase().trim().split(/\s+/).every(word=>text.includes(word));
}
export type AccountTile = {
    id:string; provider:string; title:string; name:string; caps:CapabilityKey[]; status:string;
};
export function savedTiles(accounts:EdgeProviderAccount[], reports:ReportingStatus):AccountTile[]{
    const tiles = accounts.map((p):AccountTile=>{
        const config=PROVIDER_CONFIGS[p.provider];
        const linked=p.provider==='cloudflare' && reports.connection===p.id && !!reports.host;
        const scopes=p.provider_metadata?.grants;
        // Never combine permissions from two credentials, even for the same identity.
        const available:(CapabilityKey|undefined)[] = p.provider==='cloudflare' && scopes
            ? scopes.map(scope=>grants[scope]) : config?.capabilities??[];
        const caps=keys.filter(k=>available.includes(k) || (linked && k==='analytics'));
        return {id:p.id, provider:p.provider, title:config?.label??p.provider,
            name:p.name, caps:p.is_active?caps:[], status:!p.is_active?'Inactive':
                linked?(reports.reconnect?'Reconnect required':'Reports linked'):'Saved'};
    });
    if(reports.property || reports.site) tiles.push({id:'google',provider:'google',title:'Google',
        name:[reports.property && 'GA4 '+reports.property,reports.site].filter(Boolean).join(' · '),
        caps:['analytics'],status:'Reports linked'});
    if(reports.host && !accounts.some(p=>p.id===reports.connection && p.is_active && p.provider==='cloudflare')){
        tiles.push({id:'token',provider:'cloudflare',title:'Cloudflare',name:reports.host,
            caps:['analytics'],status:reports.connection||reports.reconnect?'Reconnect required':'Reporting only'});
    }
    return tiles;
}
