import {MemoryExplorer} from './MemoryExplorer';
import { conversationRecord, recordedPage, type ConversationLine as Line } from '@frontbase/agent/control-plane';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { workspaceChange, currentWorkspaceOffline, openWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

const WorkspaceView=lazy(()=>import('./WorkspaceView'));
const SavedPageMetric=lazy(()=>import('./SavedPageMetric'));
import {changeView, savedViews, observeViews, type ViewRow} from './savedWorkspaceViews';
type Conversation={model:string;time:number;messages:Line[]};
import { usableNote,reviseNote,type PersonalNote as Note } from './personalNotes';
import { currentPicks, searchWorkspace as search, type Pick } from './workspaceDiscovery';
interface Props {
    model:string; messages:Line[]; busy:boolean; semantic:boolean;
    settings?:WorkspaceAgentProfile;
    loadProfile?:(signal:AbortSignal)=>Promise<{settings:WorkspaceAgentProfile}>;
    restore:(messages:Line[])=>void;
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
export function WorkspaceHistory({model,messages,busy,semantic,settings,loadProfile,restore,insert}:Props){
    const [db,setDb]=useState<OfflineStore>();
    const [threads,setThreads]=useState<Array<{key:string;value:Conversation}>>([]);
    const [notes,setNotes]=useState<Array<{key:string;value:Note}>>([]);
    const focusView=useRef<string>();
    const [openView,setOpenView]=useState<string>();
    const [views,setViews]=useState<ViewRow[]>([]);
    const [error,setError]=useState('');
    const [editing,setEditing]=useState<{key:string;value:Note}>();
    const persistent=settings?.profile?.context?.saveChats!==false;
    const editable=settings?.profile?.context?.capture!=='off';
    const [note,setNote]=useState('');
    const [duration,setDuration]=useState('always');
    const [unsynced,setUnsynced]=useState<number>();
    const [issues,setIssues]=useState<{key:string;op:string;deleted:boolean;text:string}[]>([]);
    const [clock,tick]=useState(0);
    useEffect(()=>{
        const next=notes.map(r=>r.value.expiresAt??0).filter(t=>t>Date.now()).sort((a,b)=>a-b)[0];
        if(!next)return;
        const id=setTimeout(()=>{
            tick(n=>n+1);++searchRequest.current;setResults(undefined);setSearching(false);
        },Math.min(2147483647,Math.max(1,next-Date.now()+1)));
        return ()=>clearTimeout(id);
    },[notes,clock]);
    const [term,setTerm]=useState('');
    const [category,setCategory]=useState('Tools and skills');
    const [results,setResults]=useState<Pick[]>();
    const [searching,setSearching]=useState(false);
    const searchRequest=useRef(0);
    const searchCategory=useRef(category);
    searchCategory.current=category;
    useEffect(()=>{
        // Results belong to one catalog and query. Discard in-flight replies
        // after switching workspaces, categories, grants or search terms.
        ++searchRequest.current;
        setResults(undefined);
        setSearching(false);
        return ()=>{++searchRequest.current};
    },[db,category,term,settings,model,semantic,loadProfile]);
    const current=useRef<{key:string;first:string}|undefined>(undefined);
    const previous=useRef('');
    const pending=useRef('');
    const saving=useRef(Promise.resolve());
    const generation=useRef(0);
    const refresh=async(store:OfflineStore)=>{
        const request=++generation.current;
        const chats=!persistent?[]:(await store.list<Conversation>('conversation')).filter(({value})=>value?.model===model&&
            Array.isArray(value.messages)&&value.messages.length&&value.messages.every(valid));
        const saved=settings?.profile?.loop?.views?await savedViews(store):[];
        const personal=(await store.list<Note>('memory')).filter(r=>typeof r.value?.text==='string');
        const count=await store.pending();
        const conflicts=(await store.conflicts()).filter(r=>r.kind==='memory');
        if(request!==generation.current)return;
        setUnsynced(count);
        setIssues(conflicts.map(({key,op,deleted,value})=>({key,op,deleted,text:String((value as Note|null)?.text??'Unavailable')})));
        setThreads(chats.sort((x,y)=>y.value.time-x.value.time));
        setViews(saved);
        setNotes(personal);
    };
    useEffect(()=>{
        let disposed=false;
        let request=0;
        const read=(event?:Event)=>{
            const ticket=++request;
            // Device views have their own change notifications. An unrelated
            // conversation sync must not cancel a keyboard selection in flight.
            if(event?.type==='frontbase:offline-sync' && searchCategory.current!=='Saved views'){
                ++searchRequest.current;setSearching(false);setResults(undefined);
            }
            if(event?.type===workspaceChange){
                setIssues([]);setUnsynced(undefined);setDuration('always');
                generation.current++;
                ++searchRequest.current;setTerm('');setSearching(false);
                current.current=undefined;previous.current='';pending.current='';
                setEditing(undefined);setNote('');setDb(undefined);setError('');
                setOpenView(undefined);setThreads([]);setViews([]);setNotes([]);setResults(undefined);
            }
            void openWorkspaceOffline().then(async store=>{
            if(disposed||ticket!==request)return;
            setDb(store??undefined);
            if(store)await refresh(store);
            else {setThreads([]);setNotes([]);setViews([]);setResults(undefined)}
        }).catch(e=>{if(!disposed&&ticket===request)setError(fail(e))});
        };
        const stop=observeViews(()=>{
            ++searchRequest.current;setResults(undefined);setSearching(false);
            read();
        });
        const events=['frontbase:offline-sync','frontbase:workspace-prepared',workspaceChange];
        read();
        for(const event of events)window.addEventListener(event,read);
        return ()=>{stop();disposed=true;generation.current++;for(const event of events)window.removeEventListener(event,read)};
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
    function resetNote(){
        ++searchRequest.current;setResults(undefined);setSearching(false);
        setEditing(undefined);setNote('');setDuration('always');
    }
    function replace(key:string,expected:Note,value:Note|null){
        return update(async()=>{
            const saved=await db!.replaceNote(key,expected,value);
            resetNote();
            if(!saved){
                await refresh(db!);
                throw Error('The note changed or was deleted. Review the latest version before editing.');
            }
        });
    }
    const refreshGrants = loadProfile ? async ()=>(await loadProfile(AbortSignal.timeout(10000))).settings : undefined;
    const insertPick = async (item:Pick) => {
        const request=searchRequest.current;
        try {
            const profile=refreshGrants && (item.category==='Tool'||item.category==='Skill') ? await refreshGrants() : settings;
            const [live] = await currentPicks(db,[item],undefined,profile);
            if (request!==searchRequest.current) return;
            if(live?.category==='Saved views'){
                // Resolve the row again rather than relying on a ref from a
                // previous render. Only focus once the validated row mounts.
                const rows=await savedViews(db);
                if(request!==searchRequest.current || currentWorkspaceOffline()!==db)return;
                const found=rows.find(row=>row.key===live.localKey && row.value.title===live.name);
                if(!found || !settings?.profile?.loop?.views || (settings.viewScope && settings.viewScope!==db.scope)){
                    setResults(undefined);
                    setError('This view changed. Search again.');
                    return;
                }
                focusView.current=found.key;
                setViews(rows);
                setOpenView(found.key);
                setResults(undefined);
                return;
            }
            if (live) insert(live.category==='Notes'?live.description:live.name);
            else {
                setResults(undefined);
                setError('This item changed or was deleted. Search again.');
                await refresh(db);
            }
        } catch (error) {
            if (request===searchRequest.current) { setResults(undefined); setError(fail(error)); }
        }
    };
    return <div className="text-xs">
        <details className="space-y-2" onToggle={e=>{if(!e.currentTarget.open)setOpenView(undefined)}}>
            <summary className="cursor-pointer font-medium">{persistent?'Saved chats, notes and search':'Temporary chat, notes and search'}</summary>
            <p className="text-muted-foreground">{persistent?'Chats and notes sync to your account.':'New chats are temporary. Notes still sync.'} Select a saved view to open it. Other results go into your message. Files stay on this device.</p>
            {unsynced!==undefined&&<p role="status" className="text-muted-foreground">
                {unsynced?unsynced+' personal changes waiting to sync':'No pending personal changes'}
                {issues.length?' · '+issues.length+' note conflicts':''}
            </p>}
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
            {settings?.profile?.loop?.views && currentWorkspaceOffline()===db && (!settings.viewScope || settings.viewScope===db.scope) && views.map(({key,value})=><details key={key} open={openView===key}
                onToggle={event=>{
                    const opened=event.currentTarget.open;
                    setOpenView(prev=>opened?key:prev===key?undefined:prev);
                }}>
                <summary className="cursor-pointer" ref={node=>{
                    if(node && openView===key && focusView.current===key){
                        focusView.current=undefined;
                        node.focus({preventScroll:true});
                        node.scrollIntoView?.({block:'nearest'});
                    }
                }}>Saved view · {value.title}</summary>
                {/* Every write mints a new revision. Remount on it so a rename, a
                    display save or another tab's change re-reads the stored record
                    instead of offering to write stale preferences back. */}
                {openView===key && <Suspense fallback="Opening view…">
                    {value.binding==='pages.total'
                        ? <SavedPageMetric db={db} viewKey={key} title={value.title} revision={value.revision} loadProfile={loadProfile} tag={settings.routingTag}/>
                        : <WorkspaceView key={key+':'+(value.revision??'')} raw={value.raw} initialTitle={value.title} initialPrefs={value.prefs}
                            onPrefsChange={nextPrefs=>{void changeView(db,{row:{key,value},title:value.title,prefs:nextPrefs??null}).then(()=>refresh(db)).catch(e=>setError(fail(e)))}}
                            finished canSave={false}/>}
                </Suspense>}
                {openView===key && <ViewActions db={db} row={{key,value}}/>}
            </details>)}
            {notes.length>0&&<section aria-label="Personal notes" className="space-y-2">
                <h4 className="font-medium">Personal notes · {notes.length}</h4>
                <p className="text-muted-foreground">{settings?.profile?.context?.notes
                    ?'Browser replies can use matching active notes.':'Automatic recall is off. You can insert active notes manually.'}
                    {semantic && settings?.profile?.context?.notes && <> Start a question with <code>/notes</code> to search only your saved notes.</>}
                    {' '}Expired notes stay saved for review. Forget removes both versions.</p>
                <div className="max-h-52 overflow-auto">
                {notes.map(({key,value})=>{
                    const active=usableNote(value);
                    const conflict=issues.some(item=>item.key===key);
                    return <div key={key} className="space-y-1 border-t py-2">
                        <div className="flex items-center gap-2">
                            <button type="button" disabled={!active||conflict} className="min-w-0 flex-1 break-words text-left disabled:text-muted-foreground"
                                onClick={()=>void insertPick({category:'Notes',name:'Note',description:value.text,localKey:key})}>{preview(value.text)}</button>
                            {editable&&<button type="button" disabled={conflict} aria-label={'Edit note '+preview(value.text)} onClick={()=>{
                                setEditing({key,value});setNote(value.text);setDuration('keep');
                            }}>Edit</button>}
                            <button type="button" disabled={conflict} aria-label={'Forget note '+preview(value.text)}
                                onClick={()=>void replace(key,value,null)}>Forget</button>
                        </div>
                        <details className="text-muted-foreground">
                            <summary className="cursor-pointer">{conflict?'Conflict · review below':!active?'Expired · excluded from recall':
                                value.expiresAt?'Active until '+new Date(value.expiresAt).toLocaleString():'Active · no expiry'} · Details</summary>
                            <p>Personal · {value.previous?'Corrected':'Saved'} {new Date(value.time).toLocaleString()}</p>
                            {value.text.length>90&&<p className="whitespace-pre-wrap break-words">{value.text}</p>}
                            <div className="mt-1 flex flex-wrap gap-3">
                                {editable&&!conflict&&<button type="button" className="underline" onClick={()=>void replace(key,value,
                                    reviseNote(value,value.text,active?'0':'always'))}>{active?'Expire now':'Reactivate'}</button>}
                            </div>
                            {typeof value.previous?.text==='string'&&<div className="mt-2 border-l-2 pl-2">
                                <p>Previous version · {new Date(value.previous.time).toLocaleString()}</p>
                                <p className="whitespace-pre-wrap break-words">{value.previous.text}</p>
                                {editable&&!conflict&&<button type="button" className="underline"
                                    onClick={()=>void replace(key,value,reviseNote(value,value.previous!.text,'keep'))}>
                                    Restore previous text</button>}
                                <p>Restoring text keeps the current expiry.</p>
                            </div>}
                        </details>
                    </div>;
                })}
                </div>
            </section>}
            {issues.map(row=><div key={row.op} className="space-y-2 rounded-md border p-2">
                <p className="font-medium">Review a conflicting note · both versions excluded from recall</p>
                <p className="break-words">Synced · {notes.find(n=>n.key===row.key)?.value.text??'Deleted'}</p>
                <p className="break-words">On this device · {row.deleted?'Deleted':row.text}</p>
                <div className="flex flex-wrap gap-3">
                    {(['keep-server','keep-local'] as const).map(action=>
                        <button key={action} className="underline" type="button" onClick={()=>void update(async()=>{
                            await db.resolve(row.op,action);resetNote();
                        })}>{action==='keep-server'?'Keep synced version':'Use my offline change'}</button>)}
                </div>
            </div>)}
            {editable&&<form className="space-y-2" onSubmit={e=>{
                e.preventDefault();
                if(!note.trim())return;
                const revised=reviseNote(editing?.value,note,duration);
                if(editing)void replace(editing.key,editing.value,revised);
                else void update(async()=>{await db.put('memory',crypto.randomUUID(),revised);resetNote()});
            }}>
                <input aria-label="Memory note" className="w-full rounded border bg-background p-2" value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="Write a reusable note…"/>
                <div className="flex flex-wrap items-center gap-2">
                    <label>Use for <select value={duration} className="rounded border bg-background p-1" onChange={e=>setDuration(e.target.value)}>
                        {editing&&<option value="keep">Keep current limit</option>}
                        <option value="always">Until removed</option>
                        <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option>
                    </select></label>
                    <button type="submit" disabled={!note.trim()}>{editing?'Save changes':'Save note'}</button>
                    {editing&&<button type="button" onClick={resetNote}>Cancel</button>}
                </div>
                <p className="text-muted-foreground">Editing keeps one previous version for undo.</p>
            </form>}
            <form className="space-y-2" onSubmit={e=>{
                e.preventDefault();setResults(undefined);setSearching(true);setError('');
                const request=++searchRequest.current;
                void search(db,term,category,semantic,settings,undefined,refreshGrants)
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
                title={item.category==='Saved views'?'Open saved view':'Insert into your message'} onClick={()=>void insertPick(item)}>
                <strong>{item.name}</strong> · {preview(item.description)}
            </button>)}
            {results?.length===0&&<p>No matches.</p>}
        </details>
        {error&&<p role="alert">{error}</p>}
    </div>;
}

function ViewActions({db,row}:{db:OfflineStore;row:ViewRow}){
    const isSnapshot='raw' in row.value && typeof row.value.raw==='string';
    const [draft,setDraft]=useState<{title:string;subtitle:string;original:ViewRow}>();
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    async function apply(title:string|null){
        setBusy(true);setError('');
        try{
            const target=draft?.original??row;
            const prefs=isSnapshot && draft ? (()=>{
                const next={...target.value.prefs};
                if(draft.subtitle.trim())next.subtitle=draft.subtitle;
                else delete next.subtitle;
                return Object.keys(next).length?next:null;
            })() : undefined;
            await changeView(db,{row:target,title,...(isSnapshot && prefs!==undefined?{prefs}:{})});
            setDraft(undefined);
        }catch(e){setError(e instanceof Error?e.message:'Could not update this view.')}
        finally{setBusy(false)}
    }
    return <div className="space-y-2 py-1">
        {draft && <><label className="grid gap-1">View title
            <input maxLength={120} className="rounded border bg-background px-2 py-1" value={draft.title}
                onChange={e=>setDraft({...draft,title:e.target.value})}/>
        </label>
        {isSnapshot && <label className="grid gap-1">View subtitle
            <input maxLength={120} className="rounded border bg-background px-2 py-1" value={draft.subtitle}
                onChange={e=>setDraft({...draft,subtitle:e.target.value})}/>
        </label>}</>}
        <div className="flex gap-3">
            {draft?<><button type="button" disabled={busy||!draft.title.trim()} onClick={()=>void apply(draft.title)}>{isSnapshot?'Save changes':'Save title'}</button>
                <button type="button" disabled={busy} onClick={()=>{setDraft(undefined);setError('')}}>Cancel</button></>:
                <><button type="button" disabled={busy} onClick={()=>setDraft({title:row.value.title,subtitle:row.value.prefs?.subtitle??'',original:row})}>Rename view</button>
                <button type="button" disabled={busy} onClick={()=>void apply(null)}>Delete view</button></>}
        </div>
        {error && <p role="alert">{error}</p>}
    </div>;
}
