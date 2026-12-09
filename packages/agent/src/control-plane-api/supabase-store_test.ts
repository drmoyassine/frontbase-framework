/**
 * Tests for control-plane-api/supabase-store — the store port over a client,
 * against a client that answers the way the functions in agent-runtime 0021
 * do: which door each call takes, what a refusal becomes, and that a fault
 * carries nothing of itself.
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { compileKernel } from "../control-plane/index.ts";
import { definitionFromStoreRows, resolutionFromStoreRows, storeRowSnapshot } from "../control-plane/adapters/store-rows.ts";
import type { RowSnapshot } from "../control-plane/adapters/row-snapshot.ts";
import type { StoreRows } from "../control-plane/adapters/store-rows.ts";
import { emptyDefinition, type ToolCatalogEntry } from "../control-plane/types.ts";
import { FALLBACK_PERSONA, FULL_ROWS } from "../control-plane/testing/fixtures.ts";
import { toTurnStore } from "../backends/supabase/turn-store.ts";
import { configureBranding, type ConsumerBranding } from "../kernel/consumer-config.ts";
import { resolveAgentProfile } from "../agent-profile.ts";
import { supabaseControlPlaneStore, type ControlPlaneClient, type ControlPlaneReads, type PostgrestAnswer } from "./supabase-store.ts";
import type { Caller, ControlScope, StoreResult, StoreStatus } from "./types.ts";

const USER: Caller = { kind: "user", userId: "auth-user-1" };
function key(consumer: string, tenant: string | null, ...scopes: ControlScope[]): Caller {
  return { kind: "consumer", consumer, tenant, scopes };
}

/** The fixture's agent as the revision trigger stores it, its skills carrying ids. */
const SKILL_IDS = ["sk-playbook", "sk-notes", "sk-copy"];
const SNAPSHOT: RowSnapshot = storeRowSnapshot({
  ...FULL_ROWS,
  skillRows: FULL_ROWS.skills.map((row, i) => ({ skill_id: SKILL_IDS[i]!, enabled: true, active_when: (row.active_when as never) ?? null })),
});
const T = "2026-12-09T00:00:00.000Z";

// The consumer's branding, as every kernel test that hydrates a profile sets it.
configureBranding({
  fallbackProfileName: "Aster",
  fallbackPersona: FALLBACK_PERSONA,
  fallbackObjectives: "Help the caller.",
  orgName: "Acme Tutoring",
  personaFallbackSuffix: "a helpful AI Assistant",
  senderName: "Acme AI",
  approvalReason: "This modifies data.",
  agentName: "acme-agent",
  mcpClientName: "acme-agent-runtime",
} as ConsumerBranding);

interface Kept {
  snapshot: RowSnapshot;
  revision: number;
  revisions: { revision: number; source: string; author: string | null; created_at: string }[];
  consumer: string;
  tenant: string | null;
}

interface CatalogRow {
  consumer: string;
  name: string;
  label: string | null;
  description: string | null;
  action: string | null;
  scopes: string[];
  alwaysOn: boolean;
  meta: unknown;
}

/** A database that answers like 0021 does. `capability` stands for the login's settings.agent_config. */
interface World {
  capability: boolean;
  agents: Map<string, Kept>;
  catalog: CatalogRow[];
  skills: Map<string, string>;
  calls: { name: string; args: Record<string, unknown> | undefined }[];
  /** Forced answers: what the database says for a function, instead of the usual. */
  said: Record<string, { code?: string; message: string }>;
  /** Functions whose call throws, as a network fault does. */
  throws: Set<string>;
}

function world(capability = true): World {
  return {
    capability,
    agents: new Map([[
      "counselor",
      {
        snapshot: structuredClone(SNAPSHOT),
        revision: 3,
        revisions: [
          { revision: 1, source: "migration", author: null, created_at: T },
          { revision: 2, source: "editor", author: "auth-user-9", created_at: T },
          { revision: 3, source: "api", author: "crm", created_at: T },
        ],
        consumer: "crm",
        tenant: null,
      },
    ]]),
    catalog: [{ consumer: "frontbase", name: "pages_update", label: "Edit page", description: null, action: "write", scopes: ["all"], alwaysOn: false, meta: {} }],
    skills: new Map(FULL_ROWS.skills.map((row, i) => [String((row.skill as { slug: string }).slug), SKILL_IDS[i]!])),
    calls: [],
    said: {},
    throws: new Set(),
  };
}

