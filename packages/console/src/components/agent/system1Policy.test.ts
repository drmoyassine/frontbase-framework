import { describe, expect, it } from 'vitest';
import type { WorkspaceAdvice } from './miniLMRanking';
import { planWorkspaceTurn } from './system1Policy';

const tools = ['styles_list', 'list_engines', 'pages_list', 'local_date']
    .map(name => ({ name, label: name, description: name, write: false }));
const ranking = ['pages_list', 'list_engines', 'styles_list', 'local_date']
    .map((name, i) => ({ name, similarity: 0.7 - i / 10, score: 0.8 - i / 10 }));
const decision: WorkspaceAdvice['decision'] = { intent:'pages_list', confidence:0.82, support:0.89, ask:0.1,
    can:true, clarify:false, complexity:0, blocked:false };
const advice = { ranking, decision };

describe('System 1 routing policy', () => {
    it('keeps grants in their original order and skips reasoning on a clear simple read', () => {
        expect(planWorkspaceTurn(advice, tools, true, true)).toEqual({tools:tools.slice(0,3), thinking:false});
    });
    it.each([{confidence:0.1}, {blocked:true}, {complexity:1 as const}, {complexity:2 as const},
        {can:false}, {intent:'unavailable'}, {intent:'pages_update'}])('preserves the original plan for %o', overrides => {
        expect(planWorkspaceTurn({ranking, decision:{...decision,...overrides}}, tools, true, true))
            .toEqual({tools, thinking:true});
    });
    it('keeps a close second candidate and never elevates a low-confidence intent', () => {
        const tied = [ranking[0], {...ranking[1], score:0.79}, ...ranking.slice(2)];
        expect(planWorkspaceTurn({ranking:tied, decision}, tools, false, true)).toEqual({tools, thinking:false});
    });
    it('asks without tools on a first ambiguous request but preserves the follow-up context', () => {
        const unknown = {ranking, decision:{...decision, clarify:true, blocked:true, ask:0.75}};
        expect(planWorkspaceTurn(unknown, tools, true, true)).toEqual({tools:[], thinking:false, clarify:true});
        expect(planWorkspaceTurn(unknown, tools, true, false)).toEqual({tools, thinking:true});
    });
    it('can abstain only for a weak match against a known catalog', () => {
        const abstain = {ranking:ranking.map(r => ({...r, similarity:0.1, score:0.1})),
            decision:{...decision, intent:'none', can:false, confidence:0.9, support:0.08}};
        expect(planWorkspaceTurn(abstain, tools, true, true).tools).toEqual([]);
        expect(planWorkspaceTurn(abstain, tools, true, false).tools).toEqual(tools);
        const custom = [...tools, {...tools[0], name:'find_invoice'}];
        expect(planWorkspaceTurn(abstain, custom, true, true).tools).toEqual(custom);
    });
    it('does not suppress a strong cosine match hidden by the lexical bonus', () => {
        const mixed = [
            { name: 'pages_list', score:0.44, similarity:0.24 },
            { name: 'list_engines', score:0.43, similarity:0.43 },
            ...ranking.slice(2).map(row => ({...row, score:0.1, similarity:0.1})),
        ];
        const abstain = { ranking:mixed, decision:{...decision, intent:'none', can:false, confidence:0.91, support:0.05} };
        expect(planWorkspaceTurn(abstain, tools, true, true).tools).toEqual(tools);
    });
    it('does not narrow the available choices to favor a write on similarity alone', () => {
        const write = { ...tools[0], name:'pages_update', write:true };
        const catalog = [...tools, write];
        const proposed = { ranking:[{name:write.name, similarity:0.97, score:1}, ...ranking], decision };
        expect(planWorkspaceTurn(proposed, catalog, true, true)).toEqual({tools:catalog, thinking:true});
    });
    it('does not add unauthorized tools even with a malformed ranking', () => {
        const untrusted = {...advice, ranking:[ranking[0], {...ranking[1], name:'delete_page'}]};
        expect(planWorkspaceTurn(untrusted, tools, true, true).tools).toEqual([tools[2]]);
    });
});
