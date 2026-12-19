import { WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';
import { parseRead, type Read } from './system1Requests';

type Catalog = WorkspaceAgentProfile['tools'];

function grantedRead(name: Read['name'], catalog: Catalog, grants?: string[]) {
    if (grants && grants.filter(grant => grant === name).length !== 1) return;
    const matches = catalog.filter(tool => tool.name === name);
    return matches.length === 1 && matches[0].write === false ? matches[0] : undefined;
}

/** A candidate for the model, never permission to bypass custom instructions or run a tool. */
export function exactReadCandidate(text: string, catalog: Catalog, grants?: string[]) {
    const read = parseRead(text);
    return read && grantedRead(read.name, catalog, grants);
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
    if (read.name === 'pages_get') {
        if (!rows || typeof rows !== 'object' || !('success' in rows) || rows.success !== true || !('data' in rows)) unreadable();
        const page = rows.data;
        if (!page || typeof page !== 'object' || !('id' in page) || page.id !== read.id || !('title' in page)) unreadable();
        if (typeof page.title !== 'string' || !page.title.trim() || page.title.length > 300 ||
            /[\p{Cc}\p{Zl}\p{Zp}]/u.test(page.title)) unreadable();
        return page.title;
    }
    if (read.name === 'engine_status') {
        // The service can be reachable while the state database is down.
        // Never echo provider details, connection errors or arbitrary fields.
        if (!rows || typeof rows !== 'object' || !('service' in rows) || rows.service !== 'frontbase-edge' ||
            !('status' in rows) || rows.status !== 'ok' || !('bindings' in rows)) unreadable();
        const bindings = rows.bindings;
        if (!bindings || typeof bindings !== 'object' || !('stateDb' in bindings)) unreadable();
        const state = bindings.stateDb;
        if (!state || typeof state !== 'object' || !('status' in state)) unreadable();
        if (state.status === 'error') return 'Local Edge is reachable. The database check failed.';
        if (state.status !== 'ok') unreadable();
        return 'Local Edge is reachable. The database check passed.';
    }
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
        if (profile.profile !== active || active.systemPrompt !== profile.defaultPrompt || active.skills.length) return;
        return grantedRead(read.name, profile.tools, active.tools);
    };
    const authorized = grant();
    if (profile.liveSuffix || active.loop?.toolGuidance?.trim() || active.loop?.maxModelPasses === 1 || active.loop?.mode === 'direct') return;
    const { turnBudgetMs, maxToolSteps } = active.loop ?? {};
    if (!authorized || (maxToolSteps != null && (!Number.isSafeInteger(maxToolSteps) || maxToolSteps < 1)) ||
        (turnBudgetMs != null && (!Number.isSafeInteger(turnBudgetMs) || turnBudgetMs < 1))) return;

    const [tool] = workspaceTurnConfig({ ...profile, tools: [authorized] }, []).available;
    const budget = Math.min(turnBudgetMs ?? WORKSPACE_MAX_TURN_MS, WORKSPACE_MAX_TURN_MS);
    const scoped = AbortSignal.any([signal, AbortSignal.timeout(budget)]);
    const args = read.name === 'pages_get' ? {id:read.id} : {};
    const value = await tool.run(args, scoped);
    scoped.throwIfAborted();
    if (grant() !== authorized) throw new Error('Workspace tool permissions changed during the request.');
    return formatRead(read, value);
}
