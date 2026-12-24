import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {reviewFields,reviewQuestion} from '@frontbase/agent/control-plane';
import type {ReviewPlan,ReviewCommand,ReviewStatus} from '@frontbase/agent/control-plane';
import {modelApi,modelRequest} from './workspaceModels';
import {offlineBuilderActive} from '@/lib/offline-builder/mode';

type Snapshot={after:string|null;schedule:ReviewStatus|null};
type Action=ReviewCommand extends infer C ? C extends ReviewCommand ? Omit<C,'hybrid'>:never:never;
const field='mt-1 block w-full rounded border bg-background p-2 text-xs';
const minute=60000;
const stamp=(time:number,timeZone:string)=>new Date(time).toLocaleString(undefined,{timeZone});
const currentZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';

export function useReviewSchedule(enabled:boolean,tag?:string){
    const [view,set]=useState<Snapshot>();
    const [pending,wait]=useState(false);
    const [error,fail]=useState(false);
    const controller=useRef<AbortController|null>(null);
    async function request(cmd:Action){
        controller.current?.abort();
        const current=new AbortController();
        controller.current=current;
        wait(true);
        try{
            if(offlineBuilderActive()||navigator.onLine===false)throw Error('Offline');
            const reply=await modelRequest<Snapshot>(modelApi+'/chat',{method:'POST',signal:current.signal,
                headers:{'content-type':'application/json',...(tag&&{'x-frontbase-routing-tag':tag})},
                body:JSON.stringify({hybrid:'schedule',...cmd}),cache:'no-store'});
            if(!current.signal.aborted){set(reply);fail(false)}
        }catch{
            if(!current.signal.aborted){set(undefined);fail(true)}
        }finally{if(!current.signal.aborted)wait(false)}
    }
    useEffect(()=>{
        set(undefined);fail(false);
        if(enabled)void request({action:'status'});
        return ()=>controller.current?.abort();
    },[enabled,tag]);
    useEffect(()=>{
        const s=view?.schedule;
        if(!enabled||!s||pending||!['ready','running'].includes(s.state))return;
        const timer=setTimeout(()=>void request({action:'status'}),s.state==='running'?3000:
            Math.max(5000,Math.min(s.next-Date.now()+5000,60000)));
        return ()=>clearTimeout(timer);
    },[enabled,view,pending]);
    return {view,pending,error,request};
}

type Control=ReturnType<typeof useReviewSchedule>;
export function ScheduleStatus({control}:{control:Control}){
    const {view,pending,error,request}=control;
    const s=view?.schedule;
    if(error)return <p role="alert">Couldn’t confirm the schedule. <button className="underline"
        onClick={()=>void request({action:'status'})}>Refresh</button></p>;
    if(!s)return null;
    const active=['ready','paused','running'].includes(s.state);
    const update=(action:'resume'|'pause'|'cancel'|'clear')=>void request({action,version:s.version});
    return <details className="space-y-2 rounded border p-2">
        <summary className="cursor-pointer font-medium">Scheduled review · {s.state} · {s.used}/{s.limit}</summary>
        <p>{s.model} · {s.policy.replace(/-/g,' ')} · up to {s.maxOutput} output tokens per run</p>
        {s.state==='ready'&&<p>Next run {stamp(s.next,s.timeZone)} ({s.timeZone})</p>}
        {active&&<p>Expires {stamp(s.expires,s.timeZone)} ({s.timeZone})</p>}
        {s.state==='paused'&&<p>Missed runs are skipped. Resume to allow the next eligible run.</p>}
        {s.state==='interrupted'&&<p>Delivery was uncertain. No retry was sent.</p>}
        {s.state==='unverified'&&<p>A reply didn’t match its assigned field. The schedule stopped and no answer was saved.</p>}
        {s.state==='revoked'&&<p>Authorization or a published revision changed. Previous answers are hidden.</p>}
        {s.reviews.map(r=><section className="border-t pt-1" key={r.id}>
            <strong>{r.name} · revision {r.revision}</strong>
            <span className="ml-1 text-muted-foreground">Up to {r.maxOutputTokens} tokens</span>
            {r.reply&&<p className="whitespace-pre-wrap break-words">{r.reply}</p>}
        </section>)}
        {s.reviews.length===2 && s.reviews.every(r=>typeof r.reply==='string') && <p className="border-t pt-1 text-muted-foreground">
            Comparison · {s.reviews[0]!.reply!.trim()===s.reviews[1]!.reply!.trim()?'Exact match':'Replies differ'} · {s.reviews.map(r=>r.reply!.trim().length+' chars').join(' / ')}
        </p>}
        {s.reviews.length===2 && s.reviews.every(r=>typeof r.reply==='string') && s.reviews[0]!.reply!.trim()===s.reviews[1]!.reply!.trim() && <p className="text-muted-foreground">Matching answers can still be wrong.</p>}
        <details><summary className="cursor-pointer">Activity</summary>
            <ol>{s.events.map(({at,event},i)=><li key={i}>{stamp(at,s.timeZone)} · {event}</li>)}</ol>
        </details>
        <div className="flex flex-wrap gap-2">
            {s.state==='ready'&&<Button type="button" variant="outline" size="sm" disabled={pending} onClick={()=>update('pause')}>Pause</Button>}
            {s.state==='paused'&&<Button type="button" variant="outline" size="sm" disabled={pending} onClick={()=>update('resume')}>Resume</Button>}
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={()=>update(active?'cancel':'clear')}>
                {active?'Cancel schedule':'Clear review and activity'}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={()=>void request({action:'status'})}>Refresh</Button>
        </div>
    </details>;
}

