import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { resolveWorkspaceTurn, routeWorkspaceTurn } from '@frontbase/agent/control-plane';
import { currentWorkspaceOffline, type OfflineStore } from '../../../../frontagent/src/offline/client';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';
import WorkspaceView from './WorkspaceView';

interface Props {
    db:OfflineStore; viewKey:string; title:string; tag?:string;
    loadProfile?:(signal:AbortSignal)=>Promise<{settings:WorkspaceAgentProfile}>;
}
const offline='Workspace total unavailable offline. Reconnect to refresh.';
const denied='This view is unavailable with the current profile or permissions.';
const unavailable='The page count is unavailable. Try refreshing.';

// A saved title is presentation data only. Repeat the fixed request under
// current published policy. No row, previous total or grant is cached.
async function refresh({db,viewKey,title,loadProfile,tag}:Props, signal:AbortSignal) {
    const current=()=>!signal.aborted && currentWorkspaceOffline()===db && navigator.onLine;
    async function valid(){
        const item=await db.getLocal<{binding:string;title:string;raw?:unknown}>(viewKey);
        return current() && item?.binding==='pages.total' && item.raw===undefined && item.title===title;
    }
    if(!navigator.onLine)return {message:offline};
    if(!loadProfile || !await valid())return {message:denied};
    const {settings}=await loadProfile(signal);
    if(settings.devicePages || !navigator.onLine)return {message:offline};
    if(!current() || !tag || settings.routingTag!==tag)return {message:denied};
    const query='How many pages can I access?';
    const {active,grants,routing}=resolveWorkspaceTurn(settings,[{role:'user',content:query}]);
    if(!routing || !active?.loop?.views)return {message:denied};
    const result=await routeWorkspaceTurn({
        query,profile:active,tools:grants,scope:tag,current,signal,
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

export default function SavedPageMetric({db,viewKey,title,loadProfile,tag}:Props){
    const client=useQueryClient();
    const [attempt,retry]=useState(0);
    const [state,setState]=useState<{db:OfflineStore;key:string;raw?:string;message?:string}>();
    const key=JSON.stringify([viewKey,title,tag,attempt]);
    useEffect(()=>{
        const controller=new AbortController();
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
        const invalidate=()=>{
            controller.abort();
            setState(undefined);
            retry(n=>n+1);
        };
        const unsubscribe=client.getQueryCache().subscribe(e=>{
            if(e.type==='updated' && e.query.queryKey[0]==='pages' &&
                (e.action.type==='success'||e.action.type==='invalidate'))invalidate();
        });
        window.addEventListener('offline',invalidate);
        window.addEventListener('online',invalidate);
        void refresh({db,viewKey,title,loadProfile,tag},signal).then(result=>{
            if(!controller.signal.aborted)setState({db,key,...(signal.aborted?{message:unavailable}:result)});
        }).catch(()=>{
            if(!controller.signal.aborted)setState({db,key,message:navigator.onLine?unavailable:offline});
        });
        return ()=>{
            controller.abort();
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
