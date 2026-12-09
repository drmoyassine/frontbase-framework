/**
 * Tests for control-plane/adapters/row-snapshot — nothing is lost going
 * rows → definition → rows.
 */
import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { definitionFromRowSnapshot, MODELLED_PROFILE_COLUMNS, parseRowSnapshot, rowSnapshotFromDefinition, type RowSnapshot } from "./row-snapshot.ts";
import { definitionFromStoreRows, storeRowSnapshot, storeRowsFromDefinition } from "./store-rows.ts";
import { emptyDefinition, type JsonObject } from "../types.ts";
import { parseAgentDefinition } from "../validate.ts";
import { BARE_ROWS, FULL_ROWS, HELPER_ID, HTTP_ID, MCP_ID, PROFILE_ROW, RESEARCH_ID } from "../testing/fixtures.ts";

/** The agent row without its embeds, nested tool rows or `updated_at`: what the trigger stores. */
const PROFILE: Record<string, unknown> = {};
for (const [key, value] of Object.entries(PROFILE_ROW)) {
  if (!["llm_account", "vision_llm_account", "fallback_llm_account", "tools", "updated_at"].includes(key)) PROFILE[key] = value;
}

const SNAPSHOT: RowSnapshot = {
  profile: PROFILE,
  tools: [
    { tool_name: "search_programs", enabled: true, scope: "all", active_when: null, approval_mode: null },
    { tool_name: "send_email", enabled: true, scope: "owned", active_when: { channels: ["whatsapp"] }, approval_mode: "smart" },
    { tool_name: "create_contact", enabled: false, scope: "self", active_when: null, approval_mode: "off" },
  ],
  skills: [
    { skill_id: "sk-playbook", enabled: true, active_when: { routes: ["/contacts"] } },
    { skill_id: "sk-notes", enabled: false, active_when: null },
  ],
  subagents: [
    { subagent_profile_id: RESEARCH_ID, enabled: true, description_override: null, deadline_ms: 120000, max_steps: 15 },
    { subagent_profile_id: HELPER_ID, enabled: false, description_override: "Later.", deadline_ms: null, max_steps: null },
  ],
  external_tools: [{ tool_id: MCP_ID, enabled: true }, { tool_id: HTTP_ID, enabled: false }],
  audiences: [{ kind: "contact_type", target: "Lead" }, { kind: "user", target: "auth-user-1" }],
  bindings: [{ kind: "frontbase.visitor", key: "", enabled: true, config: { runtime: "browser", instructions: "Ask about programs.", clock: true } }],
};

Deno.test("row-snapshot: snapshot → definition → snapshot gives the snapshot back", () => {
  const definition = definitionFromRowSnapshot(SNAPSHOT);
  assertEquals(rowSnapshotFromDefinition(definition), SNAPSHOT);
  // and through JSON, the way it travels
  assertEquals(JSON.parse(JSON.stringify(rowSnapshotFromDefinition(definition))), JSON.parse(JSON.stringify(SNAPSHOT)));
});

Deno.test("row-snapshot: the definition is one the validator accepts", () => {
  const parsed = parseAgentDefinition(definitionFromRowSnapshot(SNAPSHOT));
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  assertEquals(parsed.warnings, []);
  // and every modelled column landed where it belongs
  const d = parsed.value;
  assertEquals(d.metadata.id, PROFILE.id);
  assertEquals(d.spec.identity.businessContext, PROFILE.static_context);
  assertEquals(d.spec.model.fallbackAccount, PROFILE.fallback_llm_account_id);
  assertEquals(d.spec.tools[1], { ref: "send_email", enabled: true, scope: "owned", activeWhen: { channels: ["whatsapp"] }, approvalMode: "smart" });
  assertEquals(d.spec.skills[0], { ref: { id: "sk-playbook", slug: null }, enabled: true, activeWhen: { routes: ["/contacts"] } });
  assertEquals(d.spec.subAgents[1], { ref: HELPER_ID, enabled: false, descriptionOverride: "Later.", deadlineMs: null, maxSteps: null });
  assertEquals(d.spec.bindings[0]!.config, { runtime: "browser", instructions: "Ask about programs.", clock: true });
  assertEquals(d.metadata.consumer, "crm");
});

