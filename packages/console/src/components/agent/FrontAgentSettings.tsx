import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { isCloud } from '@/lib/edition';
import { WorkspaceAgentProfileSettings } from './WorkspaceAgentProfileSettings';
import { BrowserModelInstall } from './BrowserModelInstall';
import { WorkspacePromptEditor } from './WorkspacePromptEditor';
import { defaults, deviceId, modelApi, modelRequest, sourceLabel, useModelCatalog, useSourceModels, type ModelChoice, type LocalOptions } from './workspaceModels';

const field='block mt-1 w-full max-w-xl rounded-md border bg-background px-3 py-2';
function ModelSettings() {
    const client=useQueryClient();
    const {catalog,queryKey,sources,scope,preferred}=useModelCatalog(true);
    const [draft,setDraft]=useState<ModelChoice>();
    const [busy,setBusy]=useState(false);
    const [message,setMessage]=useState('');
    const choice=draft ?? preferred ?? {source:deviceId,model:''};
    const source=sources.find(s=>s.id===choice.source);
    const {availableModels,discovered}=useSourceModels(source,scope,true);
    const model=availableModels.includes(choice.model) ? choice.model : availableModels[0] ?? '';
    const local=choice.local ?? defaults;
    function update(next:ModelChoice) {setMessage('');setDraft(next);}
    function options(patch:Partial<LocalOptions>) {update({...choice,local:{...local,...patch}});}
    async function save() {
        if (!source || !model || busy) return;
        setBusy(true); setMessage('');
        const next:ModelChoice={source:source.id,model,local};
        try {
            await modelRequest(modelApi+'/selection',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(next)});
            client.setQueryData<typeof catalog.data>(queryKey,old=>old && {...old,selection:next});
            setDraft(undefined);setMessage('Workspace settings saved.');
        } catch (e) {setMessage(e instanceof Error ? e.message : 'Could not save settings.');}
        finally {setBusy(false);}
    }
    return <div className="space-y-4 text-sm">
        <fieldset className="space-y-4" disabled={busy || catalog.isLoading}>
            <legend className="sr-only">Workspace model settings</legend>
            <label className="block">Run the workspace agent on
                <select className={field} value={choice.source} onChange={e=>update({source:e.target.value,model:'',local})}>
                    {!source && <option value={choice.source}>Unavailable model source</option>}
                    {sources.map(s=><option key={s.id} value={s.id}>{sourceLabel(s)}</option>)}
                </select>
            </label>
            {source && !source.model && <label className="block">Model<select className={field} value={model} onChange={e=>update({...choice,model:e.target.value})}>
                {availableModels.map(m=><option key={m}>{m}</option>)}
            </select></label>}
            {source?.id===deviceId && <details className="rounded-md border p-3"><summary className="cursor-pointer font-medium">Browser inference settings</summary>
                <div className="mt-3 space-y-3">
                    <label className="block">Browser CPU runtime<select className={field} value={local.runtime} onChange={e=>options({runtime:e.target.value as LocalOptions['runtime']})}>
                        <option value="wllama">wllama</option><option value="zig">Frontbase Zig (experimental)</option><option value="zig-fast-256">Zig fast 256 (experimental)</option>
                    </select></label>
                    <label className="block">Context window<select className={field} value={local.context} onChange={e=>options({context:Number(e.target.value)})}>
                        <option value={4096}>4K</option><option value={8192}>8K</option><option value={32768}>32K (experimental)</option>
                    </select></label>
                    <label className="block"><input type="checkbox" checked={local.thinking} onChange={e=>options({thinking:e.target.checked})}/> Reason before answering</label>
                    <label className="block"><input type="checkbox" checked={local.inventory} onChange={e=>options({inventory:e.target.checked})}/> Allow local chat to read the current workspace’s edge engine inventory</label>
                </div>
            </details>}
            <Button onClick={()=>void save()} disabled={!draft || !model || !source || !!catalog.error}>Save model settings</Button>
        </fieldset>
        {(catalog.error || discovered.error) && <p role="alert">{String(catalog.error || discovered.error)}</p>}
        {message && <p role="status">{message}</p>}
        {source?.id===deviceId && <BrowserModelInstall />}
    </div>;
}
export function FrontAgentSettings() {
    return <>
        {!isCloud() && <WorkspacePromptEditor />}
        {!isCloud() && (
            <Card>
                <CardHeader><CardTitle>Workspace model</CardTitle></CardHeader>
                <CardContent><ModelSettings /></CardContent>
            </Card>
        )}
        <WorkspaceAgentProfileSettings />
    </>;
}
