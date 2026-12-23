import { formatWorkspaceRead, WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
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
    if (profile.liveSuffix || active.loop?.toolGuidance?.trim() || active.loop?.responseGuidance?.trim() || active.loop?.maxModelPasses === 1 || active.loop?.mode === 'direct') return;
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
    return formatWorkspaceRead(read, value);
}
