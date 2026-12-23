import { useState } from 'react';
import type { LoopSettings } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';
import { sourceLabel, useModelCatalog, useSourceModels } from './workspaceModels';

type Targets = NonNullable<LoopSettings['fallbackModels']>;

export default function WorkspaceFallbackModels({value,onChange,recovery=false}:{recovery?:boolean;value:Targets; onChange:(next:Targets)=>void}) {
    const {sources,scope,catalog}=useModelCatalog(true);
    const [id,setId]=useState('');
    const [model,setModel]=useState('');
    const choices=sources.filter(s=>s.provider!=='browser');
    const selected=choices.find(s=>s.id===id);
    const {availableModels,discovered}=useSourceModels(selected,scope,!!selected);
    const target=selected?.model ?? (availableModels.includes(model)?model:'');
    const addable=!!target && !!selected && !value.some(p=>p.source===id && p.model===target);
    const field='min-w-0 max-w-full rounded border bg-background p-2';
    return <fieldset className="min-w-0 space-y-2 rounded border p-3">
        <legend className="px-1">{recovery?'Fallback models':'Second opinion destinations'}</legend>
        <p className="text-xs text-muted-foreground">{recovery?'After a failed text turn, offer this list for review. No automatic transfer. Empty disables fallback.' : value.length ?
            'Only these models can receive a reviewed message, in the order shown. Unavailable destinations are skipped.' :
            'All available hosted destinations are allowed. Add up to four models to restrict the choices.'}</p>
        <ol className="space-y-1">
            {value.map((pair,i)=>{
                const source=choices.find(s=>s.id===pair.source);
                return <li key={JSON.stringify(pair)} className="flex flex-wrap items-center gap-1">
                    <span className="min-w-0 flex-1 break-words">{i+1}. {source ? source.name : 'Unavailable'} · {pair.model}</span>
                    {i>0 && <Button type="button" variant="outline" size="sm" aria-label={'Move '+pair.model+' up'} onClick={()=>{
                        const next=value.slice();
                        [next[i-1],next[i]]=[next[i],next[i-1]];
                        onChange(next);
                    }}>Move up</Button>}
                    <Button type="button" variant="outline" size="sm" aria-label={'Remove '+pair.model} onClick={()=>onChange(value.filter((_,j)=>j!==i))}>Remove</Button>
                </li>;
            })}
        </ol>
        {value.length<4 && <div className="flex flex-wrap gap-2">
            <select className={field} aria-label="Fallback provider" value={selected?.id ?? ''} onChange={e=>{setId(e.target.value);setModel('')}}>
                <option value="">Choose provider</option>
                {choices.map(s=><option key={s.id} value={s.id}>{sourceLabel(s)}</option>)}
            </select>
            {selected && <select className={field} aria-label={recovery?'Fallback model':'Second opinion model'} value={target} disabled={!!selected.model} onChange={e=>setModel(e.target.value)}>
                <option value="">Choose model</option>
                {availableModels.map(m=><option key={m} value={m}>{m}</option>)}
            </select>}
            <Button type="button" size="sm" variant="outline" disabled={!addable}
                onClick={()=>{if(addable)onChange([...value,{source:id,model:target}])}}>Add model</Button>
        </div>}
        {(catalog.isError || (selected && discovered.isError)) && <p role="status">Couldn’t load destinations. Check the connection and try again.</p>}
    </fieldset>;
}
