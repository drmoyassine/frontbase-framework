import {useQuery} from '@tanstack/react-query';
import type {PublicFormDraft} from '@frontbase/edge-core';

type Upload = NonNullable<PublicFormDraft['fields'][number]['upload']>;
type Item = {id:string;name:string;public?:boolean};
async function read(url:string,signal:AbortSignal) {
    const response=await fetch(url,{signal});
    if (!response.ok) throw Error('Storage unavailable');
    return response.json();
}
export function FormUploadSettings({value,change}:{value:Upload;change(value:Upload):void}) {
    const providers=useQuery<Item[]>({queryKey:['form-storage-providers'],queryFn:({signal})=>read('/api/storage/providers/',signal)});
    const buckets=useQuery<Item[]>({queryKey:['form-private-buckets',value.providerId],enabled:!!value.providerId,queryFn:async({signal})=>{
        const response=await read('/api/storage/buckets?provider_id='+encodeURIComponent(value.providerId),signal);
        return response.buckets.filter((b:Item)=>b.public===false);
    }});
    return <>
        <label>Storage connection<select value={value.providerId} onChange={e=>change({...value,providerId:e.target.value,bucket:''})}><option value="">Choose storage</option>{providers.data?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Private bucket<select value={value.bucket} onChange={e=>change({...value,bucket:e.target.value})}><option value="">Choose a private bucket</option>{buckets.data?.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Maximum file size (KiB)<input type="number" min={1} max={512} value={value.maxKiB} onChange={e=>change({...value,maxKiB:Number(e.target.value)})}/></label>
        {(providers.isError || buckets.isError) && <p role="alert">Could not load storage destinations.</p>}
    </>;
}
