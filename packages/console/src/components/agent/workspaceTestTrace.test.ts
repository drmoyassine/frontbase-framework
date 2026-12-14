import { describe, expect, it } from 'vitest';
import { observeTestTurn, type TestTrace } from './workspaceTestTrace';

describe('Workspace Test routing trace', () => {
    it('shows MiniLM outcomes and counts without exposing errors, model inputs or tool arguments', () => {
        const events: TestTrace[] = [];
        const trace = observeTestTurn('Test', 'Nano', 'Browser', {
            profile: null, defaultPrompt: 'Instructions', tools: [], skills: [],
        }, event => events.push(event));
        const outcomes = [
            'MiniLM off', 'MiniLM unavailable · exact reads only · 0 tools offered',
            'MiniLM unavailable · using granted tools · 1 tool offered',
            'MiniLM ready · 0 tools offered', 'MiniLM ready · 3 tools offered',
            'MiniLM skipped for direct read', 'MiniLM skipped for attachments', 'MiniLM skipped · no tools available',
        ];
        for (const outcome of outcomes) trace.status(outcome);
        trace.status('MiniLM unavailable · private message');
        trace.status('MiniLM ready · 2 tools offered · private arguments');
        expect(events.at(-1)?.steps.slice(1).map(step => step.title)).toEqual(outcomes);
        expect(JSON.stringify(events)).not.toContain('private');
    });
});
