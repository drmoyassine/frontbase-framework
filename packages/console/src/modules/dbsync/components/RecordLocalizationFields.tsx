import {listInvalidation} from '@frontbase/types';
import {useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {api} from '../api';
import type {ViewAsset} from './SavedViewInspector';

type Mode='source'|'localized';
type Field={name:string;mode:Mode};
type Settings={revision:number;fields:Field[];supported?:boolean};
type Column={name:string;type?:string;primary_key?:boolean};

export function RecordLocalizationFields({view,columns}:{view:ViewAsset;columns:Column[]}) {
    const [open,setOpen]=useState(false);
    return <details onToggle={event=>setOpen(event.currentTarget.open)} className="my-3 rounded border p-3">
        <summary className="cursor-pointer font-medium">Field localization</summary>
        {open && <LocalizationSettings key={view.id} view={view} columns={columns}/>}
    </details>;
}

function LocalizationSettings({view,columns}:{view:ViewAsset;columns:Column[]}) {
    const client=useQueryClient();
    const queryKey=['record-localization',view.datasource_id,view.source_schema??'public',view.target_table];
    const path='/views/'+encodeURIComponent(view.id)+'/localization/';
    const query=useQuery({queryKey,queryFn:()=>api.get<Settings>(path).then(result=>result.data)});
    const [edits,setEdits]=useState<Record<string,Mode|undefined>>({});
    const [status,setStatus]=useState('');
    const [saving,setSaving]=useState(false);
    if (!query.data) return <p className="mt-2 text-sm">{query.error?'Field localization is unavailable.':'Loading field localization…'}</p>;
    const settings=query.data;
    if(settings.supported===false) return <p className="mt-2 text-sm">Field localization is available for Supabase Saved Views.</p>;
    const current=new Map(settings.fields.map(field=>[field.name,field.mode]));
    const eligible=columns.filter(column=>!column.primary_key && /^[a-z_][a-z0-9_]{0,127}$/i.test(column.name)
        && /^(text|varchar|character varying|character|char|smallint|integer|bigint|numeric|decimal|real|double precision|boolean|date)$/i.test(column.type??''));
    async function save() {
        setSaving(true);
        setStatus('');
        try {
            const fields=new Map(current);
            for (const [name,mode] of Object.entries(edits)) if(mode) fields.set(name,mode); else fields.delete(name);
            const response=await api.put<Settings>(path,{expectedRevision:settings.revision,fields:[...fields].map(([name,mode])=>({name,mode}))});
            client.setQueryData(queryKey,response.data);
            await client.invalidateQueries(listInvalidation({dataSourceId:view.datasource_id,sourceSchema:view.source_schema,tableName:view.target_table}));
            setEdits({});
            setStatus('Field localization saved.');
        } catch {
            setStatus('Settings could not be saved. Check the field types and primary key, or reload to get recent changes.');
        } finally {setSaving(false);}
    }
    return <div className="mt-3 space-y-3">
        <p className="text-sm text-muted-foreground">Applies to this table across Saved Views. An approved value stays visible while its source change is reviewed.</p>
        {eligible.length===0&&<p className="text-sm">No configurable fields in this view.</p>}
        {eligible.map(({name})=><label key={name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{name}</span>
            <select aria-label={'Localization for '+name} disabled={saving} className="rounded border bg-background p-1"
                value={(Object.hasOwn(edits,name)?edits[name]:current.get(name))??''}
                onChange={event=>setEdits(prior=>({...prior,[name]:event.target.value ? event.target.value as Mode : undefined}))}>
                <option value="">Use existing behavior</option>
                <option value="source">Use source value</option>
                <option value="localized">Use localized value</option>
            </select>
        </label>)}
        <Button size="sm" onClick={()=>void save()} disabled={saving||!Object.keys(edits).length}>Save localization</Button>
        {status&&<p role="status" className="text-sm">{status}</p>}
    </div>;
}
