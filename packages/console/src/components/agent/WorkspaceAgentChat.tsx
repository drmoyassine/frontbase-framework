import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, X, Maximize2, Minimize2, Send, Pencil, RotateCcw, AlertTriangle, Loader2, Zap, MessageCircle, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { isCloud } from '@/lib/edition';
import { agentApi, type MyAgentCredits } from '@/services/agentApi';
import { WorkspaceAgentSettingsModal } from './WorkspaceAgentSettingsModal';
import type { DeviceRuntime, DeviceSession } from './deviceInference';

// =============================================================================
// SSE Chat Hook — parses plain SSE events from the PydanticAI backend
// =============================================================================

interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
}

interface SSEEvent {
    type: 'text' | 'tool_call' | 'tool_result' | 'done' | 'quota_exceeded' | 'credit_balance_updated';
    content?: string;
    name?: string;
    args?: Record<string, unknown>;
    result?: string;
    [key: string]: unknown;
}

interface SSEHandlers {
    /** Called for every parsed SSE event (e.g. quota_exceeded / credit_balance_updated). */
    onEvent?: (event: SSEEvent) => void;
}

const deviceId = 'browser-cpu-wasm';
const deviceModel = 'Qwen3.5-0.8B Q4_K_M';
function useSSEChat(apiUrl: string, bodyPayload: Record<string, unknown>, handlers?: SSEHandlers, device?: {context:number;inventory:boolean;runtime:DeviceRuntime;thinking:boolean;scope?:string}) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [usage, setUsage] = useState('');
    const [progress, setProgress] = useState('');
    const abortRef = useRef<AbortController | null>(null);
    const deviceSession = useRef<Promise<DeviceSession> | null>(null);
    const releaseDevice = useCallback(() => {
        const pending = deviceSession.current;
        deviceSession.current = null;
        void pending?.then(session => session.close(), () => {});
    }, []);
    // Keep the latest handler without churning the append callback identity.
    const handlerRef = useRef(handlers?.onEvent);
    handlerRef.current = handlers?.onEvent;

    const append = useCallback(async (message: { role: string; content: string }, history: ChatMessage[] = messages) => {
        const userMsg: ChatMessage = {
            id: crypto.randomUUID(),
            role: 'user',
            content: message.content,
        };

        const assistantMsg: ChatMessage = {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: '',
        };

        setMessages([...history, userMsg, assistantMsg]);
        setIsLoading(true);

        // Abort any in-flight request
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
            const allMessages = [...history, userMsg].filter(m => m.content.length > 0).map(m => ({
                role: m.role,
                content: m.content,
            }));

            if (device) {
                const { createWorkspaceDeviceSession, generateOnDevice } = await import('./deviceInference');
                controller.signal.throwIfAborted();
                const pending = deviceSession.current ??= createWorkspaceDeviceSession(device.scope);
                let session: DeviceSession;
                try { session = await pending; }
                catch (error) {
                    if (deviceSession.current === pending) deviceSession.current = null;
                    throw error;
                }
                controller.signal.throwIfAborted();
                await generateOnDevice(session, allMessages, device.context, device.inventory, controller.signal, text => { if (text.startsWith('Context ')) setUsage(text); else setProgress(text); }, content => {
                    setMessages(prev => prev.map(m => m.id === assistantMsg.id ? { ...m, content } : m));
                }, device.runtime, device.thinking);
                return;
            }
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...bodyPayload, messages: allMessages }),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorText = await response.text().catch(() => `Status ${response.status}`);
                throw new Error(errorText || `API responded with status: ${response.status}`);
            }

            if (!response.body) throw new Error('No response body');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let accumulatedContent = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });

                // Parse SSE lines: "data: {...}\n\n"
                const lines = buffer.split('\n');
                buffer = lines.pop() || ''; // Keep incomplete line in buffer

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data: ')) continue;

                    const jsonStr = trimmed.slice(6); // Remove "data: " prefix
                    if (jsonStr === '[DONE]') continue;

                    try {
                        const raw = JSON.parse(jsonStr);
                        const delta=raw.choices?.[0]?.delta?.content ?? raw.delta?.text ?? raw.response;
                        const event:SSEEvent=typeof delta==='string' ? {type:'text',content:delta} : raw;
                        // Surface every event to the component (quota / balance updates).
                        handlerRef.current?.(event);

                        if (event.type === 'text' && event.content) {
                            accumulatedContent += event.content;
                            setMessages(prev => {
                                const next = [...prev];
                                const lastIdx = next.length - 1;
                                next[lastIdx] = { ...next[lastIdx], content: accumulatedContent };
                                return next;
                            });
                        } else if (event.type === 'tool_call') {
                            // Show tool usage inline
                            accumulatedContent += `\n🔧 Using tool: ${event.name}...\n`;
                            setMessages(prev => {
                                const next = [...prev];
                                const lastIdx = next.length - 1;
                                next[lastIdx] = { ...next[lastIdx], content: accumulatedContent };
                                return next;
                            });
                        } else if (event.type === 'tool_result') {
                            // Acknowledge the tool returned (keeps the contract honored end-to-end;
                            // the assistant's follow-up text carries the actual answer)
                            accumulatedContent += `\n  ✓ ${event.name}\n`;
                            setMessages(prev => {
                                const next = [...prev];
                                const lastIdx = next.length - 1;
                                next[lastIdx] = { ...next[lastIdx], content: accumulatedContent };
                                return next;
                            });
                        } else if (event.type === 'quota_exceeded') {
                            // Rendered by the component via onEvent (banner). If blocked, no text
                            // follows; surface a short notice in the bubble for context.
                            if (event.blocked) {
                                accumulatedContent += `\n⛔ ${event.reason || 'Credit quota exhausted.'}\n`;
                                setMessages(prev => {
                                    const next = [...prev];
                                    const lastIdx = next.length - 1;
                                    next[lastIdx] = { ...next[lastIdx], content: accumulatedContent };
                                    return next;
                                });
                            }
                        } else if (event.type === 'done') {
                            break;
                        }
                    } catch {
                        // Skip malformed JSON lines
                    }
                }
            }
        } catch (error: unknown) {
            if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return;

            console.error('[SSEChat Error]', error);

            // Show error in the assistant message
            const errMsg = error instanceof Error ? error.message : 'Unknown error';
            setMessages(prev => {
                const next = [...prev];
                const lastIdx = next.length - 1;
                if (next[lastIdx]?.role === 'assistant' && !next[lastIdx].content) {
                    next[lastIdx] = { ...next[lastIdx], content: `⚠️ Error: ${errMsg}` };
                }
                return next;
            });
        } finally {
            if (abortRef.current === controller) {
                setIsLoading(false);
                setProgress('');
            }
        }
    }, [apiUrl, bodyPayload, messages, device]);

    const reset = useCallback(() => {
        abortRef.current?.abort();
        releaseDevice();
        setMessages([]); setUsage('');
        setIsLoading(false);
    }, [releaseDevice]);

    // Zig modes share the same model and worker. Only their per-turn arithmetic changes.
    const deviceRuntime = device?.runtime === 'zig-fast-256' ? 'zig' : device?.runtime;
    useEffect(() => {
        if (deviceRuntime) return () => {
            abortRef.current?.abort();
            releaseDevice();
        };
    }, [deviceRuntime, device?.context, device?.scope, releaseDevice]);
    useEffect(() => () => abortRef.current?.abort(), []);
    return { messages, append, isLoading, reset, progress, usage, cancel: () => abortRef.current?.abort() };
}

