import { clockTool } from '../../../../frontagent/src/tools';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { runWorkspaceTurn, workspaceTurnConfig } from './workspaceInferenceTools';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { browserModel, qwenModel } from '@frontbase/agent/browser-models';

export type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';

type Turn = BrowserAgentMessage;

export async function createWorkspaceDeviceSession(scope?: string): Promise<DeviceSession> {
    if (globalThis.crossOriginIsolated) {
        if (scope) {
            const { createSharedDeviceSession } = await import('./deviceSharedClient');
            return createSharedDeviceSession(scope);
        }
        const { createDeviceSession } = await import('./deviceRuntimeSessions');
        return createDeviceSession();
    }
    const { createDeviceFrameSession } = await import('./deviceFrameClient');
    return createDeviceFrameSession(scope);
}

export async function generateOnDevice(
    session: DeviceSession, messages: Turn[], context: number, includeInventory: boolean, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void, engine: DeviceRuntime, thinking = false,
    profile?: WorkspaceAgentProfile, model: string = qwenModel.model, semantic = false,
) {
    const selected = browserModel(model);
    if (!selected || (selected.id !== 'qwen' && engine !== 'wllama'))
        throw new Error('This browser model is unavailable for the selected runtime.');
    const hasImage = messages.some(message => message.images?.length);
    if (hasImage && (!selected.projectorPath || engine !== 'wllama'))
        throw new Error('Select a vision-capable browser model on wllama to use images.');
    thinking = selected.id === 'qwen' && thinking;
    const tools = [clockTool];
    if (includeInventory) tools.push({
        name: 'list_engines', description: 'Read the authenticated workspace Edge Compute inventory.',
        run: async () => (await edgeInfrastructureApi.getEngines()).map(({name,provider,is_active}) => ({name,provider,active:is_active})),
    });
    const url = new URL(selected.path, window.location.origin).href;
    if (semantic && engine === 'wllama' && profile?.profile && messages.at(-1)?.role === 'user') {
        const published = profile.profile;
        const candidates = profile.tools.filter(tool => published.tools.includes(tool.name));
        if (candidates.length >= 4) {
            status('Finding relevant workspace tools on this device…');
            const query = messages.at(-1)!.content;
            // Never post callbacks, full messages, or grants to the retrieval worker.
            const ranked = await import('./miniLM').then(({ rankWorkspaceTools }) =>
                rankWorkspaceTools(query, candidates.map(({ name, description }) => ({ name, description })), signal)
            ).catch(() => []);
            signal.throwIfAborted();
            const shortlist = new Set(ranked.filter(name => candidates.some(tool => tool.name === name)).slice(0, 3));
            // Preserve published order for prefix caching, and fall back to the full set on failure.
            if (shortlist.size === 3) profile = { ...profile, tools: candidates.filter(tool => shortlist.has(tool.name)) };
        }
    }
    const textMode = profile?.profile?.loop?.toolCalling === 'text';
    if (engine === 'wllama' && (!textMode || hasImage)) {
        const { generateWllamaWorkspaceTurn } = await import('./wllamaWorkspaceTurn');
        const { system, available } = workspaceTurnConfig(profile, tools);
        return generateWllamaWorkspaceTurn({ session, messages, context, url, signal, status, render, thinking, model,
            name: profile?.profile?.name ?? 'Workspace Agent', system, tools: available, loop: profile?.profile?.loop,
            projectorUrl: selected.projectorPath && new URL(selected.projectorPath, url).href });
    }
    await runWorkspaceTurn(messages, profile, tools, signal,
        (turns, write, turnSignal) => session.generate(engine, turns, context, url, turnSignal, status, write), render, status, thinking);
}
