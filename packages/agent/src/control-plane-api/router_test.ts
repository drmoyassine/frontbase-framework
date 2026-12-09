/**
 * Tests for control-plane-api/router — the control plane over HTTP, against
 * the in-memory store: every route, every refusal, and the two promises the
 * router makes on all of them (it never throws; nothing invalid is written).
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fromFileUrl, join, relative } from "https://deno.land/std@0.224.0/path/mod.ts";
import { compileKernel, compileWorkspace } from "../control-plane/index.ts";
import type { CompileReport } from "../control-plane/types.ts";
import { definitionFromRowSnapshot, rowSnapshotFromDefinition, type RowSnapshot } from "../control-plane/adapters/row-snapshot.ts";
import { definitionInStoreOrder, resolutionFromStoreRows, storeRowSnapshot } from "../control-plane/adapters/store-rows.ts";
import { FALLBACK_PERSONA, FULL_ROWS } from "../control-plane/testing/fixtures.ts";
import { createMemoryStore, type MemoryStore } from "./memory-store.ts";
import { handleControlPlaneRequest } from "./router.ts";
import type { Caller, ControlPlaneDeps } from "./types.ts";

const ORIGIN = "https://runtime.test";
const CORS = { "access-control-allow-origin": "https://console.test" };
const USER: Caller = { kind: "user", userId: "auth-user-1" };
const READER: Caller = { kind: "consumer", consumer: "crm", tenant: null, scopes: ["read"] };
const WRITER: Caller = { kind: "consumer", consumer: "crm", tenant: null, scopes: ["read", "write"] };
const OTHER: Caller = { kind: "consumer", consumer: "frontbase", tenant: "study-in-usa", scopes: ["read", "write"] };

let clock = 0;
/** A store holding the fixture's full agent at revision 1, with its kernel rows resolvable. */
function world(caller: Caller = USER, seed: RowSnapshot[] = [storeSnapshot()]): { memory: MemoryStore; deps: ControlPlaneDeps } {
  clock = 0;
  const memory = createMemoryStore(caller, seed, () => new Date(Date.UTC(2026, 11, 9, 0, 0, clock++)).toISOString());
  memory.resolved.set("counselor", resolvableRows());
  return { memory, deps: { store: memory.store, corsHeaders: CORS, fallbackPersona: FALLBACK_PERSONA } };
}

const SKILL_IDS = ["sk-playbook", "sk-notes", "sk-copy"];

/** The fixture's agent, with its skill junction rows (so the stored definition names skills by id). */
const WITH_SKILL_IDS = { ...FULL_ROWS, skillRows: FULL_ROWS.skills.map((row, i) => ({ skill_id: SKILL_IDS[i]!, enabled: true, active_when: (row.active_when as never) ?? null })) };

/** The rows of the fixture's agent as the revision trigger stores them. */
function storeSnapshot(): RowSnapshot {
  return storeRowSnapshot(WITH_SKILL_IDS);
}

/** The rows the kernel's store reads return, each skill row carrying its id as well (as the control-plane store reads it). */
function resolvableRows() {
  return { ...FULL_ROWS, skills: FULL_ROWS.skills.map((row, i) => ({ ...row, skill_id: SKILL_IDS[i] })) };
}

