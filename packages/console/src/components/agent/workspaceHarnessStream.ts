export async function streamWorkspaceHarnessReply(response: Response, signal: AbortSignal,
    render: (text: string) => void, status?: (text: string) => void,
    observe?: (step: 'model' | 'result', label: string) => void) {
    if (!response.ok || !response.body) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.detail || failure?.error || 'The Workspace Agent could not start this reply.');
    }
    let text = '';
    let buffer = '';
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
                if (!line.startsWith('data: ') || line.trimEnd() === 'data: [DONE]') continue;
                const event = JSON.parse(line.slice(6));
                if (event.type === 'error') throw new Error(event.errorText);
                if (event.type === 'start-step') observe?.('model', 'Harness step started');
                if (event.type === 'tool-output-available') observe?.('result', 'Tool output received');
                if (event.type === 'tool-output-error') observe?.('result', 'Tool returned an error');
                if (event.type === 'tool-input-available' && typeof event.toolName === 'string') status?.('Using ' + event.toolName + '…');
                if (event.type === 'text-delta' && typeof event.delta === 'string') {
                    text += event.delta;
                    render(text);
                }
            }
        }
        signal.throwIfAborted();
        if (!text.trim()) throw new Error('The Workspace Agent finished without a text reply.');
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