function answer<T>(data: T): PostgrestAnswer<T> {
  return { data, error: null };
}
function said(code: string | undefined, message: string): PostgrestAnswer<null> {
  return { data: null, error: { code, message } };
}

/** Can this caller see this agent: a person with the capability sees every agent; a key, only its own scope. */
function inScope(kept: Kept, args: Record<string, unknown>, user: boolean): boolean {
  return user || (kept.consumer === args.p_consumer && kept.tenant === (args.p_tenant ?? null));
}

/** The client and the kernel's reads, both answered from `db`. */
function fake(db: World): { client: ControlPlaneClient; reads: ControlPlaneReads } {
  const client: ControlPlaneClient = {
    rpc(name, args = {}) {
      db.calls.push({ name, args });
      const a = args as Record<string, unknown>;
      if (db.said[name]) return Promise.resolve(said(db.said[name].code, db.said[name].message));
      if (db.throws.has(name)) return Promise.reject(new Error("fetch failed: postgres://user:secret@db.example/kernel"));
      const user = !name.endsWith("_as");
      const allowed = user ? db.capability : true;
      const slug = String(a.p_slug ?? "");
      const kept = allowed ? db.agents.get(slug) : undefined;
      const scoped = kept && inScope(kept, a, user) ? kept : undefined;
      switch (name) {
        case "control_plane_list_agents":
        case "control_plane_list_agents_as":
          return Promise.resolve(answer([...db.agents].filter(([, k]) => allowed && inScope(k, a, user)).map(([s, k]) => ({ slug: s, name: String(k.snapshot.profile.name), revision: k.revision, is_active: true, updated_at: T }))));
        case "control_plane_read_agent":
        case "control_plane_read_agent_as": {
          if (!scoped) return Promise.resolve(answer([]));
          if (a.p_revision === undefined) return Promise.resolve(answer([{ snapshot: scoped.snapshot, revision: scoped.revision }]));
          const pinned = Number(a.p_revision);
          return Promise.resolve(answer(scoped.revisions.some((r) => r.revision === pinned) ? [{ snapshot: scoped.snapshot, revision: pinned }] : []));
        }
        case "control_plane_list_revisions":
        case "control_plane_list_revisions_as":
          return Promise.resolve(answer(scoped ? scoped.revisions : []));
        case "control_plane_resolve_id":
        case "control_plane_resolve_id_as":
          return Promise.resolve(answer(scoped ? "profile-1" : null));
        case "control_plane_get_catalog":
          return Promise.resolve(answer(db.capability ? db.catalog.filter((c) => a.p_consumer === undefined || c.consumer === a.p_consumer) : []));
        case "control_plane_get_catalog_as":
          return Promise.resolve(answer(db.catalog.filter((c) => c.consumer === a.p_consumer)));
        case "control_plane_put_catalog":
          return Promise.resolve(db.capability ? answer(1) : said("42501", 'new row violates row-level security policy for table "agent_tool_catalog"'));
        case "control_plane_put_catalog_as":
          return Promise.resolve(answer(1));
        case "control_plane_save_agent":
        case "control_plane_save_agent_as": {
          if (!db.capability) return Promise.resolve(said("42501", 'new row violates row-level security policy for table "agent_profiles"'));
          const rows = a.p_rows as RowSnapshot;
          const profile = rows.profile as { slug: string; consumer?: string; tenant?: string | null };
          if (profile.slug !== slug) return Promise.resolve(said("22023", `slug_mismatch: the profile names slug "${profile.slug}" but was sent to "${slug}"`));
          const existing = db.agents.get(slug);
          const visible = existing && inScope(existing, a, user) ? existing : undefined;
          if (existing && !visible) return Promise.resolve(said("P0001", `not_found: an agent with the slug "${slug}" exists and is not this key's to write`));
          const current = visible?.revision ?? null;
          if (a.p_expected_revision !== undefined && Number(a.p_expected_revision) !== current) {
            return Promise.resolve(
              said(
                "P0001",
                current === null
                  ? `revision_conflict: this save was prepared against revision ${a.p_expected_revision}, but the agent does not exist yet. Send it with no revision to create it.`
                  : `revision_conflict: the agent is at revision ${current}, and this save was prepared against ${a.p_expected_revision}. Read it again and reapply the change.`,
              ),
            );
          }
          const next = visible ? visible.revision + 1 : 1;
          // As the database does: it gives a new agent its id, and keeps an existing one's id and creation time.
          const stored = structuredClone(rows);
          stored.profile.id = visible ? String(visible.snapshot.profile.id) : `profile-${slug}`;
          stored.profile.created_at = visible ? visible.snapshot.profile.created_at : T;
          db.agents.set(slug, {
            snapshot: stored,
            revision: next,
            revisions: [...(visible?.revisions ?? []), { revision: next, source: "api", author: user ? "auth-user-1" : String(a.p_consumer), created_at: T }],
            consumer: String(profile.consumer ?? "crm"),
            tenant: profile.tenant ?? null,
          });
          return Promise.resolve(answer({ revision: next, created: !visible }));
        }
      }
      return Promise.resolve(said("PGRST202", `Could not find the function ${name} in the schema cache`));
    },
    from(table) {
      if (table !== "agent_skills") throw new Error(`this store never reads ${table}`);
      return {
        select(columns) {
          db.calls.push({ name: "select agent_skills", args: { columns } });
          return Promise.resolve(answer([...db.skills].map(([slug, id]) => ({ id, slug }))));
        },
      };
    },
  };
  // What the kernel's `selectProfileRow` returns: the tool rows WITHOUT approval_mode (its embed leaves that column out),
  // in the table's order — here the reverse of the snapshot's, which orders by name.
  const profileRow = {
    // every column, as `*` returns them
    ...structuredClone(SNAPSHOT.profile),
    // the embed is the row the column points at, as a join gives it
    llm_account: { id: String(SNAPSHOT.profile.llm_account_id) },
    vision_llm_account: null,
    fallback_llm_account: null,
    tools: [...SNAPSHOT.tools].reverse().map((row) => ({ tool_name: row.tool_name, enabled: row.enabled, scope: row.scope, active_when: row.active_when })),
  };
  const good = <T>(data: T) => ({ data, error: null });
  const reads: ControlPlaneReads = {
    selectProfileRow: (id) => Promise.resolve(db.capability ? good(id === "profile-1" ? profileRow : null) : { data: null, error: { message: "permission denied" } }),
    selectGlobalSkills: () => Promise.resolve(good([{ name: "Global", slug: "global", description: null }])),
    selectProfileSkills: () => Promise.resolve(good(FULL_ROWS.skills.map((row) => ({ active_when: row.active_when, skill: row.skill })))),
    selectProfileSubagents: () => Promise.resolve(good([])),
    selectProfileExternalTools: () => Promise.resolve(good([])),
  };
  return { client, reads };
}

