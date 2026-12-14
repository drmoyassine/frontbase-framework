import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clockTool } from '../../../../frontagent/src/tools';
import { prepareVisitorRouter, selectVisitorTools } from '../../../../frontagent/src/visitor-tools';
import { createFrontagent } from '../../../../frontagent/src';

const { advise, loadPublic, generate, session } = vi.hoisted(() => ({
    advise: vi.fn(), loadPublic: vi.fn(), generate: vi.fn(), session: vi.fn(),
}));
vi.mock('./miniLM', () => ({ adviseWorkspaceTurn: advise }));
vi.mock('./miniLMAssets', () => ({ loadVisitorMiniLMAsset: loadPublic }));
vi.mock('./deviceRuntimeSessions', () => ({ createDeviceSession: session }));
vi.mock('./wllamaWorkspaceTurn', () => ({ generateWllamaWorkspaceTurn: generate }));
vi.mock('../../../../frontagent/src/visitor-offline', () => ({}));
vi.mock('../../../../frontagent/src/offline/records', () => ({}));

describe('published browser and standalone FrontAgent tool routing', () => {
    const { signal } = new AbortController();
    const status = vi.fn();
    beforeEach(() => { vi.resetAllMocks(); });

    it('prepares the two verified public assets for explicit offline installation', async () => {
        await prepareVisitorRouter(signal, status);
        expect(loadPublic.mock.calls).toEqual([
            ['tokenizer', signal, true, expect.any(Function)],
            ['encoder', signal, true, expect.any(Function)],
        ]);
    });

    it('ranks only the raw visitor question and hides the clock when no tool matches', async () => {
        advise.mockResolvedValue({ ranking: [{ name: 'local_date', similarity: .228 }] });
        const messages = [{ role: 'user' as const, content: 'Saved visitor note: time\nhi' }];
        await createFrontagent().generate(messages, signal, vi.fn(), status, 'hi');
        expect(advise).toHaveBeenCalledWith('hi', [
            { name: clockTool.name, description: clockTool.description },
        ], signal, 'visitor', status);
        expect(generate).toHaveBeenCalledWith(expect.objectContaining({ tools: [], messages }));
    });

    it('respects an empty tool list and explicit standalone opt-out', async () => {
        const messages = [{ role: 'user' as const, content: 'hi' }];
        await createFrontagent({ tools: [] }).generate(messages, signal, vi.fn());
        await createFrontagent({ semantic: false }).generate(messages, signal, vi.fn());
        expect(advise).not.toHaveBeenCalled();
        expect(generate.mock.calls[0][0].tools).toEqual([]);
        expect(generate.mock.calls[1][0].tools).toEqual([clockTool]);
    });

    it('limits results to granted tools above the raw cutoff and never executes them', async () => {
        const tool = { name: 'hours', description: 'Shop hours', run: vi.fn() };
        advise.mockResolvedValue({ ranking: [
            { name: 'forbidden', similarity: .99 }, { name: 'hours', similarity: .45 },
            { name: 'local_date', similarity: .449, score: .64 },
        ] });
        expect(await selectVisitorTools('shop hours', [clockTool, tool], signal, status)).toEqual([tool]);
        expect(tool.run).not.toHaveBeenCalled();
    });

    it('offers the exact clock read only for the built-in tool', async () => {
        const query = 'What day is today?';
        expect(await selectVisitorTools(query, [clockTool], signal, status)).toEqual([clockTool]);
        expect(advise).not.toHaveBeenCalled();
        expect(await selectVisitorTools(query, [{ ...clockTool }], signal, status)).toEqual([]);
        expect(advise).toHaveBeenCalledOnce();
    });

    it('fails closed when the model is unavailable and propagates cancellation', async () => {
        advise.mockRejectedValueOnce(new Error('offline'));
        expect(await selectVisitorTools('hi', [clockTool], signal, status)).toEqual([]);
        const controller = new AbortController();
        advise.mockImplementationOnce(() => controller.abort(new Error('stopped')));
        await expect(selectVisitorTools('hi', [clockTool], controller.signal, status)).rejects.toThrow('stopped');
    });
});