async function call(deps: ControlPlaneDeps, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return await handleControlPlaneRequest(
    new Request(ORIGIN + path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
    deps,
  );
}

async function json(response: Response): Promise<Record<string, any>> { // deno-lint-ignore no-explicit-any
  return await response.json();
}

const okGet = async (deps: ControlPlaneDeps, path = "/control/v1/agents/counselor") => {
  const response = await call(deps, "GET", path);
  assertEquals(response.status, 200, await response.clone().text());
  return response;
};

// ── routing ─────────────────────────────────────────────────────────────────

Deno.test("control-plane API: routes, methods, CORS and the mount path", async () => {
  const { deps } = world();
  const preflight = await call(deps, "OPTIONS", "/control/v1/agents");
  assertEquals(preflight.status, 204);
  assertEquals(preflight.headers.get("access-control-allow-origin"), CORS["access-control-allow-origin"]);
  assertEquals(preflight.headers.get("access-control-allow-headers"), "authorization,content-type,if-match,if-none-match,x-api-key");

  const listed = await call(deps, "GET", "/control/v1/agents");
  assertEquals(listed.status, 200);
  assertEquals(listed.headers.get("access-control-allow-origin"), CORS["access-control-allow-origin"], "the host's CORS headers ride every answer");
  assertEquals(listed.headers.get("content-type"), "application/json; charset=utf-8");

  const method = await call(deps, "DELETE", "/control/v1/agents/counselor");
  assertEquals(method.status, 405);
  assertEquals(method.headers.get("allow"), "GET, PUT");
  assertEquals((await json(method)).error.code, "method_not_allowed");

  for (const path of ["/control/v1/nope", "/control/v1/agents/counselor/nope", "/control/v1/agents/counselor/resolved/extra", "/agents", "/nothing"]) {
    const response = await call(deps, "GET", path);
    assertEquals(response.status, 404, path);
    assertEquals((await json(response)).error.code, "not_found", path);
  }
  // the host's own mount path in front of the API is fine
  const mounted = await call(deps, "GET", "/control-plane/control/v1/agents/counselor");
  assertEquals(mounted.status, 200);
  // a path segment that is not per-cent encoded is not a crash
  const broken = await call(deps, "GET", "/control/v1/agents/%E0%A4%A");
  assertEquals(broken.status, 404);
  // every answer carries CORS, errors included
  assertEquals(broken.headers.get("access-control-allow-origin"), CORS["access-control-allow-origin"]);
});

// ── reading ─────────────────────────────────────────────────────────────────

Deno.test("control-plane API: an agent comes back as a definition, with its revision as the ETag", async () => {
  const { deps } = world();
  const response = await okGet(deps);
  const { definition } = await json(response);
  assertEquals(definition.metadata.slug, "counselor");
  assertEquals(definition.metadata.revision, 1);
  assertEquals(definition.spec.identity.persona, "You are a counseling agent.");
  assertEquals(response.headers.get("etag"), '"r1"');
  assertEquals(response.headers.get("cache-control"), "private, no-cache");

  // the ETag makes a second read free
  for (const tag of ['"r1"', 'W/"r1"', '"r0", "r1"', "*"]) {
    const again = await call(deps, "GET", "/control/v1/agents/counselor", undefined, { "if-none-match": tag });
    assertEquals(again.status, 304, tag);
    assertEquals(await again.text(), "", "a 304 carries no body");
  }
  const moved = await call(deps, "GET", "/control/v1/agents/counselor", undefined, { "if-none-match": '"r2"' });
  assertEquals(moved.status, 200);

  // a pinned revision
  const pinned = await call(deps, "GET", "/control/v1/agents/counselor?revision=1");
  assertEquals(pinned.status, 200);
  assertEquals((await json(pinned)).definition.metadata.revision, 1);
  const none = await call(deps, "GET", "/control/v1/agents/counselor?revision=9");
  assertEquals(none.status, 404);
  assertEquals((await json(none)).error.message, "The agent has no revision 9.");
  for (const bad of ["0", "-1", "1.5", "abc"]) {
    const refused = await call(deps, "GET", `/control/v1/agents/counselor?revision=${bad}`);
    assertEquals(refused.status, 422, bad);
    assertEquals((await json(refused)).error.issues[0].path, "revision");
  }
  const unknown = await call(deps, "GET", "/control/v1/agents/nobody");
  assertEquals(unknown.status, 404);
});

Deno.test("control-plane API: a consumer key sees only its own agents", async () => {
  const inScope = world(READER, [storeSnapshot(), { ...storeSnapshot(), profile: { ...storeSnapshot().profile, slug: "site-agent", consumer: "frontbase", tenant: "study-in-usa" } }]);
  assertEquals((await json(await call(inScope.deps, "GET", "/control/v1/agents"))).agents.map((a: { slug: string }) => a.slug), ["counselor"]);
  assertEquals((await call(inScope.deps, "GET", "/control/v1/agents/site-agent")).status, 404);

  const other = world(OTHER, inScope.memory.agents.size ? [storeSnapshot(), { ...storeSnapshot(), profile: { ...storeSnapshot().profile, slug: "site-agent", consumer: "frontbase", tenant: "study-in-usa" } }] : []);
  assertEquals((await json(await call(other.deps, "GET", "/control/v1/agents"))).agents.map((a: { slug: string }) => a.slug), ["site-agent"]);
  assertEquals((await call(other.deps, "GET", "/control/v1/agents/counselor")).status, 404, "a crm agent is invisible to a frontbase key");

  const otherTenant = world({ ...OTHER, tenant: "another-site" }, [storeSnapshot(), { ...storeSnapshot(), profile: { ...storeSnapshot().profile, slug: "site-agent", consumer: "frontbase", tenant: "study-in-usa" } }]);
  assertEquals((await json(await call(otherTenant.deps, "GET", "/control/v1/agents"))).agents, [], "another tenant of the same consumer sees nothing");
});

Deno.test("control-plane API: the history of an agent", async () => {
  const { deps } = world();
  const response = await call(deps, "GET", "/control/v1/revisions/counselor");
  assertEquals(response.status, 200);
  const { revisions } = await json(response);
  assertEquals(revisions, [{ revision: 1, source: "migration", author: null, createdAt: "2026-12-09T00:00:00.000Z" }]);
  assertEquals((await call(deps, "GET", "/control/v1/revisions/nobody")).status, 404);
});

// ── compiling ───────────────────────────────────────────────────────────────

Deno.test("control-plane API: a resolved agent is the bundle a runtime receives, with its report", async () => {
  const { deps } = world();
  const response = await okGet(deps, "/control/v1/agents/counselor/resolved?channel=whatsapp");
  const out = await json(response);
  assertEquals([out.slug, out.revision, out.target], ["counselor", 1, "kernel"]);
  // what the contract builds from the same rows: the stored definition, its tools and skills in the order of the reads
  const expected = compileKernel(
    definitionInStoreOrder(definitionFromRowSnapshot(storeSnapshot()), resolvableRows()),
    resolutionFromStoreRows(resolvableRows(), { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }),
  );
  assertEquals(out.bundle, JSON.parse(JSON.stringify(expected.bundle)));
  assertEquals(out.report, JSON.parse(JSON.stringify(expected.report)));
  assertEquals(out.report.counts, { honoured: 23, approximated: 8, ignored: 2 });

  // the other targets
  const workspace = await json(await okGet(deps, "/control/v1/agents/counselor/resolved?target=workspace"));
  assertEquals(workspace.bundle, JSON.parse(JSON.stringify(compileWorkspace(definitionFromRowSnapshot(storeSnapshot())).bundle)));
  assertEquals(workspace.target, "workspace");
  assertEquals(workspace.report.surface, "browser.workspace");
  const prompt = await json(await okGet(deps, "/control/v1/agents/counselor/resolved?target=prompt"));
  assertEquals(prompt.report.surface, "prompt");
  assertEquals(typeof prompt.bundle.prompt, "string");
  const visitor = await call(deps, "GET", "/control/v1/agents/counselor/resolved?target=visitor");
  assertEquals(visitor.status, 422, "this agent is not published to visitors");
  assertStringIncludes((await json(visitor)).error.message, "not published to visitors");
  const bad = await call(deps, "GET", "/control/v1/agents/counselor/resolved?target=teleport");
  assertEquals(bad.status, 422);
  assertEquals((await json(bad)).error.issues[0].path, "target");
  assertEquals((await call(deps, "POST", "/control/v1/agents/counselor/resolved")).status, 405);
});

Deno.test("control-plane API: a prompt is rendered, and a placeholder without a value is refused", async () => {
  const snapshot = storeSnapshot();
  snapshot.profile.persona = "You counsel {{region}}.";
  const { deps: personal } = world(USER, [snapshot]);
  const rendered = await call(personal, "POST", "/control/v1/agents/counselor/render", { variables: { region: "Lebanon" } });
  assertEquals(rendered.status, 200);
  const out = await json(rendered);
  assertEquals([out.revision, out.prompt], [1, "You counsel Lebanon.\n\n## Objectives\n1. QUALITY-CHECK the delegation payload first.\n\n## Guardrails\n1. TIER 1 FIRST: the programs and institutions tables before ANY web tool."]);
  assertEquals(out.sections.map((s: { field: string }) => s.field), ["identity.persona", "identity.objectives", "identity.guardrails"]);
  assertEquals(out.report.surface, "prompt");

  const missing = await call(personal, "POST", "/control/v1/agents/counselor/render", {});
  assertEquals(missing.status, 422);
  const error = (await json(missing)).error;
  assertEquals([error.code, error.issues], ["variables_missing", [{ path: "variables.region", message: "has no value" }]]);
  assertStringIncludes(error.message, "Pass each one in");
  assertEquals((await call(personal, "POST", "/control/v1/agents/counselor/render", { variables: [] })).status, 422);
  assertEquals((await call(personal, "POST", "/control/v1/agents/counselor/render", { skillDescriptions: [1] })).status, 422);
});

// ── writing ────────────────────────────────────────────────────────────────

Deno.test("control-plane API: the kernel target offers the tools in the order the kernel reads them, not the snapshot's", async () => {
  // Found on studygram's live rows (2026-12-09): a stored snapshot orders an agent's tools by name, and the kernel's
  // read returns them in the table's order. A compile that took the list from the snapshot offered the same tools in
  // a different order from the turn that runs on the tables.
  const { deps, memory } = world();
  const kernelOrder = ["zulu_tool", "alpha_tool", "mike_tool"];
  const toolRows = kernelOrder.map((tool_name, i) => ({ tool_name, enabled: true, scope: "self" as const, active_when: null, approval_mode: i === 1 ? ("off" as const) : null }));
  const rows = memory.resolved.get("counselor")!;
  memory.resolved.set("counselor", { ...rows, profile: { ...rows.profile, tools: toolRows.map(({ approval_mode: _approval, ...rest }) => ({ ...rest })) }, toolRows });
  // the stored snapshot holds the same tools by name
  const kept = memory.agents.get("counselor")!;
  kept.current = { ...kept.current, tools: [...toolRows].sort((a, b) => a.tool_name.localeCompare(b.tool_name)) };
  assert(JSON.stringify(kept.current.tools.map((t) => t.tool_name)) !== JSON.stringify(kernelOrder));

  const out = await json(await okGet(deps, "/control/v1/agents/counselor/resolved"));
  const bundle = out.bundle as { tools: { tool_name: string; approval_mode?: string | null }[] };
  assertEquals(bundle.tools.map((t) => t.tool_name), kernelOrder);
  // the report still speaks for each tool, and the approval mode is one the kernel reads from the tables
  assertEquals(out.report.counts.honoured + out.report.counts.approximated + out.report.counts.ignored, 33);
  assertEquals((out.report as CompileReport).fields.find((f) => f.field === "tools[].approvalMode")?.verdict, "approximated");
  // the other targets read the stored definition, where nothing is read from the tables: their order is the snapshot's
  const workspace = await json(await okGet(deps, "/control/v1/agents/counselor/resolved?target=workspace"));
  assertEquals((workspace.bundle as { systemPrompt: string }).systemPrompt.includes("zulu_tool"), false);
});

Deno.test("control-plane API: a save is one revision, and the rows are the definition's", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  definition.spec.identity.persona = "You are the evening counselor.";
  definition.spec.tools = definition.spec.tools.filter((t: { ref: string }) => t.ref !== "send_email");
  definition.spec.loop = { maxToolSteps: 9 };
  const saved = await call(deps, "PUT", "/control/v1/agents/counselor", definition, { "if-match": '"r1"' });
  assertEquals(saved.status, 200, await saved.clone().text());
  assertEquals(await json(saved), { slug: "counselor", revision: 2, created: false });
  assertEquals(saved.headers.get("etag"), '"r2"');
  const kept = memory.agents.get("counselor")!;
  assertEquals(kept.revision, 2);
  assertEquals(kept.current.profile.persona, "You are the evening counselor.");
  assertEquals(kept.current.tools.map((t) => t.tool_name), ["search_programs", "create_contact"]);
  assertEquals((kept.current.profile.loop_config as object), { maxToolSteps: 9 });
  assertEquals(kept.revisions.get(2)!.source, "api");
  assertEquals(kept.revisions.get(2)!.author, "auth-user-1");
  assertEquals(kept.revisions.get(2)!.snapshot, kept.current, "the revision is what was written");
  assertEquals(kept.revisions.size, 2, "one save, one revision");

  // the history and the read both moved
  assertEquals((await json(await call(deps, "GET", "/control/v1/revisions/counselor"))).revisions.map((r: { revision: number }) => r.revision), [1, 2]);
  assertEquals((await json(await okGet(deps))).definition.spec.identity.persona, "You are the evening counselor.");
});