Deno.test("row-snapshot: the modelled-column list covers every column the agent table has", () => {
  // The real row has 29 columns. A column added to the table must be added
  // here too (or it will ride in annotations, which is safe but not modelled).
  assertEquals(MODELLED_PROFILE_COLUMNS.length, 29);
  for (const column of Object.keys(PROFILE)) assert(MODELLED_PROFILE_COLUMNS.includes(column), column);
});

Deno.test("row-snapshot: a column this version does not model is carried and comes back", () => {
  const later = { ...SNAPSHOT, profile: { ...SNAPSHOT.profile, some_future_column: { nested: [1, 2] } } };
  const definition = definitionFromRowSnapshot(later);
  assertEquals(definition.metadata.annotations.some_future_column, { nested: [1, 2] });
  assertEquals(rowSnapshotFromDefinition(definition), later);
});

Deno.test("row-snapshot: the SQLite twin's 1/0 booleans make the same definition, and come back as Postgres's", () => {
  const twin = JSON.parse(JSON.stringify(SNAPSHOT));
  for (const list of ["tools", "skills", "subagents", "external_tools", "bindings"]) {
    for (const row of twin[list]) if (typeof row.enabled === "boolean") row.enabled = row.enabled ? 1 : 0;
  }
  twin.profile.is_active = 1;
  twin.profile.passthrough_mode = 0;
  twin.profile.show_tool_calls = 1;
  // The link rows are typed and normalised; the profile row passes through raw,
  // and the definition reads 1/0 as true/false. Both shapes make one definition.
  const parsed = parseRowSnapshot(twin);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  assertEquals(parsed.value.tools[0]!.enabled, true);
  assertEquals(parsed.value.skills[1]!.enabled, false);
  assertEquals(definitionFromRowSnapshot(parsed.value), definitionFromRowSnapshot(SNAPSHOT));
  // A definition spells a boolean one way, so a twin snapshot is NOT byte-for-byte
  // lossless: storing it back gives Postgres's own booleans.
  assertEquals(rowSnapshotFromDefinition(definitionFromRowSnapshot(parsed.value)), SNAPSHOT);
  // while Postgres's own booleans parse too
  assertEquals(parseRowSnapshot(JSON.parse(JSON.stringify(SNAPSHOT))).value, SNAPSHOT);
});

Deno.test("row-snapshot: what the database allows is kept — a budget at or below zero, an empty list in a gate", () => {
  // `agent_profile_subagents.deadline_ms` has no CHECK and the engine reads
  // anything not above zero as "the runtime default"; a gate may hold an empty list.
  const odd: RowSnapshot = {
    ...SNAPSHOT,
    tools: [{ tool_name: "send_email", enabled: true, scope: "owned", active_when: { channels: [], routes: ["/contacts"] }, approval_mode: null }],
    subagents: [{ subagent_profile_id: RESEARCH_ID, enabled: true, description_override: null, deadline_ms: 0, max_steps: -1 }],
  };
  const parsed = parseRowSnapshot(odd);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  const definition = definitionFromRowSnapshot(parsed.value);
  assertEquals(definition.spec.subAgents[0], { ref: RESEARCH_ID, enabled: true, descriptionOverride: null, deadlineMs: 0, maxSteps: -1 });
  assertEquals(definition.spec.tools[0]!.activeWhen, { channels: [], routes: ["/contacts"] });
  assertEquals(rowSnapshotFromDefinition(definition), odd);
});

