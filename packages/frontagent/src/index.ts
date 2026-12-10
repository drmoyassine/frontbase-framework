import { createDeviceSession, type DeviceRuntime } from '../../console/src/components/agent/deviceRuntimeSessions';
import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';
import { generateWllamaWorkspaceTurn } from '../../console/src/components/agent/wllamaWorkspaceTurn';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { clockTool, runAgentTurn, type AgentTool } from './tools';
export { clockTool };
const weights = 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf';
const projector = 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/mmproj-F16.gguf';
type SDKMessage = ZigTurn & { images?: BrowserAgentMessage['images'] };
export function createFrontagent(options: { engine?: DeviceRuntime; context?: number; modelUrl?: string; projectorUrl?: string; tools?: AgentTool[] } = {}) {
    const session = createDeviceSession();
    return {
        async generate(messages: SDKMessage[], signal: AbortSignal, render: (text: string) => void, status = (_text: string) => {}) {
            const engine = options.engine ?? 'wllama';
            const context = options.context ?? 4096;
            const url = options.modelUrl ?? weights;
            const tools = options.tools ?? [clockTool];
            if (engine === 'wllama') {
                const persona = messages[0]?.role === 'system' ? messages[0] : undefined;
                const turns = messages.flatMap(message => message.role === 'system'
                    ? [] : [{ role: message.role, content: message.content, images: message.images }]);
                return generateWllamaWorkspaceTurn({
                    session, name: 'Frontbase Agent', system: persona?.content ?? 'You are the Frontbase Agent. Answer briefly.',
                    messages: turns, context, url, signal, status, render, thinking: persona?.thinking === true, tools,
                    projectorUrl: options.projectorUrl ?? (options.modelUrl ? undefined : projector),
                });
            }
            await runAgentTurn(messages, tools, signal,
                (turns, write) => session.generate(engine, turns, context, url, signal, status, write), render, status);
        },
        close: () => session.close(),
    };
}
