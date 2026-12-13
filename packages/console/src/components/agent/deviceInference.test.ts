import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserModels, miniModel, nanoModel, visionModel } from '@frontbase/agent/browser-models';
import { generateOnDevice, type DeviceSession } from './deviceInference';
import { validJob, type DeviceJob } from './deviceSharedBroker';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';

vi.mock('@/hooks/useEdgeInfrastructure', () => ({ edgeInfrastructureApi: {} }));
const rank = vi.hoisted(() => vi.fn());
vi.mock('./miniLM', () => ({ adviseWorkspaceTurn: rank }));
const message = { role: 'user' as const, content: 'List the workspace pages.' };
const profile: WorkspaceAgentProfile = {
    profile: { name: 'Workspace', systemPrompt: 'Use the saved profile.', tools: ['pages_list'], skills: [] },
    defaultPrompt: 'Fallback', skills: [],
    tools: [
        { name: 'pages_list', label: 'Pages', description: 'List pages.', write: false },
        { name: 'pages_update', label: 'Edit', description: 'Change a page.', write: true },
    ],
};

afterEach(() => vi.unstubAllGlobals());

describe('Workspace Agent browser profile dispatch', () => {
    it.each([false, true])('limits retrieval to published tools and preserves the catalog on failure (%s)', async failed => {
        const names = ['pages_list', 'styles_list', 'engine_status', 'list_engines'];
        const active = { ...profile, profile: { ...profile.profile!, tools: names },
            tools: [...names.map(name => ({ name, label:name, description:name, write:false })), profile.tools[1]] };
        rank.mockReset().mockResolvedValue(failed ? undefined : {
            ranking: ['pages_list', 'list_engines', 'engine_status', 'styles_list'].map((name, i) =>
                ({name, similarity:0.9-i/10, score:0.9-i/10})),
            decision: {intent:'pages_list', confidence:0.9, support:0.9, ask:0, clarify:false, complexity:0, can:true, blocked:false}
        });
        const received: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                received.push(completion!.tools!.map(tool => tool.function.name));
                write(JSON.stringify({ id:'local', model:nanoModel.model, created:1, object:'chat.completion.chunk',
                    choices:[{ index:0, delta:{ content:'Done' }, finish_reason:'stop' }] }));
            },
        };
        const signal = new AbortController().signal;
        await generateOnDevice(session, [message], 4096, false, signal, vi.fn(), vi.fn(), 'wllama', false, active, nanoModel.model, true);
        expect(rank).toHaveBeenCalledWith(message.content, names.map(name => ({ name, description:name })), signal);
        expect(received).toEqual([failed ? names : ['pages_list', 'engine_status', 'list_engines']]);
    });
    it('answers a granted exact read once before either model runs, even with one published tool', async () => {
        const request = vi.fn(async () => Response.json({ result: JSON.stringify({
            success:true, data:[{title:'Orchid Observatory'}], total:1
        }) }));
        vi.stubGlobal('fetch', request);
        const session = { close:vi.fn(), generate:vi.fn() };
        rank.mockReset();
        const render = vi.fn();
        await generateOnDevice(session, [message], 4096, false, new AbortController().signal, vi.fn(), render,
            'wllama', false, {...profile, defaultPrompt:profile.profile!.systemPrompt}, nanoModel.model, true);
        expect(request).toHaveBeenCalledOnce();
        expect(render).toHaveBeenCalledWith('Orchid Observatory');
        expect(rank).not.toHaveBeenCalled();
        expect(session.generate).not.toHaveBeenCalled();
    });

    it.each(browserModels)('keeps the clock out of greetings on $id even with routing disabled', async model => {
        rank.mockReset();
        const offered: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                offered.push(completion!.tools?.map(t => t.function.name) ?? []);
                write(JSON.stringify({ id:'local', model:model.model, created:1, object:'chat.completion.chunk',
                    choices:[{index:0,delta:{content:'Hello!'},finish_reason:'stop'}] }));
            }
        };
        for (const content of ['hi', 'Hey there!', 'Hi, what time is it?']) {
            await generateOnDevice(session, [{role:'user', content}], 4096, false, new AbortController().signal,
                vi.fn(), vi.fn(), 'wllama', false, undefined, model.model, content !== 'hi');
        }
        expect(offered).toEqual([[], [], ['local_date']]);
        expect(rank).not.toHaveBeenCalled();
    });

    it('requires explicit approval before a proposed workspace write reaches the backend', async () => {
        const request = vi.fn(async () => Response.json({ result: 'ok' }));
        const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
        vi.stubGlobal('fetch', request);
        vi.stubGlobal('confirm', confirm);
        const active = { ...profile, profile: { ...profile.profile!, tools: ['pages_update'] } };
        const [write] = workspaceTurnConfig(active, []).available;
        const args = { id: 'page-1', title: 'Edit title' };
        const signal = new AbortController().signal;
        expect(await write.run(args, signal)).toContain('declined');
        expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Edit title'));
        expect(await write.run({ ...args, title: 'x'.repeat(2001) }, signal)).toContain('withheld');
        expect(request).not.toHaveBeenCalled();
        expect(await write.run(args, signal)).toBe('ok');
        expect(request).toHaveBeenCalledTimes(1);
    });
    it.each(browserModels)('preserves the published tool, model and stream through the $id harness', async model => {
        const request = vi.fn(async () => Response.json({ result: 'About' }));
        vi.stubGlobal('fetch', request);
        const jobs: DeviceJob[] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, messages, context, url, _signal, _status, write, _conversationId, completion) {
                jobs.push({ messages, context, url, completion });
                const first = jobs.length === 1;
                const chunks = first ? [{ tool_calls: [{
                    index: 0, id: 'call_1', type: 'function', function: { name: 'pages_list', arguments: '{}' },
                }] }] : [{ content: 'Page ' }, { content: 'About' }];
                for (const choice of [...chunks.map(delta => ({ delta, finish_reason: null })),
                    { delta: {}, finish_reason: first ? 'tool_calls' : 'stop' }]) {
                    write(JSON.stringify({ id: 'local', model: model.model, created: 1, object: 'chat.completion.chunk',
                        choices: [{ index: 0, ...choice }] }));
                }
            },
        };
        const render = vi.fn();
        await generateOnDevice(session, [message], 4096, false, new AbortController().signal,
            vi.fn(), render, 'wllama', true, profile, model.model);
        expect(jobs).toHaveLength(2);
        for (const job of jobs) {
            expect(validJob(job, location.origin, 'wllama')).toBe(true);
            expect(job.url).toBe(location.origin + model.path);
            expect(job.completion?.model).toBe(model.model);
            expect(job.completion?.thinking).toBe(model.id === 'qwen');
            expect(job.completion?.projectorUrl).toBe(model.projectorPath && location.origin + model.projectorPath);
        }
        expect(jobs[0].completion?.messages[0]).toEqual({ role: 'system', content: profile.profile!.systemPrompt });
        expect(jobs[0].completion?.tools?.map(tool => tool.function.name)).toEqual(['pages_list']);
        expect(jobs[1].completion?.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('About') });
        expect(request).toHaveBeenCalledTimes(1);
        expect(render.mock.calls).toEqual([['Page '], ['Page About']]);
    });

    it('sends a JPEG through the shared harness only with the Vision projector attached', async () => {
        const jobs: DeviceJob[] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, messages, context, url, _signal, _status, write, _conversationId, completion) {
                jobs.push({ messages, context, url, completion });
                write(JSON.stringify({ id: 'local', model: visionModel.model, created: 1, object: 'chat.completion.chunk',
                    choices: [{ index: 0, delta: { content: 'Photo' }, finish_reason: 'stop' }] }));
            },
        };
        const image = { name: 'demo.jpg', dataUrl: 'data:image/jpeg;base64,/9j/AA==' };
        const input = { role: 'user' as const, content: 'Describe this image.', images: [image] };
        await generateOnDevice(session, [input], 4096, false, new AbortController().signal,
            vi.fn(), vi.fn(), 'wllama', false, profile, visionModel.model);
        expect(jobs).toHaveLength(1);
        expect(validJob(jobs[0], location.origin, 'wllama')).toBe(true);
        expect(jobs[0].completion?.projectorUrl).toBe(location.origin + visionModel.projectorPath);
        expect(jobs[0].completion?.messages.at(-1)?.content).toContainEqual({
            type: 'image', data: Uint8Array.from([255, 216, 255, 0]).buffer,
        });
    });

    it('never dispatches an unknown profile, incompatible engine or image to a text model', async () => {
        const session = { close: vi.fn(), generate: vi.fn() };
        const signal = new AbortController().signal;
        const image = { ...message, images: [{ name: 'demo.jpg', dataUrl: 'data:image/jpeg;base64,/9j/AA==' }] };
        for (const [model, runtime, input] of [
            ['unknown', 'wllama', message], [visionModel.model, 'zig', message],
            [nanoModel.model, 'wllama', image], [miniModel.model, 'zig-fast-256', message],
        ] as const) {
            await expect(generateOnDevice(session, [input], 4096, false, signal, vi.fn(), vi.fn(), runtime,
                false, profile, model)).rejects.toThrow(/browser model/);
        }
        expect(session.generate).not.toHaveBeenCalled();
    });
});
