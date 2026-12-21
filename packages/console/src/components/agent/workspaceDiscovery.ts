import { catalogNames } from './catalogNames';
import { noteSubjectRule, priceSubject } from './noteEvidence';
import { usableNote } from './personalNotes';
import { currentWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import { workspaceGrants } from '@frontbase/agent/control-plane';
import type { TurnQuery } from './miniLM';
import { LFM_TOOL_CUTOFF } from './system1Policy';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
// Experiments opt in through the benchmark. Keep the deployed policy as the default.
export type NotePolicy = { onConflict?:()=>void; format?:'before'|'brief'|'extract'; contentOnly?: boolean; candidates?: number; minimum?: number; index?:'index'|'hybrid'|'evidence'|'grounded'; observe?:(info:{pool:string[]})=>void };
export type Pick={category:string;name:string;description:string;localKey?:string;relevance?:number;write?:boolean;routingTag?:string};

const titleKey=(text:string)=>text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');

// An explicit title is an identity constraint. Never substitute a nearby
// embedding, a record from another collection, or the first duplicate.
function namedSource(term:string) {
    const match=/\b(?:saved\s+)?(page|view|component)\s+(?:(?:named|called|titled)\s+)?(?:"([^"]+)"|“([^”]+)”|'([^']+)'|‘([^’]+)’)/i.exec(term);
    const plain=match ?? /\b(?:saved\s+)?(page|view|component)\s+(?:named|called|titled)\s+([^\n]+?)\s*[.?!]?\s*$/i.exec(term);
    if (!plain) return;
    const kind=plain[1].toLowerCase();
    return {category:kind==='page'?'Saved pages':kind==='view'?'Saved views':'Components',
        name:titleKey(plain[2]??plain[3]??plain[4]??plain[5])};
}

// Ranking can span several awaits. Recheck selected records and grants at
// the point of use. Never substitute newly edited, unranked text.
export async function currentPicks(db: OfflineStore, items: Pick[], signal?: AbortSignal, settings?:WorkspaceAgentProfile) {
    signal?.throwIfAborted();
    const pages = items.some(item => item.category === 'Saved pages')
        ? await import('@/lib/offline-builder/drafts').then(({preparedPages})=>preparedPages(db,false)).catch(()=>[])
        : [];
    const views = items.some(item=>item.category==='Saved views')
        ? await loadCatalog(db,'Saved views').catch(()=>[]) : [];
    const grants = items.some(item=>item.category==='Tool'||item.category==='Skill')
        ? await loadCatalog(db,'Tools and skills',settings) : [];
    const valid = await Promise.all(items.map(async item => {
        if (item.category==='Tool'||item.category==='Skill') {
            return grants.some(row=>row.category===item.category && row.localKey===item.localKey &&
                row.name===item.name && row.description===item.description &&
                row.write===item.write && row.routingTag===item.routingTag);
        }
        if (item.category === 'Saved pages')
            return !!item.localKey && pages.filter(p=>titleKey(p.title||p.name)===titleKey(item.name)).length===1 &&
                pages.some(p => p.id === item.localKey &&
                (p.title || p.name) === item.name && (p.slug || '') === item.description);
        if (item.category === 'Notes') {
            if (!item.localKey) return false;
            const note = await db.get<{text:string}>('memory', item.localKey,'recall');
            return usableNote(note) && note.text === item.description;
        }
        if (item.category === 'Saved views') {
            if (!item.localKey?.startsWith('agent-view:') ||
                views.filter(row=>titleKey(row.name)===titleKey(item.name)).length!==1 ||
                !views.some(row=>row.localKey===item.localKey && row.name===item.name)) return false;
            const view = await db.getLocal<{title:string}>(item.localKey);
            return typeof view?.title === 'string' && view.title.slice(0,150) === item.name;
        }
        return item.category==='Components';
    }));
    signal?.throwIfAborted();
    if (currentWorkspaceOffline() !== db) throw new Error('Workspace changed during retrieval.');
    return items.filter((_,i) => valid[i]);
}

