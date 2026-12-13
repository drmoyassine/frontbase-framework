import type { DeviceRuntime } from './deviceRuntimeSessions';
import type { ZigTurn } from './zigTokenizer';

import { browserModels, qwenModel } from '@frontbase/agent/browser-models';
import { hasImageInput, isWllamaCompletion, type WllamaCompletion } from './wllamaCompletion';

export const deviceModelPath = qwenModel.path;
export const deviceProjectorPath = qwenModel.projectorPath;
export type DeviceJob = { messages: ZigTurn[]; context: number; url: string; fast256?: boolean; completion?: WllamaCompletion };
export type ResultEvent =
    | { kind: 'status' | 'reply' | 'error'; text: string }
    | { kind: 'done' };
export type ToBroker =
    | { type: 'open'; engine: DeviceRuntime; lock?: string }
    | { type: 'run'; request: number; job: DeviceJob }
    | { type: 'cancel'; request: number }
    | { type: 'leave' }
    | { type: 'detach' | 'retired' }
    | { type: 'result'; run: number; event: ResultEvent };
export type ToClient =
    | { type: 'ready' }
    | { type: 'host'; run: number; conversation: string; job: DeviceJob; queueWaitMs: number }
    | { type: 'stop'; run: number }
    | { type: 'release'; conversation: string }
    | { type: 'retire' | 'drained' | 'detached' }
    | { type: 'result'; request: number; event: ResultEvent };

type Client = { port: MessagePort; conversation: string; open: boolean; closed: boolean; detached?: boolean; drained?: boolean };
type Task = { client: Client; request: number; job: DeviceJob; run: number; queuedAt: number; cancelled: boolean; streamed: boolean };
type Send = (client: Client, message: ToClient) => boolean;

export function validJob(job: DeviceJob, origin: string, engine: DeviceRuntime | undefined) {
    if (!job || !engine || ![4096, 8192, 32768].includes(job.context)) return false;
    const selected = browserModels.find(model => job.url === origin + model.path);
    if (!selected || (selected.id !== 'qwen' && (engine !== 'wllama' || job.fast256))) return false;
    const { completion } = job;
    if (completion !== undefined) {
        if (engine !== 'wllama' || !isWllamaCompletion(completion)) return false;
        if (completion.model !== undefined && completion.model !== selected.model) return false;
        if (selected.id !== 'qwen' && completion.thinking) return false;
        if (completion.projectorUrl === undefined) return !hasImageInput(completion.messages);
        return !!selected.projectorPath && completion.projectorUrl === origin + selected.projectorPath;
    }
    return Array.isArray(job.messages) && job.messages.length > 0 && job.messages.every(message =>
            message && ['system','user','assistant'].includes(message.role) && typeof message.content === 'string'
            && (selected.id === 'qwen' || !message.thinking));
}

