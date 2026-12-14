import { rememberChoice } from '@/lib/offline-builder/automatic';
import { OfflineWorkspacePanel } from './OfflineWorkspacePanel';
import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { browserModel } from '@frontbase/agent/browser-models';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { isCloud } from '@/lib/edition';
import { WorkspaceAgentProfileSettings } from './WorkspaceAgentProfileSettings';
import { BrowserModelInstall } from './BrowserModelInstall';
import { LFM_TOOL_CUTOFF } from './system1Policy';
import { WorkspacePromptEditor } from './WorkspacePromptEditor';
import { browserOptions, usesMiniLM, defaults, deviceId, deviceModel, modelApi, modelRequest, sourceLabel, useModelCatalog, useSourceModels, type ModelChoice, type LocalOptions } from './workspaceModels';

const field='block mt-1 w-full max-w-xl rounded-md border bg-background px-3 py-2';
function ModelSettings() {
    const client=useQueryClient();
    const {catalog,queryKey,sources,scope,preferred}=useModelCatalog(true);
    const [draft,setDraft]=useState<ModelChoice>();
    const [busy,setBusy]=useState(false);
    const [message,setMessage]=useState('');
    const choice=draft ?? preferred ?? {source:deviceId,model:deviceModel};
    const source=sources.find(s=>s.id===choice.source);
    const {availableModels,discovered}=useSourceModels(source,scope,true);
    const model=availableModels.includes(choice.model) ? choice.model : availableModels[0] ?? '';
    const profile=source?.id===deviceId ? browserModel(model) : undefined;
    const local=profile ? browserOptions(model,choice.local) : choice.local ?? defaults;
    const semantic = !!profile && usesMiniLM(model, local);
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
            void rememberChoice(next).catch(()=>setMessage('Settings saved. Refresh offline access before disconnecting.'));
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
            {source && !source.model && <label className="block">{profile ? 'Browser model' : 'Model'}<select className={field} value={model} onChange={e=>update({...choice,model:e.target.value})}>
                {availableModels.map(m=><option key={m} value={m}>{profile ? sourceLabel(source,m) : m}</option>)}
            </select></label>}
            {profile && !catalog.isLoading && <BrowserModelInstall key={profile.id + ':' + semantic} profile={profile} semantic={semantic} />}
            {profile && <details className="rounded-md border p-3"><summary className="cursor-pointer font-medium">Browser inference settings</summary>
                <div className="mt-3 space-y-3">
                    {profile.id==='qwen' ? <label className="block">Browser CPU runtime<select className={field} value={local.runtime} onChange={e=>options({runtime:e.target.value as LocalOptions['runtime']})}>
                        <option value="wllama">wllama</option><option value="zig">Frontbase Zig (experimental)</option><option value="zig-fast-256">Zig fast 256 (experimental)</option>
                    </select></label> : <p className="text-muted-foreground">Runs on this device’s CPU with wllama.</p>}
                    <label className="block">Context window<select className={field} value={local.context} onChange={e=>options({context:Number(e.target.value)})}>
                        <option value={4096}>4K</option><option value={8192}>8K</option><option value={32768}>32K (experimental)</option>
                    </select></label>
                    {profile.id==='qwen' && <label className="block"><input type="checkbox" checked={local.thinking} onChange={e=>options({thinking:e.target.checked})}/> Reason before answering</label>}
                    {local.runtime==='wllama' && <div>
                        <label className="block"><input type="checkbox" checked={semantic} onChange={e=>options({semantic:e.target.checked})}
                            aria-describedby="semantic-routing-hint" /> Use MiniLM for English requests (System 1)</label>
                        <p id="semantic-routing-hint" className="ml-5 mt-1 text-xs text-muted-foreground">
                            Simple reads can skip the model with the default prompt. MiniLM uses a one-time 23 MiB download shared by browser models.{' '}
                            {profile.id === 'qwen'
                                ? 'MiniLM can narrow tool choices and adjust reasoning.'
                                : `MiniLM offers up to three tools with a similarity score of ${LFM_TOOL_CUTOFF} or higher. If none qualify, the model answers without tools.`}{' '}
                            Tool permissions stay the same.
                        </p>
                    </div>}
                    <label className="block"><input type="checkbox" checked={local.inventory} onChange={e=>options({inventory:e.target.checked})}/> Allow local chat to read the current workspace’s edge engine inventory</label>
                </div>
            </details>}
            {profile && draft && (!preferred || preferred.source===deviceId) && profile.model!==(preferred?.model ?? deviceModel) &&
                <p className="text-muted-foreground">Switching browser models starts a new chat. Your previous downloads stay on this device.</p>}
            <Button onClick={()=>void save()} disabled={!draft || !model || !source || !!catalog.error}>Save model settings</Button>
        </fieldset>
        <OfflineWorkspacePanel key={profile?.id??'remote'} model={profile} local={local} semantic={semantic} disabled={!!draft||catalog.isLoading||!!catalog.error}/>
        {(catalog.error || discovered.error) && <p role="alert">{String(catalog.error || discovered.error)}</p>}
        {message && <p role="status">{message}</p>}
    </div>;
}
export function FrontAgentSettings({ keys }: { keys?: ReactNode }) {
    if (isCloud()) return <><WorkspaceAgentProfileSettings />{keys}</>;
    return <WorkspacePromptEditor settings={
        <>
            <Card>
                <CardHeader><CardTitle>Workspace model</CardTitle></CardHeader>
                <CardContent><ModelSettings /></CardContent>
            </Card>
            <WorkspaceAgentProfileSettings />
            {keys}
        </>
    } />;
}
