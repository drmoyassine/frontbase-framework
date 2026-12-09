/**
 * control-plane-api/supabase-store — the store port over a Supabase client.
 *
 * Two doors, as in the migration that backs it (agent-runtime 0021):
 *
 *   a signed-in person   every call runs under their own login, through the
 *                        functions WITHOUT "_as". Row-level security applies
 *                        to every statement inside them, so this store
 *                        decides nothing about what a person may do: a login
 *                        without settings.agent_config reads no agent and
 *                        saves nothing.
 *   a consumer key       the service client, through the functions WITH
 *                        "_as", each given the key's (consumer, tenant). The
 *                        scope is applied inside those functions.
 *
 * The host settles WHO is calling before it builds a store (the login, or the
 * lookup of the key in `x-api-key`), and passes the client that goes with the
 * answer. This module takes no dependency and no runtime: the client is a
 * shape of two methods, and the kernel's `TurnStore` is a type.
 *
 * Every method resolves and never throws. A refusal says why, in a sentence
 * the caller can act on, and carries nothing of the database's own fault.
 */
import { parseRowSnapshot, rowSnapshotFromDefinition, type RowSnapshot, type RowTool } from "../control-plane/adapters/row-snapshot.ts";
import type { StoreRows } from "../control-plane/adapters/store-rows.ts";
import type { ActiveWhen, AgentDefinition, ToolCatalogEntry } from "../control-plane/types.ts";
import { parseToolCatalogEntry } from "../control-plane/validate.ts";
import type { TurnStore } from "../backends/turn-store.ts";
import { UnknownSkillError, slugsToResolve, withSkillIds } from "./skills.ts";
import type {
  AgentListing,
  Caller,
  ControlPlaneStore,
  RevisionListing,
  SaveExpectation,
  StoredAgent,
  StoreResult,
  StoreStatus,
} from "./types.ts";

/** A PostgREST answer: the data, or the error the gateway reports. */
export interface PostgrestAnswer<T = unknown> {
  data: T;
  error: { code?: string; message: string } | null;
}

/**
 * What this store needs from a Supabase client. A real `SupabaseClient` has
 * both methods; nothing else of it reaches here.
 */
export interface ControlPlaneClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<PostgrestAnswer>;
  from(table: "agent_skills"): { select(columns: string): PromiseLike<PostgrestAnswer<{ id?: unknown; slug?: unknown }[] | null>> };
}

/** The kernel's reads `resolve` uses, so a resolved bundle is what a live turn is resolved from. */
export type ControlPlaneReads = Pick<
  TurnStore,
  "selectProfileRow" | "selectGlobalSkills" | "selectProfileSkills" | "selectProfileSubagents" | "selectProfileExternalTools"
>;

export interface SupabaseControlPlaneDeps {
  /** Who is calling. The host settled it before building the store. */
  caller: Caller;
  /** Carries the person's login, or is the service client for a consumer key. */
  client: ControlPlaneClient;
  /** The kernel's own reads, built by the host on the same client (`toTurnStore(client)`). */
  turnStore: ControlPlaneReads;
}

const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const refuse = <T>(status: StoreStatus, error: string): StoreResult<T> => ({ ok: false, status, error });

const UNAVAILABLE = "The database did not answer. Try again in a moment, and report it if it keeps happening.";
const NOT_YOURS = "There is no such agent, or it is not yours to see.";
const READS_ONLY = 'This key reads only. A key with the "write" scope is needed to write.';