export type ScheduleOffer={control:Control;maxOutput:number};
/** The exact-field check shared by a scheduled review and a background child
 * run. It only picks one eligible label per reviewer from the user's own text;
 * the server compares each reply with that field. The last paragraph names the
 * consequence for the caller, because the next button stays disabled until
 * every reviewer has a field. */
export function ReviewFieldCheck({text,reviewers,checked,onChecked,selection,onSelection,note,caption}:{
    text:string;reviewers:{id:string}[];checked:boolean;onChecked:(value:boolean)=>void;
    selection:Record<string,string>;onSelection:(value:Record<string,string>)=>void;note:string;caption:string;
}){
    const fields=reviewFields(text);
    const labels=reviewers.map(r=>selection[r.id]??'');
    const complete=labels.every(label=>fields.some(f=>f.label===label));
    return <>
        {(fields.length>0||checked)&&<label className="block">
            <input type="checkbox" checked={checked} onChange={e=>onChecked(e.target.checked)}/> {caption}
        </label>}
        {checked&&<div className="space-y-2">
            <p>{note}</p>
            {reviewers.map(({id},i)=><label className="block" key={id}>Field for reviewer {i+1}
                <select className={field} value={labels[i]} onChange={e=>onSelection({...selection,[id]:e.target.value})}>
                    <option value="">Choose a unique label</option>
                    {fields.map(f=><option key={f.label} value={f.label}>{f.label}</option>)}
                </select>
                {labels[i]&&<span>{reviewQuestion(labels[i]!)}</span>}
            </label>)}
            {!complete&&<p>Choose a field for each reviewer, or turn off the exact-field check.</p>}
        </div>}
    </>;
}
const scheduleFieldNote='Each reviewer sees all the text and one question below. An exact copy of the assigned line is accepted without its label, with the spacing it was written. Any other mismatch, including case, stops the schedule and hides the result.';
export function ScheduleForm({offer,reviewers,text,model}:{offer:ScheduleOffer;reviewers:ReviewPlan['reviewers'];text:string;model:string}){
    const [checked,verify]=useState(false);
    const [selection,choose]=useState<Record<string,string>>({});
    const fields=reviewFields(text);
    const labels=reviewers.map(r=>selection[r.id]??'');
    const check=checked && labels.every(label=>fields.some(f=>f.label===label));
    const [date,setDate]=useState('');
    const [intervalMinutes,frequency]=useState(60);
    const [limit,count]=useState(1);
    const [policy,rule]=useState<ReviewPlan['policy']>('fixed');
    const {control:{view,request,pending},maxOutput}=offer;
    if(!view)return null;
    if(view.schedule)return <p>Clear the existing scheduled review before creating another.</p>;
    const first=new Date(date).getTime();
    const zone=currentZone();
    const valid=first>Date.now() && first<=Date.now()+7*86400000 && limit>0 && limit<=12 && Number.isInteger(limit);
    const pair=reviewers.length===2 && limit>1;
    const plan={...(check&&{fields:labels}),text,reviewers,model,timeZone:zone,first,intervalMinutes,limit,policy:pair?policy:'fixed' as const};
    return <details className="space-y-2 border-t pt-2">
        <summary className="cursor-pointer">Schedule this review</summary>
        <label className="block">First run within seven days ({zone})
            <input className={field} type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/>
        </label>
        <label className="block">Run limit (1–12)
            <input className={field} type="number" min={1} max={12} value={limit||''} onChange={e=>count(Number(e.target.value))}/>
        </label>
        {limit>1&&<label className="block">Repeat
            <select className={field} value={intervalMinutes} onChange={e=>frequency(Number(e.target.value))}>
                <option value={15}>Every 15 minutes</option><option value={60}>Every hour</option><option value={1440}>Every 24 hours</option>
            </select>
        </label>}
        <ReviewFieldCheck text={text} reviewers={reviewers} checked={checked} onChecked={verify}
            selection={selection} onSelection={choose} note={scheduleFieldNote} caption="Require an exact field value on every run"/>
        {pair&&<label className="block">After both replies
            <select className={field} value={policy} onChange={e=>rule(e.target.value as ReviewPlan['policy'])}>
                <option value="fixed">Continue to the limit</option>
                <option value="pause-on-difference">Pause if text differs</option>
                <option value="finish-on-agreement">Stop if text matches</option>
            </select>
        </label>}
        {pair&&policy!=='fixed'&&<p>Compares exact text after trimming. Matching answers can still be wrong.</p>}
        {valid&&<p>Up to {limit*reviewers.length} calls and {maxOutput*limit} output tokens. Expires {stamp(first+(limit-1)*intervalMinutes*minute+5*minute,zone)}.</p>}
        <p>Docker saves the message above until the schedule ends and runs it even after you close chat. No tools or writes. Reviewers get the same message each time. The latest result is kept until cleared.</p>
        {text.length>4000&&<p role="alert">Shorten this message to 4,000 characters to schedule it.</p>}
        <Button type="button" size="sm" disabled={!valid||(checked&&!check)||!text.trim()||text.length>4000||pending}
            onClick={()=>void request({action:'approve',plan,after:view.after})}>Save message and schedule</Button>
    </details>;
}