function store(db: World, caller: Caller = USER) {
  const { client, reads } = fake(db);
  return supabaseControlPlaneStore({ caller, client, turnStore: reads });
}

/** A definition for an agent the database holds, with its revision. */
function definition(db: World, slug = "counselor") {
  const kept = db.agents.get(slug)!;
  const def = emptyDefinition({ slug, name: String(kept.snapshot.profile.name), consumer: kept.consumer, tenant: kept.tenant });
  def.metadata.revision = kept.revision;
  def.spec.identity.persona = "Changed.";
  def.spec.tools = kept.snapshot.tools.map((row) => ({ ref: row.tool_name, enabled: row.enabled, scope: row.scope, activeWhen: row.active_when ?? null, approvalMode: row.approval_mode ?? null }));
  def.spec.bindings = kept.snapshot.bindings.map((row) => ({ kind: row.kind, key: row.key, config: row.config, enabled: row.enabled }));
  return def;
}

/** The refusal in a store answer: fails the test when the answer was a value. */
function refusalOf<T>(result: StoreResult<T>): { status: StoreStatus; error: string } {
  assertEquals(result.ok, false, JSON.stringify(result));
  assert(result.ok === false);
  return result;
}
const statusOf = <T>(result: StoreResult<T>): StoreStatus => refusalOf(result).status;
/** The value in a store answer: fails the test when the answer was a refusal. */
function valueOf<T>(result: StoreResult<T>): T {
  assertEquals(result.ok, true, JSON.stringify(result));
  assert(result.ok === true);
  return result.value;
}

const entry = (consumer: string, name = "a"): ToolCatalogEntry => ({ consumer, name, label: null, description: null, action: "read", scopes: [], alwaysOn: false, meta: {} });
const names = (db: World) => db.calls.map((c) => c.name);

// ── the two doors ───────────────────────────────────────────────────────────

