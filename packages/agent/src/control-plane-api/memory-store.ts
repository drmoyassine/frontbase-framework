/**
 * control-plane-api/memory-store — the store port, answered from memory.
 *
 * For tests, examples and the browser tier's last-good copy. It applies the
 * two rules the Supabase store gets from the database:
 *
 *   - a consumer key sees and writes only its own `(consumer, tenant)`, and
 *     writes only with the `write` scope;
 *   - a signed-in person is not checked here at all: row-level security is
 *     the authority in the real store, and a memory store has none.
 *
 * A save is one step: the agent's rows and its new revision appear together.
 * A grant that names a skill by slug alone takes its id from {@link MemoryStore.skills}.
 */
import { rowSnapshotFromDefinition, type RowSnapshot } from "../control-plane/adapters/row-snapshot.ts";
import type { StoreRows } from "../control-plane/adapters/store-rows.ts";
import type { AgentDefinition, ToolCatalogEntry } from "../control-plane/types.ts";
import { UnknownSkillError, withSkillIds } from "./skills.ts";
import type {
  AgentListing,
  Caller,
  ControlPlaneStore,
  RevisionListing,
  SaveExpectation,
  StoredAgent,
  StoreResult,
} from "./types.ts";

interface KeptRevision {
  snapshot: RowSnapshot;
  source: string;
  author: string | null;
  createdAt: string;
}

interface KeptAgent {
  current: RowSnapshot;
  revision: number;
  revisions: Map<number, KeptRevision>;
}

export interface MemoryStore {
  store: ControlPlaneStore;
  /** Every agent by slug, for assertions. */
  agents: Map<string, KeptAgent>;
  catalog: ToolCatalogEntry[];
  /** What the kernel's store reads would return for a slug, where a test supplies them. */
  resolved: Map<string, StoreRows>;
  /** The skills a grant may name by slug: slug → id. Empty until a test fills it. */
  skills: Map<string, string>;
  /** The names of the store methods called, in order. */
  calls: string[];
  /** When set, every store method answers 503 with this sentence. */
  outage?: string;
}

const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const refuse = <T>(status: 403 | 404 | 409 | 422 | 503, error: string): StoreResult<T> => ({ ok: false, status, error });

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Clone, so a caller cannot change what the store keeps by changing what it passed or received. */
function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

