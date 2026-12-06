import { createDeviceSession, type DeviceRuntime } from '../../console/src/components/agent/deviceRuntimeSessions';
import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';
import { clockTool, runAgentTurn, type AgentTool } from './tools';
export { clockTool };
const weights = 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf';
export function createFrontagent(options: { engine?: DeviceRuntime; context?: number; modelUrl?: string; tools?: AgentTool[] } = {}) {
    const session = createDeviceSession();
    return {
        async generate(messages: ZigTurn[], signal: AbortSignal, render: (text: string) => void, status = (_text: string) => {}) {
            await runAgentTurn(messages, options.tools ?? [clockTool], signal,
                (turns, write) => session.generate(options.engine ?? 'wllama', turns, options.context ?? 4096,
                    options.modelUrl ?? weights, signal, status, write), render, status);
        },
        close: () => session.close(),
    };
}