Deno.test("supabase store: a signed-in person goes through the functions without \"_as\", with no scope in the arguments", async () => {
  const db = world();
  const s = store(db);
  assertEquals((await s.listAgents()).ok, true);
  assertEquals((await s.getAgent("counselor")).ok, true);
  assertEquals((await s.getAgent("counselor", 2)).ok, true);
  assertEquals((await s.listRevisions("counselor")).ok, true);
  assertEquals((await s.getCatalog()).ok, true);
  assertEquals((await s.putCatalog([entry("crm")])).ok, true);
  assertEquals((await s.resolve("counselor")).ok, true);
  assertEquals((await s.saveAgent("counselor", definition(db), { revision: 3 })).ok, true);
  assertEquals(names(db).some((n) => n.endsWith("_as")), false, names(db).join(", "));
  // nothing of a scope is passed, except the consumer whose catalog a put writes
  for (const call of db.calls) {
    assertEquals(call.args === undefined || !("p_tenant" in call.args), true, `${call.name} carries a tenant`);
  }
  // a pinned revision is asked for only when there is one; the expectation only when there is one
  assertEquals(db.calls.find((c) => c.name === "control_plane_read_agent" && c.args?.p_revision === 2)?.args?.p_revision, 2);
  assertEquals("p_revision" in (db.calls.find((c) => c.name === "control_plane_read_agent" && c.args?.p_revision === undefined)?.args ?? {}), false);
  const save = db.calls.find((c) => c.name === "control_plane_save_agent")!.args!;
  assertEquals(save.p_expected_revision, 3);
  assertEquals(save.p_source, "api");
});

Deno.test("supabase store: a consumer key goes through the functions with \"_as\", with its consumer and tenant", async () => {
  const db = world();
  const s = store(db, key("crm", null, "read", "write"));
  assertEquals((await s.listAgents()).ok, true);
  assertEquals((await s.getAgent("counselor")).ok, true);
  assertEquals((await s.listRevisions("counselor")).ok, true);
  assertEquals((await s.getCatalog()).ok, true);
  assertEquals((await s.saveAgent("counselor", definition(db), { revision: 3 })).ok, true);
  assertEquals((await s.putCatalog([entry("crm")])).ok, true);
  assertEquals((await s.resolve("counselor")).ok, true);
  assertEquals(names(db).filter((n) => n.startsWith("select")), ["select agent_skills"], "the skills table is read once, for resolve");
  for (const call of db.calls.filter((c) => !c.name.startsWith("select"))) {
    assertEquals(call.name.endsWith("_as"), true, call.name);
    assertEquals(call.args?.p_consumer, "crm", call.name);
    // the catalog is a consumer's, not a tenant's: only the other calls carry the tenant
    if (!call.name.includes("catalog")) assertEquals(call.args?.p_tenant, null, call.name);
  }
  assertEquals("p_source" in db.calls.find((c) => c.name === "control_plane_save_agent_as")!.args!, false, "a key's save is recorded as api by the function itself");
});

// ── what a person without the capability gets ───────────────────────────────

Deno.test("supabase store: a login without the capability reads nothing, and a write is a 403 that says why", async () => {
  const db = world(false);
  const s = store(db);
  assertEquals(await s.listAgents(), { ok: true, value: [] });
  assertEquals(await s.getAgent("counselor"), { ok: false, status: 404, error: "There is no such agent, or it is not yours to see." });
  assertEquals(JSON.stringify(await s.listRevisions("counselor")), JSON.stringify(await s.getAgent("counselor")));
  const saved = refusalOf(await s.saveAgent("counselor", definition(db), { revision: null }));
  assertEquals(saved.status, 403);
  assertStringIncludes(saved.error, "settings.agent_config");
  assertEquals(statusOf(await s.putCatalog([entry("crm")])), 403);
  assertEquals(db.agents.get("counselor")!.revision, 3, "nothing was written");
});

// ── saves ───────────────────────────────────────────────────────────────────