async function loadCatalog(db:OfflineStore,category:string,settings?:WorkspaceAgentProfile):Promise<Pick[]> {
    let options:Pick[]=[];

    if(category==='Components'){
        const {componentCategories}=await import('../builder/ComponentPalette');
        for(const group of Object.values(componentCategories))for(const row of group.components)
            if(row.section!=='separator')options.push({category,name:row.name,description:row.description??''});
    }else if(category==='Saved pages'){
        const {preparedPages}=await import('@/lib/offline-builder/drafts');
        options=(await preparedPages(db,false)).map(p=>({category,localKey:p.id,name:p.title||p.name,description:p.slug||''}));
    }else if(category==='Saved views'){
        options=(await db.listLocal<{title:string}>('agent-view:')).filter(r=>typeof r.value?.title==='string')
            .map(({key,value})=>({category,localKey:key,name:value.title.slice(0,150),description:'Saved view'}));
    }else if(category==='Notes'){
        options=(await db.list<{text:string}>('memory','recall')).filter(r=>usableNote(r.value))
            .map(({key,value},i)=>({category,localKey:key,name:'Note '+(i+1),description:value.text}));
    }else if(category==='Tools and skills'){
        // Offline grants must pass through the restricted turn-profile fallback.
        // The raw stored profile may still contain previously authorized writes.
        const profile=settings;
        if(!profile?.profile)return [];
        const enabled=profile.profile;
        options=[
            ...workspaceGrants(enabled.loop,enabled.tools,profile.tools).map(t=>({
                category:'Tool',localKey:t.name,name:t.name,description:t.description,write:t.write,routingTag:profile.routingTag})),
            ...profile.skills.filter(t=>enabled.loop?.skillMode!=='off' && enabled.skills.includes(t.id)).map(t=>({
                category:'Skill',localKey:t.id,name:t.name,description:t.description,routingTag:profile.routingTag})),
        ];
    }
    return options;
}

export async function searchWorkspace(db:OfflineStore,term:string,category:string,semantic:boolean,settings?:WorkspaceAgentProfile,signal?:AbortSignal,
    refresh?:()=>Promise<WorkspaceAgentProfile>) {
    const options=await loadCatalog(db,category,settings);
    if (currentWorkspaceOffline()!==db) throw Error('Workspace changed during retrieval.');
    const results=await rankCatalog(db,term,options,semantic,signal);
    signal?.throwIfAborted();
    const live=category==='Tools and skills' && refresh ? await refresh() : settings;
    return currentPicks(db,results,signal,live);
}

// Personal references never enter the public catalog cache. A prepared
// private note index has a separate, opt-in encrypted cache.
export async function discoverReferences(db:OfflineStore,term:string,sections:string[],semantic:boolean,signal:AbortSignal,turn:TurnQuery={text:term},notes?:NotePolicy) {
    signal.throwIfAborted();
    const exact=namedSource(term);
    if (exact) {
        if (!exact.name || !sections.includes(exact.category)) return [];
        const rows=await loadCatalog(db,exact.category).catch(()=>[]);
        const hits=rows.filter(row=>titleKey(row.name)===exact.name);
        return currentPicks(db,hits.length===1 ? hits : [],signal);
    }
    const priceCheck=priceSubject(term)?noteSubjectRule(term):undefined;
    const ranked:Pick[]=[];
    const privateRows:Pick[]=[];
    const publicRows:Pick[]=[];
    for (const section of sections) {
        signal.throwIfAborted();
        const rows=await loadCatalog(db,section).catch(()=>[]);
        if(currentWorkspaceOffline()!==db)throw Error('Workspace changed during retrieval.');
        if(section==='Notes' && notes?.index && semantic && import.meta.env.VITE_DEPLOYMENT_MODE !== 'cloud'){
            const {lookupNotes}=await import('./privateNoteIndex');
            const hits=await lookupNotes(db,term,rows,signal,turn,notes.index,notes.observe,false,notes.onConflict);
            ranked.push(...(hits??await rankCatalog(db,term,rows,false,signal,turn,{contentOnly:true})));
        }else if(section==='Notes' && priceCheck){
            // Keep non-price notes out of the embedding batch and the prompt.
            privateRows.push(...rows.filter(row=>priceCheck(row.description.slice(0,120))));
        }else (section==='Components'?publicRows:privateRows).push(...rows);
    }
    for (const rows of [privateRows,publicRows]) {
        signal.throwIfAborted();
        if(rows.length)ranked.push(...await rankCatalog(db,term,rows,semantic,signal,turn,notes));
    }
    const live=await currentPicks(db,ranked.sort((a,b)=>(b.relevance??0)-(a.relevance??0)),signal);
    return live.filter((row,i)=>live.slice(0,i).filter(r=>r.category===row.category).length<2);
}

