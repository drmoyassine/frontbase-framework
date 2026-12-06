import {useState} from 'react';
import {appointmentScheduleSchema,appointmentSlots,type AppointmentSchedule} from '@frontbase/edge-core';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

type Hours = AppointmentSchedule['weekly'][number];
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const numeric = [
    ['duration','Duration (minutes)',5,480],['interval','Starts every (minutes)',5,480],
    ['before','Buffer before (minutes)',0,120],['after','Buffer after (minutes)',0,120],
    ['notice','Minimum notice (minutes)',0,43200],['horizon','Booking window (days)',1,180],
] as const;

function HoursEditor({hours,change}:{hours:Hours;change(hours:Hours):void}) {
    return <div className="space-y-2">
        {!hours.length && <p>Closed</p>}
        {hours.map((window,index)=><div key={index} className="flex flex-wrap items-end gap-2">
            <label>From<Input type="time" value={window.start} onChange={e=>change(hours.map((item,i)=>i===index?{...item,start:e.target.value}:item))}/></label>
            <label>Until<Input type="time" value={window.end==='24:00'?'00:00':window.end} onChange={e=>change(hours.map((item,i)=>i===index?{...item,end:e.target.value==='00:00'?'24:00':e.target.value}:item))}/></label>
            <Button type="button" size="sm" variant="ghost" onClick={()=>change(hours.filter((_,i)=>i!==index))}>Remove hours</Button>
        </div>)}
        <Button type="button" size="sm" variant="outline" disabled={hours.length>=8} onClick={()=>change([...hours,{start:'09:00',end:'12:00'}])}>Add hours</Button>
    </div>;
}

export function AppointmentFieldSettings({value,change}:{value:AppointmentSchedule;change(value:AppointmentSchedule):void}) {
    const [preview,setPreview]=useState('');
    const [zone,setZone]=useState('');
    const parsed=appointmentScheduleSchema.safeParse(value);
    const edit=(patch:Partial<AppointmentSchedule>)=>change({...value,...patch});
    const time=Date.parse(preview+'T00:00:00Z');
    const slots=parsed.success && Number.isFinite(time)?appointmentSlots(parsed.data,{start:time,end:time+86400000},Date.now()):[];
    let format: Intl.DateTimeFormat|undefined;
    try {format=new Intl.DateTimeFormat(undefined,{timeZone:zone||value.timeZone,dateStyle:'short',timeStyle:'short'});}catch{/* Keep invalid drafts editable. */}
    return <fieldset className="space-y-3">
        <legend>Booking schedule</legend>
        <label>Staff resource key<Input value={value.resource} maxLength={80} onChange={e=>edit({resource:e.target.value})}/></label>
        <p className="text-xs text-muted-foreground">Use the same key on forms that book the same counselor.</p>
        <label>Schedule time zone<Input value={value.timeZone} placeholder="Asia/Kuwait" onChange={e=>edit({timeZone:e.target.value})}/></label>
        <label><input type="checkbox" checked={value.paused} onChange={e=>edit({paused:e.target.checked})}/> Pause bookings</label>
        <div className="grid grid-cols-2 gap-2">{numeric.map(([key,label,min,max])=><label key={key}>{label}<Input type="number" min={min} max={max} value={value[key]} onChange={e=>edit({[key]:Number(e.target.value)})}/></label>)}</div>
        <details><summary>Weekly hours</summary>
            {value.weekly.map((hours,index)=><fieldset key={index} className="border-b py-2"><legend>{weekdays[index]}</legend>
                <HoursEditor hours={hours} change={next=>edit({weekly:value.weekly.map((day,i)=>i===index?next:day)})}/>
                {index===0 && <Button type="button" size="sm" variant="ghost" onClick={()=>edit({weekly:value.weekly.map(()=>hours)})}>Copy Sunday to all days</Button>}
            </fieldset>)}
        </details>
        <details><summary>Date overrides</summary>
            {value.overrides.map((item,index)=>{
                const update=(patch:Partial<typeof item>)=>edit({overrides:value.overrides.map((row,i)=>i===index?{...row,...patch}:row)});
                return <fieldset className="space-y-2 border-b py-2" key={index}><legend>Override {index+1}</legend>
                    <label>First date<Input type="date" value={item.from} onChange={e=>update({from:e.target.value})}/></label>
                    <label>Last date<Input type="date" value={item.to} onChange={e=>update({to:e.target.value})}/></label>
                    <HoursEditor hours={item.hours} change={hours=>update({hours})}/>
                    <Button type="button" variant="ghost" size="sm" onClick={()=>edit({overrides:value.overrides.filter((_,i)=>i!==index)})}>Remove override</Button>
                </fieldset>;
            })}
            <Button type="button" variant="outline" disabled={value.overrides.length>=48} onClick={()=>{
                const date=new Date().toISOString().slice(0,10);
                edit({overrides:[...value.overrides,{from:date,to:date,hours:[]}]});
            }}>Add date override</Button>
        </details>
        <details><summary>Picker labels</summary>
            {([['chooseDate','Date label'],['chooseTime','Time label'],['timeZoneLabel','Time zone label']] as const).map(([key,label])=>
                <label key={key}>{label}<Input value={value[key]??''} maxLength={80} onChange={e=>edit({[key]:e.target.value||undefined})}/></label>)}
        </details>
        <details><summary>Preview configured hours</summary>
            <label>Date<Input type="date" value={preview} onChange={e=>setPreview(e.target.value)}/></label>
            <label>Display time zone<Input value={zone} placeholder={value.timeZone} onChange={e=>setZone(e.target.value)}/></label>
            {preview && format && <div>{slots.length?slots.slice(0,60).map(slot=><div key={slot.start}>{format.format(slot.start)}</div>):'No available times in this preview.'}</div>}
        </details>
    </fieldset>;
}
