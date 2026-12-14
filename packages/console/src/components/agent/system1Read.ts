import { WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';

type Read = { name: 'local_date'; mode: 'day' | 'date' | 'time' | 'both' }
    | { name: 'pages_list' | 'styles_list' | 'list_engines' };

// Only match whole English requests. Filters, multiple actions and reference
// material belong to the ordinary turn. Similarity scores never grant a read.
function parseRead(text: string): Read | undefined {
    if (text.length > 110 || !/^[a-zA-Z ?,!.'’\t]+$/.test(text)) return;
    const input = text.toLowerCase().replace(/’/g, "'").trim().replace(/[?.!]+$/, '').replace(/\s+/g, ' ')
        .replace(/^(?:please[ ,]+)?(?:(?:can|could|would|will) you (?:please )?)?/, '')
        .replace(/,? please$/, '');

    const clock = input.replace(/^(?:tell me |show me |give me |could i have |remind me )/, '');
    if (/^(?:what|which) day(?: of the week)? (?:is it|is today|it is)(?: today)?$/.test(clock))
        return { name: 'local_date', mode: 'day' };
    if (/^(?:what time is it(?: now| here| right now)?|do you have the time)$/.test(clock))
        return { name: 'local_date', mode: 'time' };
    const date = clock.match(/^(?:what's |what is )?(?:the |my )?(?:current |local |current local |today's )?(date and time|time and date|date|time)(?: now| right now| today)?$/);
    if (date && input !== date[1])
        return { name: 'local_date', mode: date[1] === 'time' ? 'time' : date[1] === 'date' ? 'date' : 'both' };

    const command = input.match(/^(?:list(?: out)?|show(?: me)?|give me|display|fetch|pull up|can i see|i'd like(?: to see)?|what(?: are)?|which(?: are)?) (.+)$/);
    if (!command) return;
    const subject = command[1]
        .replace(/ (?:in|on|for) (?:this|my|the|our) (?:current )?(?:workspace|project|site|website)$/, '')
        .replace(/ here$/, '')
        .replace(/ (?:do (?:i|we) have|are available|are configured|are there|are|called)$/, '')
        .replace(/^(?:(?:a|the) )?(?:full |complete )?(?:list|names) of /, '')
        .replace(/^(?:all |all of )?(?:our |my |this site's |this workspace's |the site's |the )?(?:site |workspace |project |full |complete )?/, '')
        .replace(/^(?:every )?(page|style|theme|engine|edge engine|compute engine) (?:list|names?)$/, '$1s')
        .replace(/^every (page|style|theme|engine|edge engine|compute engine)$/, '$1s');
    if (subject === 'pages') return { name: 'pages_list' };
    if (subject === 'themes' || subject === 'styles') return { name: 'styles_list' };
    if (subject === 'engines' || subject === 'edge engines' || subject === 'compute engines') return { name: 'list_engines' };
}

function unreadable(): never {
    throw new Error('The workspace tool did not return a readable result.');
}

function formatRead(read: Read, value: unknown): string {
    if (read.name === 'local_date') {
        if (!value || typeof value !== 'object' || !('time' in value) || typeof value.time !== 'string') unreadable();
        const now = new Date(value.time);
        if (!Number.isFinite(now.getTime())) unreadable();
        const formats: Record<typeof read.mode, Intl.DateTimeFormatOptions> = {
            date: { dateStyle: 'long' }, day: { weekday: 'long' }, time: { timeStyle: 'medium' },
            both: { dateStyle: 'long', timeStyle: 'medium' },
        };
        return new Intl.DateTimeFormat('en-US', formats[read.mode]).format(now);
    }

    // Only page summaries include a total. Other list routes return arrays
    // and can be truncated by the tool endpoint before JSON parsing.
    if (typeof value !== 'string' || value.length > 10_000) unreadable();
    let rows: unknown;
    let total: number | undefined;
    try { rows = JSON.parse(value); } catch { unreadable(); }
    if (read.name === 'pages_list') {
        if (!rows || typeof rows !== 'object' || !('success' in rows) || rows.success !== true ||
            !('data' in rows) || !('total' in rows) || typeof rows.total !== 'number' || !Number.isSafeInteger(rows.total)) unreadable();
        total = rows.total;
        rows = rows.data;
    }
    if (!Array.isArray(rows) || (total !== undefined && total < rows.length)) unreadable();
    if (!rows.length) return total ? unreadable() : 'No results.';
    const names = rows.slice(0, 10).map(row => {
        const name: unknown = row?.[read.name === 'pages_list' ? 'title' : 'name'];
        if (typeof name !== 'string' || !name.trim() || name.length > 180 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) unreadable();
        return name;
    });
    const count = total ?? rows.length;
    const header = names.length < count ? 'Showing ' + names.length + ' of ' + count + '.\n' : '';
    return header + names.join('\n');
}

/** Undefined means no tool was dispatched. Never retry a failed read through the model. */
export async function tryWorkspaceRead(text: string, profile: WorkspaceAgentProfile, signal: AbortSignal): Promise<string | undefined> {
    signal.throwIfAborted();
    const read = parseRead(text);
    const active = profile.profile;
    if (!read || !active) return;
    const grant = () => {
        // Custom instructions or skills can constrain even harmless-looking reads.
        if (profile.profile !== active || active.systemPrompt !== profile.defaultPrompt || active.skills.length ||
            active.tools.filter(name => name === read.name).length !== 1) return;
        const matches = profile.tools.filter(tool => tool.name === read.name);
        return matches.length === 1 && matches[0].write === false ? matches[0] : undefined;
    };
    const authorized = grant();
    const { turnBudgetMs, maxToolSteps } = active.loop ?? {};
    if (!authorized || (maxToolSteps != null && (!Number.isSafeInteger(maxToolSteps) || maxToolSteps < 1)) ||
        (turnBudgetMs != null && (!Number.isSafeInteger(turnBudgetMs) || turnBudgetMs < 1))) return;

    const [tool] = workspaceTurnConfig({ ...profile, tools: [authorized] }, []).available;
    const budget = Math.min(turnBudgetMs ?? WORKSPACE_MAX_TURN_MS, WORKSPACE_MAX_TURN_MS);
    const scoped = AbortSignal.any([signal, AbortSignal.timeout(budget)]);
    const value = await tool.run({}, scoped);
    scoped.throwIfAborted();
    if (grant() !== authorized) throw new Error('Workspace tool permissions changed during the request.');
    return formatRead(read, value);
}