Deno.test("row-snapshot: a value that could not be carried unchanged is refused, not changed", () => {
  // Each of these used to be silently dropped or rewritten on the way to a definition.
  const refuse = (patch: Record<string, unknown>, expected: string[]) => {
    const parsed = parseRowSnapshot({ ...SNAPSHOT, profile: { ...SNAPSHOT.profile, ...patch } });
    assertEquals(parsed.ok, false, JSON.stringify(patch));
    if (parsed.ok) return;
    for (const path of expected) assert(parsed.issues.some((i) => i.path === path), `${path} missing from ${JSON.stringify(parsed.issues)}`);
  };
  refuse({ channels: ["app_chat", null] }, ["profile.channels[1]"]);
  refuse({ channels: "app_chat" }, ["profile.channels"]);
  refuse({ sort_order: 1.5 }, ["profile.sort_order"]);
  refuse({ daily_token_limit: 2 ** 53 }, ["profile.daily_token_limit"]);
  refuse({ org_id: "7" }, ["profile.org_id"]);
  refuse({ is_active: "true" }, ["profile.is_active"]);
  refuse({ passthrough_mode: null }, ["profile.passthrough_mode"]);
  refuse({ persona: 42 }, ["profile.persona"]);
  refuse({ context_config: [] }, ["profile.context_config"]);
  // and in the link rows
  const gate = parseRowSnapshot({ ...SNAPSHOT, tools: [{ ...SNAPSHOT.tools[0]!, active_when: { channels: [null] } }] });
  assertEquals(gate.ok, false);
  const config = parseRowSnapshot({ ...SNAPSHOT, bindings: [{ ...SNAPSHOT.bindings[0]!, config: ["browser"] }] });
  assertEquals(config.ok, false, "a binding's config is one object");
});

Deno.test("row-snapshot: a malformed snapshot is refused with every problem named", () => {
  const parsed = parseRowSnapshot({
    profile: { name: "x" },
    tools: [{ tool_name: "", enabled: true, scope: "everywhere", active_when: null, approval_mode: "sometimes" }],
    audiences: [{ kind: "everyone", target: 7 }],
    subagents: [{ subagent_profile_id: "s", enabled: true, description_override: null, deadline_ms: 1.5, max_steps: null }],
  });
  assertEquals(parsed.ok, false);
  if (parsed.ok) return;
  const paths = parsed.issues.map((i) => i.path).sort();
  for (const expected of ["profile.id", "profile.slug", "tools[0].tool_name", "tools[0].scope", "tools[0].approval_mode", "audiences[0].kind", "audiences[0].target", "subagents[0].deadline_ms"]) {
    assert(paths.includes(expected), `${expected} missing from ${JSON.stringify(paths)}`);
  }
});

Deno.test("row-snapshot: no object is shared between a snapshot and its definition", () => {
  // A definition handed to a compiler must not be able to change the revision
  // it was read from, and the other way round.
  const source = JSON.parse(JSON.stringify(SNAPSHOT)) as RowSnapshot;
  const definition = definitionFromRowSnapshot(source);
  definition.spec.prompt.contextConfig!.blocks![0]!.title = "edited in the definition";
  definition.spec.bindings[0]!.config.runtime = "docker";
  assertEquals(source.profile.context_config, SNAPSHOT.profile.context_config);
  assertEquals(source.bindings[0]!.config.runtime, "browser");
  const back = rowSnapshotFromDefinition(definition);
  (back.profile.context_config as { blocks: { title?: string }[] }).blocks[0]!.title = "edited in the snapshot";
  assertEquals(definition.spec.prompt.contextConfig!.blocks![0]!.title, "edited in the definition");
});

Deno.test("row-snapshot: the kernel's store rows map to the same columns", () => {
  const snapshot = storeRowSnapshot(FULL_ROWS);
  for (const [column, value] of Object.entries(PROFILE_ROW)) {
    if (["llm_account", "vision_llm_account", "fallback_llm_account", "tools", "updated_at"].includes(column)) continue;
    assertEquals(snapshot.profile[column], value, column);
  }
  assertEquals(Object.keys(snapshot.profile).length, 29);
  // the hydration's tool read leaves approval_mode out; the junction rows carry it
  assertEquals(snapshot.tools.map((t) => t.approval_mode), [null, null, null]);
  const withJunction = storeRowSnapshot({ ...FULL_ROWS, toolRows: SNAPSHOT.tools });
  assertEquals(withJunction.tools, SNAPSHOT.tools);
});

