export async function streamChatCompletion(response: Response, signal: AbortSignal, render: (text: string) => void) {
    if (!response.ok || !response.body) throw new Error('Hosted FrontAgent could not generate a reply (' + response.status + ').');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '', answer = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            buffer += value;
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
                if (!line.startsWith('data:') || line.trim() === 'data: [DONE]') continue;
                const delta = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
                if (typeof delta === 'string' && delta) {
                    answer += delta;
                    render(answer);
                }
            }
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
