import { isCloud } from '@/lib/edition';
import { projectChoice } from '@/lib/cloudProject';
import { offlineBuilderActive } from '@/lib/offline-builder/mode';
import { openWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { useQuery } from '@tanstack/react-query';
import { browserModel, browserModels, nanoModel } from '@frontbase/agent/browser-models';
import { useAuthStore } from '@/stores/auth';
import type { DeviceRuntime } from './deviceInference';

export const deviceId = 'browser-cpu-wasm';
export const deviceModel = nanoModel.model;
export const workspaceAttachmentAccept = '.pdf,.docx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.m4a,.flac';
export const maxWorkspaceAttachments = 2;
export const modelApi = isCloud()?'/api/workspace-agent':'/api/edge-workspace-models';
export type LocalOptions = {runtime: DeviceRuntime; context: number; thinking: boolean; inventory: boolean; semantic?: boolean};
export const defaults: LocalOptions = {runtime:'wllama', context:4096, thinking:false, inventory:false};
// Resolve at use time so a model's default never becomes an explicit preference on save.
export function usesMiniLM(model: string, local: LocalOptions): boolean {
    return !!browserModel(model) && local.semantic !== false;
}
export type ModelChoice = {source:string;model:string;local?: LocalOptions};
export type WorkspaceSource = {id:string;provider:string;name:string;kind:'CPU'|'GPU'|'LLM Provider';model?:string;account?:string;status?:string;hosted?:boolean;schedules?:boolean;vision?:boolean};
const browser: WorkspaceSource = {id:deviceId,provider:'browser',name:'FrontAgent · Browser Hosted',kind:'CPU'};
const localModels = browserModels.map(profile => profile.model);
export function browserOptions(model: string, local: LocalOptions = defaults): LocalOptions {
    const thinking = browserModel(model)?.id === 'qwen' && local.thinking;
    return local.runtime === 'wllama' && local.thinking === thinking ? local : {...local, runtime:'wllama', thinking};
}
export async function modelRequest<T>(url:string, init?:RequestInit):Promise<T> {
    const response=await fetch(url,init);
    if(!response.ok) throw Object.assign(new Error((await response.json().catch(()=>({}))).detail || 'Model request failed.'), {status: response.status});
    return response.status===204 ? undefined as T : response.json();
}
export function sourceLabel(s:WorkspaceSource, model?: string) {
    if (s.id===deviceId) return model ? browserModel(model)?.label ?? s.name : s.name;
    if (s.provider==='binding') return s.name;
    const names:Record<string,string>={kaggle:'Kaggle',lightning:'Lightning AI',huggingface:'Hugging Face Spaces',cloudflare:'Cloudflare',workers_ai:'Workers AI'};
    return [names[s.provider] || s.provider,s.name,s.status].filter(Boolean).join(' · ');
}
export function useModelCatalog(enabled:boolean, interval:number|false=false) {
    const scope=useAuthStore(s=>JSON.stringify([s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug ?? '_root',s.user?.id,...(isCloud()?[projectChoice(),s.user?.role,s.isImpersonating]:[])]));
    const queryKey=['workspace-model-sources',scope];
    const catalog=useQuery({queryKey, enabled, refetchInterval:enabled && interval, retry:false,
        networkMode:'always',queryFn:async()=>{
            if(isCloud())return modelRequest<{sources:WorkspaceSource[];selection:ModelChoice|null;manage?:boolean}>(modelApi);
            if(!offlineBuilderActive()){
                try{return await modelRequest<{sources:WorkspaceSource[];selection:ModelChoice|null}>(modelApi)}
                catch(e){if(!(e instanceof TypeError))throw e}
            }
            const db=await openWorkspaceOffline();
            const selection=await db?.getLocal<ModelChoice>('workspace-selection');
            if(!selection)throw Error('Prepare a browser model on this device while connected.');
            return {sources:[],selection};
        }});
    const sources=[browser,...(catalog.data?.sources ?? [])];
    return {catalog,queryKey,sources,scope,preferred:catalog.data?.selection};
}
export function useSourceModels(active:WorkspaceSource|undefined, scope:string, enabled:boolean) {
    const local = active?.id === deviceId;
    const discovered=useQuery({queryKey:['workspace-model-list',scope,active?.id],enabled:enabled && !!active && !local && !active.model,
        queryFn:()=>modelRequest<{models:string[]}>(modelApi+'/'+encodeURIComponent(active!.id)+'/models'),staleTime:60000,retry:false});
    return {discovered,availableModels:local ? localModels : active?.model ? [active.model] : discovered.data?.models ?? []};
}
