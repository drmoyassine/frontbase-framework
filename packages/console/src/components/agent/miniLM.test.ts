import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adviseWorkspaceTurn, rankWorkspaceTools, disposeMiniLM, knowledgeEmbeddings } from './miniLM';
import { revokeDeviceScope } from './deviceScope';
import { loadMiniLMAsset } from './miniLMAssets';
import { createToolRanker, pooledEmbedding } from './miniLMRanking';

vi.mock('./miniLMAssets', () => ({loadMiniLMAsset: vi.fn(async () => new ArrayBuffer(4))}));
const store=vi.hoisted(()=>vi.fn());
vi.mock('../../../../frontagent/src/offline/client',()=>({currentWorkspaceOffline:store}));
const tools = [
    {name: 'styles_list', description: 'List workspace themes', run: () => 1},
    {name: 'pages_list', description: 'Display pages', run: () => 2},
];
const rank = (signal = new AbortController().signal) => rankWorkspaceTools('Show me the pages', tools, signal);
const terminate = vi.fn();
const post = vi.fn();
const vote = {intent:'pages_list', confidence:0.91, support:0.96, ask:0.02, can:true, clarify:false, complexity:0, blocked:false};
let reply: string[] | null;
let score = 0.7;
class FakeWorker {
    terminate = terminate;
    onmessage?: (event: {data: unknown}) => void;
    postMessage(input: unknown, transfer: unknown[]) {
        post(input, transfer);
        if (reply) this.onmessage?.({data: {decision:vote,
            ranking: reply.map((name,i) => ({name, similarity:score-i*0.1, score:score-i*0.1}))}});
    }
}
describe('optional on-device tool ranking', () => {
    beforeEach(() => {
        score = 0.7;
        vi.useFakeTimers();
        vi.stubGlobal('Worker', FakeWorker);
        reply = ['pages_list', 'styles_list'];
    });
    afterEach(() => {
        disposeMiniLM();
        store.mockReset();
        vi.unstubAllGlobals();
        vi.useRealTimers();
        vi.clearAllMocks();
    });


    it.each(['scope','cancel'])('discards advice when %s changes during a catalog write',async change=>{
        const controller=new AbortController();
        const vectors=vi.fn(async()=>({}));
        const indexVectors=vi.fn(async()=>{
            if (change==='scope') store.mockReturnValue(undefined);
            else controller.abort();
        });
        store.mockReturnValue({vectors,indexVectors});
        class SavingWorker extends FakeWorker {
            postMessage() {
                this.onmessage?.({data:{decision:vote,
                    ranking:tools.map(({name})=>({name,similarity:score,score})),
                    persisted:{entries:tools.map(()=>new Float32Array(384))},
                    queryVector:new Float32Array(384)}});
            }
        }
        vi.stubGlobal('Worker',SavingWorker);
        const turn={text:'pick a page'};
        expect(await adviseWorkspaceTurn(turn.text,tools,controller.signal,'tool',undefined,turn)).toBeUndefined();
        expect(indexVectors).toHaveBeenCalledOnce();
        expect(turn).not.toHaveProperty('vector');
    });

    it('reports missing assets separately from scope revocation',async()=>{
        const signal=new AbortController().signal;
        const recipient={scope:{tenant:'team',workspace:'test',space:'guide',preset:'shared',audience:'staff'},
            agent:{id:'agent',revision:'1'},actor:{kind:'user',issuer:'local',id:'owner'}} as const;
        const rank=knowledgeEmbeddings.turn(recipient,'browser',signal);
        const labels=[{topic:'routing',revision:1,stamp:'a',appliesWhen:'loan car'}];
        vi.mocked(loadMiniLMAsset).mockRejectedValueOnce(new Error('offline'));
        expect(await rank('vehicle',labels)).toEqual({status:'unavailable',hits:0,requested:2});
        expect(store).not.toHaveBeenCalled();
        revokeDeviceScope();
        await expect(rank('vehicle',labels)).rejects.toThrow();
    });

    it('uses ephemeral worker batches even when returning RAM-only note vectors',async()=>{
        const signal=new AbortController().signal;
        const batch=[{name:'1',description:'Saved preference',contentOnly:true}];
        reply=['1'];
        await adviseWorkspaceTurn('preference',batch,signal,'private-index');
        expect(post.mock.calls.at(-1)?.[0]).toMatchObject({tools:batch,ephemeral:true,vectors:[null]});
        reply=[];
        await adviseWorkspaceTurn('other question',[],signal,'private-index');
        expect(post.mock.calls.at(-1)?.[0]).toMatchObject({tools:[],ephemeral:true,vectors:[]});
    });

    it('sends only public descriptions to a reused worker and releases it when idle', async () => {
        expect(await rank()).toEqual(reply);
        expect(await rank()).toEqual(reply);
        expect(loadMiniLMAsset).toHaveBeenCalledTimes(2);
        expect(post.mock.calls[0][1]).toHaveLength(2);
        expect(post.mock.calls[0][0].assets.wasmPaths).toEqual({
            mjs: expect.stringContaining('ort-wasm-simd-threaded'),
            wasm: expect.stringContaining('ort-wasm-simd-threaded'),
        });
        expect(post.mock.calls[1][0]).toEqual({query:'Show me the pages',
            tools: tools.map(({name, description}) => ({name,description}))});
        expect(terminate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(60_000);
        expect(terminate).toHaveBeenCalledOnce();
    });

    it.each([['pages_list', 'forbidden'], ['pages_list', 'pages_list'], ['pages_list']].map(data=>({data})))(
        'declines a partial or unauthorized result $data', async ({data}) => {
            reply = data;
            expect(await rank()).toEqual([]);
            expect(terminate).toHaveBeenCalledOnce();
        });

    it('supports a single candidate for advice and rejects malformed worker scores', async () => {
        reply = ['pages_list'];
        const advise = () => adviseWorkspaceTurn('Display pages', [tools[1]], new AbortController().signal);
        expect((await advise())?.decision).toEqual(vote);
        score = NaN;
        expect(await advise()).toBeUndefined();
        expect(terminate).toHaveBeenCalledOnce();
    });

    it('retains the original catalog on download failure and retries on the next turn', async () => {
        vi.mocked(loadMiniLMAsset).mockRejectedValueOnce(new Error('blocked'));
        expect(await rank()).toEqual([]);
        expect(post).not.toHaveBeenCalled();
        expect(await rank()).toEqual(reply);
    });

    it('allows a slow initial transfer, throttles progress and times out a silent cold worker', async () => {
        const status = vi.fn();
        reply = null;
        vi.mocked(loadMiniLMAsset).mockImplementationOnce(async (asset, _signal, _persist, report) => {
            report?.('download', 0);
            report?.('download', Math.ceil(asset.bytes / 4));
            await new Promise(resolve => setTimeout(resolve, 35_000));
            report?.('download', asset.bytes);
            return new ArrayBuffer(4);
        });
        const pending = adviseWorkspaceTurn('Display pages', tools, new AbortController().signal, 'tool', status);
        await vi.advanceTimersByTimeAsync(35_001);
        expect(status.mock.calls.flat()).toEqual([
            'Downloading MiniLM tokenizer 0%', 'Downloading MiniLM tokenizer 100%', 'Starting MiniLM…',
        ]);
        expect(post).toHaveBeenCalledOnce();
        expect(terminate).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await pending).toBeUndefined();
        expect(terminate).toHaveBeenCalledOnce();
    });

    it('does not queue duplicates, and aborts on timeout, cancellation or identity revocation', async () => {
        await rank();
        reply = null;
        const pending = rank();
        expect(await rank()).toEqual([]);
        vi.advanceTimersByTime(4_000);
        expect(await pending).toEqual([]);
        const controller = new AbortController();
        const aborted = rank(controller.signal);
        controller.abort();
        expect(await aborted).toEqual([]);
        reply = ['pages_list', 'styles_list'];
        await rank();
        reply = null;
        const revoked = rank();
        revokeDeviceScope('old-account');
        expect(await revoked).toEqual([]);
        expect(terminate).toHaveBeenCalledTimes(2);
    });

    it('skips inference on no choice, invalid tool lists, cancelled turns or oversized input', async () => {
        const signal = new AbortController().signal;
        expect(await rankWorkspaceTools('Hello', [], signal)).toEqual([]);
        expect(await rankWorkspaceTools('Hello', [tools[0],tools[0]], signal)).toEqual([]);
        expect(await rankWorkspaceTools('a'.repeat(2049), tools, signal)).toEqual([]);
        expect(await rank(AbortSignal.abort())).toEqual([]);
        expect(loadMiniLMAsset).not.toHaveBeenCalled();
    });
});