Deno.test("supabase store: a grant by slug alone is written with the id the skills table gives; an unknown slug writes nothing", async () => {
  const db = world();
  const def = definition(db);
  def.spec.skills = [{ ref: { id: null, slug: "counseling-playbook" }, enabled: true }, { ref: { id: "sk-known", slug: "contact-notes" }, enabled: false }];
  const before = db.calls.length;
  assertEquals((await store(db).saveAgent("counselor", def, { revision: 3 })).ok, true);
  assertEquals(names(db).slice(before), ["select agent_skills", "control_plane_save_agent"]);
  const written = (db.calls.at(-1)!.args!.p_rows as RowSnapshot).skills;
  assertEquals(written, [{ skill_id: "sk-playbook", enabled: true, active_when: null }, { skill_id: "sk-known", enabled: false, active_when: null }]);
  assertEquals(def.spec.skills[0]!.ref.id, null, "the definition that was sent is not changed");
  assertEquals((db.calls.at(-1)!.args!.p_rows as RowSnapshot).profile.id, null, "an id is never authored: the database gives it");

  const unknown = definition(db);
  unknown.spec.skills = [{ ref: { id: null, slug: "no-such-skill" }, enabled: true }];
  const at = db.calls.length;
  const refused = refusalOf(await store(db).saveAgent("counselor", unknown, { revision: 3 }));
  assertEquals(refused.status, 422);
  assertStringIncludes(refused.error, 'spec.skills[0] names a skill by a slug no skill has ("no-such-skill")');
  assertEquals(names(db).slice(at), ["select agent_skills"], "the skills were read, the database was not asked to write");
});

Deno.test("supabase store: a save answers the revision and whether it created the agent", async () => {
  const db = world();
  const s = store(db);
  assertEquals(await s.saveAgent("counselor", definition(db), { revision: 3 }), { ok: true, value: { revision: 4, created: false } });
  const fresh = definition(db, "counselor");
  fresh.metadata.slug = "night-shift";
  fresh.metadata.revision = null;
  assertEquals(await s.saveAgent("night-shift", fresh, { revision: null }), { ok: true, value: { revision: 1, created: true } });
  assertEquals("p_expected_revision" in db.calls.at(-1)!.args!, false, "no expectation is sent when there is none");
  assertEquals((await s.getAgent("night-shift")).ok, true);
});

Deno.test("supabase store: a key without the write scope, or outside its scope, never reaches the database for a write", async () => {
  const db = world();
  const reader = store(db, key("crm", null, "read"));
  const before = db.calls.length;
  assertEquals(statusOf(await reader.saveAgent("counselor", definition(db), { revision: 3 })), 403);
  assertEquals(statusOf(await reader.putCatalog([entry("crm")])), 403);
  assertEquals(db.calls.length, before);

  const elsewhere = definition(db);
  elsewhere.metadata.consumer = "frontbase";
  elsewhere.metadata.tenant = "study-in-usa";
  const at = db.calls.length;
  const refused = refusalOf(await store(db, key("crm", null, "read", "write")).saveAgent("counselor", elsewhere, { revision: null }));
  assertEquals(refused.status, 403);
  assertStringIncludes(refused.error, 'This key writes agents of ("crm", null), and the definition names ("frontbase", "study-in-usa")');
  assertEquals(db.calls.length, at);
  const foreign = refusalOf(await store(db, key("frontbase", "site-a", "read", "write")).putCatalog([entry("crm")]));
  assertEquals(foreign.status, 403);
});

// ── refusals and faults ─────────────────────────────────────────────────────

Deno.test("supabase store: what the database says about a refused save reaches the caller as a status and a sentence", async () => {
  const db = world();
  const def = definition(db);
  db.said.control_plane_save_agent = { code: "P0001", message: "revision_conflict: the agent is at revision 4, and this save was prepared against 3. Read it again and reapply the change." };
  const conflict = refusalOf(await store(db).saveAgent("counselor", def, { revision: 3 }));
  assertEquals(conflict.status, 409);
  assertEquals(conflict.error, "The agent is at revision 4, and this save was prepared against 3. Read it again and reapply the change.");

  db.said.control_plane_save_agent = { code: "P0001", message: 'not_found: an agent with the slug "x" exists and is not this key\'s to write' };
  const gone = refusalOf(await store(db).saveAgent("counselor", def, { revision: null }));
  assertEquals(gone.status, 404);
  assertStringIncludes(gone.error, "is not this key's to write");

  db.said.control_plane_save_agent = {
    code: "P0001",
    message: 'CHANNEL CONFLICT: "A" and "B" are BOTH catch-all agents (no audiences) on channel(s) {app_chat} — routing would silently fall to the lower sort_order. Give one of them an audience or change the channel.',
  };
  const guard = refusalOf(await store(db).saveAgent("counselor", def, { revision: null }));
  assertEquals(guard.status, 422);
  assertStringIncludes(guard.error, "nothing was written");
  assertStringIncludes(guard.error, "Give one of them an audience or change the channel.");

  db.said.control_plane_save_agent = { code: "23505", message: 'duplicate key value violates unique constraint "agent_profiles_slug_key"' };
  assertEquals(statusOf(await store(db).saveAgent("counselor", def, { revision: null })), 409);
  db.said.control_plane_save_agent = { code: "23503", message: 'insert or update on table "agent_profile_skills" violates foreign key constraint "agent_profile_skills_skill_id_fkey"' };
  assertEquals(statusOf(await store(db).saveAgent("counselor", def, { revision: null })), 422);
  db.said.control_plane_save_agent = { code: "22023", message: "invalid_rows: the rows must be an object" };
  assertEquals(statusOf(await store(db).saveAgent("counselor", def, { revision: null })), 422);
  db.said.control_plane_save_agent = { code: "42501", message: "permission denied for function control_plane_save_agent" };
  const denied = refusalOf(await store(db).saveAgent("counselor", def, { revision: null }));
  assertEquals(denied.status, 403);
  assertStringIncludes(denied.error, "settings.agent_config");
  assertEquals(db.agents.get("counselor")!.revision, 3, "none of it was written");
});

