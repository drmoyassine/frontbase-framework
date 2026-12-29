import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { modelApi, modelRequest, sourceLabel, useSourceModels, type WorkspaceSource } from './workspaceModels';
import { streamWorkspaceHarnessReply } from './workspaceHarnessStream';

import {offlineBuilderActive} from '@/lib/offline-builder/mode';
import {workspaceReviewLimit,reviewFields} from '@frontbase/agent/control-plane';
import type { LoopSettings,WorkspaceReviewer,WorkspaceDestination,WorkspaceRun,WorkspaceRunCommand,WorkspaceRunMode } from '@frontbase/agent/control-plane';

import {ScheduleForm,ScheduleStatus,ReviewFieldCheck,useReviewSchedule,type ScheduleOffer} from './WorkspaceReviewSchedule';

type Props = {offer?:ScheduleOffer;allowPair:boolean; ready:boolean; background?:(target:WorkspaceDestination,text:string,reviewers?:WorkspaceReviewer[],fields?:string[],transfer?:true)=>void; fallbackModels?:LoopSettings['fallbackModels']; text:string; sources:WorkspaceSource[]; scope:string };
const runFieldNote='Each reviewer sees all the text and its own question below, in the background run only. An exact copy of the assigned line is accepted without its label, with the spacing it was written. Any other mismatch, including case, discards every reply.';

/** No automatic handoff on a failed turn. Expose the exact payload before opening the stream. */
export function WorkspaceHandoff({text,sources,scope,fallbackModels,background,allowPair,offer,ready:canStart}:Props) {
    const [open,setOpen] = useState(false);
    const [source,setSource] = useState('');
    const [model,setModel] = useState('');
    const [message,setMessage] = useState(text);
    const [reviewers,setReviewers]=useState<{id:string;revision:number;name:string}[]>([]);
    const [secondId,setSecondId]=useState('');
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
    const other=allowPair?reviewers.find(r=>r.id===secondId && r.id!==reviewerId):undefined;
    const reviewer=selected?.hosted ? reviewers.find(r=>r.id===reviewerId) : undefined;
    const [checked,verify]=useState(false);
    const [transfer,setTransfer]=useState(false);
    const [selection,choose]=useState<Record<string,string>>({});
    // One assigned field label per reviewer, or none. Labels come only from the
    // user's own `Label: value` lines; the server compares each reply with them.
    const pair=reviewer?(other?[reviewer,other]:[reviewer]):[];
    const labels=pair.map(r=>selection[r.id]??'');
    const check=checked && labels.length>0 && labels.every(label=>reviewFields(message).some(f=>f.label===label));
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
        if(!connected() || (reviewerId && !reviewer) || !selected || !target || busy || !message.trim())return;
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
                onChange={e=>{setSource(e.target.value);setModel('');setReviewerId('');setSecondId('');setReviewers([]);setReply('');setError('')}}>
                <option value="">Select a destination</option>
                {available.map(s=><option key={s.id} value={s.id}>{sourceLabel(s)}</option>)}
            </select>
            {selected && <select className={field} aria-label="Hosted model" value={target}
                onChange={e=>{setModel(e.target.value);setReply('');setError('')}}>
                <option value="">{discovered.isLoading?'Loading…':'Select a model'}</option>
                {models.map(id=><option key={id} value={id}>{id}</option>)}
            </select>}
            {selected?.hosted && reviewers.length>0 && <label className="block">Who should answer?
                <select className={field} value={reviewerId} onChange={e=>{setReviewerId(e.target.value);setSecondId('');setReply('');setError('')}}>
                    <option value="">Workspace Agent</option>
                    {reviewers.map(r=><option key={r.id} value={r.id}>{r.name} · revision {r.revision}</option>)}
                </select>
            </label>}
            {reviewer && background && allowPair && reviewers.length>1 && <label className="block">Compare with
                <select className={field} value={secondId} onChange={e=>{setSecondId(e.target.value);setReply('')}}>
                    <option value="">No second reviewer</option>
                    {reviewers.filter(r=>r.id!==reviewer.id).map(r=><option key={r.id} value={r.id}>{r.name} · revision {r.revision}</option>)}
                </select>
            </label>}
            {reviewer && other && <p>Both reviewers receive the same text separately{checked?' except for each one’s field question':''}. They share the deadline and split the reply limit equally.</p>}
            {reviewer && background && <ReviewFieldCheck text={message} reviewers={pair} checked={checked} onChecked={verify}
                selection={selection} onSelection={choose} note={runFieldNote} caption="Require an exact field value in this run"/>}
            {((reviewerId && !reviewer)||(secondId && !other)) && <p role="alert">This reviewer is unavailable. Select a destination again.</p>}
            {discovered.error && <p role="alert">Could not load models for this destination.</p>}
            <textarea aria-label="Message to send" className={field} rows={3} maxLength={32000}
                value={message} onChange={e=>{setMessage(e.target.value);setReply('')}} />
            {/* A streamed reply is shown here and never stored, so it cannot be
                field-checked. While a check is requested only the checked
                background run is offered. */}
            {!secondId && !checked && <Button type="button" size="sm" disabled={!message.trim()||!selected||!target||!!reviewerId&&!reviewer} onClick={()=>void send()}>Send text</Button>}
            {background && <>
                <p>{storageNote}</p>
                {!reviewer && <label className="flex gap-2 items-start">
                    <input type="checkbox" checked={transfer} onChange={event=>setTransfer(event.target.checked)}/>
                    Let the destination take over this reply. Otherwise I keep control and request one result.
                </label>}
                <Button type="button" size="sm" variant="outline" disabled={!canStart||!message.trim()||!selected||!target||!!reviewerId&&!reviewer||!!secondId&&!other||(checked&&!check)}
                    onClick={()=>selected && background({source:selected.id,model:target},message,reviewer?
                        (other?[reviewer,other]:[reviewer]).map(({id,revision})=>({id,revision})):undefined,check?labels:undefined,!reviewer && transfer?true:undefined)}>
                    {other?'Compare in background':reviewer?'Ask reviewer in background':transfer?'Hand off reply':'Run in background'}
                </Button>
            </>}
            {offer && canStart && reviewer && selected?.schedules && target && (!secondId||other) &&
                <ScheduleForm offer={offer} model={target} text={message}
                    reviewers={(other?[reviewer,other]:[reviewer]).map(({id,revision})=>({id,revision}))}/>}
        </fieldset>
        {busy && <Button type="button" variant="outline" size="sm" onClick={()=>controller.current?.abort()}>Cancel</Button>}
        {reply && <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{reply}</p>}
        {error && <p role="alert">{error}</p>}
    </details>;
}

