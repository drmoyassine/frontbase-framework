import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import type { DeviceRuntime } from './deviceInference';

export const deviceId = 'browser-cpu-wasm';
export const deviceModel = 'Qwen3.5-0.8B Q4_K_M';
export const workspaceAttachmentAccept = '.pdf,.docx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.m4a,.flac';
export const maxWorkspaceAttachments = 2;
export const modelApi = '/api/edge-workspace-models';
export type LocalOptions = {runtime: DeviceRuntime; context: number; thinking: boolean; inventory: boolean};
export const defaults: LocalOptions = {runtime:'wllama', context:4096, thinking:false, inventory:false};
export type ModelChoice = {source:string;model:string;local?: LocalOptions};
export type WorkspaceSource = {id:string;provider:string;name:string;kind:'CPU'|'GPU'|'LLM Provider';model?:string;account?:string;status?:string;hosted?:boolean;vision?:boolean};
const browser: WorkspaceSource = {id:deviceId,provider:'browser',name:'This browser',kind:'CPU',model:deviceModel};
export async function modelRequest<T>(url:string, init?:RequestInit):Promise<T> {
    const response=await fetch(url,init);
    if(!response.ok) throw new Error((await response.json().catch(()=>({}))).detail || 'Model request failed.');
    return response.status===204 ? undefined as T : response.json();
}
export function sourceLabel(s:WorkspaceSource) {
    if (s.provider==='browser') return 'FrontAgent · Browser Hosted · Qwen3.5-0.8B';
    if (s.provider==='binding') return s.name;
    const names:Record<string,string>={kaggle:'Kaggle',lightning:'Lightning AI',huggingface:'Hugging Face Spaces',cloudflare:'Cloudflare',workers_ai:'Workers AI'};
    return [names[s.provider] || s.provider,s.name,s.status].filter(Boolean).join(' · ');
}
export function useModelCatalog(enabled:boolean, interval:number|false=false) {
    const scope=useAuthStore(s=>JSON.stringify([s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug ?? '_root',s.user?.id]));
    const queryKey=['workspace-model-sources',scope];
    const catalog=useQuery({queryKey, enabled, refetchInterval:enabled && interval, retry:false,
        queryFn:()=>modelRequest<{sources:WorkspaceSource[];selection:ModelChoice|null}>(modelApi)});
    const sources=[browser,...(catalog.data?.sources ?? [])];
    return {catalog,queryKey,sources,scope,preferred:catalog.data?.selection};
}
export function useSourceModels(active:WorkspaceSource|undefined, scope:string, enabled:boolean) {
    const discovered=useQuery({queryKey:['workspace-model-list',scope,active?.id],enabled:enabled && !!active && !active.model,
        queryFn:()=>modelRequest<{models:string[]}>(modelApi+'/'+encodeURIComponent(active!.id)+'/models'),staleTime:60000,retry:false});
    return {discovered,availableModels:active?.model ? [active.model] : discovered.data?.models ?? []};
}