Deno.test("supabase store: a fault is a 503 that carries nothing of itself, on every method", async () => {
  const db = world();
  db.said.control_plane_list_agents = { code: "PGRST202", message: "Could not find the function control_plane_list_agents in the schema cache" };
  db.throws.add("control_plane_read_agent");
  db.said.control_plane_list_revisions = { code: "57P01", message: "terminating connection due to administrator command" };
  db.said.control_plane_get_catalog = { code: "XX000", message: "postgres://user:secret@db.example/kernel" };
  db.said.control_plane_put_catalog = { code: "08xxx", message: "ssl connection has been closed unexpectedly" };
  db.said.control_plane_resolve_id = { code: "PGRST003", message: "Timed out acquiring connection from connection pool" };
  const s = store(db);
  const results = await Promise.all([
    await s.listAgents(),
    await s.getAgent("counselor"),
    await s.listRevisions("counselor"),
    await s.getCatalog(),
    await s.putCatalog([entry("crm")]),
    await s.resolve("counselor"),
  ]);
  for (const result of results.map((r) => refusalOf<unknown>(r as StoreResult<unknown>))) {
    assertEquals(result.status, 503, JSON.stringify(result));
    assertEquals(result.error, "The database did not answer. Try again in a moment, and report it if it keeps happening.");
  }
  // a write whose refusal the database explains is the caller's to read, not a fault
  db.said = {};
  db.said.control_plane_save_agent = { code: "P0001", message: "revision_conflict: the agent is at revision 4, and this save was prepared against 3. Read it again and reapply the change." };
  assertEquals(statusOf(await s.saveAgent("counselor", definition(db), { revision: 3 })), 409);
  db.said = {};
  db.throws.clear();
  assertEquals((await s.listAgents()).ok, true, "the store keeps answering after a fault");
});

Deno.test("supabase store: an answer of the wrong shape is a 503, and a stored snapshot that does not parse is refused by its path", async () => {
  const db = world();
  db.said.control_plane_save_agent = { code: "XX000", message: "not an error the store knows" };
  assertEquals(statusOf(await store(db).saveAgent("counselor", definition(db), { revision: null })), 503);
  db.said = {};
  db.said.control_plane_save_agent = undefined as unknown as { code: string; message: string };
  const broken = world();
  broken.agents.get("counselor")!.snapshot = { ...structuredClone(SNAPSHOT), tools: [{ tool_name: 7 } as unknown as RowSnapshot["tools"][number]] };
  const read = refusalOf(await store(broken).getAgent("counselor"));
  assertEquals(read.status, 422);
  assertStringIncludes(read.error, "tools[0].tool_name");
  assertEquals(statusOf(await store(broken).getAgent("counselor", 3)), 422);
  assertEquals(statusOf(await store(broken).getAgent("counselor", 9)), 404, "a revision the agent does not have");
  // the listing needs no snapshot
  const listed = valueOf(await store(broken).listAgents());
  assertEquals(listed.map((a) => [a.slug, a.revision, a.isActive, a.updatedAt]), [["counselor", 3, true, T]]);
});

// ── the catalog ─────────────────────────────────────────────────────────────

