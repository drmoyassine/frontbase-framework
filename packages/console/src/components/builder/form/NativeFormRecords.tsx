import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {PublicFormDraft} from '@frontbase/edge-core';

type Document = {details:Record<string,string>};
type Event = {fields:Record<string,string>;documents?:Document[];source:{path:string}};
type Records = {
    appointments?:{id:string;resource_key:string;starts_at:number;ends_at:number;schedule_zone:string;status:string;booking?:Event}[];
    applications?:{id:string;createdAt:string;application:Event}[];
};

export function NativeFormRecords({form,formId}:{form:PublicFormDraft;formId:string}) {
    const appointment=form.submission?.kind==='appointment';
    const resource=form.fields.find(field=>field.appointment)?.appointment?.resource;
    const base=appointment?'/api/project/appointments/':'/api/project/applications/';
    const [open,setOpen]=useState(false);
    const [error,setError]=useState('');
    const [start,setStart]=useState('');
    const [end,setEnd]=useState('');
    const [saving,setSaving]=useState(false);
    const [move,setMove]=useState<{id:string;value:string}|null>(null);
    const records=useQuery<Records>({
        queryKey:['native-form-records',formId,base,resource],enabled:open,
        queryFn:async({signal})=>{
            const scope=appointment?(resource?'?resource='+encodeURIComponent(resource):''):'?form='+encodeURIComponent(formId);
            const response=await fetch(base+scope,{signal});
            if(!response.ok)throw Error('Records could not be loaded');
            return response.json();
        },
    });
    const date=(value:string|number,zone?:string)=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(typeof value==='number'?value:value));
    const name=(event?:Event)=>[event?.fields.first_name,event?.fields.last_name].filter(Boolean).join(' ');
    async function update(path:string,body?:Record<string,string>){
        setError('');setSaving(true);
        try{
            const response=await fetch(base+path,{method:'POST',...(body && {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
            if(!response.ok)throw Error(response.status===409?'This time already overlaps another appointment or block.':'Could not save this change.');
            await records.refetch();
            setMove(null);
        }catch(reason){setError(reason instanceof Error?reason.message:'Could not save this change.');}
        finally{setSaving(false);}
    }
    return <details onToggle={event=>setOpen(event.currentTarget.open)}>
        <summary>{appointment?'Booking records':'Application records'}</summary>
        {open && <div className="space-y-2 py-2">
            {appointment && resource && <fieldset className="space-y-2">
                <legend>Block time for {resource}</legend>
                <p className="text-xs">Times are in your browser time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
                <label>From<Input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
                <label>Until<Input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label>
                <Button type="button" size="sm" disabled={saving || !start || !end || start>=end} onClick={()=>void update('block/',{
                    resource,start:new Date(start).toISOString(),end:new Date(end).toISOString(),
                })}>Block time</Button>
            </fieldset>}
            {error && <p role="alert">{error}</p>}
            {records.isPending && <p>Loading…</p>}
            {records.isError && <p role="alert">Records could not be loaded.</p>}
            {records.data?.appointments?.filter(row=>!resource||row.resource_key===resource).map(row=><section key={row.id} className="border-t py-2">
                <strong>{date(Number(row.starts_at),row.schedule_zone)}</strong>
                <p>{name(row.booking)||row.resource_key} · {row.status}</p>
                {row.booking && <><p>{row.booking.fields.email}</p><small>{row.booking.source.path}</small></>}
                {row.status==='confirmed' && <Button type="button" size="sm" variant="outline"
                    onClick={()=>setMove({id:row.id,value:''})}>Reschedule</Button>}
                {move?.id===row.id && <div>
                    <label>New start in your time zone<Input type="datetime-local" value={move.value} onChange={e=>setMove({id:row.id,value:e.target.value})}/></label>
                    <Button type="button" size="sm" disabled={saving||!move.value} onClick={()=>void update(encodeURIComponent(row.id)+'/reschedule/',{
                        expected:new Date(Number(row.starts_at)).toISOString(),start:new Date(move.value).toISOString(),
                    })}>Save new time</Button>
                </div>}
                {row.status!=='cancelled' && <Button type="button" variant="ghost" size="sm" disabled={saving}
                    onClick={()=>void update(encodeURIComponent(row.id)+'/cancel/')}>{row.status==='blocked'?'Remove block':'Cancel appointment'}</Button>}
            </section>)}
            {records.data?.applications?.map(row=><section key={row.id} className="border-t py-2">
                <strong>{name(row.application)}</strong>
                <p>{date(row.createdAt)} · {row.application.fields.intake}</p>
                <p>{row.application.fields.email}</p>
                <small>{row.application.source.path}</small>
                {row.application.documents?.map((document,index)=><div key={index}>
                    <a className="underline" href={base+encodeURIComponent(row.id)+'/documents/'+index+'/'}>Download document {index+1}</a>
                    {Object.values(document.details).filter(Boolean).map((value,i)=><p key={i}>{value}</p>)}
                </div>)}
            </section>)}
        </div>}
    </details>;
}