async function rankCatalog(db:OfflineStore,term:string,options:Pick[],semantic:boolean,signal?:AbortSignal,turn:TurnQuery={text:term},notes?:NotePolicy):Promise<Pick[]> {
    const words=(term.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(word=>!signal || (word.length>2 && !["the","and","how","you","for","can","from","are","this","that"].includes(word)));
    // Numbered note labels are display metadata. Their position changes
    // after every insertion or deletion and must not affect similarity.
    const bodyOnly=(row:Pick)=>row.category==='Notes' && (notes?.contentOnly ?? true);
    const match=(item:Pick)=>{
        const text=(bodyOnly(item) ? item.description : item.name+' '+item.description).toLowerCase();
        return words.filter(w=>text.includes(w)).length;
    };
    if(signal && !words.length)return [];
    // Assign deterministic keys before preselection. A different question or
    // catalog order must not invalidate a matching component's stored vector.
    const names=catalogNames(options);
    const all=options.map((row,index)=>{
        // A generated slug repeats the title and supplies no new evidence.
        // Preserve distinct user-defined slugs for lookup.
        const page=row.category==='Saved pages';
        const slug=titleKey(row.description).replace(/[-_]+/g,' ');
        const description=page ? 'Saved page'+(!slug || slug===titleKey(row.name)?'':' '+row.description) : row.description;
        const key={name:names[index],description:description.slice(0,200),
            ...(bodyOnly(row) ? {contentOnly:true} : {})};
        return {row,key,hits:match(row)};
    });
    const candidates=[...all].sort((a,b)=>b.hits-a.hits);
    const lexical=()=>candidates.filter(c=>!term.trim()||c.hits).slice(0,8)
        .map(({row,hits})=>({...row,relevance:0.44*hits/Math.max(1,words.length)}));
    if(!semantic||!term.trim()||!all.length)return lexical();
    const privateText=options.some(row=>['Notes','Saved pages','Saved views'].includes(row.category));
    const group=privateText?'private':'discovery';
    const encoder=import.meta.env.VITE_DEPLOYMENT_MODE !== 'cloud' ? await import('./miniLM') : undefined;
    if(!encoder)return lexical();
    const found:Pick[]=[];
    // Bound work on the chat path, leaving exhaustive search to the manual panel.
    // Notes can use spare room in the same private batch. Keep 24 slots per
    // other populated source and cap the entire worker request at 80.
    const reserved = (category:string) => Math.min(24,options.filter(row=>row.category===category).length);
    const noteLimit = notes?.candidates === undefined ? 24
        : Math.min(notes.candidates, 80 - reserved('Saved pages') - reserved('Saved views'));
    const seen=new Map<string,number>();
    const pool=signal ? candidates.filter(({row})=>{
        const count=seen.get(row.category)??0;
        seen.set(row.category,count+1);
        if (row.category==='Notes') return count<noteLimit;
        return count<(privateText?24:80);
    }).slice(0,80) : all;
    if(privateText) notes?.observe?.({pool:pool.map(c=>c.row.localKey??'')});
    for(let i=0;i<pool.length;i+=80){
        signal?.throwIfAborted();
        if(currentWorkspaceOffline()!==db)throw Error('Workspace changed during retrieval.');
        const batch=pool.slice(i,i+80);
        const keys=batch.map(c=>c.key);
        const limit=AbortSignal.timeout(signal ? 4000 : 30000);
        const advice=await encoder.adviseWorkspaceTurn(term,keys,signal?AbortSignal.any([signal,limit]):limit,group,undefined,turn);
        signal?.throwIfAborted();
        if(!advice)return lexical();
        // The worker scores every live candidate, including uncached entries.
        // Eight SQL neighbors do not prove the whole batch is indexed.
        const scores=new Map(advice.ranking.map(hit=>[hit.name,hit.similarity]));
        for(const {row,key} of batch){
            const relevance=scores.get(key.name);
            const cutoff=row.category==='Notes' ? (notes?.minimum ?? 0.45) : LFM_TOOL_CUTOFF;
            if(relevance!==undefined && Number.isFinite(relevance) && (!signal||relevance>=cutoff))
                found.push({...row,relevance});
        }
    }
    if(currentWorkspaceOffline()!==db)throw Error('Workspace changed during retrieval.');
    const ordered=found.sort((a,b)=>(b.relevance??0)-(a.relevance??0));
    return signal ? ordered : ordered.slice(0,8);
}
