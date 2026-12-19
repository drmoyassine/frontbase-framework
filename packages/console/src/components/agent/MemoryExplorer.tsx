import {useState,useEffect} from 'react';
import {modelApi,modelRequest} from './workspaceModels';
import {conversationEpisodes,workingLines,workingState,type ConversationLine,type MemoryPreset,type WorkspaceContext} from '@frontbase/agent/control-plane';

export function MemoryExplorer({messages,context}:{messages:ConversationLine[];context?:WorkspaceContext}){
    const [show,setShow]=useState(false);
    const depth=context?.historyTurns;
    const end=depth===undefined?messages.length:depth*2;
    const start=Math.max(0,messages.length-end);
    const allowed=messages.slice(start);
    const state=show&&context?.working!==false?workingState(allowed):undefined;
    const active=state?workingLines(state):[];
    const episodes=show?conversationEpisodes(messages):[];
    return <details className="rounded-md border p-2" onToggle={e=>setShow(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">Memory explorer</summary>
        {show&&<div className="mt-2 space-y-2 break-words">
            <p className="text-muted-foreground">Your chat · {context?.working===false?'Working summary off':start+' earlier messages outside the history limit'}. The next request may narrow this further to fit.</p>
            {active.length>0&&<section>
                <h4 className="font-medium">Current understanding</h4>
                {active.map(row=><details key={row.name} className="mt-1">
                    <summary className="cursor-pointer">{row.description}</summary>
                    <p>Source · message {start+row.source+1}</p>
                    <blockquote className="border-l-2 pl-2">{allowed[row.source]?.content.slice(0,240)}</blockquote>
                    {allowed.slice(state?.start??0,row.source).map((line,i)=>{
                        const old=workingState([line]).facts[row.name];
                        return old&&old.value!==state?.facts[row.name]?.value?<p key={line.id} className="text-muted-foreground">
                            Earlier · message {start+(state?.start??0)+i+1} · {old.value}</p>:null;
                    })}
                </details>)}
            </section>}
            {episodes.length>0&&<details>
                <summary className="cursor-pointer">Conversation history · {episodes.length} segments</summary>
                <ol className="mt-1 space-y-1">
                    {episodes.map((episode,i)=><li key={episode.first}>Segment {i+1} · {episode.turns} {episode.turns===1?'turn':'turns'} · {episode.status}
                        {episode.edits?.length?' · '+episode.edits.length+' reviewed edits':''}</li>)}
                </ol>
            </details>}
            <p>Correct a detail by editing its message. Personal notes are managed below.</p>
        </div>}
    </details>;
}


type Revision={revision:number;publishedAt:number;active:boolean;restoredFrom?:number};
export function LinkedMemorySummary({preset,browser,hosted}: {preset:MemoryPreset;browser:boolean;hosted?:boolean}){
    const [verified,setVerified]=useState<string>();
    const [open,setOpen]=useState(false);
    const [attempt,retry]=useState(0);
    const [online,setOnline]=useState(navigator.onLine);
    useEffect(()=>{
        const change=()=>{setOnline(navigator.onLine);setVerified(undefined);setRows(undefined)};
        window.addEventListener('online',change);
        window.addEventListener('offline',change);
        return ()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change)};
    },[]);
    const [rows,setRows]=useState<Revision[]>();
    useEffect(()=>{
        if(!open||!online)return;
        const controller=new AbortController();
        setRows(undefined);
        setVerified(undefined);
        const destination=browser?'Browser':hosted?'Docker':'Remote';
        const query=browser?'':'&destination='+destination.toLowerCase();
        void modelRequest<{revision:string}>(modelApi+'/linked-memory?check=1'+query,{signal:controller.signal,cache:'no-store'})
            .then(result=>{if(!controller.signal.aborted)setVerified(destination+' access verified for revision '+result.revision)})
            .catch(()=>{if(!controller.signal.aborted)setVerified('Current reference unavailable. Reconnect or ask your administrator to check the assignment and '+destination+' permission.')});
        void modelRequest<{history:Revision[]}>(modelApi+'/linked-memory?history=1',{signal:controller.signal,cache:'no-store'})
            .then(result=>{if(!controller.signal.aborted)setRows(result.history)})
            .catch(()=>{if(!controller.signal.aborted)setRows([])});
        return ()=>controller.abort();
    },[open,browser,hosted,online,attempt,preset]);
    return <details className="rounded-md border p-2 text-xs" onToggle={e=>setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer">Memory explorer · linked · online only</summary>
        <p>Only your current question and one approved reference are used. The app checks access again before showing the reply. Tools and saved chats are off.</p>
        {open&&(!online?<p role="status">Offline. Reconnect to recheck access. No linked field is available in this chat.</p>:<div className="mt-2 space-y-1">
            <p>{browser?'Browser':hosted?'Docker':'Remote'} · {preset.preset==='shared'?'Authorized group members':'People assigned to this record'} and approved agents only</p>
            <h4 className="font-medium">Published source</h4>
            {preset.preset==='record' && <p>Current record · {preset.source} / {preset.entity}</p>}
            {preset.preset==='shared' && <p>Shared group · {preset.audience}</p>}
            <p role="status">{verified ?? 'Checking the current reference…'}</p>
            <button type="button" className="underline" onClick={()=>retry(n=>n+1)}>Recheck access</button>
            <h4 className="mt-2 font-medium">Review history</h4>
            <p className="text-muted-foreground">The connected app manages corrections, expiry and removal. Personal notes never change this source.</p>
            {!rows?'Checking access…':!rows.length?'No review history available.':rows.map(row=>
                <p key={row.revision}>Revision {row.revision} · {new Date(row.publishedAt).toLocaleDateString()}
                    {row.active?' · Active':''}{row.restoredFrom?' · Restored from '+row.restoredFrom:''}</p>)}
        </div>)}
    </details>;
}
