import type { MemoryAgent, MemoryGrant, MemoryScope } from '@frontbase/agent/control-plane';
import type { DbRunner } from '@frontbase/edge-infra';
import type { MemoryPermit, MemoryExchange, ResolveMemory } from '@frontbase/agent/control-plane';
import { offlineSigner } from './offline-store.js';
import { memoryBridge, workspaceMemoryResolver, type WorkspaceConnection } from './memory-bridge.js';

type Rights = Pick<MemoryGrant, 'access' | 'destinations'>;
type Identity = { tenant: string; user: string };

/** One current record and field, selected by the application after authentication.
 * Look up the user's record relationship and the published agent grant separately.
 * Return null if either has expired, is ambiguous, or no longer exists. */
export type RecordAssignment = {
    scope: Extract<MemoryScope, { preset: 'record' }>;
    key: string;
    user: string;
    agent: MemoryAgent;
    userGrant: Rights;
    agentGrant: Rights;
};

/** Adapter for createApiApp({ workspaceMemory }). No default assignment. */
export function recordMemoryConnection(
    lookup: (identity: Identity) => Promise<RecordAssignment | null>,
): WorkspaceConnection {
    return async ({ tenant, user }) => {
        const row = await lookup({ tenant, user });
        if (!row || typeof row.key !== 'string' || row.user !== user || row.scope.preset !== 'record' ||
            row.scope.tenant !== tenant || row.scope.workspace !== tenant ||
            row.agent.id !== 'workspace.' + user || !/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}$/.test(row.key)) return null;

        // Pin both grants to the application row. The resolver compares the full
        // scope and published revision, including when the editor changes presets.
        const { scope, agent, key, userGrant, agentGrant } = row;
        return {
            key,
            async currentRecord() { return scope; },
            async actorGrant({ actor }) {
                if (actor.kind !== 'user' || actor.issuer !== 'frontbase' || actor.id !== user || !userGrant) return null;
                return { scope, actor, access: userGrant.access, destinations: userGrant.destinations ?? [] };
            },
            async agentGrant() {
                return agentGrant
                    ? { scope, agent, access: agentGrant.access, destinations: agentGrant.destinations ?? [] }
                    : null;
            },
        };
    };
}

/** Bind a host-verified session and device to exactly one permitted field.
 * Recreate per request. The callbacks must check session and device revocation. */
export async function recordMemoryDevice(
    db: DbRunner, secret: string, connect: WorkspaceConnection,
    authenticate: Parameters<typeof workspaceMemoryResolver>[1],
    enrollment: (identity: Identity) => Promise<{id: string; generation: string} | null>,
) {
    const first = await authenticate();
    const account = first.user as { id?: string; sub?: string } | null;
    const user = account?.id ?? account?.sub;
    if (!first.tenant || !user) return null;
    const identity = { tenant: first.tenant, user };
    const assignment = await connect(identity);
    if (!assignment) return null;
    const { key } = assignment;
    const bridge = await memoryBridge(db, secret);
    const sign = offlineSigner(secret);
    const device = async () => {
        const registered = await enrollment(identity);
        if (!registered || typeof registered.generation !== 'string' || !registered.generation) return null;
        return { id: registered.id, generation: await sign('record-field-v1', registered.generation, key) };
    };
    const resolve: ResolveMemory = async () => {
        const live = await connect(identity);
        if (!live || live.key !== key) return null;
        const binding = await workspaceMemoryResolver(db, authenticate, live)();
        return binding?.scope.preset === 'record' && binding.scope.tenant === identity.tenant &&
            binding.actor.id === user ? binding : null;
    };
    return {
        issue: () => bridge.issue(resolve, device),
        exchange(permit: MemoryPermit): MemoryExchange {
            const session = bridge.exchange(resolve, device, permit);
            return {
                slot: session.slot, seal: session.seal,
                async load(field) { return field === key ? session.load(field) : 'denied'; },
                async save(edit) { return edit.key === key ? session.save(edit) : 'denied'; },
            };
        },
    };
}