// =============================================================================
// Available Models (static list for UI selectors — self-host mode only)
// =============================================================================

type WorkspaceSource = {id:string;provider:string;name:string;kind:'CPU'|'GPU'|'LLM Provider';model?:string;account?:string;status?:string};
type ModelChoice = {source:string;model:string};
const modelApi = '/api/edge-workspace-models';
async function modelRequest<T>(url:string, init?:RequestInit):Promise<T> {
    const response=await fetch(url,init);
    if(!response.ok) throw new Error((await response.json().catch(()=>({}))).detail || 'Model request failed.');
    return response.status===204 ? undefined as T : response.json();
}

const UNLIMITED = -1;

// =============================================================================
// WorkspaceAgentChat Component
// =============================================================================

export const WorkspaceAgentChat: React.FC<{
    isOpen: boolean,
    onClose: () => void,
    profileSlug?: string,
    deviceScope?: string,
}> = ({ isOpen, onClose, profileSlug = 'workspace-agent', deviceScope }) => {
    const cloud = isCloud();
    const [isExpanded, setIsExpanded] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [localInput, setLocalInput] = useState('');
    const [editing, setEditing] = useState<string>();
    const scrollRef = useRef<HTMLDivElement>(null);

    const [choice,setChoice]=useState<ModelChoice>();
    const [notice,setNotice]=useState('');
    const [starting,setStarting]=useState(false);
    const [saving,setSaving]=useState(false);
    const [queued,setQueued]=useState<{source:string;text:string}>();
    const catalog=useQuery({queryKey:['workspace-model-sources'],enabled:isOpen && !cloud,
        queryFn:()=>modelRequest<{sources:WorkspaceSource[];selection:ModelChoice|null}>(modelApi),
        refetchInterval:isOpen && !cloud ? (queued ? 4000 : 30000) : false,retry:false});
    const sources: WorkspaceSource[] = [...(catalog.data?.sources || []), {id:deviceId,provider:'browser',name:'This device - CPU (WASM)',kind:'CPU',model:deviceModel}];
    const [context,setContext] = useState(4096);
    const [thinking,setThinking] = useState(false);
    const [runtime, setRuntime] = useState<DeviceRuntime>('wllama');
    const [inventory,setInventory] = useState(false);
    const preferred=choice || catalog.data?.selection;
    const active=sources.find(s=>s.id===preferred?.source) || sources.find(s=>s.id===deviceId);
    const discovered=useQuery({queryKey:['workspace-model-list',active?.id],enabled:!!active && !active.model && isOpen && !cloud,
        queryFn:()=>modelRequest<{models:string[]}>(modelApi+'/'+encodeURIComponent(active!.id)+'/models'),staleTime:60000,retry:false});
    const availableModels=active?.model ? [active.model] : discovered.data?.models || [];
    const selectedModelId=preferred?.source===active?.id && availableModels.includes(preferred?.model || '') ? preferred!.model : availableModels[0] || '';
    const providerStatus=cloud || active ? 'ok' : catalog.isLoading ? 'checking' : 'missing';
    const offline=active?.kind==='GPU' && active.status!=='ready';
    const restartable=offline && active?.provider==='kaggle' && ['failed','expired','stopped','heartbeat lost'].includes(active!.status || '');
    const persist=async (next:ModelChoice)=>{
        setChoice(next);setNotice('');
        setSaving(true);
        try {await modelRequest(modelApi+'/selection',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(next)});}
        catch {setNotice('Could not save the workspace default.');}
        finally{setSaving(false);}
    };
    useEffect(()=>{
        if(choice && choice.source===active?.id && !choice.model && selectedModelId)void persist({source:choice.source,model:selectedModelId});
    },[choice,active?.id,selectedModelId]);
    async function startNotebook(){
        if(!active || !restartable || starting)return;
        setStarting(true);setNotice('');
        try{
            await modelRequest('/api/edge-kaggle/'+encodeURIComponent(active.account!)+'/deployments/'+encodeURIComponent(active.id.slice(9))+'/restart',{method:'POST'});
            if(localInput.trim())setQueued({source:active.id,text:localInput.trim()});
            await catalog.refetch();
        }catch(e){setNotice(e instanceof Error ? e.message : 'Could not start the notebook.');}
        finally{setStarting(false);}
    }
    // Cloud-mode credit quota state.
    const [mode, setMode] = useState<'workspace' | 'support'>('workspace');
    const [credits, setCredits] = useState<MyAgentCredits | null>(null);
    const [quotaInfo, setQuotaInfo] = useState<{ resetsAt: string; pool: string; blocked: boolean } | null>(null);

    useEffect(()=>{
        if(isOpen && cloud)agentApi.getMyCredits().then(setCredits).catch(()=>setCredits(null));
    },[cloud,isOpen]);
    const agentUrl = cloud ? '/api/agent/chat' : modelApi+'/chat';
    const chatBody = useMemo(()=> cloud ? {profile_slug:profileSlug,use_type:mode} :
        {source:active?.id,model:selectedModelId},[active?.id,cloud,selectedModelId,profileSlug,mode]);

    // SSE event routing for quota / balance events.
    const handleSSEEvent = useCallback((event: SSEEvent) => {
        if (event.type === 'quota_exceeded') {
            const resetsAt = (event.pool === 'daily' ? event.daily_resets_at : event.monthly_resets_at) as string;
            setQuotaInfo({ resetsAt: resetsAt || '', pool: String(event.pool || 'daily'), blocked: !!event.blocked });
            if (typeof event.daily_remaining === 'number' || typeof event.monthly_remaining === 'number') {
                setCredits(prev => prev ? {
                    ...prev,
                    daily_remaining: event.daily_remaining as number,
                    monthly_remaining: event.monthly_remaining as number,
                } : prev);
            }
        } else if (event.type === 'credit_balance_updated') {
            setCredits(prev => ({
                ...(prev || {}),
                daily_remaining: event.daily_remaining as number,
                monthly_remaining: event.monthly_remaining as number,
                daily_limit: event.daily_limit as number,
                monthly_limit: event.monthly_limit as number,
                daily_resets_at: event.daily_resets_at as string,
                monthly_resets_at: event.monthly_resets_at as string,
            }));
            // Clear the exhausted banner once credits are replenished.
            const dr = event.daily_remaining as number;
            const mr = event.monthly_remaining as number;
            if ((dr && dr > 0) || (mr && mr > 0) || dr === UNLIMITED || mr === UNLIMITED) {
                setQuotaInfo(null);
            }
        }
    }, []);

    const device = !cloud && active?.id===deviceId;
    const { messages, append, isLoading, progress, usage, reset, cancel } = useSSEChat(agentUrl, chatBody, { onEvent: handleSSEEvent }, isOpen && device ? {context,inventory,runtime,thinking,scope:deviceScope} : undefined);

    useEffect(()=>{
        if(!queued || !isOpen || active?.id!==queued.source || isLoading)return;
        if(active.status==='ready'){
            setQueued(undefined);
            if(localInput.trim()===queued.text){void append({role:'user',content:queued.text});setLocalInput('');}
        }else if(active.status==='failed'){setQueued(undefined);setNotice('Notebook startup failed. Open Runtime Logs for details.');}
    },[active?.id,active?.status,isOpen,isLoading,queued,append,localInput]);

    // Auto-scroll to bottom when new messages arrive
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [messages]);

    // Switching modes clears the exhausted banner (support is free / workspace may have credits).
    useEffect(() => { if (mode === 'support') setQuotaInfo(null); }, [mode]);

    const onSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = localInput.trim();
        if (isLoading || providerStatus !== 'ok' || (!cloud && (!selectedModelId || offline)) || !trimmed) {
            return;
        }

        // Keep local turns on this device when the remote catalog refreshes.
        if (device) setChoice({source: deviceId, model: deviceModel});
        const editIndex = editing ? messages.findIndex(message => message.id === editing) : -1;
        void append({ role: 'user', content: trimmed }, editIndex >= 0 ? messages.slice(0, editIndex) : messages);
        setEditing(undefined);
        setLocalInput('');
    };

    if (!isOpen) return null;

    const creditsActive = cloud && mode === 'workspace' && credits && !credits.unlimited;
    const dailyLeft = credits?.daily_remaining ?? 0;
    const monthlyLeft = credits?.monthly_remaining ?? 0;
    const dailyUnlimited = dailyLeft === UNLIMITED;
    const monthlyUnlimited = monthlyLeft === UNLIMITED;

    return (
        <div className={`fixed bottom-4 right-4 z-50 flex flex-col bg-background shadow-2xl border border-border rounded-lg transition-all overflow-hidden ${isExpanded ? 'w-[600px] h-[800px]' : 'w-[400px] h-[600px]'}`}>
            <div className="flex items-center justify-between p-3 border-b border-border bg-muted/30">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="bg-primary/20 text-primary p-1.5 rounded-md shrink-0">
                        <Bot className="h-4 w-4" />
                    </div>
                    <span className="font-semibold text-sm truncate">Workspace Agent</span>

                    {/* Mode toggle (cloud only) */}
                    {cloud && (
                        <div className="flex items-center gap-0.5 text-[11px] bg-muted rounded-md p-0.5 ml-1">
                            <button
                                onClick={() => setMode('workspace')}
                                className={`px-2 py-0.5 rounded flex items-center gap-1 ${mode === 'workspace' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                                title="Workspace — consumes credits">
                                <Bot className="h-3 w-3" />Workspace
                            </button>
                            <button
                                onClick={() => setMode('support')}
                                className={`px-2 py-0.5 rounded flex items-center gap-1 ${mode === 'support' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                                title="Support — free, no credits used">
                                <MessageCircle className="h-3 w-3" />Support
                            </button>
                        </div>
                    )}
                </div>

                {/* Credit balance (cloud + workspace mode only) */}
                {creditsActive && (
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground" title="Workspace Agent credits remaining">
                        <span className={`flex items-center gap-1 ${(!dailyUnlimited && dailyLeft <= 0) ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                            <Zap className="h-3 w-3" />{dailyUnlimited ? '∞' : dailyLeft}<span className="opacity-60">/day</span>
                        </span>
                        {credits?.monthly_limit !== undefined && credits.monthly_limit !== 0 && (
                            <span className={`flex items-center gap-1 ${(!monthlyUnlimited && monthlyLeft <= 0) ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                                {monthlyUnlimited ? '∞' : monthlyLeft}<span className="opacity-60">/mo</span>
                            </span>
                        )}
                    </div>
                )}

                {/* Provider & Model Selection (self-host only) */}
                {!cloud && providerStatus === 'ok' && (
                    <div className="flex min-w-0 flex-wrap gap-1 text-xs">
                        <select aria-label="Model source" className="max-w-36 bg-background border rounded" value={active?.id}
                            disabled={isLoading || starting || saving} onChange={e=>{const source=sources.find(s=>s.id===e.target.value)!;setQueued(undefined);
                                if (source.id===deviceId || device) {reset();setInventory(false);}
                                if(source.model)void persist({source:source.id,model:source.model});else setChoice({source:source.id,model:''});}}>
                            {(['LLM Provider','GPU','CPU'] as const).map(kind=><optgroup key={kind} label={kind}>{sources.filter(s=>s.kind===kind)
                                .map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
                        </select>
                        <select aria-label="Chat model" className="max-w-36 bg-background border rounded" value={selectedModelId}
                            disabled={isLoading || saving || !availableModels.length} onChange={e=>void persist({source:active!.id,model:e.target.value})}>
                            {availableModels.map(m=><option key={m} value={m}>{m}</option>)}
                        </select>
                    </div>
                )}

                <div className="flex items-center gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-foreground"
                        onClick={() => setSettingsOpen(true)}
                        title="Agent settings"
                        aria-label="Agent settings"
                    >
                        <Settings className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setIsExpanded(!isExpanded)}>
                        {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    </Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground" aria-label="Close workspace chat" onClick={onClose}>
                        <X className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            <ScrollArea className="flex-1 p-4">
                <div className="space-y-4" ref={scrollRef}>
                    {(notice || catalog.error || discovered.error) && <p role="alert" className="text-xs">{notice || String(catalog.error || discovered.error)}</p>}
                    {device && <div className="space-y-1 text-xs">
                        {messages.length > 0 && !isLoading && <button type="button" className="float-right underline" onClick={() => {
                            setEditing(undefined); setLocalInput(''); reset();
                        }}>New chat</button>}
                        <label>CPU runtime <select aria-label="CPU runtime" disabled={isLoading} value={runtime} onChange={e => setRuntime(e.currentTarget.value as DeviceRuntime)}>
                            <option value="wllama">wllama</option>
                            <option value="zig">Frontbase Zig (experimental)</option>
                            <option value="zig-fast-256">Frontbase Zig fast · 256-value scaling (experimental)</option>
                        </select></label>
                        <label>Context window <select aria-label="Context window" disabled={isLoading} value={context} onChange={e=>setContext(Number(e.target.value))}>
                            <option value={4096}>4K</option><option value={8192}>8K</option><option value={32768}>32K (experimental)</option>
                        </select></label>
                        <label><input type="checkbox" checked={thinking} disabled={isLoading} onChange={e=>setThinking(e.target.checked)} /> Reason before answering</label>
                        {usage && <output className="block">{usage} tokens on last turn</output>}
                        <p>First use downloads the model to this browser. Replies run on your CPU.</p>
                        <label><input type="checkbox" checked={inventory} disabled={isLoading} onChange={e=>setInventory(e.target.checked)} /> Include current edge engine inventory</label>
                        {isLoading && <button type="button" onClick={cancel}>Stop generation</button>}
                    </div>}
                    {offline && <div className="p-2 text-sm">{active?.provider==='lightning'?'Lightning GPU':active?.provider==='huggingface'?'Hugging Face Space':'Notebook'}: {active?.status}. {restartable ?
                        <Button type="button" size="sm" disabled={starting} onClick={()=>void startNotebook()}>Start notebook</Button> :
                        <span>{queued ? <>Your message will send when ready. <button onClick={()=>setQueued(undefined)}>Cancel pending send</button></> : active?.provider==='lightning' && ['rejected','stopped'].includes(active.status||'')?'Deploy Qwen from Edge Compute to start a new session.':'Waiting for readiness.'}</span>}</div>}
                    {providerStatus === 'checking' && (
                        <div className="flex justify-center py-10">
                            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                        </div>
                    )}

                    {providerStatus === 'missing' && (
                        <div className="flex justify-start">
                            <div className="max-w-[85%] rounded-lg p-3 text-sm bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                                <div className="flex items-start gap-2">
                                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="font-medium text-amber-700 dark:text-amber-300">No chat model connected</p>
                                        <p className="text-amber-600 dark:text-amber-400 mt-1">
                                            Connect an LLM provider or deploy a chat model in <strong>Edge Providers</strong> to use the workspace agent.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Quota exhausted banner (cloud workspace mode) */}
                    {quotaInfo && (
                        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-sm">
                            <div className="flex items-start gap-2">
                                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                <div>
                                    <p className="font-medium text-amber-700 dark:text-amber-300">
                                        {quotaInfo.blocked ? 'Credit quota exhausted' : 'Approaching credit limit'}
                                    </p>
                                    {quotaInfo.resetsAt && (
                                        <p className="text-amber-600 dark:text-amber-400 mt-1 text-xs">
                                            {quotaInfo.pool === 'daily'
                                                ? `Daily credits reset at ${new Date(quotaInfo.resetsAt).toLocaleTimeString()}`
                                                : `Monthly credits reset on ${new Date(quotaInfo.resetsAt).toLocaleDateString()}`}
                                        </p>
                                    )}
                                    {mode === 'workspace' && !quotaInfo.resetsAt && (
                                        <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                                            Credits will reset shortly.
                                        </p>
                                    )}
                                    {mode === 'workspace' && (
                                        <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                                            Switch to <button onClick={() => setMode('support')} className="font-semibold underline">Support</button> for free help.
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {providerStatus === 'ok' && messages.length === 0 && !quotaInfo && (
                        <div className="text-center text-muted-foreground py-10">
                            <Bot className="h-10 w-10 mx-auto mb-3 opacity-20" />
                            <p className="text-sm">
                                {cloud && mode === 'support'
                                    ? 'How can I help? (Support mode — free)'
                                    : 'How can I help you build today?'}
                            </p>
                        </div>
                    )}

                    {messages.map((m, index) => (
                        <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                            <div className={`max-w-[85%] rounded-lg p-3 text-sm ${
                                m.role === 'user'
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-muted/50 border border-border'
                            }`}>
                                <div className="whitespace-pre-wrap">{m.content}</div>
                                {device && !isLoading && m.role === 'user' && (
                                    <button type="button" aria-label="Edit message" title="Edit and resend from here"
                                        className="mt-1 opacity-70 hover:opacity-100" onClick={() => { setEditing(m.id); setLocalInput(m.content); }}>
                                        <Pencil className="h-3 w-3" />
                                    </button>
                                )}
                                {device && !isLoading && m.role === 'assistant' && index === messages.length - 1 && messages[index - 1]?.role === 'user' && (
                                    <button type="button" aria-label="Regenerate reply" title="Regenerate reply"
                                        className="mt-1 opacity-70 hover:opacity-100" onClick={() => {
                                            setEditing(undefined);
                                            void append(messages[index - 1], messages.slice(0, index - 1));
                                        }}>
                                        <RotateCcw className="h-3 w-3" />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                    {isLoading && messages.length > 0 && !messages[messages.length - 1]?.content && (
                        <div className="flex justify-start">
                            <div className="bg-muted/50 border border-border rounded-lg p-3 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                                <span>{progress || 'Thinking...'}</span>
                            </div>
                        </div>
                    )}
                </div>
            </ScrollArea>

            <div className="p-3 border-t border-border bg-muted/10">
                <form onSubmit={onSubmit} className="flex items-center gap-2">
                    {editing && <button type="button" className="text-xs" onClick={() => { setEditing(undefined); setLocalInput(''); }}>Cancel edit</button>}
                    <Input
                        value={localInput}
                        onChange={(e) => setLocalInput(e.target.value)}
                        placeholder={
                            providerStatus === 'missing'
                                ? 'Connect a provider first...'
                                : cloud
                                    ? (mode === 'support' ? 'Ask for support (free)…' : 'Ask the agent…')
                                    : `Ask ${selectedModelId || 'the agent'}...`
                        }
                        className="flex-1 bg-background"
                        disabled={isLoading || providerStatus === 'missing'}
                    />
                    <Button type="submit" disabled={isLoading || !localInput.trim() || providerStatus !== 'ok' || (!cloud && (!selectedModelId || offline))} size="sm">
                        <Send className="h-4 w-4" />
                    </Button>
                </form>
            </div>

            <WorkspaceAgentSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </div>
    );
};