Deno.test("control-plane API: a save prepared against an older revision is refused and writes nothing", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  assertEquals((await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "First." } } }, { "if-match": '"r1"' })).status, 200);
  const before = memory.calls.length;
  const stale = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "Second." } } }, { "if-match": '"r1"' });
  assertEquals(stale.status, 409);
  const error = (await json(stale)).error;
  assertEquals(error.code, "revision_conflict");
  assertStringIncludes(error.message, "at revision 2");
  assertStringIncludes(error.message, "prepared against 1");
  assertEquals(memory.calls.slice(before), ["saveAgent"]);
  assertEquals(memory.agents.get("counselor")!.current.profile.persona, "First.");
  assertEquals(memory.agents.get("counselor")!.revision, 2);

  // the definition's own revision is the expectation when there is no If-Match:
  // a definition read at revision 1 cannot overwrite revision 2 either
  const implicit = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "Third." } } });
  assertEquals(implicit.status, 409);
  // …and one that states no revision is written without a check, as the editor does today
  const unchecked = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, revision: null }, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "Fourth." } } });
  assertEquals(unchecked.status, 200);
  assertEquals((await json(unchecked)).revision, 3);
  // If-Match wins over the definition's revision
  const headerWins = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, revision: 1 } }, { "if-match": 'W/"r3"' });
  assertEquals(headerWins.status, 200, await headerWins.clone().text());
  assertEquals((await json(headerWins)).revision, 4);
  // a malformed If-Match is refused before anything is read
  const malformed = await call(deps, "PUT", "/control/v1/agents/counselor", definition, { "if-match": "1" });
  assertEquals(malformed.status, 422);
  assertEquals((await json(malformed)).error.issues[0].path, "If-Match");
});

