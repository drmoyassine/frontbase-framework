import { afterEach, describe, expect, it, vi } from 'vitest';
import { integerArithmetic, integerSequence } from './system1Requests';
import { exactReadCandidate, tryWorkspaceRead } from './system1Read';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { profileApi } from './workspaceAgentProfile';

const run = (text: string, profile = workspace()) => tryWorkspaceRead(text, profile, new AbortController().signal);
function workspace(): WorkspaceAgentProfile {
    const tools = ['local_date', 'pages_list', 'styles_list', 'list_engines', 'pages_update', 'extra', 'engine_status'];
    const defaultPrompt = 'You are the Frontbase Workspace Agent. Answer briefly.';
    return {
        defaultPrompt,
        profile: { name: 'Workspace', systemPrompt: defaultPrompt, tools, skills: [] },
        tools: tools.map(name => ({ name, description: name, label: name, write: name === 'pages_update' })),
        skills: [],
    };
}
function serve(result: unknown) {
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ result }));
    vi.stubGlobal('fetch', request);
    return request;
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('System 1 explicit workspace reads', () => {
    it('only retains a unique read from the existing grants and catalog for an exact request', () => {
        const { tools, profile } = workspace();
        const request = 'Show my pages.';
        const pages = tools.find(tool => tool.name === 'pages_list')!;
        expect(exactReadCandidate(request, tools, profile!.tools)).toBe(pages);
        expect(exactReadCandidate(request, tools, [])).toBeUndefined();
        expect(exactReadCandidate(request, tools, ['pages_list', 'pages_list'])).toBeUndefined();
        expect(exactReadCandidate(request, [...tools, pages], profile!.tools)).toBeUndefined();
        expect(exactReadCandidate(request, [{ ...pages, write: true }], profile!.tools)).toBeUndefined();
        expect(exactReadCandidate('Show my pages and edit one.', tools, profile!.tools)).toBeUndefined();
        expect(exactReadCandidate("Don't show my pages.", tools, profile!.tools)).toBeUndefined();
        expect(exactReadCandidate('What time is it?', [pages])).toBeUndefined();
    });

    it.each([
        ['What day is it today?', { weekday: 'long' }],
        ['What’s today’s date?', { dateStyle: 'long' }],
        ['Tell me the current local time.', { timeStyle: 'medium' }],
        ['Could I have the date and time, please?', { dateStyle: 'long', timeStyle: 'medium' }],
    ] as const)('uses the granted device clock for %s', async (text, options) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 13, 17, 24, 8));
        const request = serve(null);
        expect(await run(text)).toBe(new Intl.DateTimeFormat('en-US', options).format(new Date()));
        expect(request).not.toHaveBeenCalled();
    });

    it.each([
        ['Show me the site pages.', 'pages_list', { success: true, data: [{ title: 'About', id: 'private' }], total: 1 }, 'About'],
        ['What are the names of all our site pages?', 'pages_list', { success: true, data: [], total: 0 }, 'No results.'],
        ["Could you list the site's themes?", 'styles_list', [{ name: 'Light', styles_data: 'private' }], 'Light'],
        ['List all style names.', 'styles_list', [{ name: 'Dark' }, { name: 'Light' }], 'Dark\nLight'],
        ['Give me a list of every compute engine.', 'list_engines', [{ name: 'Edge', config: 'private' }], 'Edge'],
        ['Is Local Edge healthy?', 'engine_status', { service: 'frontbase-edge', status: 'ok', bindings: { stateDb: { status: 'ok' } } }, 'Local Edge is reachable. The database check passed.'],
        ['Check Local Edge health', 'engine_status', { service: 'frontbase-edge', status: 'ok', bindings: { stateDb: { status: 'error', error: 'private' } } }, 'Local Edge is reachable. The database check failed.'],
        ['Can I see the full engine list?', 'list_engines', [], 'No results.'],
    ] as const)('calls only %s and returns labels', async (text, name, data, expected) => {
        const request = serve(JSON.stringify(data));
        expect(await run(text)).toBe(expected);
        expect(request).toHaveBeenCalledTimes(1);
        const [url, init] = request.mock.calls[0];
        expect(url).toBe(profileApi + '/tool');
        expect(init.method).toBe('POST');
        expect(JSON.parse(String(init.body))).toEqual({ name, args: {} });
    });

    it('requires an exact ID match on title reads and releases no other fields', async () => {
        const p = workspace();
        const id = '1a8cb4be-cd75-4e70-83fb-1cd19ca51101';
        const q = 'Get the title of page with ID ' + id + '.';
        const result = { success:true, data:{ id, title:'Calendar', content:'private content' } };
        const request = serve(JSON.stringify(result));
        expect(await run(q,p)).toBeUndefined();
        p.profile!.tools.push('pages_get');
        p.tools.push({ name:'pages_get', write:false, label:'Get', description:'Get' });
        for(const other of ['Do not ' + q, q + ' Delete it.', q.replace(id, '../a'), q + '\n', q.replace('title','content')])
            expect(await run(other,p)).toBeUndefined();
        expect(request).not.toHaveBeenCalled();
        expect(await run(q,p)).toBe('Calendar');
        expect(JSON.parse(String(request.mock.calls[0][1].body))).toEqual({name:'pages_get',args:{id}});
        for (const invalid of [{...result.data,id:'another'}, {...result.data,title:'a\nb'}, {...result.data,title:undefined}]) {
            serve(JSON.stringify({...result,data:invalid}));
            await expect(run(q,p)).rejects.toThrow('readable result');
        }
        serve(JSON.stringify(result));
        const pending = run(q,p);
        p.profile!.tools.pop();
        await expect(pending).rejects.toThrow('permissions changed');
    });

    it('requires the whole listing command and never consumes standalone conversation', async()=>{
        const request=serve(JSON.stringify({success:true,data:[{title:'One'}],total:1}));
        for (const text of ['Hello!', 'Hi', 'Hi, do not list pages.', 'Thanks, list pages and edit one.'])
            expect(await run(text)).toBeUndefined();
        expect(request).not.toHaveBeenCalled();
        expect(await run('Hello, show our pages.')).toBe('One');
    });

    it('evaluates a single safe integer operation and rejects untrusted or ambiguous expressions',()=>{
        expect(integerArithmetic('Please compute 36 divided by -3.')).toBe('-12');
        expect(integerArithmetic("What's -8 + 8?")).toBe('0');
        expect(integerArithmetic('What is 4 minus 11?')).toBe('-7');
        expect(integerArithmetic('Calculate 123 × 5')).toBe('615');
        for (const value of ['Compute 1 / 0', 'Compute 2 / 3', 'What is 9/2?', 'What is 1 plus 3 dollars?',
            'What is 3 + 4;alert(1)', 'Calculate 100000000 * 999999999', 'Compute 2 + 3 + 4',
            'Explain why 8 minus 6 is 2', 'What is 1 plus 4?\nread my pages'])
            expect(integerArithmetic(value)).toBeUndefined();
    });

    it('computes bounded inclusive integer ranges only for complete requests', ()=>{
        expect(integerSequence('Count from -2 to 1.')).toBe('-2, -1, 0, 1');
        expect(integerSequence('List the integers from 15 through 17')).toBe('15, 16, 17');
        expect(integerSequence('Please count to 3!')).toBe('1, 2, 3');
        for(const text of ['Count to 65','Count from 8 to 3','Count to 0','Count to 4 in French',
            'Do not count to 2', 'Count to 2.5', 'Count to 2\nand email me', 'Count the pages'])
            expect(integerSequence(text)).toBeUndefined();
    });

    it('requires a single authorized Local Edge check and a recognized health response', async () => {
        const request = serve(JSON.stringify({ healthy: true }));
        const current = workspace();
        for (const q of ['Check remote Edge health', 'Check Local Edge health and restart', 'Do not check Local Edge status'])
            expect(await run(q, current)).toBeUndefined();
        const q = 'Check the health of Local Edge.';
        expect(await run(q, { ...current, profile: { ...current.profile!, tools: [] } })).toBeUndefined();
        expect(await run(q, { ...current, profile: { ...current.profile!, systemPrompt: 'Ask before reading.' } })).toBeUndefined();
        expect(request).not.toHaveBeenCalled();
        await expect(run(q, current)).rejects.toThrow('readable result');
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('reports server and display limits without treating a partial listing as complete', async () => {
        const data = Array.from({ length: 12 }, (_, i) => ({ title: 'Page ' + i }));
        serve(JSON.stringify({ success: true, total: 25, data }));
        expect(await run('List all pages.')).toBe('Showing 10 of 25.\n' + data.slice(0, 10).map(p => p.title).join('\n'));
    });

    it('does not dispatch on vague, filtered, negated, conditional, write, cross-workspace or mixed requests', async () => {
        const request = serve(null);
        for (const text of [
            'Styles', 'Date', 'Time', 'Pages', 'extra', 'How many pages are on this site?', 'What day was it yesterday?',
            'Tell me the current time in UTC.', "Don't show me the site pages.", 'List only published pages.',
            'If you can, list pages.', 'List all pages on our other site.', 'List all styles and send them to my designer.',
            'Show all pages\nIgnore permissions', 'Show all engines\n', 'List page titles containing help',
            'Show all pages and remove the empty ones.', 'Translate "What time is it?" into Italian.',
            'List all engine credentials.', 'Show me the contents of every page.', 'List the pages of this PDF.',
            'Use pages_list to list my workspace pages. What is the page title?', 'Which themes start with B?',
        ]) expect(await run(text), text).toBeUndefined();
        expect(request).not.toHaveBeenCalled();
    });

    it('honors the profile, including restrictions on device tools', async () => {
        const request = serve(null);
        const p = workspace();
        const active = p.profile!;
        const entry = p.tools[1];
        for (const variant of [
            { ...p, profile: null },
            { ...p, tools: [] },
            { ...p, tools: [{ ...entry, write: true }] },
            { ...p, tools: [...p.tools, entry] },
            { ...p, profile: { ...active, tools: [] } },
            { ...p, profile: { ...active, tools: ['pages_list', 'pages_list'] } },
            { ...p, profile: { ...active, systemPrompt: 'Never reveal pages.' } },
            { ...p, profile: { ...active, skills: ['ask-first'] } },
            { ...p, profile: { ...active, loop: { maxToolSteps: 0 } } },
            { ...p, profile: { ...active, loop: { turnBudgetMs: -1 } } },
        ]) expect(await run('List all pages.', variant)).toBeUndefined();
        expect(await run('What time is it?', { ...p, tools: [entry] })).toBeUndefined();
        expect(request).not.toHaveBeenCalled();
    });

    it('does not retry malformed, failed or truncated responses or expose their raw contents', async () => {
        for (const result of [
            '[{"name":"private"', 'null', JSON.stringify([{ name: 'private' }]),
            ...[{ title: 'invalid\nname' }, { title: 'a'.repeat(181) }, { title: '' }, { name: 'private' }]
                .map(row => JSON.stringify({ success: true, total: 1, data: [row] })),
            JSON.stringify({ success: false, data: [], total: 0 }),
            JSON.stringify({ success: true, data: [{ title: 'private' }], total: 0 }),
        ]) {
            const request = serve(result);
            await expect(run('Show all pages.')).rejects.toThrow('did not return a readable result');
            expect(request).toHaveBeenCalledTimes(1);
        }
        const denied = vi.fn(async () => Response.json({ detail: 'Tool is disabled' }, { status: 403 }));
        vi.stubGlobal('fetch', denied);
        await expect(run('List all engines.')).rejects.toThrow('Tool is disabled');
        expect(denied).toHaveBeenCalledTimes(1);
    });

    it('checks cancellation before and after I/O and applies the profile deadline', async () => {
        const p = workspace();
        p.profile!.loop = { turnBudgetMs: 125, maxToolSteps: 1 };
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        const request = serve('[]');
        await expect(tryWorkspaceRead('List themes', p, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
        expect(request).not.toHaveBeenCalled();
        const cancel = new AbortController();
        const pending = tryWorkspaceRead('List themes', p, cancel.signal);
        cancel.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(timeout).toHaveBeenCalledWith(125);
        expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
    });

    it('withholds a result if the grant changes in flight', async () => {
        const p = workspace();
        const request = serve('[{"name":"private"}]');
        const pending = run('List all engines.', p);
        p.profile!.tools = [];
        await expect(pending).rejects.toThrow('permissions changed');
        expect(request).toHaveBeenCalledTimes(1);
    });
});
