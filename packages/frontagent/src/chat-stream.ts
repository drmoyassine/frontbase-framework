export async function streamChatCompletion(response: Response, signal: AbortSignal, render: (text: string) => void) {
    if (!response.ok || !response.body) throw new Error('Hosted FrontAgent could not generate a reply (' + response.status + ').');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '', answer = '';
    let complete=false;
    try {
        while (true) {
            const { done, value } = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            buffer += value;
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
                if (!line.startsWith('data:')) continue;
                if (line.slice(5).trim()==='[DONE]') { complete=true; continue; }
                const event=JSON.parse(line.slice(5));
                const choice=event.choices?.[0];
                if (event.error || choice?.finish_reason && choice.finish_reason!=='stop')
                    throw new Error('Hosted reply incomplete.');
                if (choice?.finish_reason==='stop') complete=true;
                const delta=choice?.delta?.content;
                if (typeof delta === 'string' && delta) {
                    answer += delta;
                    render(answer);
                }
            }
        }
        if (!complete) throw new Error('Hosted reply interrupted.');
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