Deno.test("control-plane API: nothing invalid is written, and every problem comes back with its path", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  const before = memory.calls.filter((c) => c === "saveAgent").length;

  // a secret, a wrong type and an unknown gate dimension, all at once
  const broken = structuredClone(definition);
  broken.spec.bindings.push({ kind: "some.surface", key: "", enabled: true, config: { "x-api-key": "sk-live" } });
  broken.spec.loop = { maxToolSteps: 1.5 };
  broken.spec.tools[0].activeWhen = { pages: ["/x"] };
  const refused = await call(deps, "PUT", "/control/v1/agents/counselor", broken);
  assertEquals(refused.status, 422);
  const error = (await json(refused)).error;
  assertEquals(error.code, "invalid");
  assertEquals(error.issues.map((i: { path: string }) => i.path).sort(), [
    "spec.bindings[0].config.x-api-key",
    "spec.loop.maxToolSteps",
    "spec.tools[0].activeWhen.pages",
  ]);
  assertStringIncludes(error.message, "nothing was written");

  // the definition must name the agent it was sent to
  const elsewhere = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, slug: "someone-else" } });
  assertEquals(elsewhere.status, 422);
  assertStringIncludes((await json(elsewhere)).error.message, 'names "someone-else" but was sent to "counselor"');

  // a body that is not a definition at all
  for (const [body, status, code] of [["not json", 400, "bad_request"], ["[1,2]", 400, "bad_request"], ["null", 400, "bad_request"], ['"x"', 400, "bad_request"]] as const) {
    const bad = await call(deps, "PUT", "/control/v1/agents/counselor", body);
    assertEquals(bad.status, status, body);
    assertEquals((await json(bad)).error.code, code, body);
  }
  const large = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, annotations: { padding: "x".repeat(1_000_001) } } });
  assertEquals(large.status, 413);

  assertEquals(memory.calls.filter((c) => c === "saveAgent").length, before, "the store was never asked to save");
  assertEquals(memory.agents.get("counselor")!.revision, 1);
});

