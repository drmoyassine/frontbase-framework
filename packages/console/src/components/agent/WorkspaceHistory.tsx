import {MemoryExplorer} from './MemoryExplorer';
import { conversationRecord, recordedPage, type ConversationLine as Line } from '@frontbase/agent/control-plane';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { workspaceChange, openWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

const WorkspaceView=lazy(()=>import('./WorkspaceView'));
type SavedView={raw:string;title:string};
type Conversation={model:string;time:number;messages:Line[]};
type Note={text:string;time:number};
import { currentPicks, searchWorkspace as search, type Pick } from './workspaceDiscovery';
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

/** Attachments, tokens, prompts, tool responses and KV state are deliberately excluded. */
export function WorkspaceHistory({model,messages,busy,semantic,settings,restore,insert}:Props){
    const [db,setDb]=useState<OfflineStore>();
    const [threads,setThreads]=useState<Array<{key:string;value:Conversation}>>([]);
    const [notes,setNotes]=useState<Array<{key:string;value:Note}>>([]);
    const [views,setViews]=useState<Array<{key:string;value:SavedView}>>([]);
    const [error,setError]=useState('');
    const [editing,setEditing]=useState<{key:string;value:Note}>();
    const persistent=settings?.profile?.context?.saveChats!==false;
    const editable=settings?.profile?.context?.capture!=='off';
    const [note,setNote]=useState('');
    const [term,setTerm]=useState('');
    const [category,setCategory]=useState('Tools and skills');
    const [results,setResults]=useState<Pick[]>();
    const [searching,setSearching]=useState(false);
    const searchRequest=useRef(0);
    useEffect(()=>{
        // Results belong to one catalog and query. Discard in-flight replies
        // after switching workspaces, categories, grants or search terms.
        ++searchRequest.current;
        setResults(undefined);
        setSearching(false);
    },[db,category,term,settings]);
    const current=useRef<{key:string;first:string}|undefined>(undefined);
    const previous=useRef('');
    const pending=useRef('');
    const saving=useRef(Promise.resolve());
    const generation=useRef(0);
    const refresh=async(store:OfflineStore)=>{
        const request=++generation.current;
        const chats=!persistent?[]:(await store.list<Conversation>('conversation')).filter(({value})=>value?.model===model&&
            Array.isArray(value.messages)&&value.messages.length&&value.messages.every(valid));
        const saved=settings?.profile?.loop?.views?(await store.listLocal<SavedView>('agent-view:')).filter(row=>
            typeof row.value?.title==='string'&&typeof row.value.raw==='string'):[];
        const personal=(await store.list<Note>('memory')).filter(r=>typeof r.value?.text==='string');
        if(request!==generation.current)return;
        setThreads(chats.sort((x,y)=>y.value.time-x.value.time));
        setViews(saved);
        setNotes(personal);
    };
    useEffect(()=>{
        let disposed=false;
        let request=0;
        const read=(event?:Event)=>{
            const ticket=++request;
            if(event?.type===workspaceChange){
                generation.current++;
                ++searchRequest.current;setTerm('');setSearching(false);
                current.current=undefined;previous.current='';pending.current='';
                setEditing(undefined);setNote('');setDb(undefined);setError('');
                setThreads([]);setViews([]);setNotes([]);setResults(undefined);
            }
            void openWorkspaceOffline().then(async store=>{
            if(disposed||ticket!==request)return;
            setDb(store??undefined);
            if(store)await refresh(store);
            else {setThreads([]);setNotes([]);setViews([]);setResults(undefined)}
        }).catch(e=>{if(!disposed&&ticket===request)setError(fail(e))});
        };
        const events=['frontbase:offline-sync','frontbase:workspace-prepared',workspaceChange];
        read();
        for(const event of events)window.addEventListener(event,read);
        return ()=>{disposed=true;generation.current++;for(const event of events)window.removeEventListener(event,read)};
    },[model,persistent,settings?.profile?.loop?.views]);
    useEffect(()=>{
        if(!persistent || !db || !messages.length || recorded.has(messages))return;
        // Save the request before streaming, then the outcome. Never write
        // partial tokens. A successful reviewed edit is its own checkpoint.
        const request=messages.at(-2);
        const token=request?.role==='user'?request.id+'/'+(request.updatedPage??''):'';
        if(busy && (!token || token===pending.current))return;
        pending.current=busy?token:'';
        const input=busy?messages.slice(0,-1):messages;
        const lines=input.filter(line=>line.content && (line.role==='user'||!line.outcome||line.outcome==='ok'))
            .map(({role,id,content,updatedPage,time,outcome,replyTo})=>({
                role,id,content,...(Number.isSafeInteger(time)?{time}:{}),
                ...(role==='assistant'&&outcome==='ok'?{outcome,replyTo}:{}),
                ...(role==='user' && recordedPage(updatedPage)?{updatedPage}:{})
            }));
        if(!lines.length)return;
        if(current.current?.first!==lines[0].id)current.current={first:lines[0].id,key:lines[0].id};
        const {key}=current.current;
        const snapshot=JSON.stringify(lines);
        if(previous.current===snapshot){
            if(!busy)saving.current=saving.current.then(()=>refresh(db)).catch(e=>setError(fail(e)));
            return;
        }
        previous.current=snapshot;
        recorded.add(messages);
        saving.current=saving.current.then(async()=>{
            await db.put('conversation',key,conversationRecord(model,Date.now(),lines));
            if(!busy) await refresh(db);
        }).catch(e=>{recorded.delete(messages);previous.current='';setError(fail(e))});
    },[messages,model,busy,db,persistent]);
    useEffect(()=>{setEditing(undefined);setNote('')},[db,editable]);
    if(!db)return error?<p role="alert">{error}</p>:null;
    async function update(task:()=>Promise<void>){
        if(!db)return;
        try{setError('');await task();await refresh(db)}catch(e){setError(fail(e))}
    }
    const insertPick = async (item:Pick) => {
        try {
            const [live] = await currentPicks(db,[item]);
            if (live) insert(live.category==='Notes'?live.description:live.name);
            else {
                setResults(undefined);
                setError('This item changed or was deleted. Search again.');
                await refresh(db);
            }
        } catch (error) { setError(fail(error)); }
    };
    return <div className="text-xs">
        <details className="space-y-2">
            <summary className="cursor-pointer font-medium">{persistent?'Saved chats, notes and search':'Temporary chat, notes and search'}</summary>
            <p className="text-muted-foreground">{persistent?'Chats and notes sync to your account.':'New chats are temporary. Notes still sync.'} Select a note or search result to insert it into your message. Files stay on this device.</p>
            {!busy&&<MemoryExplorer messages={messages} context={settings?.profile?.context}/>}
            {persistent&&threads.length>0&&<div className="max-h-36 space-y-1 overflow-auto">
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
            {views.map(({key,value})=><details key={key}>
                <summary className="cursor-pointer">Saved view · {value.title}</summary>
                <Suspense fallback="Opening view…"><WorkspaceView raw={value.raw} initialTitle={value.title} finished canSave={false}/></Suspense>
                <button type="button" onClick={()=>void update(()=>db.removeLocal(key))}>Delete view</button>
            </details>)}
            {notes.map(({key,value})=><div key={key} className="flex gap-2">
                <button type="button" className="flex-1 text-left" onClick={()=>void insertPick({category:'Notes',name:'Note',description:value.text,localKey:key})}>{preview(value.text)}</button>
                {editable&&<button type="button" aria-label={'Edit note '+preview(value.text)} onClick={()=>{
                    setEditing({key,value});setNote(value.text);
                }}>Edit</button>}
                <button type="button" onClick={()=>void update(async()=>{
                    if(editing?.key===key){setEditing(undefined);setNote('')}
                    await db.remove('memory',key);
                    setResults(rows=>rows?.filter(item=>item.category!=='Notes' || item.localKey!==key));
                })}>Forget</button>
            </div>)}
            {editable&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();if(note.trim())void update(async()=>{
                if(editing){
                    const now=await db.get<Note>('memory',editing.key);
                    if(!now||now.time!==editing.value.time||now.text!==editing.value.text){
                        setEditing(undefined);setNote('');await refresh(db);
                        throw Error('The note changed or was deleted. Review its latest version before editing.');
                    }
                }
                await db.put('memory',editing?.key??crypto.randomUUID(),{text:note.trim(),time:Date.now()});
                ++searchRequest.current;setResults(undefined);setSearching(false);
                setEditing(undefined);setNote('');
            })}}>
                <input aria-label="Memory note" className="min-w-0 flex-1 rounded border bg-background p-2" value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="Write a reusable note…"/>
                <button type="submit" disabled={!note.trim()}>{editing?'Save changes':'Save note'}</button>
                {editing&&<button type="button" onClick={()=>{setEditing(undefined);setNote('')}}>Cancel</button>}
            </form>}
            <form className="space-y-2" onSubmit={e=>{
                e.preventDefault();setSearching(true);setError('');
                const request=++searchRequest.current;
                void search(db,term,category,semantic,settings).then(rows=>currentPicks(db,rows))
                    .then(rows=>{if(request===searchRequest.current)setResults(rows)})
                    .catch(e=>{if(request===searchRequest.current)setError(fail(e))})
                    .finally(()=>{if(request===searchRequest.current)setSearching(false)});
            }}>
                <select aria-label="Search in" className="rounded border bg-background p-1" value={category} onChange={e=>{setCategory(e.target.value);setResults(undefined)}}>
                    {['Tools and skills','Components','Saved pages','Saved views','Notes'].map(label=><option key={label}>{label}</option>)}
                </select>
                <div className="flex gap-2">
                    <input aria-label="Search this device" className="min-w-0 flex-1 rounded border bg-background p-2" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search this device…"/>
                    <button disabled={searching} type="submit">{searching?'Searching…':'Search'}</button>
                </div>
            </form>
            {results?.map((item,i)=><button className="block text-left" type="button" key={i}
                title="Insert into your message" onClick={()=>void insertPick(item)}>
                <strong>{item.name}</strong> · {preview(item.description)}
            </button>)}
            {results?.length===0&&<p>No matches.</p>}
        </details>
        {error&&<p role="alert">{error}</p>}
    </div>;
}
