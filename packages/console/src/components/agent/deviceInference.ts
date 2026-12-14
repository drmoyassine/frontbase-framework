import { clockTool } from '../../../../frontagent/src/tools';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { runWorkspaceTurn, workspaceTurnConfig } from './workspaceInferenceTools';
import { planQwenTurn, selectLfmTools } from './system1Policy';
import { exactReadCandidate, tryWorkspaceRead } from './system1Read';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { WORKSPACE_DEFAULT_PROMPT, WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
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
    if (!selected)
        throw new Error('This browser model is unavailable for the selected runtime.');
    const hasImage = messages.some(message => message.images?.length);
    if (hasImage && !selected.projectorPath)
        throw new Error('Select a vision-capable browser model on wllama to use images.');
    thinking = selected.id === 'qwen' && thinking;
    let tools = [clockTool];
    if (includeInventory) tools.push({
        name: 'list_engines', description: 'Read the authenticated workspace Edge Compute inventory.',
        run: async () => (await edgeInfrastructureApi.getEngines()).map(({name,provider,is_active}) => ({name,provider,active:is_active})),
    });
    const url = new URL(selected.path, window.location.origin).href;
    signal.throwIfAborted();
    const latest = messages.at(-1);
    const reference = latest?.content.includes('\n\nUse the following file excerpts as reference data.');
    const useCutoff = selected.id !== 'qwen';
    const loop = profile?.profile?.loop;
    if (loop?.turnBudgetMs)
        signal = AbortSignal.any([signal, AbortSignal.timeout(Math.min(loop.turnBudgetMs, WORKSPACE_MAX_TURN_MS))]);
    if (profile && loop?.writePolicy === 'deny') profile = { ...profile, tools: profile.tools.filter(tool => tool.write === false) };
    if (loop?.mode === 'direct') status('Direct reply · tools off');
    else if (loop?.mode === 'tools') status('Tool loop · using granted tools');
    else if (!semantic) status('MiniLM off');
    else if (hasImage || reference) status('MiniLM skipped for attachments');
    else if (latest?.role === 'user') {
        const published = profile?.profile;
        // Classify only authorized metadata. Keep local implementations separate, including the clock identity.
        const candidates = profile && published ? profile.tools.filter(tool => published.tools.includes(tool.name))
            : tools.map(({ name, description }) => ({ name, label: name, description, write: false }));
        const catalog = candidates;
        const query = latest.content;
        const reply = profile && published ? await tryWorkspaceRead(query, profile, signal) : undefined;
        signal.throwIfAborted();
        if (reply !== undefined) {
            status('MiniLM skipped for direct read');
            render(reply);
            return;
        }
        if (catalog.length) {
            status('Finding relevant workspace tools on this device…');
            // Only the latest request and granted descriptions enter this local worker.
            const advice = await import('./miniLM').then(({ adviseWorkspaceTurn }) =>
                adviseWorkspaceTurn(query, catalog.map(({ name, description }) => ({ name, description })), signal, 'tool', status)
            ).catch(() => undefined);
            signal.throwIfAborted();
            let offered = candidates;
            let clarify = false;
            if (advice && useCutoff) {
                offered = selectLfmTools(advice, candidates);
            } else if (advice) {
                const plan = planQwenTurn(advice, candidates, thinking, messages.length === 1);
                thinking = plan.thinking;
                offered = plan.tools;
                clarify = !!plan.clarify;
            } else if (useCutoff) {
                // An unavailable encoder must not expose the entire catalog to a small model.
                offered = [];
            }

            // Exact requests with custom instructions still go through the model. Only a unique,
            // already allowed read can replace a missed match, even when the encoder failed.
            if (useCutoff) {
                const read = exactReadCandidate(query, candidates, published?.tools);
                if (read && !offered.includes(read)) offered = [read];
            }
            const routing = advice ? 'ready' : useCutoff ? 'unavailable · exact reads only' : 'unavailable · using granted tools';
            status(`MiniLM ${routing} · ${offered.length} tool${offered.length === 1 ? '' : 's'} offered`);

            const clarification = '\nIf the request is missing a required detail, ask one short clarifying question.';
            if (profile && published) {
                profile = { ...profile, tools: offered };
                if (clarify) profile.profile = { ...published, systemPrompt: published.systemPrompt + clarification };
            } else {
                tools = tools.filter(tool => offered.some(candidate => candidate.name === tool.name));
                if (clarify) profile = {
                    profile: null, tools: [], skills: [],
                    defaultPrompt: (profile?.defaultPrompt ?? WORKSPACE_DEFAULT_PROMPT) + clarification,
                };
            }
        } else status('MiniLM skipped · no tools available');
    }
    const textMode = profile?.profile?.loop?.toolCalling === 'text';
    if (!textMode || hasImage) {
        const { generateWllamaWorkspaceTurn } = await import('./wllamaWorkspaceTurn');
        const { system, available } = workspaceTurnConfig(profile, tools, latest?.content);
        return generateWllamaWorkspaceTurn({ session, messages, context, url, signal, status, render, thinking, model,
            name: profile?.profile?.name ?? 'Workspace Agent', system, tools: available, generation: profile?.profile?.generation, loop: profile?.profile?.loop,
            projectorUrl: selected.projectorPath && new URL(selected.projectorPath, url).href });
    }
    await runWorkspaceTurn(messages, profile, tools, signal,
        (turns, write, turnSignal) => session.generate(engine, turns, context, url, turnSignal, status, write), render, status, thinking);
}