Deno.test("control-plane API: a skill named by slug alone takes its id from the store, and an unknown slug writes nothing", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  const bySlug = structuredClone(definition);
  bySlug.spec.skills = [{ ref: { id: null, slug: "playbook" }, enabled: true }];

  // the store knows no skill of that slug: refused, by the grant it is in
  const unknown = await call(deps, "PUT", "/control/v1/agents/counselor", bySlug);
  assertEquals(unknown.status, 422);
  const error = (await json(unknown)).error;
  assertEquals(error.code, "invalid");
  assertStringIncludes(error.message, 'spec.skills[0] names a skill by a slug no skill has ("playbook")');
  assertEquals(memory.agents.get("counselor")!.revision, 1, "nothing was written");

  // it does now: the grant is written with the id, and both spellings stay in the definition
  memory.skills.set("playbook", "sk-playbook");
  const saved = await call(deps, "PUT", "/control/v1/agents/counselor", bySlug);
  assertEquals(saved.status, 200, await saved.clone().text());
  assertEquals(memory.agents.get("counselor")!.current.skills, [{ skill_id: "sk-playbook", enabled: true, active_when: null }]);
  assertEquals((await json(await okGet(deps))).definition.spec.skills, [{ ref: { id: "sk-playbook", slug: null }, enabled: true, activeWhen: null }]);
  assertEquals(bySlug.spec.skills[0].ref.id, null, "the definition that was sent is not changed");
});