Deno.test("row-snapshot: a definition that names every skill by id stores as the rows it came from", () => {
  const withIds = definitionFromStoreRows({ ...FULL_ROWS, skillRows: SNAPSHOT.skills });
  assertEquals(rowSnapshotFromDefinition(withIds), storeRowSnapshot({ ...FULL_ROWS, skillRows: SNAPSHOT.skills }));
  assertEquals(rowSnapshotFromDefinition(withIds).skills, SNAPSHOT.skills);
  // and the minimal agent round-trips with nothing attached
  const bare = rowSnapshotFromDefinition(definitionFromStoreRows(BARE_ROWS));
  // This row was captured before the loop_config column existed (bundle 0020),
  // so it comes back with that one modelled column added, at its default.
  assertEquals(bare, { profile: { ...storeRowSnapshot(BARE_ROWS).profile, loop_config: {} }, tools: [], skills: [], subagents: [], external_tools: [], audiences: [], bindings: [] });
});

Deno.test("row-snapshot: loop settings come back key for key", () => {
  // The agent's loop settings are the column's own shape: an absent key is the
  // runtime's default, so nothing is filled in and nothing spelled out is dropped.
  assertEquals(SNAPSHOT.profile.loop_config, { maxToolSteps: 12 });
  const shapes: Record<string, unknown>[] = [{}, { maxToolSteps: 3 }, { maxToolSteps: 3, turnBudgetMs: null }, { toolCalling: "auto" }, { toolCalling: "text", maxToolSteps: 1, turnBudgetMs: 20000 }];
  for (const stored of shapes) {
    const snapshot: RowSnapshot = { ...SNAPSHOT, profile: { ...SNAPSHOT.profile, loop_config: stored as JsonObject } };
    const parsed = parseRowSnapshot(snapshot);
    assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
    assertEquals(parsed.value.profile.loop_config, stored, JSON.stringify(stored));
    const definition = definitionFromRowSnapshot(parsed.value);
    assertEquals(definition.spec.loop, stored, JSON.stringify(stored));
    assertEquals(rowSnapshotFromDefinition(definition).profile.loop_config, stored, JSON.stringify(stored));
  }
  // the column is an object
  for (const bad of [[], "x", 3, null]) {
    const parsed = parseRowSnapshot({ ...SNAPSHOT, profile: { ...SNAPSHOT.profile, loop_config: bad } });
    assertEquals(parsed.ok, false, JSON.stringify(bad));
    assertEquals(parsed.ok ? [] : parsed.issues.map((i) => i.path), ["profile.loop_config"], JSON.stringify(bad));
  }
});

Deno.test("row-snapshot: a skill named by slug alone cannot be written as a junction row, and says so", () => {
  // The kernel's skill read returns no id, so a definition built from store
  // rows alone names its skills by slug. The junction stores an id. Writing
  // "" there — what this used to do — lost the slug, and the rows read back
  // as a definition the validator refuses.
  const bySlug = definitionFromStoreRows(FULL_ROWS);
  assertEquals(bySlug.spec.skills.map((s) => s.ref.slug), ["counseling-playbook", "contact-notes", "escalation-policy"]);
  assertThrows(() => rowSnapshotFromDefinition(bySlug), Error, "name a skill by slug alone (counseling-playbook, contact-notes, escalation-policy)");
  assertThrows(() => rowSnapshotFromDefinition(bySlug), Error, "resolve the slug to the id before writing rows");
  // The store's own rows take such a definition by slug, and give the same definition back.
  const rows = storeRowsFromDefinition(bySlug);
  assertEquals(rows.skillRows, undefined);
  assertEquals(rows.skills.map((r) => (r.skill as { slug: string }).slug), ["counseling-playbook", "contact-notes", "escalation-policy"]);
  assertEquals(definitionFromStoreRows(rows).spec.skills, bySlug.spec.skills);
  assert(parseAgentDefinition(definitionFromStoreRows(rows)).ok);
  // …attached and enabled, which is what the store's read returns
  const disabled = definitionFromStoreRows(FULL_ROWS);
  disabled.spec.skills[0]!.enabled = false;
  assertEquals(definitionFromStoreRows(storeRowsFromDefinition(disabled)).spec.skills[0]!.enabled, true);
  // A mix of ids and bare slugs, or an id with no slug, can be given to neither read whole.
  const mixed = emptyDefinition({ slug: "mixed", name: "Mixed" });
  mixed.spec.skills = [
    { ref: { id: "sk-1", slug: "with-id" }, enabled: true, activeWhen: null },
    { ref: { id: null, slug: "by-slug" }, enabled: true, activeWhen: null },
  ];
  assertThrows(() => storeRowsFromDefinition(mixed), Error, "some skills by id and others by slug alone");
  assertThrows(() => storeRowsFromDefinition(definitionFromStoreRows({ ...FULL_ROWS, skillRows: SNAPSHOT.skills })), Error, "name a skill by id alone");
  // a slug and an id together go to both reads
  const both = emptyDefinition({ slug: "both", name: "Both" });
  both.spec.skills = [{ ref: { id: "sk-1", slug: "playbook" }, enabled: true, activeWhen: null }];
  const rowsBoth = storeRowsFromDefinition(both);
  assertEquals(rowsBoth.skillRows, [{ skill_id: "sk-1", enabled: true, active_when: null }]);
  assertEquals(rowsBoth.skills, [{ active_when: null, skill: { name: "playbook", slug: "playbook", description: null } }]);
  assertEquals(rowSnapshotFromDefinition(both).skills, [{ skill_id: "sk-1", enabled: true, active_when: null }]);
});

