import { runBrowserAgentTurn, type BrowserAgentMessage, type DeviceAgentTool } from '@frontbase/agent/browser-turn';
import type { LoopSettings } from '@frontbase/agent/control-plane';
import type { DeviceSession } from './deviceRuntimeSessions';
import { readWllamaCompletion } from './wllamaCompletion';
import { streamWorkspaceHarnessReply } from './workspaceHarnessStream';

type TurnOptions = {
    session: DeviceSession;
    messages: BrowserAgentMessage[];
    context: number;
    url: string;
    signal: AbortSignal;
    status: (value: string) => void;
    render: (value: string) => void;
    thinking: boolean;
    projectorUrl?: string;
    name: string;
    system: string;
    tools: DeviceAgentTool[];
    loop?: LoopSettings;
};

export async function generateWllamaWorkspaceTurn(options: TurnOptions) {
    const { session, messages, context, url, signal, status, render, thinking, projectorUrl, name, system, tools } = options;
    const response = await runBrowserAgentTurn({
        name, systemPrompt: system, messages, tools, signal, loop: options.loop, vision: !!projectorUrl,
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
                    void session.generate('wllama', [], context, url, active, status, send, undefined, { ...completion, thinking, projectorUrl })
                        .then(() => {
                            if (producer.signal.aborted) return;
                            send('[DONE]');
                            controller.close();
                        }, error => {
                            if (!producer.signal.aborted) controller.error(error);
                        });
                },
                cancel(reason) { producer.abort(reason); },
            }), { headers: { 'Content-Type': 'text/event-stream' } });
        },
    });
    return streamWorkspaceHarnessReply(response, signal, render);
}