type Snapshot={run:WorkspaceRun|null;after:string|null};
type TransferProps={
    scope:string;tag?:string;maxOutputTokens?:number|null;loop:LoopSettings;sources:WorkspaceSource[];
    message?:{id:string;text:string;failed:boolean}; temporary:boolean;
};
function connected(){return !offlineBuilderActive() && navigator.onLine!==false;}
function command(body:WorkspaceRunCommand, signal:AbortSignal,tag:string){
    if(!connected())throw Error('Offline');
    return modelRequest<Snapshot>(modelApi+'/chat',{method:'POST',headers:{'content-type':'application/json','x-frontbase-routing-tag':tag},
        body:JSON.stringify(body),signal,cache:'no-store'});
}

export function WorkspaceTransfers(props:TransferProps){
    const [online,setOnline]=useState(connected);
    useEffect(()=>{
        const update=()=>setOnline(connected());
        window.addEventListener('online',update);
        window.addEventListener('offline',update);
        return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)};
    },[]);
    if(!online||!connected())return null;
    return <OnlineTransfers {...props}/>;
}

function OnlineTransfers({scope,tag,maxOutputTokens,loop,sources,message,temporary}:TransferProps){
    const [snapshot,setSnapshot]=useState<Snapshot>();
    const [pending,wait]=useState(false);
    const [error,fail]=useState(false);
    const current=useRef<AbortController|null>(null);
    const stored=!temporary && !!tag;
    const run=snapshot?.run;
    const receipts=run?.checkpoint?.receipts;
    const labels={offload:'Background task',escalate:'Fallback',consult:'Consultation',collaborate:'Comparison',handoff:'Handoff'};
    const approved=useRef<Extract<WorkspaceRunCommand,{hybrid:'start'}>|undefined>(undefined);
    const running=run?.state==='running';
    const ready=stored && snapshot!==undefined && !pending && !running && !error;
    async function request(body:WorkspaceRunCommand){
        current.current?.abort();
        const next=new AbortController();
        current.current=next;
        wait(body.hybrid!=='status');
        try{
            const result=await command(body,next.signal,tag!);
            if(!next.signal.aborted){setSnapshot(result);fail(false);}
        }catch{
            if(!next.signal.aborted){setSnapshot(undefined);fail(true);}
        }finally{if(!next.signal.aborted)wait(false);}
    }
    useEffect(()=>{
        approved.current=undefined;
        if(stored)void request({hybrid:'status'});
        return ()=>current.current?.abort();
    },[stored,tag]);
    useEffect(()=>{
        if(!running||pending||error)return;
        const timer=setTimeout(()=>void request({hybrid:'status'}),1800);
        return ()=>clearTimeout(timer);
    },[snapshot,pending,error,running]);
    function start(mode:WorkspaceRunMode,targets:WorkspaceDestination[],text:string,reviewers?:WorkspaceReviewer[],fields?:string[],transfer?:true){
        if(!tag || !ready || !text.trim() || !snapshot)return;
        const body={hybrid:'start' as const,mode,targets,text,tag,reviewers,fields,after:snapshot.after,id:crypto.randomUUID(),...(transfer && {transfer})};
        approved.current=body;
        void request(body);
    }
    const enabled=sources.some(s=>s.hosted && s.schedules) && !temporary;
    const control=useReviewSchedule(enabled,tag);
    const chain=loop.recoveryModels;
    return <div className="space-y-2 text-xs empty:hidden">
        {enabled && <ScheduleStatus control={control}/>}
        {run && <div className="space-y-1 rounded border p-2" aria-live="polite">
            <strong>Background {run.mode==='recovery'?'fallback':'reply'} · {run.state}</strong>
            <p className="break-all">Attempt {run.attempt} · {run.destination.model}</p>
            {run.reviews?.map(review=><section key={review.id} className="border-t py-1">
                <strong>{review.name} · revision {review.revision}</strong>
                <span className="ml-1">Up to {review.maxOutputTokens} tokens</span>
                {review.reply && <p className="whitespace-pre-wrap break-words">{review.reply}</p>}
            </section>)}
            {run.reviews?.length===2 && run.reviews.every(r=>typeof r.reply==='string') && <p className="border-t pt-1 text-muted-foreground">
                Comparison · {run.reviews[0]!.reply!.trim()===run.reviews[1]!.reply!.trim()?'Exact match':'Replies differ'} · {run.reviews.map(r=>r.reply!.trim().length+' chars').join(' / ')}
            </p>}
            {run.reviews?.length===2 && run.reviews.every(r=>typeof r.reply==='string') && run.reviews[0]!.reply!.trim()===run.reviews[1]!.reply!.trim() && <p className="text-muted-foreground">Matching answers can still be wrong.</p>}
            {run.state==='withdrawn' && <p>A reviewer changed. The previous result is no longer available.</p>}
            {run.state==='unverified' && <p>A reply didn’t match its assigned field. No answer was saved.</p>}
            {run.reply && <p className="whitespace-pre-wrap break-words">{run.reply}</p>}
            {run.checkpoint && <p>{labels[run.checkpoint.goal]} · {run.checkpoint.control==='caller'?'Caller controls this request':'Destination controls this reply'} · {receipts?.filter(r=>r.status==='answered').length} answered</p>}
            {run.state==='interrupted' && <p>{receipts?.length===0?'Stopped before dispatch.':'Check delivery before starting again.'} No automatic retry was sent.</p>}
            {run.resumable && run.state==='interrupted' && approved.current?.id===run.id &&
                <Button size="sm" disabled={pending} onClick={()=>{
                    const body=approved.current;
                    if(body?.id===run.id)void request({...body,after:run.id,resume:true});
                }}>Resume approved request</Button>}
            {run.state==='unavailable' && <p>No approved model could start this request.</p>}
            <Button size="sm" variant="outline" disabled={pending}
                onClick={()=>void request({hybrid:running?'cancel':'clear',id:run.id})}>
                {running?'Cancel background run':'Clear result'}
            </Button>
        </div>}
        {error && <p role="alert">Couldn’t verify the run. <button className="underline" onClick={()=>void request({hybrid:'status'})}>Reconnect</button></p>}
        {message && message.failed && stored && !!chain?.length && <details key={message.id} className="space-y-2">
            <summary className="cursor-pointer">Review fallback models</summary>
            <p>Try these models in order only if a model is unavailable or refuses before streaming. Each may receive the text below with workspace instructions and skills. No history, files or tools.</p>
            <ol>{chain.map(({source,model},i)=>{
                const found=sources.find(s=>s.id===source);
                return <li className="break-words" key={i}>{i+1}. {found?sourceLabel(found):'Unavailable'} · {model}</li>;
            })}</ol>
            <RecoveryForm text={message.text} disabled={!ready} submit={text=>start('recovery',chain,text)} />
        </details>}
        {message && loop.handoff==='ask' && <WorkspaceHandoff key={message.id} scope={scope} sources={sources}
            offer={enabled&&stored?{control,maxOutput:Math.min(1024,maxOutputTokens??1024)}:undefined}
            allowPair={workspaceReviewLimit(loop,maxOutputTokens)>1} text={message.text} fallbackModels={loop.fallbackModels} ready={ready}
            background={stored?(target,text,reviewers,fields,transfer)=>start('handoff',[target],text,reviewers,fields,transfer):undefined}/>}
    </div>;
}
const storageNote='The latest background reply is saved on this server until cleared or replaced. Reopen chat to check it.';
function RecoveryForm({text,disabled,submit}:{text:string;disabled:boolean;submit:(value:string)=>void}){
    const [value,set]=useState(text);
    return <>
        <textarea aria-label="Fallback message" className="w-full rounded border bg-background p-2" rows={3}
            value={value} maxLength={32000} onChange={e=>set(e.target.value)}/>
        <p>{storageNote}</p>
        <Button size="sm" disabled={disabled||!value.trim()} onClick={()=>submit(value)}>Send to approved models</Button>
    </>;
}