Deno.test("supabase store: the catalog is read and written on both doors, and only its own consumer's for a key", async () => {
  const db = world();
  const person = store(db);
  assertEquals(valueOf(await person.getCatalog()).map((e) => e.name), ["pages_update"]);
  assertEquals(valueOf(await person.getCatalog("crm")), []);
  // two consumers in one put are two calls, and the count is the sum
  assertEquals(await person.putCatalog([entry("crm"), { ...entry("frontbase", "b"), action: "write", scopes: ["all"] }]), { ok: true, value: 2 });
  assertEquals(db.calls.filter((c) => c.name === "control_plane_put_catalog").map((c) => c.args?.p_consumer), ["crm", "frontbase"]);
  const put = db.calls.filter((c) => c.name === "control_plane_put_catalog")[1]!.args!.p_entries as Record<string, unknown>[];
  assertEquals(put, [{ consumer: "frontbase", name: "b", label: null, description: null, action: "write", scopes: ["all"], alwaysOn: false, meta: {} }]);

  const frontbase = store(db, key("frontbase", "site-a", "read"));
  assertEquals(valueOf(await frontbase.getCatalog()).map((e) => e.name), ["pages_update"]);
  assertEquals(valueOf(await frontbase.getCatalog("crm")), [], "asked for another consumer's: nothing, and nothing is asked");
  assertEquals(db.calls.at(-1)!.args?.p_consumer, "frontbase");
  assertEquals(valueOf(await store(db, key("crm", null, "read")).getCatalog()), []);
});

Deno.test("supabase store: an invalid entry refused by the database is a 422, and an entry that cannot be read is said, not skipped", async () => {
  const db = world();
  db.said.control_plane_put_catalog = { code: "22023", message: "invalid_catalog: these entries have no name: x" };
  const put = refusalOf(await store(db).putCatalog([entry("frontbase", "x")]));
  assertEquals(put.status, 422);
  assertStringIncludes(put.error, "These entries have no name: x");
  db.catalog.push({ consumer: "frontbase", name: "odd", label: null, description: null, action: "destroy", scopes: [], alwaysOn: false, meta: {} });
  const read = refusalOf(await store(db).getCatalog());
  assertEquals(read.status, 422);
  assertStringIncludes(read.error, '"odd"');
});

// ── resolving ───────────────────────────────────────────────────────────────

Deno.test("supabase store: resolve builds the rows a turn is resolved from: the kernel's reads in their order, and what they leave out from the snapshot", async () => {
  const db = world();
  const built = fake(db);
  const s = supabaseControlPlaneStore({ caller: USER, client: built.client, turnStore: built.reads });
  const rows = valueOf(await s.resolve("counselor"));
  assert(rows !== null);
  assertEquals((rows.profile as { id: string }).id, String(SNAPSHOT.profile.id), "the kernel's read, as it is");
  assertEquals(rows.globalSkills.map((s2) => s2.slug), ["global"]);
  assertEquals(rows.skills.map((r) => (r as { skill_id?: string }).skill_id), SKILL_IDS);
  // the snapshot's tools are ordered by name; the kernel's read returns them in another order, and THAT order is kept —
  // a turn is offered its tools in it — with the approval mode the snapshot holds for each name
  const snapshot = db.agents.get("counselor")!.snapshot;
  const kernelOrder = (rows.profile as { tools: { tool_name: string }[] }).tools.map((t) => t.tool_name);
  assertEquals(snapshot.tools.length, kernelOrder.length);
  assertEquals(rows.toolRows?.map((t) => t.tool_name), kernelOrder);
  assertEquals(rows.toolRows?.map((t) => t.approval_mode), [...snapshot.tools].reverse().map((t) => t.approval_mode));
  assert(JSON.stringify(rows.toolRows?.map((t) => t.tool_name)) !== JSON.stringify(snapshot.tools.map((t) => t.tool_name)), "the two orders differ in this fixture, or the check proves nothing");
  // the skills are not taken from the snapshot: the kernel's read carries them, in its order, with their ids
  assertEquals(rows.skillRows, undefined);
  assertEquals(rows.skills.length, snapshot.skills.length);
  assertEquals(rows.audiences, snapshot.audiences);
  assertEquals(rows.bindings, snapshot.bindings);
  // and what the kernel compiles from these rows is the kernel's own hydration of the same reads
  const compiled = compileKernel(
    definitionFromStoreRows(rows, { consumer: "crm", tenant: null }),
    resolutionFromStoreRows(rows, { channel: "app_chat" }, { fallbackPersona: FALLBACK_PERSONA }),
  );
  assertEquals(compiled.report.counts.honoured + compiled.report.counts.approximated + compiled.report.counts.ignored, 33);
  // the same five reads as a TurnStore the kernel accepts (what tells it so is the write method it will never call)
  const kernelStore = { ...built.reads, insertInteraction: () => { throw new Error("this test writes nothing"); } } as unknown as Parameters<typeof resolveAgentProfile>[0];
  const hydration = await resolveAgentProfile(kernelStore, {
    authUserId: "auth-user-1",
    contactId: 42,
    channel: "app_chat",
    profileId: "profile-1",
    viewing: { entityType: null, route: null },
  });
  const flat = (value: unknown) => value as Record<string, unknown>;
  const differsIn = [...new Set([...Object.keys(compiled.bundle), ...Object.keys(hydration)])].filter((k) => JSON.stringify(flat(compiled.bundle)[k]) !== JSON.stringify(flat(hydration)[k]));
  assertEquals(differsIn, [], `the bundle differs from the kernel's hydration in: ${differsIn.map((k) => `${k}: ${(JSON.stringify(flat(compiled.bundle)[k]) ?? "").slice(0, 160)} vs ${(JSON.stringify(flat(hydration)[k]) ?? "").slice(0, 160)}`).join(" || ")}`);
  assertEquals(db.calls.at(-1)!.name, "select agent_skills", "the skill ids are read after the kernel's reads were asked for");
});