/** One shared worker instance per engine and caller scope. A private port identifies each chat. */
export function createDeviceBroker(origin: string, watchExit?: (lock: string, leave: () => void) => void,
    localHost?: (engine: DeviceRuntime, port: MessagePort) => () => void | Promise<void>) {
    const clients = new Set<Client>();
    const queue: Task[] = [];
    let host: Client | undefined;
    let active: Task | undefined;
    let engine: DeviceRuntime | undefined;
    let generation = 0;
    let releaseLocal: (() => void | Promise<void>) | undefined;
    let retiring = false;
    const forgotten = new Set<string>();
    const send: Send = (client, message) => {
        try { client.port.postMessage(message); return true; }
        catch { leave(client); return false; }
    };
    function closePort(client: Client) {
        client.closed = true;
        clients.delete(client);
        client.port.onmessage = null;
        client.port.close();
    }
    function retired(client: Client) {
        if (host !== client || !retiring) return;
        host = undefined;
        retiring = false;
        releaseLocal = undefined;
        dispatch();
    }
    function dispatch() {
        for (const client of clients) {
            if (client.detached && !client.drained && active?.client !== client) {
                client.drained = true;
                send(client, { type: 'drained' });
            }
            if (client.detached && client !== host && active?.client !== client) {
                send(client, { type: 'detached' });
                closePort(client);
            }
        }
        if (active || retiring) return;
        for (const conversation of forgotten) {
            forgotten.delete(conversation);
            if (host) send(host, { type: 'release', conversation });
        }
        const hasSubscribers = Array.from(clients).some(client => client.open && !client.detached);
        if (!hasSubscribers && host) {
            retiring = true;
            const previous = host;
            if (releaseLocal) {
                void Promise.resolve(releaseLocal()).then(() => retired(previous), () => retired(previous));
            } else send(previous, { type: 'retire' });
            return;
        }
        if (!queue.length) return;
        if (!host && localHost && engine) {
            const ports = new MessageChannel();
            const local: Client = { port: ports.port1, conversation: '', open: true, closed: false };
            const release = localHost(engine, ports.port2);
            ports.port1.onmessage = e => receive(local, e.data);
            host = local;
            releaseLocal = () => { local.closed = true; ports.port1.close(); ports.port2.close(); return release(); };
        }
        host ??= Array.from(clients).find(client => client.open && !client.detached);
        if (!host) return;
        const task = queue.shift()!;
        task.run = ++generation;
        active = task;
        send(host, { type: 'host', run: task.run, conversation: task.client.conversation, job: task.job,
            queueWaitMs: performance.now() - task.queuedAt });
    }
    function cancel(task: Task) {
        if (task.cancelled) return;
        task.cancelled = true;
        if (task === active) {
            if (host) send(host, { type: 'stop', run: task.run });
        } else {
            const i = queue.indexOf(task);
            if (i >= 0) queue.splice(i, 1);
        }
    }
    function leave(client: Client) {
        if (client.closed) return;
        closePort(client);
        forgotten.add(client.conversation);
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].client === client) queue.splice(i, 1);
        if (host === client) {
            host = undefined;
            retiring = false;
            forgotten.clear();
            // A replacement host may replay a queued turn only before its first visible token.
            const interrupted = active;
            active = undefined;
            if (interrupted && !interrupted.cancelled && !interrupted.client.closed) {
                if (interrupted.streamed) {
                    send(interrupted.client, { type: 'result', request: interrupted.request,
                        event: { kind: 'error', text: 'The model host closed during this reply. Please retry.' } });
                } else queue.unshift(interrupted);
            }
        } else if (active?.client === client) cancel(active);
        dispatch();
    }
    function receive(client: Client, message: ToBroker) {
        if (client.closed || !message) return;
        if (message.type === 'leave') { leave(client); return; }
        if (message.type === 'detach') {
            client.detached = true;
            forgotten.add(client.conversation);
            for (const task of queue.slice()) if (task.client === client) cancel(task);
            if (active?.client === client) cancel(active);
            dispatch();
            return;
        }
        if (message.type === 'retired') { retired(client); return; }
        if (!client.open) {
            if (message.type !== 'open' || !['zig','wllama'].includes(message.engine)
                || (engine && engine !== message.engine)) { leave(client); return; }
            engine = message.engine;
            client.open = true;
            if (message.lock && /^frontbase-device-port-[a-f\d-]{36}$/.test(message.lock)) {
                watchExit?.(message.lock, () => leave(client));
            }
            send(client, { type: 'ready' });
            return;
        }
        if (message.type === 'run') {
            if (client.detached) return;
            if (!Number.isSafeInteger(message.request) || !validJob(message.job, origin, engine)) {
                send(client, { type:'result', request:message.request, event:{kind:'error',text:'Invalid local model request.'} });
                return;
            }
            if ((active?.client === client && !active.cancelled) || queue.some(task => task.client === client)) {
                send(client, { type:'result', request:message.request, event:{kind:'error',text:'Device inference is busy.'} });
                return;
            }
            queue.push({ client, request:message.request, job:message.job, queuedAt:performance.now(), run:0, cancelled:false, streamed:false });
            dispatch();
        } else if (message.type === 'cancel') {
            const task = active?.client === client && active.request === message.request ? active :
                queue.find(t => t.client === client && t.request === message.request);
            if (task) cancel(task);
        } else if (message.type === 'result' && client === host && active?.run === message.run) {
            const task = active;
            const event = message.event;
            if (!event || !['reply','status','error','done'].includes(event.kind)) return;
            if (event.kind === 'reply' && event.text) task.streamed = true;
            if (!task.cancelled && !task.client.closed) send(task.client, { type:'result', request:task.request, event });
            if ((event.kind === 'done' || event.kind === 'error') && active === task) {
                active = undefined;
                dispatch();
            }
        }
    }
    return {
        connect(port: MessagePort) {
            const client: Client = { port, conversation:crypto.randomUUID(), open:false, closed:false };
            clients.add(client);
            port.onmessage = e => receive(client, e.data);
            port.onmessageerror = () => leave(client);
            port.addEventListener('close', () => leave(client), { once:true });
        },
    };
}
