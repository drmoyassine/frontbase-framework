import { useEffect, useState } from 'react';
import { miniLMAssets, type BrowserModel } from '@frontbase/agent/browser-models';
import { Button } from '@/components/ui/button';
import { preparationLabel, usePreparationStatus } from '@/lib/offline-builder/automatic';
import { hasOfflinePassphrase, openWorkspaceOffline, prepareWorkspaceOffline, setWorkspaceOfflineEnabled,
    workspaceChange, workspaceOfflineEnabled, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { LocalOptions } from './workspaceModels';

export function OfflineWorkspacePanel({model,local,semantic,disabled}:{
    model?:BrowserModel;local:LocalOptions;semantic:boolean;disabled:boolean;
}){
    const status=usePreparationStatus();
    const [pass,setPass]=useState('');
    const [busy,setBusy]=useState(false);
    const [message,setMessage]=useState('');
    const [enabled,setEnabled]=useState(workspaceOfflineEnabled);
    const [wrapped,setWrapped]=useState(hasOfflinePassphrase);
    const [persistent,setPersistent]=useState<boolean>();
    useEffect(()=>{
        if(enabled && typeof navigator.storage?.persisted === 'function' && typeof navigator.storage.persist === 'function')
            void navigator.storage.persisted().then(setPersistent).catch(()=>setPersistent(undefined));
    },[enabled]);
    const [pending,setPending]=useState<number>();
    const [conflicts,setConflicts]=useState<Awaited<ReturnType<OfflineStore['conflicts']>>>([]);
    async function refresh(){
        setEnabled(workspaceOfflineEnabled());
        setWrapped(hasOfflinePassphrase());
        const db=await openWorkspaceOffline();
        if(db){setPending(await db.pending());setConflicts(await db.conflicts())}
        else {setPending(undefined);setConflicts([])}
    }
    useEffect(()=>{
        const update=()=>void refresh().catch(()=>setMessage('Unable to check offline changes.'));
        update();
        const events=['frontbase:offline-sync',workspaceChange,'storage'];
        for(const event of events)window.addEventListener(event,update);
        return ()=>{for(const event of events)window.removeEventListener(event,update)};
    },[]);
    async function run(work:()=>Promise<void>){
        setBusy(true);setMessage('');
        try{await work();await refresh()}
        catch(e){setMessage(e instanceof DOMException && e.name==='QuotaExceededError'
            ?'Device storage is full. Sync pending changes before clearing any site data, then free space and retry.'
            :e instanceof Error?e.message:'Could not complete offline preparation.')}
        finally{setBusy(false)}
    }
    async function secure(){
        await prepareWorkspaceOffline(pass);
        setPass('');
        setMessage('Offline passphrase saved. Keep it separate from your sign-in password.');
    }
    async function imageSupport(){
        if(!model?.projectorPath)return;
        setMessage('Preparing image support…');
        const {ModelManager}=await import('../../../wllama/index.mjs');
        const url=new URL(model.path,location.origin).href;
        const manager=new ModelManager({allowOffline:true, ...await (await import('./modelStorage')).modelStorage()});
        const projector=new URL(model.projectorPath,location.origin).href;
        // Match the runtime's exact cache keys. loadLiquidVision opens two
        // independent GGUF files, while Qwen opens one combined model.
        const downloads=model.id==='vision'
            ? [{source:{url},bytes:model.bytes},{source:{url:projector},bytes:model.projectorBytes!}]
            : [{source:{url,mmprojUrl:projector},bytes:model.bytes+model.projectorBytes!}];
        for(const {source,bytes} of downloads){
            const downloaded=await manager.getModelOrDownload(source,{
                connections:1,progressCallback:({loaded,total})=>setMessage(total?'Preparing model '+Math.floor(100*loaded/total)+'%':'Preparing model…')
            });
            if(downloaded.size!==bytes)throw Error('Incomplete model download.');
        }
        if(semantic){
            setMessage('Preparing semantic search…');
            const {loadMiniLMAsset}=await import('./miniLMAssets');
            const signal=AbortSignal.timeout(180000);
            for(const asset of [miniLMAssets.tokenizer,miniLMAssets.encoder])await loadMiniLMAsset(asset,signal,true);
        }
        setMessage('Image support ready on this device.');
    }
    return <details className="space-y-3 rounded-md border p-3">
        <summary className="cursor-pointer font-medium">Offline access <span className="font-normal text-muted-foreground">· {enabled?preparationLabel(status):'Off on this device'}</span></summary>
        <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={enabled} disabled={busy} onChange={e=>{
                const next=e.currentTarget.checked;
                if(!next && pending && !window.confirm('Some changes are waiting to sync. Turn off saving on this device?'))return;
                void run(async()=>{
                    setWorkspaceOfflineEnabled(next);setPass('');
                    setMessage(next?'':'Saving is off. Encrypted files remain until you clear site storage.');
                });
            }}/>
            Save on this device and sync automatically
        </label>
        {enabled&&<>
            <p className="text-muted-foreground">Page drafts, text chats and notes save here and sync when connected. New pages and conflicts require review. Clearing site data before sync permanently loses unsynced changes.</p>
            {persistent!==undefined && <p className="text-xs text-muted-foreground">
                {persistent ? 'This browser granted persistent storage. Clearing site data still removes offline copies.' :
                    <>The browser may remove offline copies when space is low. <button type="button" className="underline" disabled={busy}
                        onClick={()=>void run(async()=>{
                            const granted=await navigator.storage.persist();
                            setPersistent(granted);
                            setMessage(granted?'Persistent storage granted.':'Permission unavailable. Keep changes synced before leaving this device.');
                        })}>Request persistent storage</button></>}
            </p>}
            <div className="flex flex-wrap items-center gap-3">
                {pending!==undefined&&<>
                    <span>{pending} personal changes waiting</span>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void run(async()=>{
                        const db=await openWorkspaceOffline();if(!db)throw Error('Reconnect to the original workspace first.');
                        await db.sync();setMessage('Personal data synced.');
                    })}>Sync now</Button>
                </>}
                <button type="button" className="underline" disabled={busy||status==='preparing'} onClick={()=>{
                    setMessage('');window.dispatchEvent(new Event('frontbase:offline-retry'));
                }}>{status==='paused'?'Retry preparation':'Refresh offline copy'}</button>
            </div>
        {conflicts.map(row=><div key={row.op} className="space-y-2 rounded border p-2">
            <p>Another device also changed this {row.kind}. Both versions are saved.</p>
            <details><summary>View your offline change</summary><pre className="max-h-40 overflow-auto whitespace-pre-wrap">{row.deleted?'Delete this record':JSON.stringify(row.value,null,2)}</pre></details>
            {(['keep-server','keep-local'] as const).map(action=><Button key={action} type="button" variant="outline" size="sm" disabled={busy}
                onClick={()=>void run(async()=>{const db=await openWorkspaceOffline();if(db)await db.resolve(row.op,action)})}>
                {action==='keep-server'?'Keep synced version':'Use my offline change'}
            </Button>)}
        </div>)}
            <div className="space-y-2 border-t pt-3">
                <p className="font-medium">Reopen the builder without a connection</p>
                <p className="text-muted-foreground">{wrapped?'Your passphrase protects offline reopening.':'Set a passphrase once to unlock private drafts after closing this browser offline. Until then, reopening requires an online sign-in.'}</p>
                <label className="block">{wrapped?'New offline passphrase':'Offline passphrase'}
                    <input type="password" minLength={10} autoComplete="new-password" value={pass} disabled={busy} onChange={e=>setPass(e.target.value)}
                        placeholder="At least 10 characters" className="mt-1 block w-full max-w-xl rounded-md border bg-background p-2"/>
                </label>
                <Button type="button" size="sm" disabled={busy||pass.length<10||pending===undefined} onClick={()=>void run(secure)}>
                    {wrapped?'Change offline passphrase':'Enable offline reopening'}
                </Button>
            </div>
            <p className="text-muted-foreground">{model&&local.runtime==='wllama'
                ? 'For offline replies, use '+model.label+' once or download it above before disconnecting.'
                : 'Hosted inference needs a connection. Use a downloaded browser model for offline replies.'}</p>
            {model?.projectorPath&&local.runtime==='wllama'&&<Button type="button" variant="outline" size="sm" disabled={busy||disabled}
                onClick={()=>void run(imageSupport)}>Download image support ({Math.ceil((model.projectorBytes??0)/1048576)} MiB)</Button>}
        </>}
        {message&&<p role="status">{message}</p>}
    </details>;
}
