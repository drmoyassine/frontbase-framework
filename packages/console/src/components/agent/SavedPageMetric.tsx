import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { resolveWorkspaceTurn, routeWorkspaceTurn } from '@frontbase/agent/control-plane';
import { currentWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';
import {currentMetric,observeViews} from './savedWorkspaceViews';
import WorkspaceView from './WorkspaceView';

interface Props {
    db:OfflineStore; viewKey:string; revision:string; title:string; tag?:string;
    loadProfile?:(signal:AbortSignal)=>Promise<{settings:WorkspaceAgentProfile}>;
}
const offline='Workspace total unavailable offline. Reconnect to refresh.';
const denied='This view is unavailable with the current profile or permissions.';
const unavailable='The page count is unavailable. Try refreshing.';

// A saved title is presentation data only. Repeat the fixed request under
// current published policy. No row, previous total or grant is cached.
async function refresh({db,viewKey,revision,title,loadProfile,tag}:Props, signal:AbortSignal) {
    const current=()=>!signal.aborted && currentWorkspaceOffline()===db && navigator.onLine;
    async function valid(){
        return current() && await currentMetric(db,viewKey,title,revision) && current();
    }
    if(!navigator.onLine)return {message:offline};
    if(!loadProfile || !await valid())return {message:denied};
    const {settings}=await loadProfile(signal);
    if(settings.devicePages || !navigator.onLine)return {message:offline};
    if(!current() || settings.viewScope!==db.scope || !settings.routingTag || settings.routingTag!==tag)return {message:denied};
    const query='How many pages can I access?';
    const {active,grants,routing}=resolveWorkspaceTurn(settings,[{role:'user',content:query}]);
    if(!routing || !active?.loop?.views)return {message:denied};
    const result=await routeWorkspaceTurn({
        query,profile:active,tools:grants,scope:settings.routingTag,current,signal,
        async read(name,args,abort){
            const tools=workspaceTurnConfig({...settings,profile:active,tools:grants},[],query).available
                .filter(tool=>tool.name==='pages_list' && tool.write===false);
            if(name!=='pages_list' || Object.keys(args).length || tools.length!==1 || !await valid())
                throw Error('Workspace access changed.');
            return tools[0].run({},abort);
        },
    });
    if(result.kind==='read' && result.reason==='page-count' && result.text && await valid())
        return {raw:result.text};
    return {message:result.reason==='unknown-total'?unavailable:denied};
}

export default function SavedPageMetric({db,viewKey,revision,title,loadProfile,tag}:Props){
    const client=useQueryClient();
    const [attempt,retry]=useState(0);
    const [state,setState]=useState<{db:OfflineStore;key:string;raw?:string;message?:string}>();
    const key=JSON.stringify([viewKey,revision,title,tag,attempt]);
    useEffect(()=>{
        const controller=new AbortController();
        const signal=controller.signal;
        const timeout=setTimeout(()=>{
            controller.abort();
            setState({db,key,message:unavailable});
        },15000);
        const invalidate=()=>{
            clearTimeout(timeout);
            controller.abort();
            setState(undefined);
            retry(n=>n+1);
        };
        const unsubscribe=client.getQueryCache().subscribe(e=>{
            if(e.type==='updated' && e.query.queryKey[0]==='pages' &&
                (e.action.type==='success'||e.action.type==='invalidate'))invalidate();
        });
        const stop=observeViews(invalidate);
        let expiry:ReturnType<typeof setTimeout>|undefined;
        const expire=()=>{
            clearTimeout(timeout);
            controller.abort();
            setState({db,key,message:'Count expired. Refresh to check access again.'});
        };
        const visible=()=>{if(document.hidden)expire()};
        const signedOut=(e:StorageEvent)=>{if(!e.key || e.key==='frontbase:cookie-signout')expire()};
        window.addEventListener('storage',signedOut);
        document.addEventListener('visibilitychange',visible);
        window.addEventListener('pagehide',expire);
        window.addEventListener('offline',invalidate);
        window.addEventListener('online',invalidate);
        void refresh({db,viewKey,revision,title,loadProfile,tag},signal).then(result=>{
            clearTimeout(timeout);
            if(signal.aborted)return;
            setState({db,key,...result});
            if(result.raw && !signal.aborted)expiry=setTimeout(expire,60000);
        }).catch((e:unknown)=>{
            clearTimeout(timeout);
            const status=(e as {status?:number})?.status;
            const message=!navigator.onLine?offline:status===401||status===403||status===409?denied:unavailable;
            if(!controller.signal.aborted)setState({db,key,message});
        });
        return ()=>{
            controller.abort();
            clearTimeout(timeout);
            clearTimeout(expiry);
            window.removeEventListener('storage',signedOut);
            stop();
            document.removeEventListener('visibilitychange',visible);
            window.removeEventListener('pagehide',expire);
            unsubscribe();
            window.removeEventListener('offline',invalidate);
            window.removeEventListener('online',invalidate);
        };
    },[client,db,key,viewKey,title,loadProfile,tag]);
    const value=state?.key===key && state.db===db && currentWorkspaceOffline()===db?state:undefined;
    return <div aria-live="polite" className="space-y-2 py-2">
        {value?.raw?<WorkspaceView raw={value.raw} initialTitle={title} finished canSave={false}/>:
            <p>{value?.message??'Checking page count…'}</p>}
        <button type="button" className="underline" onClick={()=>retry(n=>n+1)}>Refresh count</button>
    </div>;
}
