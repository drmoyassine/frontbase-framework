import { runBrowserAgentTurn, type BrowserAgentMessage, type DeviceAgentTool } from '@frontbase/agent/browser-turn';
import { ContextBudgetError, browserTuning, type LoopSettings } from '@frontbase/agent/control-plane';
import { browserModel } from '@frontbase/agent/browser-models';
import type { DeviceSession } from './deviceRuntimeSessions';
import { safeModelError } from './modelStorage';
import { readWllamaCompletion } from './wllamaCompletion';
import { textCompletion, TextProtocolError } from './workspaceTextCompletion';
import { streamWorkspaceHarnessReply } from './workspaceHarnessStream';

// Resolve the actual native deadline only when this code has been loaded.
export { harnessTurnBudget } from '@frontbase/agent/workspace-turn';

type TurnOptions = {
    memory?:import('@frontbase/agent/workspace-turn').WorkspaceMemory;
    knowledge?:import('@frontbase/agent/control-plane').KnowledgeDiscovery;
    session: DeviceSession;
    messages: BrowserAgentMessage[];
    context: number;
    contextLimits?: import('@frontbase/agent/workspace-turn').WorkspaceBudget;
    url: string;
    model?: string;
    signal: AbortSignal;
    status: (value: string) => void;
    render: (value: string) => void;
    thinking: boolean;
    projectorUrl?: string;
    name: string;
    system: string;
    extraction?: import('@frontbase/agent/control-plane').FieldExtraction;
    tools: DeviceAgentTool[];
    loop?: LoopSettings;
    generation?: import('@frontbase/agent/control-plane').WorkspaceGeneration;
};

export async function generateWllamaWorkspaceTurn(options: TurnOptions) {
    const { session, messages, context, url, model, signal, status, render, projectorUrl, name, system, tools } = options;
    const selected = model === undefined ? undefined : browserModel(model);
    if (model !== undefined && !selected) throw new Error('Unknown browser model.');
    const thinking = options.thinking && (!selected || selected.id === 'qwen');
    const vision = !!projectorUrl && (!selected || !!selected.projectorPath);
    if (!vision && messages.some(message => message.images?.length))
        throw new Error('This browser model has no vision projector.');
    // The SDK wraps errors from a native stream. A SharedWorker also drops
    // error prototypes. Only restore known, local preflight diagnostics.
    let localFailure: Error | undefined;
    const response = await runBrowserAgentTurn({
        ...(options.memory && {memory:options.memory,context:{...options.contextLimits,window:context}}),
        ...(options.knowledge && {knowledge:options.knowledge,context:{...options.contextLimits,window:context}}),
        name, systemPrompt: system, extraction:options.extraction, messages, tools, signal, nativeBudget:true, loop: options.loop, generation: options.generation, vision, modelId: model,
        onTool: name => status('Using ' + name + '…'),
        async complete(input, init) {
            const request = new Request(input, init);
            const completion = readWllamaCompletion(await request.json());
            const producer = new AbortController();
            const active = AbortSignal.any([signal, request.signal, producer.signal]);
            const encoder = new TextEncoder();
            return new Response(new ReadableStream<Uint8Array>({
                start(controller) {
                    const send = (event: string) => {
                        if (!producer.signal.aborted) controller.enqueue(encoder.encode('data: ' + event + '\n\n'));
                    };
                    const text=options.loop?.toolCalling==='text' && !options.memory && !options.knowledge &&
                        !messages.some(m=>m.images?.length);
                    const task=text?textCompletion(completion,active,send,(turns,write)=>{
                        const first=turns[0];
                        if(first)Object.assign(first,{thinking,tuning:browserTuning(options.loop),
                            generation:options.generation,contextLimits:options.contextLimits});
                        return session.generate('wllama',turns,context,url,active,status,write);
                    }):session.generate('wllama', [], context, url, active, status, send, undefined,
                        { ...completion, contextLimits:options.contextLimits, tuning: browserTuning(options.loop), generation: options.generation, model, thinking, projectorUrl: vision ? projectorUrl : undefined });
                    void task.then(() => {
                            if (producer.signal.aborted) return;
                            send('[DONE]');
                            controller.close();
                        }, error => {
                            if (producer.signal.aborted) return;
                            const reason = (['protected', 'minimum', 'exchange', 'policy'] as const)
                                .find(key => error instanceof Error && error.message === new ContextBudgetError(key).message);
                            localFailure = error instanceof TextProtocolError ? error : reason ? new ContextBudgetError(reason)
                                : safeModelError(error) ?? new Error('The browser model could not complete this reply.');
                            controller.error(localFailure);
                        });
                },
                cancel(reason) { producer.abort(reason); },
            }), { headers: { 'Content-Type': 'text/event-stream' } });
        },
    });
    try {
        return await streamWorkspaceHarnessReply(response, signal, render);
    } catch (error) {
        signal.throwIfAborted();
        throw localFailure ?? error;
    }
}
