import { describe, expect, it } from 'vitest';
import type { WorkspaceAdvice } from './miniLMRanking';
import { noWorkspaceMatch, planQwenTurn, selectLfmTools } from './system1Policy';

const tools = ['styles_list', 'list_engines', 'pages_list', 'local_date']
    .map(name => ({ name, label: name, description: name, write: false }));
const ranking = ['pages_list', 'list_engines', 'styles_list', 'local_date']
    .map((name, i) => ({ name, similarity: 0.7 - i / 10, score: 0.8 - i / 10 }));
const decision: WorkspaceAdvice['decision'] = { intent:'pages_list', confidence:0.82, support:0.89, ask:0.1,
    can:true, clarify:false, complexity:0, blocked:false };
const advice = { ranking, decision };

describe('LFM MiniLM cutoff', () => {
    it('filters by raw similarity before the cap and keeps the published order', () => {
        const ordered = [
            { name:'local_date', similarity:0.449999, score:0.649999 },
            { name:'pages_list', similarity:0.58, score:0.58 },
            { name:'list_engines', similarity:0.45, score:0.55 },
            { name:'styles_list', similarity:0.5, score:0.5 },
        ];
        expect(selectLfmTools({ ranking:ordered, decision }, tools)).toEqual(tools.slice(0,3));
    });
    it('selects at most three qualifying grants and excludes unknown names', () => {
        const above = ['unknown', 'local_date', 'pages_list', 'styles_list', 'list_engines']
            .map(name => ({ name, similarity:0.65, score:0.65 }));
        expect(selectLfmTools({ ranking:above, decision }, tools)).toEqual([tools[0], tools[2], tools[3]]);
        expect(selectLfmTools(advice, [])).toEqual([]);
    });
    it('returns an empty list even for mixed catalogs and uncertain classifier votes', () => {
        const mixed = [...tools, { ...tools[0], name:'pages_update', write:true }];
        const weak = mixed.map(t => ({name:t.name, similarity:0.39, score:0.59}));
        expect(selectLfmTools({ ranking:weak, decision:{ ...decision, blocked:true, clarify:true } }, mixed)).toEqual([]);
    });
    it('keeps an eligible custom tool despite a complex or unsupported classifier label', () => {
        const custom = { ...tools[0], name:'find_invoice' };
        const advice = { ranking:[{ name:custom.name, similarity:0.61, score:0.61 }],
            decision:{...decision, intent:'none', can:false, blocked:true, complexity:1 as const} };
        expect(selectLfmTools(advice, [custom])).toEqual([custom]);
    });
});

describe('Qwen System 1 routing policy', () => {
    it('requires complete weak matches and a negative vote to skip the built-in catalog', () => {
        const catalog = [...tools,{...tools[0], name:'pages_update', write:true}];
        const low = { ranking:catalog.map(t=>({name:t.name,score:0.28,similarity:0.28})),
            decision:{...decision,intent:'none',can:false} };
        expect(noWorkspaceMatch(low,catalog)).toBe(true);
        expect(noWorkspaceMatch({...low,decision},catalog)).toBe(false);
        expect(noWorkspaceMatch({...low,ranking:low.ranking.slice(1)},catalog)).toBe(false);
        expect(noWorkspaceMatch({...low,ranking:[...low.ranking,{name:'extra',score:1,similarity:1}]},catalog)).toBe(false);
        expect(noWorkspaceMatch(low,[...catalog,{...tools[0],name:'connected'}])).toBe(false);
    });

    it('keeps grants in their original order and skips reasoning on a clear simple read', () => {
        expect(planQwenTurn(advice, tools, true, true)).toEqual({tools:tools.slice(0,3), thinking:false});
    });
    it.each([{confidence:0.1}, {blocked:true}, {complexity:1 as const}, {complexity:2 as const},
        {can:false}, {intent:'unavailable'}, {intent:'pages_update'}])('preserves the original plan for %o', overrides => {
        expect(planQwenTurn({ranking, decision:{...decision,...overrides}}, tools, true, true))
            .toEqual({tools, thinking:true});
    });
    it('keeps a close second candidate and never elevates a low-confidence intent', () => {
        const tied = [ranking[0], {...ranking[1], score:0.79}, ...ranking.slice(2)];
        expect(planQwenTurn({ranking:tied, decision}, tools, false, true)).toEqual({tools, thinking:false});
    });
    it('asks without tools on a first ambiguous request but preserves the follow-up context', () => {
        const unknown = {ranking, decision:{...decision, clarify:true, blocked:true, ask:0.75}};
        expect(planQwenTurn(unknown, tools, true, true)).toEqual({tools:[], thinking:false, clarify:true});
        expect(planQwenTurn(unknown, tools, true, false)).toEqual({tools, thinking:true});
    });
    it('can abstain only for a weak match against a known catalog', () => {
        const abstain = {ranking:ranking.map(r => ({...r, similarity:0.1, score:0.1})),
            decision:{...decision, intent:'none', can:false, confidence:0.9, support:0.08}};
        expect(planQwenTurn(abstain, tools, true, true).tools).toEqual([]);
        expect(planQwenTurn(abstain, tools, true, false).tools).toEqual(tools);
        const custom = [...tools, {...tools[0], name:'find_invoice'}];
        expect(planQwenTurn(abstain, custom, true, true).tools).toEqual(custom);
    });
    it('does not suppress a strong cosine match hidden by the lexical bonus', () => {
        const mixed = [
            { name: 'pages_list', score:0.44, similarity:0.24 },
            { name: 'list_engines', score:0.43, similarity:0.43 },
            ...ranking.slice(2).map(row => ({...row, score:0.1, similarity:0.1})),
        ];
        const abstain = { ranking:mixed, decision:{...decision, intent:'none', can:false, confidence:0.91, support:0.05} };
        expect(planQwenTurn(abstain, tools, true, true).tools).toEqual(tools);
    });
    it('does not narrow the available choices to favor a write on similarity alone', () => {
        const write = { ...tools[0], name:'pages_update', write:true };
        const catalog = [...tools, write];
        const proposed = { ranking:[{name:write.name, similarity:0.97, score:1}, ...ranking], decision };
        expect(planQwenTurn(proposed, catalog, true, true)).toEqual({tools:catalog, thinking:true});
    });
    it('does not add unauthorized tools even with a malformed ranking', () => {
        const untrusted = {...advice, ranking:[ranking[0], {...ranking[1], name:'delete_page'}]};
        expect(planQwenTurn(untrusted, tools, true, true).tools).toEqual([tools[2]]);
    });
});
