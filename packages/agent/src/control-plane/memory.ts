/**
 * Experimental host contract. Only the application can authenticate an actor,
 * resolve a stable record and obtain live assignments for a published agent.
 * Never deserialize a MemoryResolution from chat, request JSON or model output.
 */
export type MemoryActor = {
    kind: 'user' | 'visitor' | 'service';
    issuer: string;
    id: string;
};
export type MemoryAgent = { id: string; revision: string };
export type MemoryScope = { tenant: string; workspace: string; space: string } & (
    | { preset: 'personal'; owner: MemoryActor }
    | { preset: 'record'; source: string; entity: string; record: string }
    | { preset: 'shared'; audience: string }
);
export type MemoryDestination = 'browser' | 'docker' | 'remote';
export type MemoryGrant = {
    scope: MemoryScope;
    access: 'read' | 'write';
    /** No model disclosure without explicit approval from both assignments. */
    destinations?: readonly MemoryDestination[];
};
export type MemoryResolution = {
    scope: MemoryScope;
    actor: MemoryActor;
    agent: MemoryAgent;
    actorGrant: (MemoryGrant & { actor: MemoryActor }) | null;
    agentGrant: (MemoryGrant & { agent: MemoryAgent }) | null;
};
export type MemoryRecipient = Pick<MemoryResolution, 'scope' | 'actor' | 'agent'>;
export type ResolveMemory = () => Promise<MemoryResolution | null>;
export type MemoryKind = 'note' | 'preference' | 'fact' | 'decision' | 'goal';
export type MemoryFact = { kind: MemoryKind; text: string };
export type MemoryEntry = MemoryFact & { key: string; version: number };
export type MemoryEdit = { key: string; base: number; op: string; value: MemoryFact | null };

/** Bound by trusted host code. Handles are local capabilities, never wire data. */
export interface MemoryReference {
    read(recipient: MemoryRecipient, destination: MemoryDestination, signal: AbortSignal): Promise<MemoryFact | null>;
}
export interface AgentMemorySession {
    proposals(plan: import('./proposals.ts').ProposalPlan): import('./proposals.ts').ProposalBook;
    intelligence(plan:import('./intelligence.ts').IntelligencePlan):import('./intelligence.ts').IntelligenceProfile;
    readonly episodes: import('./episodes.ts').EpisodeSession;
    get(key: string): Promise<MemoryEntry | null>;
    search(query: string): Promise<MemoryEntry[]>;
    summary(): Promise<string>;
    save(edit: MemoryEdit): Promise<'accepted' | 'conflict' | 'denied'>;
    reference(key: string): MemoryReference;
    close(): void;
}

// Canonical application IDs only. This rejects raw URLs, emails, labels,
// whitespace and lossy coercions. Opaque IDs themselves never convey rights.
function valid(id: unknown): id is string {
    return typeof id === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}$/.test(id);
}
function principal(actor: MemoryActor) {
    if (!actor || !['user','visitor','service'].includes(actor.kind) ||
        !valid(actor.issuer) || !valid(actor.id)) return null;
    return JSON.stringify([actor.kind, actor.issuer, actor.id]);
}
function published(agent: MemoryAgent) {
    return agent && valid(agent.id) && valid(agent.revision)
        ? JSON.stringify([agent.id,agent.revision]) : null;
}

// Use a fixed tuple for each preset. Reject mixed targets instead of
// interpreting an incomplete record binding as a broader shared space.
function partition(scope: MemoryScope) {
    if (!scope || !valid(scope.tenant) || !valid(scope.workspace) || !valid(scope.space)) return null;
    const prefix = [scope.tenant, scope.workspace, scope.space, scope.preset];
    const exact = (...keys: string[]) => {
        const fields = ['tenant','workspace','space','preset',...keys];
        return fields.length === Object.keys(scope).length && fields.every(key => Object.hasOwn(scope,key));
    };
    switch (scope.preset) {
        case 'personal': {
            const owner = principal(scope.owner);
            return owner && exact('owner') ? JSON.stringify([...prefix, owner]) : null;
        }
        case 'record':
            return exact('source','entity','record') && valid(scope.source) && valid(scope.entity) && valid(scope.record)
                ? JSON.stringify([...prefix,scope.source,scope.entity,scope.record]) : null;
        case 'shared':
            return exact('audience') && valid(scope.audience) ? JSON.stringify([...prefix,scope.audience]) : null;
        default: return null;
    }
}