Deno.test("control-plane API: a definition with warnings is saved, and the warnings come back", async () => {
  const { deps } = world();
  const { definition } = await json(await okGet(deps));
  const saved = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, loop: { maxToolSteps: 0 } } });
  assertEquals(saved.status, 200);
  const out = await json(saved);
  assertEquals(out.revision, 2);
  assertEquals(out.warnings.map((w: { path: string }) => w.path), ["spec.loop.maxToolSteps"]);
});

Deno.test("control-plane API: a new agent is created with one revision", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  const fresh = { ...definition, metadata: { ...definition.metadata, id: null, slug: "night-shift", name: "Night Shift", revision: null }, spec: { ...definition.spec, tools: [], skills: [], subAgents: [], externalTools: [], bindings: [] } };
  const created = await call(deps, "PUT", "/control/v1/agents/night-shift", fresh);
  assertEquals(created.status, 200, await created.clone().text());
  assertEquals(await json(created), { slug: "night-shift", revision: 1, created: true });
  assertEquals(memory.agents.get("night-shift")!.revision, 1);
  assertEquals(memory.agents.get("night-shift")!.revisions.get(1)!.source, "api");
  // but not when the caller believes it already exists
  const confused = await call(deps, "PUT", "/control/v1/agents/another", { ...fresh, metadata: { ...fresh.metadata, slug: "another", revision: 1 } });
  assertEquals(confused.status, 409);
  assertStringIncludes((await json(confused)).error.message, "does not exist yet");
});

