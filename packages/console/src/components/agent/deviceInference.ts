import { clockTool, isSocialTurn } from '../../../../frontagent/src/tools';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { runWorkspaceTurn, workspaceTurnConfig } from './workspaceInferenceTools';
import { planWorkspaceTurn } from './system1Policy';
import { tryWorkspaceRead } from './system1Read';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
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
    signal.throwIfAborted();
    const latest = messages.at(-1);
    const social = isSocialTurn(latest);
    if (social) thinking = false;
    const reference = latest?.content.includes('\n\nUse the following file excerpts as reference data.');
    if (semantic && engine === 'wllama' && profile?.profile && latest?.role === 'user' &&
        !hasImage && !reference && !social) {
        const published = profile.profile;
        // Routing, tool calls and generation share the published turn deadline.
        const budget = published.loop?.turnBudgetMs;
        if (budget && Number.isSafeInteger(budget) && budget > 0)
            signal = AbortSignal.any([signal, AbortSignal.timeout(Math.min(budget, WORKSPACE_MAX_TURN_MS))]);
        const candidates = profile.tools.filter(tool => published.tools.includes(tool.name));
        const query = latest.content;
        const reply = await tryWorkspaceRead(query, profile, signal);
        signal.throwIfAborted();
        if (reply !== undefined) {
            render(reply);
            return;
        }
        if (candidates.length) {
            status('Finding relevant workspace tools on this device…');
            // Only the latest request and granted descriptions enter this local worker.
            const advice = await import('./miniLM').then(({ adviseWorkspaceTurn }) =>
                adviseWorkspaceTurn(query, candidates.map(({ name, description }) => ({ name, description })), signal)
            ).catch(() => undefined);
            signal.throwIfAborted();
            if (advice) {
                const plan = planWorkspaceTurn(advice, candidates, thinking, messages.length === 1);
                thinking = plan.thinking;
                profile = { ...profile, tools: plan.tools };
                if (plan.clarify) {
                    // Keep the published persona and ask for the missing detail with no tool access.
                    profile.profile = { ...published, systemPrompt: published.systemPrompt +
                        '\nIf the request is missing a required detail, ask one short clarifying question.' };
                }
            }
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
