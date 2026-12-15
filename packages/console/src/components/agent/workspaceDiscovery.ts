import { currentWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
export type Pick={category:string;name:string;description:string;localKey?:string};

// Ranking can span several awaits. Recheck only selected private records at
// the point of use. Never substitute newly edited, unranked text.
export async function currentPicks(db: OfflineStore, items: Pick[], signal?: AbortSignal) {
    signal?.throwIfAborted();
    const valid = await Promise.all(items.map(async item => {
        if (item.category === 'Notes') {
            if (!item.localKey) return false;
            const note = await db.get<{text:string}>('memory', item.localKey);
            return note?.text === item.description;
        }
        if (item.category === 'Saved views') {
            if (!item.localKey?.startsWith('agent-view:')) return false;
            const view = await db.getLocal<{title:string}>(item.localKey);
            return typeof view?.title === 'string' && view.title.slice(0,150) === item.name;
        }
        return true;
    }));
    signal?.throwIfAborted();
    if (currentWorkspaceOffline() !== db) throw new Error('Workspace changed during retrieval.');
    return items.filter((_,i) => valid[i]);
}

export async function searchWorkspace(db:OfflineStore,term:string,category:string,semantic:boolean,settings?:WorkspaceAgentProfile,signal?:AbortSignal) {
    let options:Pick[]=[];
    const profile=settings??await db.getLocal<WorkspaceAgentProfile>('workspace-profile');
    if(category==='Components'){
        const {componentCategories}=await import('../builder/ComponentPalette');
        for(const group of Object.values(componentCategories))for(const row of group.components)
            if(row.section!=='separator')options.push({category,name:row.name,description:row.description??''});
    }else if(category==='Saved pages'){
        const {preparedPages}=await import('@/lib/offline-builder/drafts');
        options=(await preparedPages(db,false)).map(p=>({category,name:p.title||p.name,description:p.slug||''}));
    }else if(category==='Saved views'){
        options=(await db.listLocal<{title:string}>('agent-view:')).filter(r=>typeof r.value?.title==='string')
            .map(({key,value})=>({category,localKey:key,name:value.title.slice(0,150),description:'Saved view'}));
    }else if(category==='Notes'){
        options=(await db.list<{text:string}>('memory')).filter(r=>typeof r.value?.text==='string')
            .map(({key,value},i)=>({category,localKey:key,name:'Note '+(i+1),description:value.text}));
    }else if(profile?.profile){
        const enabled=profile.profile;
        options=[
            ...profile.tools.filter(t=>enabled.tools.includes(t.name)).map(t=>({category:'Tool',name:t.name,description:t.description})),
            ...profile.skills.filter(t=>enabled.skills.includes(t.id)).map(t=>({category:'Skill',name:t.name,description:t.description})),
        ];
    }
    const words=(term.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(word=>!signal || (word.length>2 && !["the","and","how","you","for","can","from","are","this","that"].includes(word)));
    const match=(item:Pick)=>words.filter(w=>(item.name+' '+item.description).toLowerCase().includes(w)).length;
    if(signal && !words.length)return [];
    const candidates=[...options].sort((a,b)=>match(b)-match(a));
    if(!semantic||!term.trim()||!candidates.length)return candidates.filter(c=>!term.trim()||match(c)).slice(0,8);
    // Match the device chat build gate. Vite emits worker assets before
    // Rollup removes the unused single-site history panel in the cloud edition.
    const encoder=import.meta.env.VITE_DEPLOYMENT_MODE !== 'cloud' ? await import('./miniLM') : undefined;
    if(!encoder)return candidates.filter(match).slice(0,8);
    const {adviseWorkspaceTurn,catalogDigest}=encoder;
    // The catalog is descriptive. A search cannot execute a tool or extend a grant.
    const found:Array<{row:Pick;score:number}>=[];
    for(let i=0;i<(signal ? Math.min(32,candidates.length) : candidates.length);i+=32){
        // Keep embedding IDs stable across queries and only sort when falling back to text search.
        signal?.throwIfAborted();
        const rows=(signal ? candidates : options).slice(i,i+32);
        const keys=rows.map((row,j)=>({name:row.name.slice(0,150)+' '+(i+j),description:row.description.slice(0,200)}));
        const privateText=category==='Notes'||category==='Saved pages'||category==='Saved views';
        const group=privateText?'private':'discovery';
        const limit=AbortSignal.timeout(signal ? 4000 : 30000);
        const advice=await adviseWorkspaceTurn(term,keys,signal?AbortSignal.any([signal,limit]):limit,group);
        if(!advice)return candidates.filter(match).slice(0,8);
        if(!privateText&&advice.persisted){
            const digests=await Promise.all(keys.map(tool=>catalogDigest(group,tool)));
            const hits=await db.nearest(advice.persisted.query,digests,8);
            for(const hit of hits)found.push({row:rows[digests.indexOf(hit.digest)],score:hit.similarity});
        }else for(const hit of advice.ranking)found.push({row:rows[keys.findIndex(k=>k.name===hit.name)],score:hit.similarity});
    }
    return found.filter(hit=>hit.row && (!signal || hit.score>=0.45)).sort((a,b)=>b.score-a.score).slice(0,8).map(r=>r.row);
}
