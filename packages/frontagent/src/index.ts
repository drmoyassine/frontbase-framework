import { createDeviceSession, type DeviceRuntime } from '../../console/src/components/agent/deviceRuntimeSessions';
import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';
import { generateWllamaWorkspaceTurn } from '../../console/src/components/agent/wllamaWorkspaceTurn';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { browserModels, type BrowserModel } from '@frontbase/agent/browser-models';
import { clockTool, runAgentTurn, type AgentTool } from './tools';
export { clockTool };
type SDKMessage = ZigTurn & { images?: BrowserAgentMessage['images'] };
export function createFrontagent(options: { model?: BrowserModel['id']; engine?: DeviceRuntime; context?: number; modelUrl?: string; projectorUrl?: string; tools?: AgentTool[] } = {}) {
    // Existing integrations without a profile expect Qwen, including custom mirrors.
    const profile = browserModels.find(entry => entry.id === (options.model ?? 'qwen'));
    const engine = options.engine ?? 'wllama';
    if (!profile || (profile.id !== 'qwen' && engine !== 'wllama')) throw new Error('Unsupported FrontAgent model or runtime.');
    const url = options.modelUrl ?? profile.upstreamUrl;
    const projectorUrl = options.projectorUrl ?? (options.modelUrl ? undefined : profile.projectorUpstreamUrl);
    if (projectorUrl && !profile.projectorPath) throw new Error('This FrontAgent model accepts text only.');
    const session = createDeviceSession();
    return {
        async generate(messages: SDKMessage[], signal: AbortSignal, render: (text: string) => void, status = (_text: string) => {}) {
            const context = options.context ?? 4096;
            if (messages.some(message => message.images?.length) && (engine !== 'wllama' || !projectorUrl))
                throw new Error('Images require a vision model and its matching projector on wllama.');
            const tools = options.tools ?? [clockTool];
            if (engine === 'wllama') {
                const persona = messages[0]?.role === 'system' ? messages[0] : undefined;
                const turns = messages.flatMap(message => message.role === 'system'
                    ? [] : [{ role: message.role, content: message.content, images: message.images }]);
                return generateWllamaWorkspaceTurn({
                    session, name: 'Frontbase Agent', system: persona?.content ?? 'You are the Frontbase Agent. Answer briefly.',
                    messages: turns, context, url, signal, status, render, thinking: profile.id === 'qwen' && persona?.thinking === true, tools,
                    model: profile.model, projectorUrl,
                });
            }
            await runAgentTurn(messages, tools, signal,
                (turns, write) => session.generate(engine, turns, context, url, signal, status, write), render, status);
        },
        close: () => session.close(),
    };
}

import { enableVisitorSaving, visitorStore } from './visitor-offline';
import { offlineCollection } from './offline/records';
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
