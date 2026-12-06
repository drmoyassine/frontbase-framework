import {useQuery} from '@tanstack/react-query';
import type {PublicFormDraft} from '@frontbase/edge-core';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {bucketUploadSecurity,bucketUploadSecurityHref,bucketUploadSecurityKey,uploadSecurityLabel} from '@/lib/bucket-upload-security';

type Upload = NonNullable<PublicFormDraft['fields'][number]['upload']>;
type Item = {id:string;name:string;public?:boolean};
async function read(url:string,signal:AbortSignal) {
    const response=await fetch(url,{signal});
    if (!response.ok) throw Error('Storage unavailable');
    return response.json();
}
type Detail=NonNullable<Upload['details']>[number];
export function FormUploadSettings({value,change,image=false}:{value:Upload;change(value:Upload):void;image?:boolean}) {
    const providers=useQuery<Item[]>({queryKey:['form-storage-providers'],queryFn:({signal})=>read('/api/storage/providers/',signal)});
    const buckets=useQuery<Item[]>({queryKey:['form-private-buckets',value.providerId],enabled:!!value.providerId && value.providerId!=='unconfigured',queryFn:async({signal})=>{
        const response=await read('/api/storage/buckets?provider_id='+encodeURIComponent(value.providerId),signal);
        return response.buckets.filter((b:Item)=>b.public===false);
    }});
    const hasDestination=!!value.providerId && value.providerId!=='unconfigured' && !!value.bucket;
    const security=useQuery({
        queryKey:bucketUploadSecurityKey(value.providerId,value.bucket),enabled:hasDestination,
        queryFn:({signal})=>bucketUploadSecurity(value.providerId,value.bucket,{signal}),
    });
    const supported = image?['png','jpg','jpeg'] as const:['pdf','png','jpg','jpeg'] as const;
    const details=value.details??[];
    const update=(index:number,patch:Partial<Detail>)=>change({...value,details:details.map((detail,i)=>i===index?{...detail,...patch}:detail)});
    return <>
        <label>Storage connection<select value={value.providerId} onChange={e=>change({...value,providerId:e.target.value,bucket:''})}><option value="">Choose storage</option>{providers.data?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Private bucket<select value={value.bucket} onChange={e=>change({...value,bucket:e.target.value})}><option value="">Choose a private bucket</option>{buckets.data?.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        {hasDestination && <div className="space-y-1 text-sm">
            <p role="status">{security.data ? uploadSecurityLabel(security.data) : security.isError ? 'Could not load upload security.' : 'Checking upload security…'}</p>
            <a className="underline" href={bucketUploadSecurityHref(value.providerId,value.bucket)} target="_blank" rel="noopener noreferrer">Manage bucket upload security</a>
        </div>}
        <label>Maximum file size (KiB)<Input type="number" min={1} max={value.extensions||value.details||value.maxFiles?4096:512} value={value.maxKiB} onChange={e=>change({...value,maxKiB:Number(e.target.value)})}/></label>
        <fieldset><legend>Accepted extensions</legend><div className="flex flex-wrap gap-2">{supported.map(extension=>
            <label key={extension}><input type="checkbox" checked={(value.extensions??supported).includes(extension)} onChange={e=>change({...value,
                extensions:e.target.checked?[...value.extensions??supported,extension]:(value.extensions??supported).filter(item=>item!==extension),
            })}/> .{extension}</label>)}</div></fieldset>
        <label><input type="checkbox" checked={(value.maxFiles??1)>1} onChange={e=>change({...value,maxFiles:e.target.checked?6:1})}/> Allow multiple files</label>
        {(value.maxFiles??1)>1 && <label>Maximum files<Input type="number" min={2} max={12} value={value.maxFiles} onChange={e=>change({...value,maxFiles:Number(e.target.value)})}/></label>}
        <details><summary>Fields per file</summary>
            {details.map((detail,index)=><fieldset key={detail.key} className="space-y-2 border-b p-2"><legend>{detail.label}</legend>
                <label>Label<Input value={detail.label} maxLength={80} onChange={e=>update(index,{label:e.target.value})}/></label>
                <label>Help text<Input value={detail.hint??''} maxLength={160} onChange={e=>update(index,{hint:e.target.value||undefined})}/></label>
                <label>Type<select value={detail.kind} onChange={e=>{
                    const kind=e.target.value as Detail['kind'];
                    update(index,{kind,choices:kind==='select'?[{value:'option_1',label:'Option 1'}]:undefined});
                }}><option value="select">Dropdown</option><option value="text">Short text</option><option value="textarea">Text area</option></select></label>
                <label><input type="checkbox" checked={detail.required} onChange={e=>update(index,{required:e.target.checked})}/> Required</label>
                {detail.kind==='select'?<div className="space-y-1">
                    {detail.choices!.map((item,i)=><div className="flex items-end gap-1" key={item.value}>
                        <label>Option {i+1}<Input value={item.label} maxLength={80} onChange={e=>update(index,{
                            choices:detail.choices!.map((choice,j)=>j===i?{...choice,label:e.target.value}:choice),
                        })}/></label>
                        <Button type="button" variant="ghost" size="sm" disabled={detail.choices!.length<=1} onClick={()=>update(index,{choices:detail.choices!.filter((_,j)=>i!==j)})}>Remove</Button>
                    </div>)}
                    <Button type="button" variant="outline" size="sm" disabled={detail.choices!.length>=24} onClick={()=>{
                        let n=1;while(detail.choices!.some(option=>option.value==='option_'+n))n++;
                        update(index,{choices:[...detail.choices!,{value:'option_'+n,label:'Option '+n}]});
                    }}>Add option</Button>
                </div>:<label>Maximum characters<Input type="number" min={1} max={500} value={detail.maxLength??(detail.kind==='textarea'?500:254)} onChange={e=>update(index,{maxLength:Number(e.target.value)})}/></label>}
                <Button type="button" variant="ghost" size="sm" onClick={()=>change({...value,details:details.filter((_,i)=>i!==index)})}>Remove field</Button>
            </fieldset>)}
            <Button type="button" variant="outline" size="sm" disabled={details.length>=6} onClick={()=>{
                let n=1;while(details.some(detail=>detail.key==='detail_'+n))n++;
                change({...value,details:[...details,{key:'detail_'+n,label:'New field',kind:'text',required:false}]});
            }}>Add field per file</Button>
        </details>
        {(providers.isError || buckets.isError) && <p role="alert">Could not load storage destinations.</p>}
    </>;
}