describe('MiniLM retrieval', () => {
    it('normalizes unpadded token states and rejects unusable embeddings', () => {
        const states = new Float32Array(768);
        states[0] = 3;
        states[385] = 4;
        const pooled = pooledEmbedding(states, 2);
        expect(pooled[0]).toBeCloseTo(0.6);
        expect(pooled[1]).toBeCloseTo(0.8);
        expect(() => pooledEmbedding(states, 3)).toThrow();
        expect(() => pooledEmbedding(new Float32Array(384), 1)).toThrow();
    });

    it('reuses only the current candidate vectors and recomputes each query', async () => {
        const embed = vi.fn(async (text: string) => {
            const vector = new Float32Array(384);
            vector[/pages|site map/i.test(text) ? 0 : 1] = 1;
            return vector;
        });
        const ranker = createToolRanker(embed);
        const retrieve = async (...args: Parameters<typeof ranker>) => (await ranker(...args)).ranking.map(row => row.name);
        expect(await retrieve('site map', tools)).toEqual(['pages_list','styles_list']);
        expect(await retrieve('color scheme', tools)).toEqual(['styles_list','pages_list']);
        expect(embed).toHaveBeenCalledTimes(4);
        expect(await retrieve('site map', tools.slice(0, 1))).toEqual(['styles_list']);
        await retrieve('site map', tools);
        expect(embed).toHaveBeenCalledTimes(7);
    });
});

