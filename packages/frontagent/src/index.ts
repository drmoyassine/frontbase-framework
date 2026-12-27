import { publicVisitorTurn } from '@frontbase/agent/control-plane';
import { createDeviceSession, type DeviceTurn } from '../../console/src/components/agent/deviceRuntimeSessions';
import { generateWllamaWorkspaceTurn } from '../../console/src/components/agent/wllamaWorkspaceTurn';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { browserModels, visitorMediaPath, type BrowserModel } from '@frontbase/agent/browser-models';
import { clockTool, type AgentTool } from './tools';
export { clockTool };
type SDKMessage = DeviceTurn & { images?: BrowserAgentMessage['images'] };
export function createFrontagent(options: { policy?: import('@frontbase/agent/control-plane').VisitorPolicy; model?: BrowserModel['id']; localProfileId?: string; semantic?: boolean; context?: number; allocation?: import('@frontbase/agent/control-plane').ContextAllocation; modelUrl?: string; projectorUrl?: string; tools?: AgentTool[] } = {}) {
    // Existing integrations without a profile expect Qwen, including custom mirrors.
    const profile = browserModels.find(entry => entry.id === (options.model ?? 'qwen'));
    // Older JavaScript callers may still pass an engine. Every model runs on wllama.
    if (!profile) throw new Error('Unsupported FrontAgent model.');
    const local = options.localProfileId;
    if (local !== undefined && (options.modelUrl || options.projectorUrl))
        throw new Error('Local visitor profiles cannot override model URLs.');
    const url = local === undefined ? options.modelUrl ?? profile.upstreamUrl
        : location.origin + visitorMediaPath(local, profile);
    const projectorUrl = local !== undefined ? undefined : options.projectorUrl ?? (options.modelUrl ? undefined : profile.projectorUpstreamUrl);
    if (projectorUrl && !profile.projectorPath) throw new Error('This FrontAgent model accepts text only.');
    const session = createDeviceSession();
    return {
        async generate(messages: SDKMessage[], signal: AbortSignal, render: (text: string) => void,
            status = (_text: string) => {}, visitorQuestion?: string) {
            signal.throwIfAborted();
            const context = options.context ?? 4096;
            if (messages.some(message => message.images?.length) && !projectorUrl)
                throw new Error('Images require a vision model and its matching projector on wllama.');
            const persona = messages[0]?.role === 'system' ? messages[0] : undefined;
            const turns = messages.flatMap(message => message.role === 'system'
                ? [] : [{ role: message.role, content: message.content, images: message.images }]);
            const last = turns.at(-1);
            let tools = options.tools ?? [clockTool];
            const guest=visitorQuestion===undefined?undefined:publicVisitorTurn({
                instructions:persona?.content??'',policy:options.policy,clock:tools.length===1 && tools[0]===clockTool,
            },turns,visitorQuestion,Intl.DateTimeFormat().resolvedOptions().timeZone);
            let adaptive = false;
            if(guest){
                if(guest.loop.turnBudgetMs) signal=AbortSignal.any([signal, AbortSignal.timeout(guest.loop.turnBudgetMs)]);
                if(guest.loop.thinking === 'adaptive' && profile.id === 'qwen' && visitorQuestion){
                    const advice=await import('../../console/src/components/agent/miniLM')
                        .then(({adviseWorkspaceTurn})=>adviseWorkspaceTurn(visitorQuestion,[],signal,'visitor',status,undefined,local))
                        .catch(()=>undefined);
                    signal.throwIfAborted();
                    adaptive=!!advice && !advice.decision.blocked && !advice.decision.clarify && advice.decision.complexity===2;
                }
                if(guest.clock)status('Using local_date…');
                tools=guest.tools;
            }else if(options.semantic!==false && tools.length && last?.role==='user'){
                const {selectVisitorTools}=await import('./visitor-tools');
                tools=await selectVisitorTools(last.content,tools,signal,status,local);
            }
            signal.throwIfAborted();
            return generateWllamaWorkspaceTurn({
                session, name: 'Frontbase Agent', system: guest?.system ?? persona?.content ?? 'You are the Frontbase Agent. Answer briefly.',
                messages: guest?.messages??turns, loop:guest?.loop, generation:guest?.generation, context, contextLimits:guest?.contextLimits ?? {allocation:options.allocation}, url, signal, status, render, thinking: profile.id === 'qwen' && (guest ? adaptive : persona?.thinking === true), tools,
                model: profile.model, projectorUrl,
            });
        },
        close: () => session.close(),
    };
}

import { enableVisitorSaving, visitorStore } from './visitor-offline';
import { offlineCollection } from './offline/records';
export { openOfflineForm } from './offline-form';
export { queueOfflineSubmission, disconnectOfflineApp, visitorSavingEnabled } from './visitor-offline';

/** Explicitly re-enable saving and refresh the shell without downloading a model. */
export async function prepareOfflineApp(profileId: string, page?: string) {
    enableVisitorSaving(profileId);
    await visitorStore(profileId,{manual:true,page});
    await navigator.storage?.persist?.().catch(()=>false);
}

export async function openOfflineCollection(profileId: string, collection: string) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(collection)) throw Error('Invalid offline collection.');
    return offlineCollection(await visitorStore(profileId), collection);
}