Deno.test("row-snapshot: an absent column takes its default; a present one of the wrong type is refused", () => {
  const minimal = parseRowSnapshot({
    profile: { id: "p", name: "P", slug: "p", persona: "" },
    tools: [{ tool_name: "t", enabled: true, active_when: null, approval_mode: null }],
    skills: [], subagents: [], external_tools: [], audiences: [], bindings: [{ kind: "k", enabled: true }],
  });
  assert(minimal.ok, JSON.stringify(minimal.ok ? [] : minimal.issues));
  assertEquals(minimal.value.tools[0]!.scope, "self");
  assertEquals(minimal.value.bindings[0], { kind: "k", key: "", config: {}, enabled: true });
  // `key`, `scope` and `enabled` are NOT NULL columns: a null is refused, never turned into a default
  const refused = (patch: Record<string, unknown>) => {
    const parsed = parseRowSnapshot({ ...SNAPSHOT, bindings: [{ ...SNAPSHOT.bindings[0]!, ...patch }] });
    assertEquals(parsed.ok, false, JSON.stringify(patch));
    return parsed.ok ? [] : parsed.issues.map((i) => `${i.path}: ${i.message}`);
  };
  assertEquals(refused({ key: 7 }), ["bindings[0].key: must be a string, or absent for \"\""]);
  assertEquals(refused({ key: null }), ["bindings[0].key: must be a string, or absent for \"\""]);
  assertEquals(refused({ enabled: null }), ["bindings[0].enabled: must be a boolean"]);
  assertEquals(refused({ enabled: "yes" }), ["bindings[0].enabled: must be a boolean"]);
  const tool = parseRowSnapshot({ ...SNAPSHOT, tools: [{ ...SNAPSHOT.tools[0]!, scope: null }] });
  assertEquals(tool.ok ? [] : tool.issues.map((i) => `${i.path}: ${i.message}`), ["tools[0].scope: must be one of self, owned, territory, all"]);
  // so are `channels` and a binding's `config`: absent takes the default, a null is refused rather than turned into one
  const nullChannels = parseRowSnapshot({ ...SNAPSHOT, profile: { ...SNAPSHOT.profile, channels: null } });
  assertEquals(nullChannels.ok ? [] : nullChannels.issues.map((i) => i.path), ["profile.channels"]);
  const nullConfig = parseRowSnapshot({ ...SNAPSHOT, bindings: [{ ...SNAPSHOT.bindings[0]!, config: null }] });
  assertEquals(nullConfig.ok ? [] : nullConfig.issues.map((i) => i.path), ["bindings[0].config"]);
  const arrayConfig = parseRowSnapshot({ ...SNAPSHOT, bindings: [{ ...SNAPSHOT.bindings[0]!, config: ["browser"] }] });
  assertEquals(arrayConfig.ok, false);
  // and the parsed snapshot is the holder's own
  const input = JSON.parse(JSON.stringify(SNAPSHOT));
  const parsed = parseRowSnapshot(input);
  assert(parsed.ok);
  input.profile.persona = "edited afterwards";
  input.bindings[0].config.runtime = "docker";
  assertEquals(parsed.value.profile.persona, SNAPSHOT.profile.persona);
  assertEquals(parsed.value.bindings[0]!.config.runtime, "browser");
});
