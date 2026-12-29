import {visitorView,visitorDisplay} from './visitor-view';
import { clockTool, createFrontagent, disconnectOfflineApp, visitorSavingEnabled } from './index';
import { enableVisitorSaving, prepareVisitor, previousTurns, saveTurn, visitorPreferenceKey } from './visitor-offline';
import { browserModels, isBrowserModelId, qwenModel } from '@frontbase/agent/browser-models';
import notices from '../THIRD-PARTY-NOTICES.txt?raw';
import { streamChatCompletion } from './chat-stream';
import { resolveVisitorProfile, type VisitorProfile } from './visitor-profile';
import type { OfflineStore } from './offline/client';
import type { DeviceTurn } from '../../console/src/components/agent/deviceRuntimeSessions';
const config = new URLSearchParams(location.hash.slice(1));
const form = document.querySelector('form')!;
const prompt = document.querySelector('textarea')!;
const submit = form.querySelector<HTMLButtonElement>('button[type=submit], button:not([type])');
const status = document.querySelector<HTMLElement>('[role=status]')!;
let active: AbortController | undefined;
window.addEventListener('hashchange', () => location.reload());

async function installPage(path: string) {
    document.querySelector('h1')!.textContent = 'Save a public page';
    form.hidden = true;
    form.style.display = 'none';
    const target = new URL(path, location.origin + '/');
    if (target.origin !== location.origin || !path.startsWith('/') || path.startsWith('//')) {
        status.textContent = 'Only pages on this site can be saved.';
        return;
    }
    const action = document.createElement('button');
    action.textContent = 'Save offline';
    const info = document.createElement('p');
    info.textContent = 'Save ' + target.pathname + ' and linked offline pages on this device. Some actions still need a connection.';
    status.before(info, action);
    action.onclick = async () => {
        action.disabled = true;
        status.textContent = 'Preparing…';
        try {
            const { preparePublicPage } = await import('./offline/prepare');
            const count = await preparePublicPage(path);
            const link = document.createElement('a');
            link.href = target.href;
            link.textContent = 'Open saved page';
            status.textContent = 'Saved ' + count + (count === 1 ? ' page. ' : ' pages. ');
            status.append(link);
        } catch (error) { status.textContent = error instanceof Error ? error.message : 'This page could not be saved.'; }
        finally { action.disabled = false; }
    };
}

