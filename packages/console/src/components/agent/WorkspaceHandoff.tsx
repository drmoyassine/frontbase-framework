import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { modelApi, sourceLabel, useSourceModels, type WorkspaceSource } from './workspaceModels';
import { streamWorkspaceHarnessReply } from './workspaceHarnessStream';

import type { LoopSettings } from '@frontbase/agent/control-plane';

type Props = { fallbackModels?:LoopSettings['fallbackModels']; text:string; sources:WorkspaceSource[]; scope:string };

/** No automatic handoff on a failed turn. Expose the exact payload before opening the stream. */
export function WorkspaceHandoff({text,sources,scope,fallbackModels}:Props) {
    const [open,setOpen] = useState(false);
    const [source,setSource] = useState('');
    const [model,setModel] = useState('');
    const [message,setMessage] = useState(text);
    const [reviewers,setReviewers]=useState<{id:string;revision:number;name:string}[]>([]);
    const [reviewerId,setReviewerId]=useState('');
    const [reply,setReply] = useState('');
    const [error,setError] = useState('');
    const [busy,setBusy] = useState(false);
    const controller=useRef<AbortController | null>(null);
    const ready=sources.filter(s=>s.provider!=='browser' && (s.kind!=='GPU'||s.status==='ready'));
    const order=fallbackModels?.length ? fallbackModels : undefined;
    const available=order ? [...new Set(order.flatMap(pair=>ready.filter(s=>s.id===pair.source && (!s.model || s.model===pair.model))))] : ready;
    const selected=available.find(s=>s.id===source);
    const {availableModels,discovered}=useSourceModels(selected,scope,open && !!selected);
    const models=order ? order.filter(p=>p.source===source && availableModels.includes(p.model)).map(p=>p.model) : availableModels;
    const target=selected?.model ?? (models.includes(model)?model:'');
    useEffect(()=>()=>controller.current?.abort(),[scope]);
    const reviewer=selected?.hosted ? reviewers.find(r=>r.id===reviewerId) : undefined;
    useEffect(()=>{
        if(!open || !selected?.hosted) return;
        const request=new AbortController();
        void fetch(modelApi+'/reviewers',{signal:request.signal,cache:'no-store'})
            .then(async response=>response.ok ? await response.json() : [])
            .then(rows=>{if(!request.signal.aborted && Array.isArray(rows)) setReviewers(rows)})
            .catch(()=>{if(!request.signal.aborted)setReviewers([])});
        return ()=>request.abort();
    },[open,scope,selected?.id,selected?.hosted]);
    if (!available.length) return null;
    async function send(){
        if((reviewerId && !reviewer) || !selected || !target || busy || !message.trim())return;
        const request=new AbortController();
        controller.current=request;
        setBusy(true);setError('');setReply('');
        try {
            const response=await fetch(modelApi+'/chat',{
                method:'POST',signal:request.signal,headers:{'content-type':'application/json'},
                body:JSON.stringify({harness:true,handoff:true,source:selected.id,model:target,
                    reviewer:reviewer && {id:reviewer.id,revision:reviewer.revision},
                    messages:[{role:'user',content:message}]}),
            });
            await streamWorkspaceHarnessReply(response,request.signal,setReply);
        } catch(e) {
            setError(request.signal.aborted?'Request cancelled.':e instanceof Error?e.message:'Could not get a reply.');
        } finally {
            controller.current=null; setBusy(false);
        }
    }
    const field="w-full min-w-0 rounded border bg-background p-2 text-sm";
    return <details className="mt-2 space-y-2 text-xs" onToggle={e=>setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer">Ask a hosted model</summary>
        <p>Send just the text below with {reviewer ? 'the reviewer’s published visitor instructions' : 'the workspace instructions and skills'}. Chat history, files, local notes and tools stay out of this request.</p>
        <fieldset className="min-w-0 space-y-2" disabled={busy}>
            <legend className="sr-only">Handoff destination and message</legend>
            <select aria-label="Hosted destination" className={field} value={selected?.id??''}
                onChange={e=>{setSource(e.target.value);setModel('');setReviewerId('');setReviewers([]);setReply('');setError('')}}>
                <option value="">Select a destination</option>
                {available.map(s=><option key={s.id} value={s.id}>{sourceLabel(s)}</option>)}
            </select>
            {selected && <select className={field} aria-label="Hosted model" value={target}
                onChange={e=>{setModel(e.target.value);setReply('');setError('')}}>
                <option value="">{discovered.isLoading?'Loading…':'Select a model'}</option>
                {models.map(id=><option key={id} value={id}>{id}</option>)}
            </select>}
            {selected?.hosted && reviewers.length>0 && <label className="block">Who should answer?
                <select className={field} value={reviewerId} onChange={e=>{setReviewerId(e.target.value);setReply('');setError('')}}>
                    <option value="">Workspace Agent</option>
                    {reviewers.map(r=><option key={r.id} value={r.id}>{r.name} · revision {r.revision}</option>)}
                </select>
            </label>}
            {reviewerId && !reviewer && <p role="alert">This reviewer is unavailable. Select a destination again.</p>}
            {discovered.error && <p role="alert">Could not load models for this destination.</p>}
            <textarea aria-label="Message to send" className={field} rows={3} maxLength={32000}
                value={message} onChange={e=>{setMessage(e.target.value);setReply('')}} />
            <Button type="button" size="sm" disabled={!message.trim()||!selected||!target||!!reviewerId&&!reviewer} onClick={()=>void send()}>Send text</Button>
        </fieldset>
        {busy && <Button type="button" variant="outline" size="sm" onClick={()=>controller.current?.abort()}>Cancel</Button>}
        {reply && <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{reply}</p>}
        {error && <p role="alert">{error}</p>}
    </details>;
}