/** Build a memory store around `caller`, holding the given agents at revision 1. */
export function createMemoryStore(caller: Caller, seed: RowSnapshot[] = [], now: () => string = () => new Date(0).toISOString()): MemoryStore {
  const memory: MemoryStore = { store: null as unknown as ControlPlaneStore, agents: new Map(), catalog: [], resolved: new Map(), skills: new Map(), calls: [] };
  for (const snapshot of seed) {
    const slug = String(snapshot.profile.slug);
    memory.agents.set(slug, {
      current: clone(snapshot),
      revision: 1,
      revisions: new Map([[1, { snapshot: clone(snapshot), source: "migration", author: null, createdAt: now() }]]),
    });
  }
  const guard = async <T>(name: string, run: () => StoreResult<T> | Promise<StoreResult<T>>): Promise<StoreResult<T>> => {
    memory.calls.push(name);
    if (memory.outage !== undefined) return refuse(503, memory.outage);
    return await run();
  };
  /** Can this caller see this agent? A person always can; a key only inside its own scope. */
  const sees = (snapshot: RowSnapshot): boolean => {
    if (caller.kind === "user") return true;
    const p = snapshot.profile;
    return p.consumer === caller.consumer && (text(p.tenant) ?? null) === caller.tenant;
  };
  const canWrite = (): boolean => caller.kind === "user" || caller.scopes.includes("write");
  const find = (slug: string): KeptAgent | undefined => {
    const kept = memory.agents.get(slug);
    return kept && sees(kept.current) ? kept : undefined;
  };
  const save = (slug: string, rows: RowSnapshot, expected: SaveExpectation, source: string): StoreResult<{ revision: number; created: boolean }> => {
    if (!canWrite()) return refuse(403, 'This key reads only. A key with the "write" scope is needed to save.');
    const existing = memory.agents.get(slug);
    if (existing && !sees(existing.current)) return refuse(404, "There is no such agent, or it is not yours to see.");
    if (existing && expected.revision !== null && expected.revision !== existing.revision) {
      return refuse(409, `The agent moved on: it is at revision ${existing.revision}, and this save was prepared against ${expected.revision}. Read it again and reapply the change.`);
    }
    if (!existing && expected.revision !== null) return refuse(409, `This save was prepared against revision ${expected.revision}, but the agent does not exist yet. Send it with no revision to create it.`);
    if (caller.kind === "consumer" && (rows.profile.consumer !== caller.consumer || (text(rows.profile.tenant) ?? null) !== caller.tenant)) {
      return refuse(403, `This key writes agents of ("${caller.consumer}", ${JSON.stringify(caller.tenant)}), and the definition names ("${String(rows.profile.consumer)}", ${JSON.stringify(text(rows.profile.tenant))}).`);
    }
    const kept = existing ?? { current: clone(rows), revision: 0, revisions: new Map() };
    kept.revision += 1;
    kept.current = clone(rows);
    kept.revisions.set(kept.revision, { snapshot: clone(rows), source, author: caller.kind === "user" ? caller.userId : caller.consumer, createdAt: now() });
    memory.agents.set(slug, kept);
    memory.resolved.delete(slug);
    return ok({ revision: kept.revision, created: !existing });
  };

  memory.store = {
    caller,
    listAgents: () =>
      guard("listAgents", () => {
        const agents: AgentListing[] = [];
        for (const [slug, kept] of memory.agents) {
          if (!sees(kept.current)) continue;
          agents.push({
            slug,
            name: String(kept.current.profile.name),
            revision: kept.revision,
            isActive: kept.current.profile.is_active !== false,
            updatedAt: kept.revisions.get(kept.revision)!.createdAt,
          });
        }
        return ok(agents.sort((a, b) => a.slug.localeCompare(b.slug)));
      }),
    getAgent: (slug, revision = null) =>
      guard("getAgent", () => {
        const kept = find(slug);
        if (!kept) return refuse<StoredAgent>(404, "There is no such agent, or it is not yours to see.");
        if (revision === null) return ok({ snapshot: clone(kept.current), revision: kept.revision });
        const earlier = kept.revisions.get(revision);
        return earlier ? ok({ snapshot: clone(earlier.snapshot), revision }) : refuse<StoredAgent>(404, `The agent has no revision ${revision}.`);
      }),
    listRevisions: (slug) =>
      guard("listRevisions", () => {
        const kept = find(slug);
        if (!kept) return refuse<RevisionListing[]>(404, "There is no such agent, or it is not yours to see.");
        const revisions: RevisionListing[] = [];
        for (const [revision, r] of [...kept.revisions].sort((a, b) => a[0] - b[0])) {
          revisions.push({ revision, source: r.source, author: r.author, createdAt: r.createdAt });
        }
        return ok(revisions);
      }),
    saveAgent: (slug, definition, expected) =>
      guard("saveAgent", () => {
        let rows: RowSnapshot;
        try {
          rows = rowSnapshotFromDefinition(withSkillIds(definition, memory.skills));
        } catch (error) {
          if (error instanceof UnknownSkillError) return refuse(422, error.message);
          throw error;
        }
        return save(slug, rows, expected, "api");
      }),
    getCatalog: (consumer) =>
      guard("getCatalog", () => {
        const own = consumer === null || consumer === undefined ? memory.catalog : memory.catalog.filter((entry) => entry.consumer === consumer);
        return ok(clone(own));
      }),
    putCatalog: (entries) =>
      guard("putCatalog", () => {
        if (!canWrite()) return refuse<number>(403, 'This key reads only. A key with the "write" scope is needed to write the catalog.');
        // An entry replaces the one with the same (consumer, name); what is not named stays.
        const named = new Set(entries.map((entry) => `${entry.consumer}\u0000${entry.name}`));
        memory.catalog = memory.catalog.filter((kept) => !named.has(`${kept.consumer}\u0000${kept.name}`));
        memory.catalog.push(...clone(entries));
        return ok(entries.length);
      }),
    resolve: (slug) =>
      guard("resolve", () => {
        const kept = find(slug);
        if (!kept) return refuse<StoreRows | null>(404, "There is no such agent, or it is not yours to see.");
        return ok(memory.resolved.has(slug) ? clone(memory.resolved.get(slug)!) : null);
      }),
  };
  return memory;
}