/** A pending handoff or a queued turn cannot reuse another binding. */
export function memoryBinding(recipient: MemoryRecipient) {
    if (!recipient) return null;
    const bucket = partition(recipient.scope);
    const actor = principal(recipient.actor);
    const agent = published(recipient.agent);
    return bucket && actor && agent ? JSON.stringify([bucket,actor,agent]) : null;
}

/** Intersection of the verified relationship and the agent's current grant. */
export function resolveMemoryAccess(input: MemoryResolution | null, destination?: MemoryDestination) {
    if (!input) return null;
    const { scope, actorGrant, agentGrant } = input;
    const bucket = partition(scope);
    const actor = principal(input.actor);
    const agent = published(input.agent);
    if (!bucket || !actor || !agent || !actorGrant || !agentGrant) return null;
    if (principal(actorGrant.actor) !== actor || published(agentGrant.agent) !== agent) return null;
    if (scope.preset === 'personal' && principal(scope.owner) !== actor) return null;
    for (const grant of [actorGrant,agentGrant]) {
        if (partition(grant.scope) !== bucket || !['read','write'].includes(grant.access)) return null;
        if (destination !== undefined && (!['browser','docker','remote'].includes(destination) ||
            !Array.isArray(grant.destinations) || !grant.destinations.includes(destination))) return null;
    }
    return {
        tenant: scope.tenant,
        // Stable across assigned participants. Never use this as a credential.
        partition: bucket,
        // A handle cannot follow login, record, tenant or publication changes.
        binding: memoryBinding(input)!,
        writable: actorGrant.access === 'write' && agentGrant.access === 'write',
    };
}

/** Published configuration contains no actor, owner or current record ID. */
export type MemoryPreset = { space: string } & (
    | { preset: 'personal' }
    | { preset: 'record'; source: string; entity: string }
    | { preset: 'shared'; audience: string }
);
/** Presets name a space. Only a live host can supply identities and grants. */
export function validMemoryPreset(input:unknown):input is MemoryPreset{
    if(!input||typeof input!=='object'||Array.isArray(input))return false;
    const value=input as Record<string,unknown>;
    const fields=value.preset==='personal'?['space']:value.preset==='shared'?['space','audience']:
        value.preset==='record'?['space','source','entity']:null;
    return !!fields && Object.hasOwn(value,'preset') && Object.keys(value).length===fields.length+1 &&
        fields.every(key=>Object.hasOwn(value,key)&&valid(value[key]));
}
export type MemoryInvocation = {
    tenant: string; workspace: string; actor: MemoryActor; agent: MemoryAgent; preset: MemoryPreset;
};
export interface MemoryHost {
    /** Re-authenticate the actor and resolve the current published revision. */
    current(): Promise<MemoryInvocation | null>;
    /** Resolve from a verified application relationship, never from prompt text. */
    currentRecord(context: MemoryInvocation): Promise<Extract<MemoryScope,{preset:'record'}> | null>;
    actorGrant(recipient: MemoryRecipient): Promise<MemoryResolution['actorGrant']>;
    agentGrant(recipient: MemoryRecipient): Promise<MemoryResolution['agentGrant']>;
}

/** The host resolves the binding again on every operation, including cache hits. */
export function memoryResolver(host: MemoryHost): ResolveMemory {
    return async () => {
        const input = await host.current();
        if (!input) return null;
        const { tenant, workspace, actor, agent, preset } = input;
        if (!valid(tenant) || !valid(workspace) || !principal(actor) || !published(agent) ||
            !validMemoryPreset(preset)) return null;
        const base = {tenant,workspace,space:preset.space};
        let scope: MemoryScope;
        switch (preset.preset) {
            case 'personal':
                scope = {...base,preset:'personal',owner:actor};
                break;
            case 'shared':
                scope = {...base,preset:'shared',audience:preset.audience};
                break;
            case 'record': {
                if (!valid(preset.source) || !valid(preset.entity)) return null;
                const row = await host.currentRecord(input);
                if (!row || row.preset!=='record' || row.tenant!==tenant || row.workspace!==workspace ||
                    row.space!==preset.space || row.source!==preset.source || row.entity!==preset.entity) return null;
                scope = row;
                break;
            }
            default: return null;
        }
        const recipient = {scope,actor,agent};
        if (!memoryBinding(recipient)) return null;
        const actorGrant = await host.actorGrant(recipient);
        if (!actorGrant) return null;
        const agentGrant = await host.agentGrant(recipient);
        if (!agentGrant) return null;
        return {...recipient,actorGrant,agentGrant};
    };
}