Deno.test("supabase store: a kernel read that embeds no tools leaves the adapter its own reading, as the kernel's does", async () => {
  const db = world();
  const { client, reads } = fake(db);
  const bare = { ...reads, selectProfileRow: (id: string) => Promise.resolve({ data: id === "profile-1" ? { id } : null, error: null }) };
  const rows = valueOf(await supabaseControlPlaneStore({ caller: USER, client, turnStore: bare }).resolve("counselor"));
  assert(rows !== null);
  assertEquals(rows.toolRows, undefined);
});

Deno.test("supabase store: resolve answers null for an agent that is not there — or not this caller's", async () => {
  assertEquals(await store(world()).resolve("nobody"), { ok: true, value: null });
  assertEquals(await store(world(false)).resolve("counselor"), { ok: true, value: null }, "a login without the capability resolves no id");
  assertEquals(await store(world(), key("frontbase", "site-a", "read")).resolve("counselor"), { ok: true, value: null }, "nor does a key from another scope");
  // a fault in one of the kernel's reads is the store's to report
  const db = world();
  const { client, reads } = fake(db);
  const s = supabaseControlPlaneStore({ caller: USER, client, turnStore: { ...reads, selectGlobalSkills: () => Promise.resolve({ data: null, error: { message: "permission denied for table agent_skills" } }) } });
  const faulty = refusalOf(await s.resolve("counselor"));
  assertEquals(faulty.status, 503);
  assertEquals(faulty.error, "The database did not answer. Try again in a moment, and report it if it keeps happening.");
});

// ── the shape it promises ───────────────────────────────────────────────────

Deno.test("supabase store: a real SupabaseClient is a ControlPlaneClient, and the module is portable", () => {
  // Type level: a real client (type only — nothing of supabase-js runs here) fits the shape the store asks for,
  // and the kernel's default Supabase store carries the reads `resolve` needs.
  const real = null as unknown as SupabaseClient;
  const fits: ControlPlaneClient = real;
  void fits;
  type KernelStore = ReturnType<typeof toTurnStore>;
  const readsFit: ControlPlaneReads extends Pick<KernelStore, keyof ControlPlaneReads> ? true : never = true;
  void readsFit;

  const here = new URL(".", import.meta.url);
  const decoder = new TextDecoder();
  for (const name of ["supabase-store.ts", "skills.ts", "index.ts"]) {
    const text = decoder.decode(Deno.readFileSync(new URL(name, here)));
    for (const pattern of [/\bDeno\./, /\bprocess\./, /\brequire\(/, /\bBuffer\./, /\bglobalThis\./, /\bimport\.meta\b/]) {
      assertEquals(pattern.test(text), false, `${name} uses ${pattern}`);
    }
    for (const match of text.matchAll(/from\s*["']([^"']+)["']/g)) {
      const specifier = match[1]!;
      assertEquals(
        specifier.startsWith("./") || specifier.startsWith("../control-plane/") || specifier === "../backends/turn-store.ts",
        true,
        `${name} imports "${specifier}"`,
      );
    }
  }
  // the one import from outside the two folders is types only
  const source = decoder.decode(Deno.readFileSync(new URL("supabase-store.ts", here)));
  assertEquals(source.includes('import type { TurnStore } from "../backends/turn-store.ts";'), true);
});
