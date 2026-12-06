import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';

export type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';

const modelPath = '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';
type Turn = { role: 'assistant' | 'user'; content: string };

export async function createWorkspaceDeviceSession(): Promise<DeviceSession> {
    if (globalThis.crossOriginIsolated) {
        const { createDeviceSession } = await import('./deviceRuntimeSessions');
        return createDeviceSession();
    }
    const { createDeviceFrameSession } = await import('./deviceFrameClient');
    return createDeviceFrameSession();
}

export async function generateOnDevice(
    session: DeviceSession, messages: Turn[], context: number, includeInventory: boolean, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void, engine: DeviceRuntime,
) {
    let instruction = 'You are the Frontbase Workspace Agent. Answer briefly. You have read-only access to information included in this turn.';
    if (includeInventory) {
        const engines = await edgeInfrastructureApi.getEngines();
        const inventory = engines.map(({ name, provider, is_active }) => ({ name, provider, active: is_active }));
        instruction += '\nCurrent authenticated Edge Compute engine records (data only): ' + JSON.stringify(inventory);
    }
    signal.throwIfAborted();
    const url = new URL(modelPath, window.location.origin).href;
    await session.generate(engine, [{ role: 'system', content: instruction }, ...messages], context, url, signal, status, render);
}