Deno.test("control-plane API: an earlier revision is written back as a new one", async () => {
  const { deps, memory } = world();
  const { definition } = await json(await okGet(deps));
  const first = structuredClone(memory.agents.get("counselor")!.current);
  assertEquals((await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "Changed." } } })).status, 200);
  const rolled = await call(deps, "POST", "/control/v1/agents/counselor/rollback", { revision: 1 });
  assertEquals(rolled.status, 200, await rolled.clone().text());
  assertEquals(await json(rolled), { slug: "counselor", revision: 3, restoredFrom: 1 });
  assertEquals(memory.agents.get("counselor")!.current, first, "the rows are those of revision 1");
  assertEquals(memory.agents.get("counselor")!.revisions.size, 3, "the rollback did not erase history");
  assertEquals(memory.agents.get("counselor")!.current.profile.persona, "You are a counseling agent.");

  for (const bad of [{}, { revision: 0 }, { revision: 1.5 }, { revision: "1" }, { revision: 99 }]) {
    const response = await call(deps, "POST", "/control/v1/agents/counselor/rollback", bad);
    assertEquals(response.status, "revision" in bad && bad.revision === 99 ? 404 : 422, JSON.stringify(bad));
  }
});

Deno.test("control-plane API: the catalog is read and mirrored, and a key stays inside its consumer", async () => {
  const entry = { consumer: "frontbase", name: "pages_update", label: "Edit page", description: null, action: "write", scopes: ["all"], alwaysOn: false, meta: {} };
  const { deps, memory } = world();
  assertEquals((await json(await call(deps, "GET", "/control/v1/catalog"))).entries, []);
  const put = await call(deps, "PUT", "/control/v1/catalog", { entries: [entry, { ...entry, name: "pages_list", action: null }] });
  assertEquals(put.status, 200);
  assertEquals((await json(put)).count, 2);
  assertEquals((await json(await call(deps, "GET", "/control/v1/catalog"))).entries.map((e: { name: string }) => e.name), ["pages_update", "pages_list"]);
  assertEquals((await json(await call(deps, "GET", "/control/v1/catalog?consumer=crm"))).entries, []);
  // a mirrored entry replaces the one of the same name and leaves the rest
  assertEquals((await call(deps, "PUT", "/control/v1/catalog", { entries: [{ ...entry, label: "Edit a page" }] })).status, 200);
  assertEquals(memory.catalog.map((e) => [e.name, e.label]), [["pages_list", "Edit page"], ["pages_update", "Edit a page"]]);

  // invalid entries: nothing is written, and each problem says which entry
  const countBefore = memory.catalog.length;
  const bad = await call(deps, "PUT", "/control/v1/catalog", { entries: [{ ...entry, name: "" }, { ...entry, scopes: ["everywhere"] }] });
  assertEquals(bad.status, 422);
  assertEquals((await json(bad)).error.issues.map((i: { path: string }) => i.path), ["entries[0].name", "entries[1].scopes"]);
  assertEquals(memory.catalog.length, countBefore);
  for (const body of [{}, { entries: "x" }, { entries: [1] }]) {
    assertEquals((await call(deps, "PUT", "/control/v1/catalog", body)).status, 422, JSON.stringify(body));
  }

  // a consumer key writes only its own consumer's catalog
  const frontbase = world({ kind: "consumer", consumer: "frontbase", tenant: "study-in-usa", scopes: ["read", "write"] }, []);
  assertEquals((await call(frontbase.deps, "PUT", "/control/v1/catalog", { entries: [entry] })).status, 200);
  const foreign = await call(frontbase.deps, "PUT", "/control/v1/catalog", { entries: [{ ...entry, consumer: "crm" }] });
  assertEquals(foreign.status, 403);
  assertStringIncludes((await json(foreign)).error.message, 'cannot write the catalog of "crm"');
});

