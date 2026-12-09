import { clockTool, createFrontagent } from './index';
import { streamChatCompletion } from './chat-stream';
import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';
const config = new URLSearchParams(location.hash.slice(1));
type VisitorProfile = { name: string; instructions: string; clock: boolean; runtime: 'browser' | 'docker' };
const form = document.querySelector('form')!;
const prompt = document.querySelector('textarea')!;
const submit = form.querySelector<HTMLButtonElement>('button[type=submit], button:not([type])');
const status = document.querySelector<HTMLElement>('[role=status]')!;
let active: AbortController | undefined;
window.addEventListener('hashchange', () => location.reload());

async function start() {
    const profileId = config.get('profile');
    let profile: VisitorProfile = {
        name: config.get('name') || 'FrontAgent', instructions: config.get('instructions') || '',
        clock: config.get('clock') === '1', runtime: config.get('docker') ? 'docker' : 'browser',
    };
    if (profileId) {
        prompt.disabled = true;
        if (submit) submit.disabled = true;
        status.textContent = 'Loading visitor agent…';
        try {
            const endpoint = new URL('/api/frontagent/visitor/' + encodeURIComponent(profileId), location.origin);
            if (config.has('tenant')) endpoint.searchParams.set('tenant', config.get('tenant')!);
            const response = await fetch(endpoint, {
                credentials: 'omit', signal: AbortSignal.timeout(15000),
            });
            if (!response.ok) throw new Error('Visitor agent unavailable');
            profile = await response.json() as VisitorProfile;
            status.textContent = '';
        } catch {
            status.textContent = 'This visitor agent is unavailable.';
            return;
        }
        prompt.disabled = false;
        if (submit) submit.disabled = false;
    }
    document.querySelector('h1')!.textContent = profile.name;
    const dockerProfile = profile.runtime === 'docker' ? profileId || config.get('docker') : null;
    const agent = dockerProfile ? undefined : createFrontagent({ tools: profile.clock ? [clockTool] : [] });
    const history: ZigTurn[] = [{ role: 'system', content: (profile.instructions || 'Help the visitor. Answer briefly.').slice(0, 2000) }];
    if (dockerProfile) {
        document.getElementById('runtime-help')!.textContent = 'Replies run on this site’s server.';
        prompt.maxLength = 3000;
    }
    const stop = document.querySelector<HTMLButtonElement>('#stop')!;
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
}
void start();