async function start() {
    if (config.has('page')) return installPage(config.get('page')!);
    let storage: OfflineStore | null = null;
    let endpoint: URL | undefined;
    let note = '';
    let restored = false;
    const profileId = config.get('profile');
    // Sync is bound to the host's default site. A query parameter cannot
    // select an account or mix another tenant's public prompt with local history.
    const offlineEligible = !!profileId && /^[a-f0-9-]{36}$/i.test(profileId)
        && (!config.has('tenant') || config.get('tenant') === '_root');
    const save = document.querySelector<HTMLInputElement>('#save-history')!;
    save.checked = !!(offlineEligible && profileId && visitorSavingEnabled(profileId));
    const model = config.get('model');
    let profile: VisitorProfile = {
        name: config.get('name') || 'FrontAgent', instructions: config.get('instructions') || '',
        clock: config.get('clock') === '1', runtime: config.get('docker') ? 'docker' : 'browser',
        browserModel: isBrowserModelId(model) ? model : 'qwen',
    };
    if (profileId) {
        prompt.disabled = true;
        if (submit) submit.disabled = true;
        status.textContent = 'Loading visitor agent…';
        try {
            endpoint = new URL('/api/frontagent/visitor/' + encodeURIComponent(profileId), location.origin);
            if (config.has('tenant')) endpoint.searchParams.set('tenant', config.get('tenant')!);
            if (offlineEligible && save.checked) {
                const {openVisitorOffline} = await import('./offline/client');
                storage = await openVisitorOffline(profileId).catch(() => null);
            }
            const resolved = await resolveVisitorProfile(endpoint, storage);
            restored = resolved.fromCache;
            profile = resolved.value;
            status.textContent = resolved.fromCache ? 'Using the last published profile on this device.' : '';
        } catch {
            status.textContent = 'This visitor agent is unavailable.';
            return;
        }
    }
    document.querySelector('h1')!.textContent = profile.name;
    const dockerProfile = profile.runtime === 'docker' ? profileId || config.get('docker') : null;
    const browser = browserModels.find(entry => entry.id === profile.browserModel) ?? qwenModel;
    const localProfileId = profile.localMedia ? profileId ?? undefined : undefined;
    const allowNotes = !dockerProfile && profile.policy?.context.notes !== false;
    const newAgent = () => dockerProfile ? undefined : createFrontagent({ policy: profile.policy, model: browser.id, localProfileId, tools: profile.clock ? [clockTool] : [] });
    let agent = newAgent();
    const history: DeviceTurn[] = [{ role: 'system', content: (profile.instructions || 'Help the visitor. Answer briefly.').slice(0, 2000) }];
    if (dockerProfile) {
        document.getElementById('runtime-help')!.textContent = 'Replies run on this site’s server.';
        prompt.maxLength = 3000;
    } else {
        document.getElementById('runtime-help')!.textContent =
            browser.label + ' runs on your device. First use downloads ' + Math.round(browser.bytes / 1048576) + ' MiB.' +
            (localProfileId ? ' Files come from this site.' : '');
        // Bundle the notices with the visitor so they remain available after disconnection.
        const licenses = document.getElementById('licenses')!;
        licenses.querySelector('small')!.textContent = notices;
        licenses.hidden = false;
    }
    if(profileId && profile.views){
        document.getElementById('runtime-help')!.append(' Format your own rows with “Table: Item|Qty; Pens|5” or “Bar chart: Pens|5; Books|3”.');
    }
    const stop = document.querySelector<HTMLButtonElement>('#stop')!;
    function line(text: string) {
        const row = document.createElement('p');
        row.textContent = text;
        document.querySelector('section')!.append(row);
        return row;
    }
    const deviceStatus = document.querySelector<HTMLElement>('#offline-status')!;
    const install = document.querySelector<HTMLButtonElement>('#install')!;
    const disconnect = document.querySelector<HTMLButtonElement>('#disconnect')!;
    const memory = document.querySelector<HTMLTextAreaElement>('#memory')!;
    let invalidated = false;
    let disconnecting = false;
    let prepared = false;
    function busy(on: boolean) {
        install.disabled = save.disabled = disconnect.disabled = prompt.disabled = on;
        if (submit) submit.disabled = on;
        stop.disabled = !on || !active;
    }
    function invalidate() {
        if (invalidated) return;
        invalidated = true;
        active?.abort();
        storage = null;
        note = prompt.value = memory.value = '';
        history.length = 0;
        document.querySelector('section')?.replaceChildren();
        const message = document.createElement('p');
        message.setAttribute('role', 'status');
        message.textContent = 'This chat closed because your session changed.';
        const again = document.createElement('button');
        again.textContent = 'Start a new chat';
        again.onclick = () => location.reload();
        document.body.replaceChildren(message, again);
        void agent?.close();
    }
    // An app can switch users in this window, another tab or the embedding
    // parent. A sync refusal must also close an already visible conversation.
    window.addEventListener('frontbase:app-user-changed', invalidate);
    window.addEventListener('frontbase:visitor-invalidated', event => {
        if (!disconnecting && profileId && (event as CustomEvent).detail === 'visitor/' + profileId) invalidate();
    });
    window.addEventListener('storage', event => {
        if (!event.key || event.key === 'fb.offline.v1.visitorSession' ||
            (profileId && offlineEligible && (event.key === visitorPreferenceKey(profileId) ||
                (event.key === 'fb.offline.v1.visitor/' + profileId && event.oldValue !== null)))) invalidate();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    // Sync can replace or delete a note while the tab stays open. Refresh
    // the saved value without overwriting an unsaved edit in the textarea.
    let noteVersion = 0;
    async function refreshNote() {
        const db = storage;
        if (!db || invalidated || !allowNotes || !save.checked) return '';
        const version = ++noteVersion;
        const stored = await db.get<unknown>('memory', 'visitor-note');
        if (version !== noteVersion || invalidated || storage !== db || !save.checked) return '';
        const latest = typeof stored === 'string' ? stored.slice(0,500) : '';
        if (memory.value === note) memory.value = latest;
        note = latest;
        return latest;
    }
    window.addEventListener('frontbase:offline-sync', () => {
        void refreshNote().catch(() => { /* Never use a failed lookup for inference. */ });
    });
    const enableDevice = async (db: OfflineStore, restore: boolean) => {
        const stored = !allowNotes ? undefined : await db.get<unknown>('memory', 'visitor-note');
        if (invalidated || storage !== db) return;
        memory.value = note = typeof stored === 'string' ? stored.slice(0,500) : '';
        if (restore) {
            const pairs = await previousTurns(db,profile.runtime);
            if (invalidated || storage !== db) return;
            for (const pair of pairs) {
                history.push({role:'user',content:pair.question},{role:'assistant',content:pair.answer});
                line(pair.question);
                line(pair.answer);
            }
        }
        disconnect.hidden = false;
        document.getElementById('visitor-note')!.hidden = !allowNotes;
        // A reopened store can contain a profile even if the download was
        // interrupted. Only explicit preparation verifies the model files.
        install.textContent = dockerProfile ? 'Refresh offline files' : 'Prepare this device';
        deviceStatus.textContent = dockerProfile ? 'Chat saving is on. Replies require a connection.' :
            'Chat saving is on. Use Prepare this device to check offline files.';
    };
    let prepare: ((manual:boolean) => Promise<void>) | undefined;
    if (profileId && endpoint && offlineEligible) {
        const url = endpoint;
        document.getElementById('offline')!.hidden = false;
        document.getElementById('save-choice')!.hidden = false;
        if (dockerProfile) {
            document.getElementById('save-notice')!.textContent =
                'Replies require a connection. Saved chats sync to this site, even for guests. Turn off on shared devices. Avoid sensitive information.';
        }
        busy(true);
        if (storage) {
            try { await enableDevice(storage, true); }
            catch { storage = null; deviceStatus.textContent = 'Could not open saved conversations.'; }
        }
        if (invalidated) return;
        prepare = async manual => {
            if (!active || invalidated) return;
            const store = await prepareVisitor(profileId, url, profile, browser,
                text => { deviceStatus.textContent = text; }, active.signal, manual);
            if (invalidated) return;
            const changed = storage !== store;
            storage = store;
            if (changed) await enableDevice(store, history.length === 1);
            if (invalidated) return;
            if (manual) {
                install.textContent = 'Refresh offline files';
                deviceStatus.textContent = dockerProfile ? 'Chat saving is on. Replies require a connection.' :
                    'Saved on this browser. Offline model ready.';
            } else {
                deviceStatus.textContent = 'Chat saving is on. Sync resumes when connected.';
            }
            prepared = true;
        };
        install.onclick = async () => {
            if (invalidated || active) return;
            if (!save.checked) await chooseSaving(true);
            if (!save.checked || invalidated) return;
            active = new AbortController();
            busy(true);
            try { await prepare!(true); }
            catch (error) {
                const http = error instanceof Error && error.message.match(/\bHTTP [45]\d{2}\b/)?.[0];
                deviceStatus.textContent = active.signal.aborted ? 'Stopped' :
                    error instanceof DOMException && error.name === 'QuotaExceededError' ?
                    'Storage is full. Free space on this device and retry.' :
                    'Offline setup failed' + (http ? ' (' + http + ')' : '') + (localProfileId ? '. Check this site’s model files and retry.' : '. Check your connection and retry.');
            } finally { active = undefined; busy(false); }
        };
        async function chooseSaving(enabled: boolean) {
            if (invalidated || active || !profileId) return;
            busy(true);
            try {
                if (enabled) {
                    enableVisitorSaving(profileId);
                    deviceStatus.textContent = 'Saving starts with your next message.';
                } else {
                    disconnecting = true;
                    await disconnectOfflineApp(profileId);
                    storage = null;
                    prepared = false;
                    disconnect.hidden = true;
                    document.getElementById('visitor-note')!.hidden = true;
                    memory.value = note = '';
                    deviceStatus.textContent = 'Saving is off. New messages will not sync.';
                }
                // Do not share a KV cache or replay unsaved turns across modes.
                if (history.length > 1) {
                    history.splice(1);
                    document.querySelector('section')?.replaceChildren();
                    await agent?.close();
                    if (invalidated) return;
                    agent = newAgent();
                }
                save.checked = enabled;
                install.textContent = enabled ? 'Prepare this device' : 'Enable saving and prepare';
            } catch {
                save.checked = false;
                storage = null;
                deviceStatus.textContent = 'Saving is off for this chat. This browser could not remember your choice.';
            } finally { disconnecting = false; busy(false); }
        }
        if (!save.checked) {
            deviceStatus.textContent = 'Saving is off on this browser.';
            install.textContent = 'Enable saving and prepare';
        }
        save.onchange = () => void chooseSaving(save.checked);
        disconnect.onclick = () => void chooseSaving(false);
        document.querySelector<HTMLButtonElement>('#save-memory')!.onclick = async () => {
            if (!storage) return;
            const value = memory.value.trim().slice(0,500);
            try {
                if (value) await storage.put('memory', 'visitor-note', value);
                else await storage.remove('memory', 'visitor-note');
                if (invalidated) return;
                ++noteVersion;
                note = memory.value = value;
                deviceStatus.textContent = 'Note saved. Changes sync when connected.';
            } catch { deviceStatus.textContent = 'Could not save the note.'; }
        };
        if (restored && !storage) status.textContent = 'Using the last public profile. Local history is unavailable.';
    }
    busy(false);
    stop.onclick = () => active?.abort();
    form.onsubmit = async event => {
        event.preventDefault();
        if (invalidated || active || !prompt.value.trim()) return;
        const question = prompt.value.trim();
        active = new AbortController();
        busy(true);
        // Restore any previously synced turns before the first inference.
        // Never append a draft to another user's history during enrollment.
        if (save.checked && !prepared && prepare) {
            try { await prepare(false); }
            catch (error) {
                deviceStatus.textContent = active.signal.aborted ? 'Stopped' :
                    (error instanceof Error ? error.message : 'Could not save on this device.') +
                    ' Retry or turn off saving to chat without sync.';
                active = undefined;
                busy(false);
                return;
            }
            if (invalidated || active.signal.aborted) { active = undefined; busy(false); return; }
        }
        history.push({ role: 'user', content: question });
        line(question); prompt.value = '';
        const answer = line('');
        const turn={id:crypto.randomUUID(),time:Date.now()};
        let finished=false;
        try {
            if(storage&&save.checked){
                try { await saveTurn(storage,question,'',profile.runtime,turn); }
                catch { deviceStatus.textContent='Could not save this question.'; }
                active.signal.throwIfAborted();
                if(invalidated)return;
            }
            const render = (text: string) => { answer.textContent = text; };
            const view=visitorView(profileId,profile.views,question);
            if(view){
                if(view.display){
                    render(view.title+' · '+view.value);
                    answer.hidden=true;
                    answer.after(visitorDisplay(view.display,view.title));
                }else render(view.error);
            }else if (dockerProfile) {
                const response = await fetch('/api/frontagent/visitor/' + encodeURIComponent(dockerProfile), {
                    method: 'POST', credentials: 'omit', signal: active.signal,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ messages: history.slice(1).slice(-30), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
                });
                await streamChatCompletion(response, active.signal, render);
            } else {
                const turns = history.length > 31 ? [history[0], ...history.slice(-29)] : [...history];
                const savedNote = await refreshNote().catch(() => '');
                active.signal.throwIfAborted();
                if (invalidated) return;
                if (savedNote) turns[turns.length - 1] = {role:'user', content:'Saved visitor note: ' + savedNote + '\n' + question};
                await agent!.generate(turns, active.signal, render, text => { status.textContent = text; }, question);
            }
            finished=!active.signal.aborted;
            status.textContent = '';
        } catch (error) { status.textContent = active.signal.aborted ? 'Stopped' : String(error); }
        finally {
            if (finished && !invalidated && answer.textContent?.trim()) {
                history.push({ role: 'assistant', content: answer.textContent });
                if (storage && save.checked) {
                    try {
                        await saveTurn(storage, question, answer.textContent,profile.runtime,turn);
                        deviceStatus.textContent = 'Conversation saved. Changes sync when connected.';
                    } catch { deviceStatus.textContent = 'Could not save this turn. Check device storage and sign-in.'; }
                }
            }
            else history.pop();
            active = undefined; busy(false); prompt.focus();
        }
    };
    window.addEventListener('pagehide', () => { active?.abort(); void agent?.close(); }, {once:true});
}
void start();