it('excludes display labels only for private note embeddings',async()=>{
    const embed=vi.fn(async (_text:string)=>Float32Array.from({length:384},(_,i)=>i===0?1:0));
    const rank=createToolRanker(embed);
    const candidates=[{name:'Note 54',description:'Travel by train',contentOnly:true}];
    const first=await rank('travel',candidates,undefined,undefined,true);
    expect(first.ranking[0].name).toBe('Note 54');
    expect(embed).toHaveBeenLastCalledWith('Travel by train');
    await rank('travel',candidates);
    expect(embed).toHaveBeenLastCalledWith('note 54. Travel by train');
});

it('shares a query only within a turn and does not retain private candidates',async()=>{
    const embed=vi.fn(async (_text:string)=>Float32Array.from({length:384},(_,i)=>i===0?1:0));
    const ranker=createToolRanker(embed);
    const privateOptions=[{name:'Note',description:'Sensitive color preference'}];
    const first=await ranker('color',tools);
    await ranker('color',privateOptions,undefined,first.queryVector,true);
    await ranker('color',privateOptions,undefined,first.queryVector,true);
    await ranker('color',tools,undefined,first.queryVector);
    expect(embed.mock.calls.filter(([text])=>text==='color')).toHaveLength(1);
    expect(embed.mock.calls.filter(([text])=>text.includes('Sensitive'))).toHaveLength(2);
    expect(embed).toHaveBeenCalledTimes(5);
});
