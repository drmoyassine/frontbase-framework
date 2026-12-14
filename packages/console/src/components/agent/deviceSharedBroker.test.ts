import { afterEach, describe, expect, it } from 'vitest';
import { createDeviceBroker, deviceModelPath, validJob } from './deviceSharedBroker';
import { miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import type { DeviceJob, ToBroker, ToClient } from './deviceSharedBroker';

const origin = 'https://workspace.example';
const job: DeviceJob = {
    context: 4096, messages: [{ role: 'user', content: 'Hello' }], url: origin + deviceModelPath,
};
const ports: MessagePort[] = [];
afterEach(() => { for (const port of ports.splice(0)) port.close(); });

function join(broker: ReturnType<typeof createDeviceBroker>, lock?: string) {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    broker.connect(port2);
    const inbox: ToClient[] = [];
    let waiting: ((message: ToClient) => void) | undefined;
    port1.onmessage = ({ data }: MessageEvent<ToClient>) => {
        const receive = waiting;
        waiting = undefined;
        if (receive) receive(data); else inbox.push(data);
    };
    const send = (message: ToBroker) => port1.postMessage(message);
    send({ type: 'open', engine: 'wllama', lock });
    return {
        send,
        next(): Promise<ToClient> {
            return inbox.length ? Promise.resolve(inbox.shift()!) : new Promise(resolve => { waiting = resolve; });
        },
    };
}

describe('shared device worker', () => {
    it.each([nanoModel, miniModel, visionModel])('accepts only pinned wllama jobs for $id', model => {
        const candidate = { ...job, url: origin + model.path, completion: { model: model.model, messages: job.messages } };
        expect(validJob(candidate, origin, 'wllama')).toBe(true);
        expect(validJob({ ...candidate, completion: undefined }, origin, 'wllama')).toBe(true);
        expect(validJob({ ...candidate, completion: undefined }, origin, 'unknown')).toBe(false);
        const unexpected = { ...candidate, unknownMode: true };
        expect(validJob(unexpected, origin, 'wllama')).toBe(false);
        expect(validJob({ ...candidate, url: candidate.url + '?other' }, origin, 'wllama')).toBe(false);
        expect(validJob({ ...candidate, url: 'https://other.example' + model.path }, origin, 'wllama')).toBe(false);
        expect(validJob({ ...candidate, completion: { ...candidate.completion, thinking: true } }, origin, 'wllama')).toBe(false);
        expect(validJob({ ...candidate, completion: { ...candidate.completion, model: qwenModel.model } }, origin, 'wllama')).toBe(false);
    });

    it('requires the decoder’s own trusted projector for images and never accepts it as a decoder', () => {
        const messages = [{ role: 'user' as const, content: [{ type: 'image' as const, data: new ArrayBuffer(5) }] }];
        const image = (decoderPath: string, projectorUrl?: string) =>
            validJob({ ...job, url: origin + decoderPath, completion: { messages, projectorUrl } }, origin, 'wllama');
        expect(image(visionModel.path, origin + visionModel.projectorPath)).toBe(true);
        expect(image(qwenModel.path, origin + qwenModel.projectorPath)).toBe(true);
        expect(image(visionModel.path)).toBe(false);
        expect(image(nanoModel.path, origin + visionModel.projectorPath)).toBe(false);
        expect(image(visionModel.path, origin + qwenModel.projectorPath)).toBe(false);
        expect(image(qwenModel.path, origin + visionModel.projectorPath)).toBe(false);
        expect(image(visionModel.path, 'https://other.example' + visionModel.projectorPath)).toBe(false);
        expect(image(visionModel.projectorPath, origin + visionModel.projectorPath)).toBe(false);
    });

    it('serializes two chats on one host and routes each stream only to its requesting port', async () => {
        const broker = createDeviceBroker(origin);
        const a = join(broker), b = join(broker);
        await Promise.all([a.next(), b.next()]);
        a.send({ type: 'run', request: 1, job });
        const first = await a.next();
        if (first.type !== 'host') throw Error('Expected first host assignment');
        b.send({ type: 'run', request: 1, job });
        a.send({ type: 'result', run: first.run, event: { kind: 'reply', text: 'A' } });
        a.send({ type: 'result', run: first.run, event: { kind: 'done' } });
        expect(await a.next()).toMatchObject({ type: 'result', request: 1, event: { kind: 'reply', text: 'A' } });
        expect(await a.next()).toMatchObject({ type: 'result', request: 1, event: { kind: 'done' } });
        const second = await a.next();
        if (second.type !== 'host') throw Error('Expected the same host to run B');
        expect(second.conversation).not.toBe(first.conversation);
        // An old result from A must never be delivered to B.
        a.send({ type: 'result', run: first.run, event: { kind: 'reply', text: 'late' } });
        a.send({ type: 'result', run: second.run, event: { kind: 'reply', text: 'B' } });
        a.send({ type: 'result', run: second.run, event: { kind: 'done' } });
        expect(await b.next()).toMatchObject({ type: 'result', event: { kind: 'reply', text: 'B' } });
        expect(await b.next()).toMatchObject({ type: 'result', event: { kind: 'done' } });
        b.send({ type: 'leave' });
        a.send({ type: 'run', request: 2, job });
        let followup = await a.next();
        if (followup.type === 'release') followup = await a.next();
        expect(followup).toMatchObject({ type: 'host', conversation: first.conversation });
    });

    it('reassigns work before streaming and rejects interrupted partial replies on host loss', async () => {
        let loseA!: () => void;
        const broker = createDeviceBroker(origin, (_, exit) => { loseA = exit; });
        const a = join(broker, 'frontbase-device-port-' + crypto.randomUUID());
        await a.next();
        const b = join(broker);
        await b.next();
        const c = join(broker);
        await c.next();
        c.send({ type: 'run', request: 1, job });
        const first = await a.next();
        if (first.type !== 'host') throw Error('Expected original host');
        loseA();
        const replacement = await b.next();
        if (replacement.type !== 'host') throw Error('Expected replacement host');
        expect(replacement.conversation).toBe(first.conversation);
        b.send({ type: 'result', run: replacement.run, event: { kind: 'reply', text: 'Partial' } });
        expect(await c.next()).toMatchObject({ type: 'result', event: { kind: 'reply', text: 'Partial' } });
        b.send({ type: 'leave' });
        expect(await c.next()).toMatchObject({ type: 'result', event: { kind: 'error' } });
        c.send({ type: 'run', request: 2, job });
        expect(await c.next()).toMatchObject({ type: 'host', conversation: first.conversation });
    });

    it('rejects foreign weight URLs and only accepts cancellation by the requesting client', async () => {
        const broker = createDeviceBroker(origin);
        const a = join(broker), b = join(broker);
        await Promise.all([a.next(), b.next()]);
        b.send({ type: 'run', request: 1, job: { ...job, url: 'https://other.example/a.gguf' } });
        expect(await b.next()).toMatchObject({ type: 'result', event: { kind: 'error' } });
        b.send({ type: 'run', request: 2, job });
        const start = await a.next();
        if (start.type !== 'host') throw Error('Expected host');
        a.send({ type: 'cancel', request: 2 });
        a.send({ type: 'result', run: start.run, event: { kind: 'reply', text: 'live' } });
        expect(await b.next()).toMatchObject({ type: 'result', event: { kind: 'reply', text: 'live' } });
        b.send({ type: 'cancel', request: 2 });
        expect(await a.next()).toEqual({ type: 'stop', run: start.run });
    });

    it('keeps a native shared host across its first client closing and releases it after the last client leaves', async () => {
        let loads = 0;
        let released!: () => void;
        const disposed = new Promise<void>(resolve => { released = resolve; });
        const broker = createDeviceBroker(origin, undefined, (_engine, port) => {
            loads++;
            port.onmessage = ({ data }: MessageEvent<ToClient>) => {
                if (data.type === 'host') port.postMessage({ type: 'result', run: data.run, event: { kind: 'done' } });
            };
            return released;
        });
        const a = join(broker), b = join(broker);
        await Promise.all([a.next(), b.next()]);
        a.send({ type: 'run', request: 1, job });
        expect(await a.next()).toMatchObject({ type: 'result', event: { kind: 'done' } });
        a.send({ type: 'leave' });
        b.send({ type: 'run', request: 1, job });
        expect(await b.next()).toMatchObject({ type: 'result', event: { kind: 'done' } });
        expect(loads).toBe(1);
        b.send({ type: 'leave' });
        await disposed;
    });

    it('retains a detached chat as host for its borrower and drains before releasing the last native runtime', async () => {
        const broker = createDeviceBroker(origin);
        const a = join(broker);
        await a.next();
        const b = join(broker);
        await b.next();
        b.send({ type: 'run', request: 1, job });
        const turn = await a.next();
        if (turn.type !== 'host') throw Error('Expected A to host B');
        a.send({ type: 'detach' });
        expect(await a.next()).toEqual({ type: 'drained' });
        a.send({ type: 'result', run: turn.run, event: { kind: 'reply', text: 'second chunk' } });
        expect(await b.next()).toMatchObject({ type: 'result', event: { text: 'second chunk' } });
        b.send({ type: 'detach' });
        expect(await a.next()).toEqual({ type: 'stop', run: turn.run });
        a.send({ type: 'result', run: turn.run, event: { kind: 'error', text: 'cancelled' } });
        expect(await b.next()).toEqual({ type: 'drained' });
        expect(await b.next()).toEqual({ type: 'detached' });
        expect((await a.next()).type).toBe('release');
        expect((await a.next()).type).toBe('release');
        expect(await a.next()).toEqual({ type: 'retire' });
        const c = join(broker);
        await c.next();
        c.send({ type: 'run', request: 1, job });
        a.send({ type: 'retired' });
        expect(await a.next()).toEqual({ type: 'detached' });
        expect((await c.next()).type).toBe('host');
    });
});
