import { clockTool, createFrontagent } from './index';
import { streamChatCompletion } from './chat-stream';
import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';
const config = new URLSearchParams(location.hash.slice(1));
document.querySelector('h1')!.textContent = config.get('name') || 'Frontagent';
const dockerProfile = config.get('docker');
const agent = dockerProfile ? undefined : createFrontagent({ tools: config.get('clock') === '1' ? [clockTool] : [] });
const history: ZigTurn[] = [{ role: 'system', content: (config.get('instructions') || 'Help the visitor. Answer briefly.').slice(0, 2000) }];
const form = document.querySelector('form')!;
const prompt = document.querySelector('textarea')!;
if (dockerProfile) {
    document.getElementById('runtime-help')!.textContent = 'Replies run on this site’s server.';
    prompt.maxLength = 3000;
}
window.addEventListener('hashchange', () => location.reload());
const stop = document.querySelector<HTMLButtonElement>('#stop')!;
const status = document.querySelector<HTMLElement>('[role=status]')!;
let active: AbortController | undefined;
function line(text: string) {
    const row = document.createElement('p');
    row.textContent = text;
    document.querySelector('section')!.append(row);
    return row;
}
stop.onclick = () => active?.abort();
form.onsubmit = async event => {
    event.preventDefault();
    if (active || !prompt.value.trim()) return;
    const question = prompt.value.trim();
    history.push({ role: 'user', content: question });
    line(question); prompt.value = ''; prompt.disabled = true; stop.disabled = false;
    active = new AbortController();
    const answer = line('');
    try {
        const render = (text: string) => { answer.textContent = text; };
        if (dockerProfile) {
            const response = await fetch('/api/frontagent/visitor/' + encodeURIComponent(dockerProfile), {
                method: 'POST', credentials: 'omit', signal: active.signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messages: history.slice(1).slice(-30), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
            });
            await streamChatCompletion(response, active.signal, render);
        } else {
            await agent!.generate(history, active.signal, render, text => { status.textContent = text; });
        }
        status.textContent = '';
    } catch (error) { status.textContent = active.signal.aborted ? 'Stopped' : String(error); }
    finally {
        if (answer.textContent) history.push({ role: 'assistant', content: answer.textContent });
        else history.pop();
        active = undefined; prompt.disabled = false; stop.disabled = true; prompt.focus();
    }
};
window.addEventListener('pagehide', () => { active?.abort(); void agent?.close(); }, {once:true});