/** Strip the function's own label (`revision_conflict: …`) and start the sentence with a capital. */
function sentence(message: string): string {
  const text = message.replace(/^[a-z_]+: /, "").trimStart();
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

/** What the database said about a refused call, as a status and a sentence. Anything else is a fault. */
function refusal(error: { code?: string; message: string }): { status: StoreStatus; error: string } {
  const message = error.message ?? "";
  const code = error.code ?? "";
  if (message.startsWith("revision_conflict:")) return { status: 409, error: sentence(message) };
  if (message.startsWith("not_found:")) return { status: 404, error: sentence(message) };
  if (code === "23505") return { status: 409, error: "An agent with this slug already exists. Read it first, then save it against the revision it is at." };
  if (code === "42501" || /row-level security policy/.test(message)) {
    return { status: 403, error: "This login cannot write here: it holds no settings.agent_config capability. Ask an administrator for it, or sign in as one who has it." };
  }
  if (code.startsWith("22") || code === "23502" || code === "23503" || code === "23514" || message.startsWith("CHANNEL CONFLICT")) {
    return { status: 422, error: `The database refused it and nothing was written: ${sentence(message)}` };
  }
  return { status: 503, error: UNAVAILABLE };
}

/**
 * Run one call to the database. A fault is 503 and says nothing about itself.
 * On a write, every refusal the database explains reaches the caller; on a
 * read there is nothing to conflict with, so those are faults.
 */
async function call<T>(kind: "read" | "write", run: () => PromiseLike<PostgrestAnswer> | PostgrestAnswer): Promise<StoreResult<T>> {
  let answer: PostgrestAnswer;
  try {
    answer = await run();
  } catch (error) {
    console.error("[control-plane] the database did not answer", error instanceof Error ? error.name : "Error");
    return refuse(503, UNAVAILABLE);
  }
  if (answer.error) {
    const turned = refusal(answer.error);
    const explained = turned.status !== 503;
    if (!explained) console.error("[control-plane] a call failed", answer.error.code ?? "", "at", kind);
    if (kind === "read" && (turned.status === 409 || turned.status === 422)) return refuse(503, UNAVAILABLE);
    return refuse(turned.status, turned.error);
  }
  // The shape of the data is each call's to check; the gateway reports only "some JSON".
  return ok(answer.data as T);
}

function listing(row: unknown): AgentListing | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  if (typeof r.slug !== "string") return null;
  return {
    slug: r.slug,
    name: typeof r.name === "string" ? r.name : "",
    revision: typeof r.revision === "number" && Number.isSafeInteger(r.revision) ? r.revision : 0,
    isActive: r.is_active !== false,
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
  };
}

/** The catalog as the definition spells it. An entry this version cannot read is said, never skipped. */
function catalogEntries(answer: StoreResult<unknown>): StoreResult<ToolCatalogEntry[]> {
  if (!answer.ok) return answer;
  if (!Array.isArray(answer.value)) return refuse(503, UNAVAILABLE);
  const out: ToolCatalogEntry[] = [];
  for (const raw of answer.value) {
    const parsed = parseToolCatalogEntry(raw);
    if (!parsed.ok) {
      const name = typeof raw === "object" && raw !== null ? String((raw as Record<string, unknown>).name) : "?";
      return refuse(422, `The catalog holds an entry this version cannot read ("${name}"). Fix or remove that entry, then read the catalog again.`);
    }
    out.push(parsed.value);
  }
  return ok(out);
}

