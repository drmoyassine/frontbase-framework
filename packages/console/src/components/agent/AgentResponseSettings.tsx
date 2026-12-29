import { defaultGeneration, type LoopSettings, type WorkspaceGeneration } from '@frontbase/agent/control-plane';
import { Input } from '@/components/ui/input';

type Settings = { generation?: WorkspaceGeneration; loop?: LoopSettings };
export function AgentResponseSettings<T extends Settings>({ draft, setDraft, version, visitor = false }: {
    draft: T; setDraft: (next: T) => void; version?: number; visitor?: boolean;
}) {
    return <>
        <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Response settings</summary>
            {!visitor && <label className="my-3 flex items-center gap-2">
                <input type="checkbox" checked={!!draft.loop?.views}
                    onChange={e=>setDraft({...draft,loop:{...draft.loop,views:e.target.checked}})} />Allow cards, metrics, tables and bar charts in replies
            </label>}
            <p className="my-2 text-xs text-muted-foreground">{visitor ? 'Blank values use visitor defaults (384 tokens, temperature 0).' : 'Leave blank for model defaults.'} These settings travel with the published revision. Provider limits still apply.</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                {([['maxOutputTokens','Reply limit (tokens)',1,1024,1], ['temperature','Temperature',0,2,0.01],
                   ['topP','Top P',0.01,1,0.01]] as const).map(([key,label,min,max,step]) =>
                    <label key={key} className="grid gap-1">{label}
                        <Input type="number" name={key} min={min} max={max} step={step} placeholder="Model default"
                            value={draft.generation?.[key] ?? ''} onChange={e=>{
                                const value=e.target.value ? e.target.valueAsNumber : null;
                                setDraft({...draft,generation:{...defaultGeneration,...draft.generation,[key]:value}});
                            }} />
                    </label>)}
            </div>
            <label className="mt-3 grid gap-1">Stop phrases
                <textarea rows={2} className="rounded-md border bg-background p-2"
                    placeholder="One phrase per line, up to four" defaultValue={draft.loop?.stopSequences?.join('\n') ?? ''}
                    key={version}
                    onChange={event=>{
                        const next = {...draft.loop};
                        const stops = event.target.value.split('\n').filter(line=>line.trim());
                        if (stops.length) next.stopSequences=stops;
                        else delete next.stopSequences;
                        setDraft({...draft,loop:next});
                    }}/>
            </label>
            <p className="mt-1 text-xs text-muted-foreground">Stop generation before a matching phrase. Use only with models that support custom stops.</p>
        </details>
        <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Browser performance</summary>
            <p className="my-2 text-xs text-muted-foreground">These settings apply only to wllama. Available cores and browser isolation can reduce the thread count. Sampling filters need a temperature above zero.</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                {([['browserThreads','CPU threads',1,12,1,6],['browserTopK','Top K',1,200,1,null],
                   ['browserMinP','Min P',0,1,0.01,null],
                   ['browserRepetitionPenalty','Repetition penalty',1,2,0.01,null],
                   ['browserRetentionMinutes','Keep session (minutes)',0,15,1,15]] as const).filter(([key])=>!visitor || key!=='browserRetentionMinutes').map(([key,label,min,max,step,hint])=>
                    <label key={key} className="grid gap-1">{label}
                        <Input type="number" name={key} min={min} max={max} step={step}
                            placeholder={hint ? String(hint) : 'Runtime default'} value={draft.loop?.[key] ?? ''}
                            onChange={e=>{
                                const next={...draft.loop};
                                if(e.target.value)next[key]=e.target.valueAsNumber;else delete next[key];
                                setDraft({...draft,loop:next});
                            }}/>
                    </label>)}
            </div>
            <label className="mt-3 flex items-center gap-2">
                <input type="checkbox" checked={draft.loop?.reusePrefix!==false}
                    onChange={e=>setDraft({...draft,loop:{...draft.loop,reusePrefix:e.target.checked}})}/>
                Reuse matching prompt tokens
            </label>
            {!visitor && <p className="mt-1 text-xs text-muted-foreground">After switching to a hosted model, keep this chat’s session in RAM for up to 15 minutes. Set 0 to release it immediately. Downloaded weights stay on this device.</p>}
        </details>
    </>;
}
