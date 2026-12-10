import { clockTool } from '../../../../frontagent/src/tools';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { runWorkspaceTurn, workspaceTurnConfig } from './workspaceInferenceTools';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { deviceProjectorPath } from './deviceSharedBroker';

export type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';

const modelPath = '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';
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
    profile?: WorkspaceAgentProfile,
) {
    const tools = [clockTool];
    if (includeInventory) tools.push({
        name: 'list_engines', description: 'Read the authenticated workspace Edge Compute inventory.',
        run: async () => (await edgeInfrastructureApi.getEngines()).map(({name,provider,is_active}) => ({name,provider,active:is_active})),
    });
    const url = new URL(modelPath, window.location.origin).href;
    const textMode = profile?.profile?.loop?.toolCalling === 'text';
    const hasImage = messages.some(message => message.images?.length);
    if (engine === 'wllama' && (!textMode || hasImage)) {
        const { generateWllamaWorkspaceTurn } = await import('./wllamaWorkspaceTurn');
        const { system, available } = workspaceTurnConfig(profile, tools);
        return generateWllamaWorkspaceTurn({ session, messages, context, url, signal, status, render, thinking,
            name: profile?.profile?.name ?? 'Workspace Agent', system, tools: available, loop: profile?.profile?.loop,
            projectorUrl: new URL(deviceProjectorPath, url).href });
    }
    await runWorkspaceTurn(messages, profile, tools, signal,
        (turns, write, turnSignal) => session.generate(engine, turns, context, url, turnSignal, status, write), render, status, thinking);
}
