export async function streamWorkspaceHarnessReply(response: Response, signal: AbortSignal,
    render: (text: string) => void, status?: (text: string) => void,
    observe?: (step: 'model' | 'result', label: string) => void,
    reviewWorkspaceWrite?: (name: string, args: unknown, signal: AbortSignal) => Promise<string>,
    observeUsage?: (tokens: string) => void) {
    if (!response.ok || !response.body) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.detail || failure?.error || 'The Workspace Agent could not start this reply.');
    }
    let text = '';
    let complete=false;
    let buffer = '';
    const reviews: {name:string;args:unknown}[] = [];
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    try {
        while (true) {
            signal.throwIfAborted();
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
                if (line.trimEnd() === 'data: [DONE]') { complete=true; continue; }
                if (!line.startsWith('data: ')) continue;
                const event = JSON.parse(line.slice(6));
                if (event.type === 'error') throw new Error(event.errorText);
                if (event.type === 'abort') throw new Error('Workspace reply interrupted.');
                if (event.type === 'finish') {
                    if (event.finishReason === 'length') throw new Error('Workspace reply incomplete. The model reached its output limit.');
                    if (event.finishReason === 'content-filter') throw new Error('Workspace reply incomplete. The provider filtered the response.');
                    if (event.finishReason === 'error') throw new Error('Workspace reply incomplete. The model reported an error.');
                    complete=true;
                }
                if (event.type === 'message-metadata' && observeUsage) {
                    const counts = event.messageMetadata?.passUsage;
                    if (Number.isSafeInteger(counts?.input) && counts.input >= 0 &&
                        Number.isSafeInteger(counts?.output) && counts.output >= 0)
                        observeUsage(counts.input + ' in · ' + counts.output + ' out');
                }
                if (event.type === 'start-step') observe?.('model', 'Harness step started');
                if (event.type === 'tool-output-available') {
                    observe?.('result', 'Tool output received');
                    // Read results are serialized strings. Only the shared harness emits this structured event.
                    const change = event.output?.reviewChange;
                    if (typeof change?.name === 'string' && change.args && typeof change.args === 'object') reviews.push(change);
                }
                if (event.type === 'tool-output-error') observe?.('result', 'Tool returned an error');
                if (event.type === 'tool-input-available' && typeof event.toolName === 'string') status?.('Using ' + event.toolName + '…');
                if (event.type === 'text-delta' && typeof event.delta === 'string') {
                    text += event.delta;
                    render(text);
                }
            }
        }
        signal.throwIfAborted();
        // Never offer a write or archive a partial reply after a broken stream.
        if (!complete) throw new Error('Workspace reply interrupted.');
        if (reviews.length && reviewWorkspaceWrite) {
            for (const {name,args} of reviews) {
                signal.throwIfAborted();
                const result = await reviewWorkspaceWrite(name, args, signal);
                const denied = result.startsWith('The user declined') || result.startsWith('Write withheld');
                text += (text ? '\n\n' : '') + (denied ? result : 'Change completed · ' + name);
                render(text);
            }
        }
        if (!text.trim()) throw new Error('The Workspace Agent finished without a text reply.');
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
