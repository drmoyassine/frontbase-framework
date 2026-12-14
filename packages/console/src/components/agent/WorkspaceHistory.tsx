import { useEffect, useRef, useState } from 'react';
import { workspaceChange, openWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

type Line={id:string; role:'user'|'assistant'; content:string};
type Conversation={model:string;time:number;messages:Line[]};
type Note={text:string;time:number};
type Pick={category:string;name:string;description:string};
interface Props {
    model:string; messages:Line[]; busy:boolean; semantic:boolean;
    settings?:WorkspaceAgentProfile; restore:(messages:Line[])=>void;
    insert:(text:string)=>void;
}
// Closing and reopening the panel must not re-save an old turn over a newer
// synced version. Each completed turn supplies a new immutable message array.
const recorded=new WeakSet<Line[]>();
const preview=(text:string)=>text.trim().replace(/\s+/g,' ').slice(0,90);
const fail=(e:unknown)=>e instanceof Error?e.message:'Offline data unavailable.';
const valid=(line:Line)=>line && (line.role==='user'||line.role==='assistant') &&
    typeof line.id==='string' && typeof line.content==='string';

async function search(db:OfflineStore,term:string,category:string,semantic:boolean,settings?:WorkspaceAgentProfile) {
    let options:Pick[]=[];
    const profile=settings??await db.getLocal<WorkspaceAgentProfile>('workspace-profile');
    if(category==='Components'){
        const {componentCategories}=await import('../builder/ComponentPalette');
        for(const group of Object.values(componentCategories))for(const row of group.components)
            if(row.section!=='separator')options.push({category,name:row.name,description:row.description??''});
    }else if(category==='Saved pages'){
        const {preparedPages}=await import('@/lib/offline-builder/drafts');
        options=(await preparedPages(db,false)).map(p=>({category,name:p.title||p.name,description:p.slug||''}));
    }else if(category==='Notes'){
        options=(await db.list<Note>('memory')).filter(r=>typeof r.value?.text==='string')
            .map(({value},i)=>({category,name:'Note '+(i+1),description:value.text}));
    }else if(profile?.profile){
        const enabled=profile.profile;
        options=[
            ...profile.tools.filter(t=>enabled.tools.includes(t.name)).map(t=>({category:'Tool',name:t.name,description:t.description})),
            ...profile.skills.filter(t=>enabled.skills.includes(t.id)).map(t=>({category:'Skill',name:t.name,description:t.description})),
        ];
    }
    const words=term.toLowerCase().match(/[a-z0-9]+/g)??[];
    const match=(item:Pick)=>words.filter(w=>(item.name+' '+item.description).toLowerCase().includes(w)).length;
    const candidates=[...options].sort((a,b)=>match(b)-match(a));
    if(!semantic||!term.trim()||!candidates.length)return candidates.filter(c=>!term.trim()||match(c)).slice(0,8);
    // Match the device chat build gate. Vite emits worker assets before
    // Rollup removes the unused single-site history panel in the cloud edition.
    const encoder=import.meta.env.VITE_DEPLOYMENT_MODE !== 'cloud' ? await import('./miniLM') : undefined;
    if(!encoder)return candidates.filter(match).slice(0,8);
    const {adviseWorkspaceTurn,catalogDigest}=encoder;
    // The catalog is descriptive. A search cannot execute a tool or extend a grant.
    const found:Array<{row:Pick;score:number}>=[];
    for(let i=0;i<candidates.length;i+=32){
        // Keep embedding IDs stable across queries and only sort when falling back to text search.
        const rows=options.slice(i,i+32);
        const keys=rows.map((row,j)=>({name:row.name.slice(0,150)+' '+(i+j),description:row.description.slice(0,200)}));
        const privateText=category==='Notes'||category==='Saved pages';
        const group=privateText?'private':'discovery';
        const advice=await adviseWorkspaceTurn(term,keys,AbortSignal.timeout(30000),group);
        if(!advice)return candidates.filter(match).slice(0,8);
        if(!privateText&&advice.persisted){
            const digests=await Promise.all(keys.map(tool=>catalogDigest(group,tool)));
            const hits=await db.nearest(advice.persisted.query,digests,8);
            for(const hit of hits)found.push({row:rows[digests.indexOf(hit.digest)],score:hit.similarity});
        }else for(const hit of advice.ranking)found.push({row:rows[keys.findIndex(k=>k.name===hit.name)],score:hit.similarity});
    }
    return found.sort((a,b)=>b.score-a.score).slice(0,8).map(r=>r.row);
}

/** Attachments, tokens, prompts, tool responses and KV state are deliberately excluded. */
export function WorkspaceHistory({model,messages,busy,semantic,settings,restore,insert}:Props){
    const [db,setDb]=useState<OfflineStore>();
    const [threads,setThreads]=useState<Array<{key:string;value:Conversation}>>([]);
    const [notes,setNotes]=useState<Array<{key:string;value:Note}>>([]);
    const [error,setError]=useState('');
    const [note,setNote]=useState('');
    const [term,setTerm]=useState('');
    const [category,setCategory]=useState('Tools and skills');
    const [results,setResults]=useState<Pick[]>();
    const [searching,setSearching]=useState(false);
    const current=useRef<{key:string;first:string}|undefined>(undefined);
    const previous=useRef('');
    const saving=useRef(Promise.resolve());
    const refresh=async(store:OfflineStore)=>{
        const chats=(await store.list<Conversation>('conversation')).filter(({value})=>value?.model===model&&
            Array.isArray(value.messages)&&value.messages.length&&value.messages.every(valid));
        setThreads(chats.sort((x,y)=>y.value.time-x.value.time));
        setNotes((await store.list<Note>('memory')).filter(r=>typeof r.value?.text==='string'));
    };
    useEffect(()=>{
        let disposed=false;
        const read=()=>void openWorkspaceOffline().then(async store=>{
            if(disposed)return;
            setDb(store??undefined);
            if(store)await refresh(store);
            else {setThreads([]);setNotes([]);setResults(undefined)}
        }).catch(e=>{if(!disposed)setError(fail(e))});
        const events=['frontbase:offline-sync','frontbase:workspace-prepared',workspaceChange];
        read();
        for(const event of events)window.addEventListener(event,read);
        return ()=>{disposed=true;for(const event of events)window.removeEventListener(event,read)};
    },[model]);
    useEffect(()=>{
        if(!db || busy || !messages.length || recorded.has(messages))return;
        const lines=messages.filter(line=>line.content).map(({role,id,content})=>({role,id,content}));
        if(!lines.length)return;
        if(current.current?.first!==lines[0].id)current.current={first:lines[0].id,key:lines[0].id};
        const {key}=current.current;
        const snapshot=JSON.stringify(lines);
        if(previous.current===snapshot)return;
        previous.current=snapshot;
        recorded.add(messages);
        saving.current=saving.current.then(async()=>{
            await db.put('conversation',key,{model,time:Date.now(),messages:lines});
            await refresh(db);
        }).catch(e=>{recorded.delete(messages);previous.current='';setError(fail(e))});
    },[messages,model,busy,db]);
    if(!db)return error?<p role="alert">{error}</p>:null;
    async function update(task:()=>Promise<void>){
        if(!db)return;
        try{setError('');await task();await refresh(db)}catch(e){setError(fail(e))}
    }
    return <div className="text-xs">
        <details className="space-y-2">
            <summary className="cursor-pointer font-medium">Saved chats, notes and search</summary>
            <p className="text-muted-foreground">Chats and notes sync to your account. Select a note or search result to insert it into your message. Files stay on this device.</p>
            {threads.length>0&&<div className="max-h-36 space-y-1 overflow-auto">
                {threads.map(({key,value})=><div key={key} className="flex gap-2">
                    <button type="button" className="flex-1 truncate text-left underline" disabled={busy} onClick={()=>{
                        current.current={key,first:value.messages[0].id};previous.current=JSON.stringify(value.messages);recorded.add(value.messages);restore(value.messages)
                    }}>{preview(value.messages[0].content)}</button>
                    <button type="button" disabled={busy} onClick={()=>void update(async()=>{
                        await db.remove('conversation',key);
                        if(current.current?.key===key){current.current=undefined;restore([])}
                    })}>Delete</button>
                </div>)}
            </div>}
            {notes.map(({key,value})=><div key={key} className="flex gap-2">
                <button type="button" className="flex-1 text-left" onClick={()=>insert(value.text)}>{preview(value.text)}</button>
                <button type="button" onClick={()=>void update(()=>db.remove('memory',key))}>Forget</button>
            </div>)}
            <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(note.trim())void update(async()=>{
                await db.put('memory',crypto.randomUUID(),{text:note.trim(),time:Date.now()});setNote('');
            })}}>
                <input aria-label="Memory note" className="min-w-0 flex-1 rounded border bg-background p-2" value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="Write a reusable note…"/>
                <button type="submit" disabled={!note.trim()}>Save note</button>
            </form>
            <form className="space-y-2" onSubmit={e=>{
                e.preventDefault();setSearching(true);setError('');
                void search(db,term,category,semantic,settings).then(setResults).catch(e=>setError(fail(e))).finally(()=>setSearching(false));
            }}>
                <select aria-label="Search in" className="rounded border bg-background p-1" value={category} onChange={e=>{setCategory(e.target.value);setResults(undefined)}}>
                    {['Tools and skills','Components','Saved pages','Notes'].map(label=><option key={label}>{label}</option>)}
                </select>
                <div className="flex gap-2">
                    <input aria-label="Search this device" className="min-w-0 flex-1 rounded border bg-background p-2" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search this device…"/>
                    <button disabled={searching} type="submit">{searching?'Searching…':'Search'}</button>
                </div>
            </form>
            {results?.map((item,i)=><button className="block text-left" type="button" key={i}
                title="Insert into your message" onClick={()=>insert(item.category==='Notes'?item.description:item.name)}>
                <strong>{item.name}</strong> · {preview(item.description)}
            </button>)}
            {results?.length===0&&<p>No matches.</p>}
        </details>
        {error&&<p role="alert">{error}</p>}
    </div>;
}
