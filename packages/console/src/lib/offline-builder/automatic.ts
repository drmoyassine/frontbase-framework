import {useEffect, useSyncExternalStore} from 'react';
import {currentWorkspaceOffline, ensureWorkspaceOffline, hasOfflinePassphrase, workspaceChange,
    workspaceOfflineEnabled, type OfflineStore} from '../../../../frontagent/src/offline/client';
import {ensureOfflineShell} from '../../../../frontagent/src/offline/prepare';
import {browserModel} from '@frontbase/agent/browser-models';
import {browserOptions, deviceId, deviceModel, modelApi, modelRequest, type ModelChoice} from '@/components/agent/workspaceModels';
import {profileApi, type WorkspaceAgentProfile} from '@/components/agent/workspaceAgentProfile';
import {prepareBuilderOffline, probeBuilderSession} from './drafts';

type Status = 'starting'|'preparing'|'ready'|'disabled'|'unavailable'|'paused';
let status:Status='starting';
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}};
function update(value:Status) {
    status=value;
    for(const fn of listeners)fn();
}
export const usePreparationStatus=()=>useSyncExternalStore(subscribe,()=>status);

export async function rememberChoice(choice: ModelChoice | null, store=currentWorkspaceOffline()) {
    if (!store || !workspaceOfflineEnabled())return;
    // Never expose a remote URL, token or provider to the disconnected runtime.
    if (choice && choice.source!==deviceId) {
        if(await store.getLocal('workspace-selection'))return;
        choice=null;
    }
    const model=choice?.model || deviceModel;
    if (!browserModel(model))return;
    const local=browserOptions(model,choice?.local);
    if(local.runtime!=='wllama')return;
    await store.putLocal('workspace-selection',{source:deviceId,model,local});
}

export async function snapshotWorkspace(store:OfflineStore, signal:AbortSignal){
    signal.throwIfAborted();
    const [catalog,settings]=await Promise.all([
        modelRequest<{selection:ModelChoice|null}>(modelApi,{signal}),
        modelRequest<WorkspaceAgentProfile>(profileApi,{signal}),
    ]);
    signal.throwIfAborted();
    // Re-check the server partition after fetching profile data, before persisting it.
    await store.sync();
    signal.throwIfAborted();
    if (store!==currentWorkspaceOffline())throw Error('The active workspace changed.');
    const {profile,defaultPrompt,tools,skills}=settings;
    await store.putLocal('workspace-profile',{profile,defaultPrompt,tools,skills});
    await rememberChoice(catalog.selection,store);
}

/** The workspace is admitted only after the normal sign-in and enrollment checks. */
export function AutomaticWorkspace({userId,tenant}:{userId:string;tenant?:string}) {
    useEffect(()=>{
        let operation:AbortController|undefined;
        let retry: ReturnType<typeof setTimeout>|undefined;
        let attempts=0;
        let disposed=false;
        function stop(){
            clearTimeout(retry);
            operation?.abort();
            operation=undefined;
        }
        async function prepare() {
            if(disposed || operation)return;
            if(!workspaceOfflineEnabled()){update('disabled');return}
            if(!globalThis.isSecureContext || !navigator.locks || !navigator.serviceWorker ||
                !window.indexedDB || !window.caches || !window.Worker){update('unavailable');return}
            if(navigator.onLine===false){update('paused');return}
            const controller=operation=new AbortController();
            const {signal}=controller;
            update('preparing');
            try{
                const who=await probeBuilderSession();
                signal.throwIfAborted();
                if (typeof who==='string' || who.user!==userId || who.tenant!==tenant) {
                    if(who==='offline'||who==='unavailable')throw Error('Workspace unavailable');
                    update('unavailable');return;
                }
                // Unlock the store first. Personal records can sync even if downloading a static asset fails.
                const db=await ensureWorkspaceOffline(signal);
                signal.throwIfAborted();
                await prepareBuilderOffline(db);
                signal.throwIfAborted();
                window.dispatchEvent(new Event('frontbase:workspace-prepared'));
                await snapshotWorkspace(db,signal);
                await ensureOfflineShell({surface:'workspace',assets:[]});
                signal.throwIfAborted();
                if(db!==currentWorkspaceOffline())return;
                await db.putLocal('workspace-installed',{at:Date.now()});
                attempts=0;
                update('ready');
            }catch{
                if(signal.aborted)return;
                update('paused');
                if(attempts<3)retry=setTimeout(()=>void prepare(),[15000,60000,180000][attempts++]);
            }finally{if(operation===controller)operation=undefined}
        }
        const changed=()=>{
            if(!workspaceOfflineEnabled()){stop();update('disabled')}
            else if(status==='disabled')void prepare();
        };
        const retryNow=()=>{clearTimeout(retry);attempts=0;void prepare()};
        const online=()=>{if(status!=='ready')retryNow()};
        // Avoid a double cold start on a React development remount.
        queueMicrotask(()=>void prepare());
        window.addEventListener('online',online);
        window.addEventListener('storage',changed);
        window.addEventListener(workspaceChange,changed);
        window.addEventListener('frontbase:offline-retry',retryNow);
        window.addEventListener('frontbase:session-recovered',retryNow);
        return ()=>{
            disposed=true;
            stop();
            window.removeEventListener('online',online);
            window.removeEventListener('storage',changed);
            window.removeEventListener(workspaceChange,changed);
            window.removeEventListener('frontbase:offline-retry',retryNow);
            window.removeEventListener('frontbase:session-recovered',retryNow);
        };
    },[userId,tenant]);
    return null;
}

export function preparationLabel(status:Status){
    switch(status){
        case 'ready':return hasOfflinePassphrase()?'Ready for offline reopening':'Saving locally and syncing';
        case 'starting':case 'preparing':return 'Preparing offline access…';
        case 'paused':return 'Preparation paused. Reconnect or retry.';
        case 'disabled':return 'Off on this device';
        case 'unavailable':return 'Offline storage is unavailable here';
    }
}
