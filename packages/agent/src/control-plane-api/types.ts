/**
 * control-plane-api/types — the port a host implements to expose the
 * control plane over HTTP (DEC-011).
 *
 * The router (router.ts) knows HTTP, the contract and nothing else. It reads
 * and writes agents only through {@link ControlPlaneStore}, so the same router
 * serves an in-memory store in a test and a Supabase store behind an edge
 * function. Like the contract folder, this one takes no dependency and no
 * runtime: a `Request` and a `Response` are Web standard.
 *
 * Who is calling is settled BEFORE the router runs, by the host
 * (`verifiedLogin`, or the lookup of a consumer key). The router only carries
 * the answer to the store.
 */
import type { RowSnapshot } from "../control-plane/adapters/row-snapshot.ts";
import type { StoreRows } from "../control-plane/adapters/store-rows.ts";
import type { AgentDefinition, ToolCatalogEntry } from "../control-plane/types.ts";

/** Where the API is mounted: every route starts with this. */
export const API_PREFIX = "/control/v1";

/**
 * Who is calling. A signed-in person runs under their own login, and
 * row-level security decides what they may do. Another system calls with a
 * consumer key, and is confined to its own `(consumer, tenant)`.
 */
export type Caller =
  | { kind: "user"; userId: string }
  | { kind: "consumer"; consumer: string; tenant: string | null; scopes: readonly ControlScope[] };

/** What a consumer key lets its holder do. */
export type ControlScope = "read" | "write";

/** One agent in a listing. */
export interface AgentListing {
  slug: string;
  name: string;
  /** The agent's current revision: the newest one the database holds. */
  revision: number;
  isActive: boolean;
  updatedAt: string | null;
}

/** One revision in a listing. */
export interface RevisionListing {
  revision: number;
  /** `migration`, `editor`, `api` or `db` — who wrote it. */
  source: string | null;
  author: string | null;
  createdAt: string | null;
}

/** An agent's rows, with the revision they are. */
export interface StoredAgent {
  snapshot: RowSnapshot;
  revision: number;
}

/** A store answer: a value, or a status and a sentence a caller can act on. */
export type StoreResult<T> = { ok: true; value: T } | { ok: false; status: StoreStatus; error: string };

/** The statuses a store answers with. Anything else is a fault of the store. */
export type StoreStatus = 403 | 404 | 409 | 422 | 503;

/** What a save is asked to check before it writes. */
export interface SaveExpectation {
  /**
   * The revision the caller believes is current. A different current revision
   * is a conflict (409): somebody else saved first. Null: no check.
   */
  revision: number | null;
}

/** What a store says about a save. */
export interface Saved {
  /** The revision this save produced. */
  revision: number;
  /** True when the agent did not exist before this save. */
  created: boolean;
}

/** The port. Every method resolves; none throws. */
export interface ControlPlaneStore {
  readonly caller: Caller;
  listAgents(): Promise<StoreResult<AgentListing[]>>;
  /** The agent's current rows, or those of one stored revision. */
  getAgent(slug: string, revision?: number | null): Promise<StoreResult<StoredAgent>>;
  listRevisions(slug: string): Promise<StoreResult<RevisionListing[]>>;
  /**
   * Writes the agent and its link rows in ONE transaction; the database
   * records the revision. It takes the validated DEFINITION, not rows: a
   * grant may name a skill by slug alone, and only the store knows which id
   * that slug is. It refuses a slug no skill has, and writes nothing.
   */
  saveAgent(slug: string, definition: AgentDefinition, expected: SaveExpectation): Promise<StoreResult<Saved>>;
  getCatalog(consumer?: string | null): Promise<StoreResult<ToolCatalogEntry[]>>;
  putCatalog(entries: ToolCatalogEntry[]): Promise<StoreResult<number>>;
  /**
   * The rows the kernel's own store reads return for this agent: what a live
   * turn is resolved from. Null rows when the agent does not exist.
   */
  resolve(slug: string): Promise<StoreResult<StoreRows | null>>;
}

/** What the router needs besides the store. */
export interface ControlPlaneDeps {
  store: ControlPlaneStore;
  /** CORS headers for every answer, the host's own. */
  corsHeaders?: Record<string, string>;
  /**
   * The consumer's fallback persona, used where the kernel's own hydration
   * uses it (an agent with an empty persona): branding the host registered
   * with the kernel. Leave it out and an empty persona compiles as empty.
   */
  fallbackPersona?: string;
}

/** The body of every error the API answers with. */
export interface ErrorBody {
  error: {
    /**
     * A stable code a client can switch on: `not_found`, `not_permitted`,
     * `revision_conflict`, `invalid` (with `issues`), `variables_missing`,
     * `bad_request`, `too_large`, `method_not_allowed`,
     * `store_unavailable`, `internal`.
     */
    code: string;
    /** What to do, in one sentence. */
    message: string;
    /** For `invalid`: every problem, with its path into the definition. */
    issues?: { path: string; message: string }[];
  };
}