Deno.test("control-plane API: a key without the write scope changes nothing", async () => {
  const { deps, memory } = world(READER);
  const { definition } = await json(await okGet(deps));
  const refused = await call(deps, "PUT", "/control/v1/agents/counselor", { ...definition, spec: { ...definition.spec, identity: { ...definition.spec.identity, persona: "No." } } });
  assertEquals(refused.status, 403);
  assertEquals((await json(refused)).error.code, "not_permitted");
  assertEquals((await call(deps, "POST", "/control/v1/agents/counselor/rollback", { revision: 1 })).status, 403);
  assertEquals((await call(deps, "PUT", "/control/v1/catalog", { entries: [] })).status, 403);
  assertEquals(memory.agents.get("counselor")!.current.profile.persona, "You are a counseling agent.");

  // a writing key still cannot move an agent out of its scope
  const writer = world(WRITER);
  const moved = await call(writer.deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, consumer: "frontbase", tenant: "elsewhere" } });
  assertEquals(moved.status, 403);
  assertStringIncludes((await json(moved)).error.message, "This key writes agents of");
  // the same definition from a person is written as sent
  const person = world(USER);
  assertEquals((await call(person.deps, "PUT", "/control/v1/agents/counselor", { ...definition, metadata: { ...definition.metadata, consumer: "frontbase", tenant: "elsewhere" } })).status, 200);
  assertEquals(person.memory.agents.get("counselor")!.current.profile.tenant, "elsewhere");
});

// ── faults ──────────────────────────────────────────────────────────────────

Deno.test("control-plane API: a store that cannot answer is a 503, and a fault inside the router is a 500 that tells nothing", async () => {
  const { deps, memory } = world();
  memory.outage = "The database did not answer.";
  for (const [method, path] of [["GET", "/control/v1/agents"], ["GET", "/control/v1/agents/counselor"], ["GET", "/control/v1/revisions/counselor"], ["PUT", "/control/v1/catalog"], ["GET", "/control/v1/catalog"], ["GET", "/control/v1/agents/counselor/resolved"]] as const) {
    const response = await call(deps, method, path, method === "PUT" ? { entries: [] } : undefined);
    assertEquals(response.status, 503, path);
    const error = (await json(response)).error;
    assertEquals(error.code, "store_unavailable", path);
    assertEquals(error.message, "The database did not answer.");
    assertEquals(response.headers.get("access-control-allow-origin"), CORS["access-control-allow-origin"]);
  }
  memory.outage = undefined;

  // a store method that throws carries nothing of itself to the caller
  const { deps: hostile } = world();
  const secretFault = new Error("pg connection string postgres://user:password@db/example");
  hostile.store.saveAgent = () => Promise.reject(secretFault);
  const { definition } = await json(await okGet(hostile));
  const response = await call(hostile, "PUT", "/control/v1/agents/counselor", definition);
  assertEquals(response.status, 500);
  const text = await response.text();
  assertEquals((JSON.parse(text) as { error: { code: string } }).error.code, "internal");
  assertEquals(text.includes("password"), false, "the fault's own words stay in the log");
  assertEquals(text.includes("postgres://"), false);
  assertStringIncludes(text, "could not answer");
  // and the router keeps answering afterwards
  assertEquals((await call(hostile, "GET", "/control/v1/agents/counselor")).status, 200);
});

Deno.test("control-plane API: the router's own parts are portable", () => {
  // router.ts, types.ts, memory-store.ts and skills.ts take no dependency and
  // no runtime, so a host on any runtime can serve the control plane.
  // (supabase-store.ts takes no dependency either — its one import from
  // outside is a type — and has its own test.)
  const here = fromFileUrl(new URL(".", import.meta.url));
  const decoder = new TextDecoder();
  for (const name of ["router.ts", "types.ts", "memory-store.ts", "skills.ts"]) {
    const text = decoder.decode(Deno.readFileSync(join(here, name)));
    for (const pattern of [/\bDeno\./, /\bprocess\./, /\brequire\(/, /\bBuffer\./, /\bglobalThis\./, /\bimport\.meta\b/]) {
      assertEquals(pattern.test(text), false, `${name} uses ${pattern}`);
    }
    for (const match of text.matchAll(/from\s*["']([^"']+)["']/g)) {
      const specifier = match[1]!;
      assertEquals(specifier.startsWith("./") || specifier.startsWith("../control-plane/"), true, `${name} imports "${specifier}"`);
    }
  }
  assertEquals(relative(here, join(here, "..", "control-plane", "index.ts")).replaceAll("\\", "/"), "../control-plane/index.ts");
});