/** `undefined` arguments are left out, so the function's own default applies. */
function compact(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Build the store. `deps.caller` is the answer the host already settled. */
export function supabaseControlPlaneStore(deps: SupabaseControlPlaneDeps): ControlPlaneStore {
  const { caller, client, turnStore } = deps;
  const key = caller.kind === "consumer" ? caller : null;

  const getAgent = async (slug: string, revision: number | null = null): Promise<StoreResult<StoredAgent>> => {
    const answer = key
      ? await call("read", () => client.rpc("control_plane_read_agent_as", compact({ p_consumer: key.consumer, p_tenant: key.tenant, p_slug: slug, p_revision: revision ?? undefined })))
      : await call("read", () => client.rpc("control_plane_read_agent", compact({ p_slug: slug, p_revision: revision ?? undefined })));
    if (!answer.ok) return answer;
    if (!Array.isArray(answer.value)) return refuse(503, UNAVAILABLE);
    const row = answer.value[0] as Record<string, unknown> | undefined;
    if (row === undefined) return refuse(404, revision === null ? NOT_YOURS : `The agent has no revision ${revision}.`);
    const parsed = parseRowSnapshot(row.snapshot);
    if (!parsed.ok) {
      const where = parsed.issues[0]?.path ?? "the rows";
      return refuse(422, `The agent's stored rows cannot be read as a snapshot (${where}), so nothing can be read or written until they are repaired.`);
    }
    return ok({ snapshot: parsed.value, revision: typeof row.revision === "number" ? row.revision : 0 });
  };

  /** The id of every skill, by slug: for grants that name one by slug alone. */
  const skillIds = async (): Promise<StoreResult<Map<string, string>>> => {
    const answer = await call("read", () => client.from("agent_skills").select("id, slug"));
    if (!answer.ok) return answer;
    const ids = new Map<string, string>();
    for (const row of Array.isArray(answer.value) ? answer.value : []) {
      if (typeof row?.id === "string" && row.id && typeof row.slug === "string" && row.slug) ids.set(row.slug, row.id);
    }
    return ok(ids);
  };

  /** The rows a definition is written as, its slug-only skill grants carrying their ids. */
  const rowsFor = async (definition: AgentDefinition): Promise<StoreResult<RowSnapshot>> => {
    let rows: RowSnapshot;
    try {
      const slugs = slugsToResolve(definition);
      const ids = slugs.length === 0 ? null : await skillIds();
      if (ids !== null && !ids.ok) return ids;
      rows = rowSnapshotFromDefinition(withSkillIds(definition, ids?.value ?? new Map()));
    } catch (error) {
      if (error instanceof UnknownSkillError) return refuse(422, error.message);
      return refuse(422, `Nothing was written: ${error instanceof Error ? error.message : "the definition cannot be written as rows."}`);
    }
    return ok(rows);
  };

  return {
    caller,

    async listAgents() {
      const answer = key
        ? await call("read", () => client.rpc("control_plane_list_agents_as", { p_consumer: key.consumer, p_tenant: key.tenant }))
        : await call("read", () => client.rpc("control_plane_list_agents"));
      if (!answer.ok) return answer;
      if (!Array.isArray(answer.value)) return refuse(503, UNAVAILABLE);
      return ok(answer.value.map(listing).filter((row): row is AgentListing => row !== null));
    },

    getAgent,

    async listRevisions(slug) {
      const answer = key
        ? await call("read", () => client.rpc("control_plane_list_revisions_as", { p_consumer: key.consumer, p_tenant: key.tenant, p_slug: slug }))
        : await call("read", () => client.rpc("control_plane_list_revisions", { p_slug: slug }));
      if (!answer.ok) return answer;
      if (!Array.isArray(answer.value)) return refuse(503, UNAVAILABLE);
      const revisions: RevisionListing[] = [];
      for (const row of answer.value) {
        if (typeof row !== "object" || row === null || typeof (row as Record<string, unknown>).revision !== "number") continue;
        const r = row as Record<string, unknown>;
        revisions.push({
          revision: r.revision as number,
          source: typeof r.source === "string" ? r.source : null,
          author: typeof r.author === "string" ? r.author : null,
          createdAt: typeof r.created_at === "string" ? r.created_at : null,
        });
      }
      if (revisions.length === 0) {
        // An agent always has a history. No rows means no agent, or not this caller's: the read door says which.
        const present = await getAgent(slug);
        if (!present.ok) return present;
      }
      return ok(revisions);
    },

    async saveAgent(slug, definition, expected: SaveExpectation) {
      if (key && !key.scopes.includes("write")) return refuse(403, READS_ONLY);
      if (key && (definition.metadata.consumer !== key.consumer || definition.metadata.tenant !== key.tenant)) {
        return refuse(
          403,
          `This key writes agents of ("${key.consumer}", ${JSON.stringify(key.tenant)}), and the definition names ("${definition.metadata.consumer}", ${JSON.stringify(definition.metadata.tenant)}). Send it with the key's own consumer and tenant.`,
        );
      }
      const rows = await rowsFor(definition);
      if (!rows.ok) return rows;
      const expectation = expected.revision === null ? {} : { p_expected_revision: expected.revision };
      const answer = key
        ? await call("write", () => client.rpc("control_plane_save_agent_as", { p_consumer: key.consumer, p_tenant: key.tenant, p_slug: slug, p_rows: rows.value, ...expectation }))
        : await call("write", () => client.rpc("control_plane_save_agent", { p_slug: slug, p_rows: rows.value, ...expectation, p_source: "api" }));
      if (!answer.ok) return answer;
      const saved = answer.value;
      if (typeof saved !== "object" || saved === null || typeof (saved as Record<string, unknown>).revision !== "number") return refuse(503, UNAVAILABLE);
      const result = saved as Record<string, unknown>;
      return ok({ revision: result.revision as number, created: result.created === true });
    },

    async getCatalog(consumer) {
      if (key) {
        if (consumer !== null && consumer !== undefined && consumer !== key.consumer) return ok([]);
        return catalogEntries(await call("read", () => client.rpc("control_plane_get_catalog_as", { p_consumer: key.consumer })));
      }
      return catalogEntries(await call("read", () => client.rpc("control_plane_get_catalog", compact({ p_consumer: consumer ?? undefined }))));
    },

    async putCatalog(entries) {
      if (key && !key.scopes.includes("write")) return refuse(403, READS_ONLY);
      const plain = entries.map((entry) => ({
        consumer: entry.consumer,
        name: entry.name,
        label: entry.label,
        description: entry.description,
        action: entry.action,
        scopes: [...entry.scopes],
        alwaysOn: entry.alwaysOn,
        meta: entry.meta,
      }));
      if (key) {
        const foreign = plain.filter((entry) => entry.consumer !== key.consumer);
        if (foreign.length > 0) return refuse(403, `A key for "${key.consumer}" cannot write the catalog of "${foreign[0]!.consumer}".`);
        const answer = await call<number>("write", () => client.rpc("control_plane_put_catalog_as", { p_consumer: key.consumer, p_entries: plain }));
        return answer.ok ? (typeof answer.value === "number" ? ok(answer.value) : refuse(503, UNAVAILABLE)) : answer;
      }
      // One call per consumer: the function writes one consumer's entries at a time.
      const groups = new Map<string, typeof plain>();
      for (const entry of plain) groups.set(entry.consumer, [...(groups.get(entry.consumer) ?? []), entry]);
      let count = 0;
      for (const [consumer, own] of groups) {
        const answer = await call<number>("write", () => client.rpc("control_plane_put_catalog", { p_consumer: consumer, p_entries: own }));
        if (!answer.ok) return answer;
        count += typeof answer.value === "number" ? answer.value : 0;
      }
      return ok(count);
    },

    async resolve(slug) {
      const id = key
        ? await call("read", () => client.rpc("control_plane_resolve_id_as", { p_consumer: key.consumer, p_tenant: key.tenant, p_slug: slug }))
        : await call("read", () => client.rpc("control_plane_resolve_id", { p_slug: slug }));
      if (!id.ok) return id;
      if (typeof id.value !== "string" || id.value.length === 0) return ok(null);
      const profileId = id.value;
      const [profile, globalSkills, skills, subagents, externalTools, stored, ids] = await Promise.all([
        turnStore.selectProfileRow(profileId),
        turnStore.selectGlobalSkills(),
        turnStore.selectProfileSkills(profileId),
        turnStore.selectProfileSubagents(profileId),
        turnStore.selectProfileExternalTools(profileId),
        getAgent(slug),
        skillIds(),
      ]);
      // The kernel's reads answer `{data, error}`: a fault in any of them is the store's to report.
      const faulty = [profile, globalSkills, skills, subagents, externalTools].find((r) => r.error !== null && r.error !== undefined);
      if (faulty) {
        console.error("[control-plane] an agent's rows could not be read", String(faulty.error?.code ?? "").slice(0, 12));
        return refuse(503, UNAVAILABLE);
      }
      if (!stored.ok) return stored;
      if (!ids.ok) return ids;
      const snapshot = stored.value.snapshot;
      const rows: StoreRows = {
        profile: profile.data ?? null,
        globalSkills: globalSkills.data ?? [],
        skills: (skills.data ?? []).map((row) => {
          const slugOf = (row.skill as { slug?: unknown } | null | undefined)?.slug;
          return typeof slugOf === "string" && ids.value.has(slugOf) ? { ...row, skill_id: ids.value.get(slugOf) } : row;
        }),
        subagents: subagents.data ?? [],
        externalTools: externalTools.data ?? [],
        audiences: snapshot.audiences,
        bindings: snapshot.bindings,
        // The tools in the order the kernel's own read returns them — a turn is
        // offered its tools in that order — each carrying the one thing that
        // read leaves out, its approval mode, taken from the snapshot by name.
        // The skills stay in the kernel's order too (their ids ride on the read),
        // so the snapshot's own ordering of those rows is never substituted.
        toolRows: toolsInKernelOrder(profile.data ?? null, snapshot),
      };
      return ok(rows);
    },
  };
}

/**
 * The profile row's tool rows as the kernel's read returns them, in its
 * order, with the approval mode the snapshot holds for each name. Undefined
 * when the read embeds no tools (then the adapter reads none, as the kernel does).
 */
function toolsInKernelOrder(profile: Record<string, unknown> | null, snapshot: RowSnapshot): RowTool[] | undefined {
  const embedded = profile?.tools;
  if (!Array.isArray(embedded)) return undefined;
  const approval = new Map(snapshot.tools.map((row) => [row.tool_name, row.approval_mode]));
  const out: RowTool[] = [];
  for (const item of embedded) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const name = typeof row.tool_name === "string" ? row.tool_name : "";
    out.push({
      tool_name: name,
      enabled: row.enabled === true || row.enabled === 1,
      scope: row.scope === "owned" || row.scope === "territory" || row.scope === "all" ? row.scope : "self",
      active_when: (row.active_when as ActiveWhen | null | undefined) ?? null,
      approval_mode: approval.get(name) ?? null,
    });
  }
  return out;
}
