/**
 * Tests for control-plane/validate — a definition is checked completely, and
 * the rules that are not obvious from the type hold.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { API_VERSION, emptyDefinition, type AgentDefinition, type ToolCatalogEntry, type ValidationResult } from "./types.ts";
import {
  findSecrets,
  isJsonObject,
  isSecretKey,
  MAX_JSON_DEPTH,
  parseAgentDefinition,
  parseToolCatalogEntry,
} from "./validate.ts";
import { definitionFromRowSnapshot, parseRowSnapshot, type RowSnapshot } from "./adapters/row-snapshot.ts";
import { parseFrontbaseVisitorProfile, parseFrontbaseWorkspaceDraft } from "./adapters/frontbase.ts";

/** A definition that passes, with a little of everything. */
function valid(): AgentDefinition {
  const def = emptyDefinition({ slug: "counselor", name: "Counselor", consumer: "crm" });
  def.metadata.id = "22222222-2222-4222-8222-222222222222";
  def.metadata.revision = 3;
  def.spec.identity = { persona: "You counsel.", objectives: "Be brief.", guardrails: "Never invent a fee.", businessContext: "" };
  def.spec.prompt.contextConfig = { use_raw_template: false, blocks: [{ id: "caller", type: "caller", enabled: true, fields: ["full_name"] }] };
  def.spec.model.account = "acct-1";
  def.spec.model.generation.temperature = 0.3;
  def.spec.tools = [
    { ref: "search_programs", enabled: true, scope: "all", activeWhen: null, approvalMode: null },
    { ref: "send_email", enabled: true, scope: "owned", activeWhen: { channels: ["email"] }, approvalMode: "smart" },
  ];
  def.spec.skills = [{ ref: { id: "sk-1", slug: "playbook" }, enabled: true, activeWhen: { routes: ["/contacts"] } }];
  def.spec.subAgents = [{ ref: "sub-1", enabled: true, descriptionOverride: null, deadlineMs: 30000, maxSteps: 10 }];
  def.spec.externalTools = [{ ref: "ext-1", enabled: true }];
  def.spec.channels = ["whatsapp"];
  def.spec.audiences = [{ kind: "contact_type", target: "Lead" }, { kind: "user", target: "u-1" }];
  def.spec.bindings = [
    { kind: "frontbase.visitor", key: "", enabled: true, config: { runtime: "docker", instructions: "Ask away.", clock: true } },
    { kind: "frontbase.workflow-node", key: "new-inquiry", enabled: true, config: { baseUrl: "https://turn.example.test", agentSlug: "counselor", apiKeySecretName: "TURN_KEY" } },
    { kind: "some.other.surface", key: "", enabled: false, config: { whatever: { nested: [1, 2] } } },
  ];
  return def;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function issuesOf(input: unknown): string[] {
  const parsed = parseAgentDefinition(input);
  assertEquals(parsed.ok, false, `expected rejection, got ${JSON.stringify(parsed.ok ? parsed.warnings : parsed.issues)}`);
  if (parsed.ok) throw new Error("unreachable");
  return parsed.issues.map((i) => `${i.path}: ${i.message}`);
}

function warningPaths(input: unknown): string[] {
  const parsed = parseAgentDefinition(input);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  return parsed.warnings.map((w) => w.path);
}

/** Passes, and has nothing to warn about — both asserted. An empty list of warnings proves nothing on a refusal. */
function acceptsQuietly(input: unknown): void {
  const parsed = parseAgentDefinition(input);
  assert(parsed.ok, `expected acceptance, got ${JSON.stringify(parsed.ok ? [] : parsed.issues)}`);
  assertEquals(parsed.warnings, []);
}

function expectOne(result: ValidationResult<unknown>, path: string, message: string): void {
  assertEquals(result.ok, false, `${path}: expected a refusal`);
  assertEquals(result.ok ? [] : result.issues, [{ path, message }]);
}

Deno.test("validate: a complete definition passes with no warnings, and comes back normalised", () => {
  const parsed = parseAgentDefinition(clone(valid()));
  assert(parsed.ok);
  assertEquals(parsed.warnings, []);
  assertEquals(parsed.value, valid());
  // the one field a caller may omit is filled in
  const bare = clone(valid()) as { metadata: Record<string, unknown> };
  delete bare.metadata.annotations;
  const filled = parseAgentDefinition(bare);
  assert(filled.ok);
  assertEquals(filled.value.metadata.annotations, {});
  // nothing stored is lost on the way through
  assertEquals(JSON.parse(JSON.stringify(filled.value.spec)), valid().spec);
});

Deno.test("validate: the envelope", () => {
  for (const bad of [null, "x", 42, [], undefined, true]) {
    assertEquals(parseAgentDefinition(bad).ok, false, String(bad));
  }
  assertEquals(issuesOf({ ...valid(), apiVersion: "agent.frontbase.dev/v2" }), ['apiVersion: must be "agent.frontbase.dev/v1" (got "agent.frontbase.dev/v2")']);
  assertEquals(issuesOf({ ...valid(), kind: "Prompt" }), ['kind: must be "Agent"']);
  // a value with no short description is named by its kind, not printed
  assertEquals(issuesOf({ ...valid(), apiVersion: "v2".repeat(40) }).length, 1);
  assert(issuesOf({ ...valid(), apiVersion: "v2".repeat(40) })[0]!.includes("…"));
  assertEquals(API_VERSION, "agent.frontbase.dev/v1");
});

/** A definition with its types taken off, so invalid values can be written into it. */
type Loose = { metadata: Record<string, unknown>; spec: any };
// deno-lint-ignore no-explicit-any
function loose(): Loose {
  return clone(valid()) as unknown as Loose;
}

Deno.test("validate: every problem at once, each with its path", () => {
  const def = loose();
  def.metadata.slug = "Not A Slug";
  def.metadata.revision = 0;
  def.spec.identity.persona = 5;
  def.spec.tools[1].scope = "everything";
  def.spec.tools[1].approvalMode = "sometimes";
  def.spec.skills[0].activeWhen = { pages: ["/x"] };
  def.spec.model.limits = { dailyTurns: 1.5 };
  def.spec.audiences[0].kind = "everyone";
  def.spec.bindings[0].config.runtime = "satellite";
  const paths = issuesOf(def);
  for (const expected of [
    "metadata.slug: may not hold whitespace, a control character, or any of / \\ ? # % < > \" { } | ^ ` [ ] (found \" \")",
    "metadata.revision: must be a whole number above zero, or null",
    "spec.identity.persona: must be a string",
    "spec.tools[1].scope: must be one of self, owned, territory, all",
    "spec.tools[1].approvalMode: must be one of off, always, smart, or null",
    "spec.skills[0].activeWhen.pages: is not a gate dimension; a gate has entityTypes, routes and channels only",
    "spec.model.limits.dailyTurns: must be a whole number above zero, or null",
    "spec.audiences[0].kind: must be one of contact_type, role, capability, user",
    "spec.bindings[0].config.runtime: must be one of browser, docker",
  ]) {
    assertEquals(paths.includes(expected), true, `${expected}\n  got: ${JSON.stringify(paths, null, 1)}`);
  }
  // and the result is a refusal, not a half definition
  assertEquals(parseAgentDefinition(def).value, null);
  // one problem is reported once
  const once = loose();
  once.spec.channels = "whatsapp";
  assertEquals(issuesOf(once), ["spec.channels: must be an array of strings"]);
});

Deno.test("validate: a wrong type is refused; a value a store holds is taken, with a warning", () => {
  // A generation parameter out of range is not a structural fault: frontbase
  // stores `max_tokens: 0` and `top_p: 0` as written, and a definition read
  // back from there must validate.
  const odd = loose();
  odd.spec.model.generation.temperature = 3;
  odd.spec.model.generation.topP = 0;
  odd.spec.model.generation.maxOutputTokens = 0;
  const parsed = parseAgentDefinition(odd);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  assertEquals(parsed.value.spec.model.generation, { temperature: 3, topP: 0, maxOutputTokens: 0, reasoningEffort: null });
  assertEquals(parsed.warnings.map((w) => w.path).sort(), [
    "spec.model.generation.maxOutputTokens",
    "spec.model.generation.temperature",
    "spec.model.generation.topP",
  ]);
  // a string where a number belongs is refused
  const stringly = loose();
  stringly.spec.model.generation.temperature = "0.4";
  assertEquals(issuesOf(stringly), ["spec.model.generation.temperature: must be a number or null"]);
  const infinite = loose();
  infinite.spec.model.generation.topP = Infinity;
  assert(issuesOf(infinite).includes("spec.model.generation.topP: is not a finite number; a definition is JSON"));
  // a sub-agent budget has no rule in the database: anything not above zero means the runtime default
  const zero = loose();
  zero.spec.subAgents[0].deadlineMs = 0;
  zero.spec.subAgents[0].maxSteps = -1;
  const budgets = parseAgentDefinition(zero);
  assert(budgets.ok);
  assertEquals(budgets.value.spec.subAgents[0], { ref: "sub-1", enabled: true, descriptionOverride: null, deadlineMs: 0, maxSteps: -1 });
  assertEquals(budgets.warnings.map((w) => w.path), ["spec.subAgents[0].deadlineMs", "spec.subAgents[0].maxSteps"]);
  assert(budgets.warnings[0]!.message.includes("uses its default deadline"));
  const fraction = loose();
  fraction.spec.subAgents[0].deadlineMs = 1.5;
  assertEquals(issuesOf(fraction), ["spec.subAgents[0].deadlineMs: must be a whole number or null"]);
  // a daily limit is null or above zero: that is the column's own CHECK (agent_profiles_daily_turn_limit_check)
  const zeroLimit = loose();
  zeroLimit.spec.model.limits = { dailyTurns: 0, dailyTokens: null };
  assertEquals(issuesOf(zeroLimit), ["spec.model.limits.dailyTurns: must be a whole number above zero, or null"]);
  // an agent is not its own sub-agent: also the table's CHECK (agent_profile_subagents_check)
  const itself = loose();
  itself.spec.subAgents.push({ ref: "22222222-2222-4222-8222-222222222222", enabled: true });
  assertEquals(issuesOf(itself), ["spec.subAgents[1].ref: is this agent itself: an agent cannot be its own sub-agent"]);
  const twin = loose();
  twin.spec.subAgents.push({ ref: "33333333-3333-4333-8333-333333333333", enabled: true });
  acceptsQuietly(twin);
});

Deno.test("validate: nothing the agent tables can hold is refused for its shape", () => {
  // The agent tables carry no CHECK constraints and their text columns are
  // unbounded. A definition read back from a stored row has to validate,
  // whatever an editor once wrote there.
  const stored = loose();
  stored.metadata.name = "n".repeat(5000);
  stored.spec.behavior.toolDescription = "d".repeat(9000);
  stored.spec.behavior.toolLabel = "l".repeat(9000);
  stored.spec.subAgents[0].descriptionOverride = "o".repeat(9000);
  stored.spec.identity.guardrails = "g".repeat(4000);
  stored.spec.channels = ["app_chat", "", "whatsapp_shadow_customer"];
  stored.spec.tools[1].activeWhen = { channels: [], routes: ["/contacts"] };
  stored.spec.audiences = [{ kind: "role", target: "" }];
  stored.spec.prompt.contextConfig = {};
  acceptsQuietly(stored);
  // a slug that is merely unusual validates, with a warning: it still has to travel in a URL
  const oddSlug = loose();
  oddSlug.metadata.slug = "Counselor_Agent";
  oddSlug.metadata.consumer = "Studygram";
  assertEquals(warningPaths(oddSlug), ["metadata.slug", "metadata.consumer"]);
  // an identifier that cannot travel unencoded is refused
  for (const slug of ["a/b", "a?b", "a#b", "a%b", "a\\b", "a\tb", "a\x01b", "a\x7fb", "a<b", "a>b", 'a"b', "a{b", "a}b", "a|b", "a^b", "a`b", "a[b", "a]b", ".", ".."]) {
    assertEquals(issuesOf({ ...clone(valid()), metadata: { ...clone(valid()).metadata, slug } }).length, 1, JSON.stringify(slug));
  }
  // a config the engine's prompt builder runs is valid, however little it holds
  const sparse = loose();
  sparse.spec.prompt.contextConfig = { blocks: [{ type: "custom", content: "Policies." }, "not a block"] };
  assertEquals(issuesOf(sparse), ["spec.prompt.contextConfig.blocks[1]: must be an object"]);
  sparse.spec.prompt.contextConfig = { blocks: [{ type: "custom", content: "Policies." }] };
  acceptsQuietly(sparse);
  // …but one it would trip over on every turn is refused
  const tripping = loose();
  tripping.spec.prompt.contextConfig = { blocks: { not: "an array" } };
  assertEquals(issuesOf(tripping), ["spec.prompt.contextConfig.blocks: must be an array of blocks; the engine iterates it on every turn"]);
});

Deno.test("validate: a grant says whether it is enabled — an omitted flag is an error, not 'disabled'", () => {
  // Before this rule a grant without `enabled` was accepted and then read as
  // disabled by the compilers: an editor that forgot the flag silently
  // switched the tool off.
  assertEquals(issuesOf({ ...clone(valid()), spec: { ...clone(valid()).spec, tools: [{ ref: "search_programs", scope: "all" }] } }), [
    "spec.tools[0].enabled: must be a boolean (true or false)",
  ]);
  for (const [list, path] of [["skills", "spec.skills[0].enabled"], ["subAgents", "spec.subAgents[0].enabled"], ["externalTools", "spec.externalTools[0].enabled"], ["bindings", "spec.bindings[0].enabled"]] as const) {
    const def = loose();
    delete def.spec[list][0].enabled;
    assertEquals(issuesOf(def), [`${path}: must be a boolean (true or false)`], list);
  }
  // the omitted optional fields are the ones with a meaning, not a default to forget
  const minimal = loose();
  minimal.spec.tools = [{ ref: "search_programs", enabled: true }];
  const parsed = parseAgentDefinition(minimal);
  assert(parsed.ok);
  assertEquals(parsed.value.spec.tools, [{ ref: "search_programs", enabled: true }]);
});

Deno.test("validate: the value returned matches its type at runtime", () => {
  // Everything a type requires is present, whatever the caller left out.
  const def = loose();
  delete def.metadata.consumer;
  delete def.metadata.tenant;
  delete def.metadata.revision;
  delete def.metadata.isActive;
  delete def.metadata.createdAt;
  delete def.metadata.orgId;
  delete def.spec.behavior.sortOrder;
  delete def.spec.behavior.passthroughMode;
  delete def.spec.behavior.showToolCalls;
  delete def.spec.behavior.toolLabel;
  delete def.spec.model.account;
  delete def.spec.model.fallbackAccount;
  delete def.spec.model.limits;
  delete def.spec.model.generation;
  delete def.spec.prompt.template;
  def.spec.bindings[2] = { kind: "some.other.surface", enabled: false };
  const parsed = parseAgentDefinition(def);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  const value = parsed.value;
  assertEquals(value.metadata, { ...clone(valid()).metadata, tenant: null, revision: null, isActive: true, createdAt: null, orgId: null, consumer: "crm" });
  assertEquals(value.spec.behavior.sortOrder, 100);
  assertEquals(value.spec.behavior.passthroughMode, false);
  assertEquals(value.spec.behavior.showToolCalls, true);
  assertEquals(value.spec.behavior.toolLabel, null);
  assertEquals(value.spec.model.account, null);
  assertEquals(value.spec.model.fallbackAccount, null);
  assertEquals(value.spec.model.limits, { dailyTurns: null, dailyTokens: null });
  assertEquals(value.spec.model.generation, { temperature: null, topP: null, maxOutputTokens: null, reasoningEffort: null });
  assertEquals(value.spec.prompt.template, null);
  assertEquals(value.spec.bindings[2], { kind: "some.other.surface", enabled: false, key: "", config: {} }, "a binding's key is a string and its config an object, never absent");
  // a stated empty value is not replaced by a default
  const explicit = parseAgentDefinition({ ...clone(valid()), metadata: { ...clone(valid()).metadata, isActive: false, revision: null } });
  assertEquals(explicit.ok && explicit.value.metadata.isActive, false);
  // and validating the value again changes nothing
  const again = parseAgentDefinition(value);
  assert(again.ok);
  assertEquals(again.value, value);
  assertEquals(again.warnings, parsed.warnings);
});

Deno.test("validate: a binding's key is a string — absent means \"\", null is refused", () => {
  // The column is `text NOT NULL`: a null cannot be stored, and the adapters
  // used to write one for a binding that validated.
  const absent = loose();
  delete absent.spec.bindings[2].key;
  const parsed = parseAgentDefinition(absent);
  assert(parsed.ok);
  assertEquals(parsed.value.spec.bindings[2]!.key, "");
  expectOne(parseAgentDefinition({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", key: null, enabled: true, config: {} }] } }), "spec.bindings[0].key", "must be a string");
  expectOne(parseAgentDefinition({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", key: 7, enabled: true, config: {} }] } }), "spec.bindings[0].key", "must be a string");
});

Deno.test("validate: the value shares nothing with the input", () => {
  // A definition handed to a compiler must not change when the caller's object does.
  const input = clone(valid());
  const parsed = parseAgentDefinition(input);
  assert(parsed.ok);
  input.spec.tools[0].ref = "edited afterwards";
  (input.spec.bindings[2]!.config.whatever as { nested: number[] }).nested.push(99);
  input.spec.prompt.contextConfig!.blocks![0]!.fields!.push("edited");
  input.metadata.annotations = { edited: true };
  assertEquals(parsed.value.spec.tools[0].ref, "search_programs");
  assertEquals((parsed.value.spec.bindings[2]!.config.whatever as { nested: number[] }).nested, [1, 2]);
  assertEquals(parsed.value.spec.prompt.contextConfig!.blocks![0]!.fields, ["full_name"]);
  assertEquals(parsed.value.metadata.annotations, {});
  // …and the other way round
  parsed.value.spec.channels.push("edited");
  assertEquals(input.spec.channels, ["whatsapp"]);
});

Deno.test("validate: the document is JSON — anything else is refused by path, never thrown", () => {
  // A deeply nested body used to overflow the stack inside the validator.
  const deep = JSON.parse('{"a":'.repeat(20000) + "1" + "}".repeat(20000));
  // (an exception out of the validator would fail this test by itself)
  const refusal = parseAgentDefinition({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", enabled: true, config: deep }] } });
  assertEquals(refusal.ok, false);
  assert(refusal.ok ? false : refusal.issues[0]!.message.startsWith("is nested more than"));
  assertEquals(MAX_JSON_DEPTH, 64);
  // nesting inside the bound passes, and the value comes back whole
  const fifty = JSON.parse('{"a":'.repeat(50) + "1" + "}".repeat(50));
  const deepOk = parseAgentDefinition({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", enabled: true, config: fifty }] } });
  assertEquals(deepOk.ok, true, JSON.stringify(deepOk.ok ? [] : deepOk.issues));
  assertEquals(JSON.stringify(deepOk.ok ? deepOk.value.spec.bindings[0]!.config : null), JSON.stringify(fifty));

  // values no JSON document can hold
  const at = (value: unknown) => issuesOf({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", enabled: true, config: { x: value } }] } });
  assertEquals(at(() => 1), ["spec.bindings[0].config.x: is a function; a definition is JSON and cannot hold one"]);
  assertEquals(at(Symbol("s")), ["spec.bindings[0].config.x: is a symbol; a definition is JSON and cannot hold one"]);
  assertEquals(at(10n), ["spec.bindings[0].config.x: is a bigint; a definition is JSON and cannot hold one"]);
  assertEquals(at(NaN), ["spec.bindings[0].config.x: is not a finite number; a definition is JSON"]);
  assertEquals(at([1, [2, { three: new Date(0) }]]), ["spec.bindings[0].config.x[1][1].three: must be a plain object; a definition is JSON"]);
  assert(parseAgentDefinition({ ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", enabled: true, config: { x: [undefined, null, false, 0, ""] } }] } }).ok);

  // a cycle cannot be walked forever
  const cyclic: Record<string, unknown> = { name: "c" };
  cyclic.self = cyclic;
  const cyc = loose();
  cyc.spec.bindings[2].config = { loop: cyclic };
  const cycParsed = parseAgentDefinition(cyc);
  assertEquals(cycParsed.ok, false);
  assert(cycParsed.ok ? "" : cycParsed.issues.some((i) => i.message.includes("nested more than")));

  // no text column can hold a NUL
  const nul = loose();
  nul.spec.identity.persona = "You counsel.\u0000";
  nul.spec.bindings[2].key = "a\u0000b";
  const nulParsed = parseAgentDefinition(nul);
  // both are named, in document order
  assertEquals(nulParsed.ok ? [] : nulParsed.issues.map((i) => i.path), ["spec.identity.persona", "spec.bindings[2].key"]);
  assertEquals(nulParsed.ok ? "" : nulParsed.issues[0]!.message, "holds a NUL character, which no text column can store");
});

Deno.test("validate: a key named __proto__ is refused, and no holder is changed by one", () => {
  // `JSON.parse` keeps `__proto__` as an own key. A holder that assigns keys
  // would then change its own prototype, and whatever sat beside the key
  // would be lost. The validator refuses the key by its path.
  const def = clone(valid());
  Object.defineProperty(def.spec.bindings[2].config, "__proto__", { value: { apiKey: "sk-live" }, enumerable: true, configurable: true, writable: true });
  def.spec.bindings[2].config.beside = 2;
  const parsed = parseAgentDefinition(def);
  assertEquals(parsed.ok, false);
  // The walk stops at the refused key, so what it holds is not also read.
  assertEquals(parsed.ok ? [] : parsed.issues.map((i) => `${i.path}: ${i.message}`), [
    "spec.bindings[2].config.__proto__: cannot be a key: a holder that assigns keys would change its own prototype instead of storing it",
  ]);
  const annotated = clone(valid());
  Object.defineProperty(annotated.metadata, "annotations", { value: JSON.parse('{"__proto__":{"x":1},"kept":2}'), enumerable: true });
  const refusal = parseAgentDefinition(annotated);
  assertEquals(refusal.ok ? [] : refusal.issues.map((i) => i.path), ["metadata.annotations.__proto__"]);
});

Deno.test("validate: a visitor binding with no config is refused, and any other binding gets an empty one", () => {
  // The embed has to know where it runs. Before this rule a visitor binding
  // with no `config` validated and then crashed the visitor compiler.
  const silent = loose();
  silent.spec.bindings[0] = { kind: "frontbase.visitor", enabled: true, config: { instructions: "x" } };
  assertEquals(issuesOf(silent), ["spec.bindings[0].config.runtime: is required: the embed needs to know where it runs (browser or docker)"]);
  const nullConfig = loose();
  nullConfig.spec.bindings[0].config = null;
  assertEquals(issuesOf(nullConfig), ["spec.bindings[0].config.runtime: is required: the embed needs to know where it runs (browser or docker)"]);
  // whitespace is not an instruction
  const blank = loose();
  blank.spec.bindings[0].config.instructions = "   ";
  const warned = parseAgentDefinition(blank);
  assert(warned.ok);
  assertEquals(warned.warnings.map((w) => w.path), ["spec.bindings[0].config.instructions"]);
  // a binding's config is a single object
  const list = loose();
  list.spec.bindings[0].config = ["browser"];
  assertEquals(issuesOf(list), ["spec.bindings[0].config: must be an object"]);
  // a public name is a name; blank is none
  const nameless = loose();
  nameless.spec.bindings[0].config.name = "   ";
  assertEquals(issuesOf(nameless), ["spec.bindings[0].config.name: must be a non-blank string"]);
});

Deno.test("validate: malformed values are refused, never thrown", () => {
  // a bigint cannot be serialised; it used to throw a TypeError out of the validator
  assertEquals(issuesOf({ ...clone(valid()), apiVersion: 10n }), [
    'apiVersion: is a bigint; a definition is JSON and cannot hold one',
    'apiVersion: must be "agent.frontbase.dev/v1" (got 10n)',
  ]);
  // a context block lists its fields by name
  const fields = loose();
  fields.spec.prompt.contextConfig.blocks[0].fields = [1, 2, null];
  assertEquals(issuesOf(fields), ["spec.prompt.contextConfig.blocks[0].fields[0]: must be a non-empty string", "spec.prompt.contextConfig.blocks[0].fields[1]: must be a non-empty string", "spec.prompt.contextConfig.blocks[0].fields[2]: must be a non-empty string"]);
  // only a plain object is an object
  assertEquals(isJsonObject(new Date()), false);
  assertEquals(isJsonObject([]), false);
  assertEquals(isJsonObject(Object.create(null)), true);
  assertEquals(isJsonObject(Object.assign({}, { x: 1 }, {})), true);
  const replaced = Object.create({ injected: true });
  replaced.own = 1;
  assertEquals(isJsonObject(replaced), false, "an object whose prototype was changed is not a plain object");
  const exotic = { ...clone(valid()), spec: { ...clone(valid()).spec, prompt: { template: null, contextConfig: new Date(0) } } };
  // said twice — once by the JSON walk, once by the field — and never thrown
  assertEquals(issuesOf(exotic), [
    "spec.prompt.contextConfig: must be a plain object; a definition is JSON",
    "spec.prompt.contextConfig: must be an object or null",
  ]);
});

Deno.test("validate: two bindings are the same binding only when both kind and key are", () => {
  // The pair is compared as a pair, so two bindings of one kind with different keys are two.
  const pair = clone(valid());
  pair.spec.bindings.push({ kind: "frontbase.visitor", key: "site", enabled: true, config: { runtime: "browser", instructions: "x" } });
  pair.spec.bindings.push({ kind: "frontbase.visitor", key: "other", enabled: true, config: { runtime: "browser", instructions: "y" } });
  assertEquals(parseAgentDefinition(pair).ok, true);
  const again = clone(valid());
  again.spec.bindings.push({ kind: "frontbase.visitor", key: "site", enabled: true, config: { runtime: "browser", instructions: "x" } });
  again.spec.bindings.push({ kind: "frontbase.visitor", key: "site", enabled: false, config: { runtime: "browser", instructions: "y" } });
  assertEquals(issuesOf(again), ["spec.bindings[4]: repeats the binding (frontbase.visitor, site)"]);
  // and no key is the same as "" only
  const blank = clone(valid());
  blank.spec.bindings.push({ kind: "frontbase.visitor", key: "", enabled: false, config: { runtime: "browser" } });
  assertEquals(issuesOf(blank), ["spec.bindings[3]: repeats the binding (frontbase.visitor, )"]);
});

Deno.test("validate: an empty list in a gate is kept as stored", () => {
  // The database holds `{channels: []}`; the definition says the same, so the
  // round trip gives the snapshot back. The gate means "always active" either way.
  const def = loose();
  def.spec.tools[0].activeWhen = { channels: [], routes: [] };
  const parsed = parseAgentDefinition(def);
  assert(parsed.ok);
  assertEquals(parsed.value.spec.tools[0].activeWhen, { channels: [], routes: [] });
  // a list of something else is not a gate
  const junk = loose();
  junk.spec.tools[0].activeWhen = { channels: [null] };
  assertEquals(issuesOf(junk), ["spec.tools[0].activeWhen.channels[0]: must be a string"]);
});

Deno.test("validate: a missing section is one error for it, not a crash", () => {
  const def: Record<string, unknown> = { ...clone(valid()) };
  delete def.spec;
  assertEquals(issuesOf(def), ["spec: must be an object"]);
  assertEquals(issuesOf({ ...clone(valid()), spec: "text" }), ["spec: must be an object"]);
  assertEquals(issuesOf({ ...clone(valid()), metadata: null }), ["metadata: must be an object"]);
  // an empty spec names each missing section and each missing list, once
  const emptySpec = { ...clone(valid()), spec: {} };
  const paths = issuesOf(emptySpec);
  for (const section of ["identity", "prompt", "model", "behavior"]) {
    assertEquals(paths.filter((p) => p === `spec.${section}: must be an object`).length, 1, section);
  }
  for (const list of ["tools", "skills", "subAgents", "externalTools", "bindings", "audiences"]) {
    assertEquals(paths.filter((p) => p === `spec.${list}: must be an array`).length, 1, list);
  }
  assertEquals(paths.includes("spec.channels: must be an array of strings"), true);
  // a section that is missing is not also reported piece by piece
  assertEquals(paths.some((p) => p.startsWith("spec.model.limits")), false);
  // the least a caller may send: the envelope and an identity
  const least = parseAgentDefinition({
    apiVersion: "agent.frontbase.dev/v1",
    kind: "Agent",
    metadata: { slug: "least", name: "Least" },
    spec: {
      identity: { persona: "You help.", objectives: "", guardrails: "", businessContext: "" },
      prompt: {}, model: {}, behavior: {}, channels: [], audiences: [], tools: [], skills: [], subAgents: [], externalTools: [], bindings: [],
    },
  });
  assert(least.ok, JSON.stringify(least.ok ? [] : least.issues));
  assertEquals(least.value.metadata.consumer, "crm");
});

Deno.test("validate: nothing is granted twice", () => {
  const dupTool = clone(valid());
  dupTool.spec.tools.push({ ...dupTool.spec.tools[0] });
  assertEquals(issuesOf(dupTool), ["spec.tools[2]: grants the tool search_programs twice"]);

  const dupSkillById = clone(valid());
  dupSkillById.spec.skills.push({ ref: { id: "sk-1", slug: "other" }, enabled: false, activeWhen: null });
  assertEquals(issuesOf(dupSkillById), ["spec.skills[1]: grants the skill id:sk-1 twice"]);

  const dupSkillBySlug = clone(valid());
  dupSkillBySlug.spec.skills.push({ ref: { id: "sk-9", slug: "playbook" }, enabled: false, activeWhen: null });
  // matched by slug only when the row has no id; two ids are two grants
  assertEquals(parseAgentDefinition(dupSkillBySlug).ok, true);

  const noRef = clone(valid());
  noRef.spec.skills.push({ ref: { id: null, slug: null }, enabled: true, activeWhen: null });
  assertEquals(issuesOf(noRef), ["spec.skills[1].ref: needs an id or a slug"]);

  const dupSub = clone(valid());
  dupSub.spec.subAgents.push({ ...dupSub.spec.subAgents[0]! });
  assertEquals(issuesOf(dupSub), ["spec.subAgents[1]: attaches the agent sub-1 twice"]);

  const dupExt = clone(valid());
  dupExt.spec.externalTools.push({ ...dupExt.spec.externalTools[0]! });
  assertEquals(issuesOf(dupExt), ["spec.externalTools[1]: attaches the external tool ext-1 twice"]);

  const dupAudience = clone(valid());
  dupAudience.spec.audiences.push({ kind: "contact_type", target: "Lead" });
  assertEquals(issuesOf(dupAudience), ["spec.audiences[2]: repeats the audience (contact_type, Lead)"]);
});

Deno.test("validate: a definition never contains a secret, anywhere", () => {
  // The rule reads the key's words, so every spelling of a secret's name is one.
  for (const key of [
    "apiKey", "api_key", "x-api-key", "X-Api-Key", "API_KEY_VALUE", "api_key_v2", "apiKey2", "xapikey",
    "token", "id_token", "session_token", "auth_token", "api_token", "accessToken", "refreshToken",
    "password", "password_hash", "passwd", "x-auth-token", "bearer", "bearerToken", "authorization",
    "clientSecret", "secret", "PRIVATE_KEY", "credentials", "access_key", "encryption_key", "jwt", "jwt_secret",
    // compounds: the secret's name is in the key even when it is not the key's last word
    "accessTokenValue", "access_token_value", "refreshTokenValue", "authTokenValue", "auth_token_raw",
    "session_token_value", "id_token_value", "api_token_value", "tokenValue", "token_value", "api_tokens", "auth_tokens",
    "csrf_token",
    // a named key, the kernel's own environment names among them; other words for a secret
    "priv_key", "privkey", "creds", "loginCreds", "api_hash", "OPENAI_KEY", "SUPABASE_SERVICE_ROLE_KEY", "MEMORY_KEY",
    "x-functions-key", "AccountKey", "Ocp-Apim-Subscription-Key", "mnemonic", "serviceKey", "seed_phrase",
  ]) {
    assertEquals(isSecretKey(key), true, key);
  }
  // A pointer to a secret, a count or budget of tokens, a cursor, or a plain setting is not one.
  for (const key of [
    "apiKeySecretName", "accessTokenRef", "secret_id", "LLM_KEY_ENV", "token_budget", "maxOutputTokens",
    "dailyTokens", "token_count", "daily_token_limit", "auth_header_name", "auth_mode", "reasoningEffort",
    "toolLabel", "key", "clock", "permissions", "timeout_ms", "read_only", "auth_secret_name",
    "max_tokens", "prompt_tokens", "completion_tokens", "total_tokens", "tokens_per_turn", "context_window_tokens",
    "next_token", "page_token", "cursor_token", "tokenizer", "public_key", "keyboard", "turnkey",
    // a count, a metric or a list of tokens is not a credential (key names the kernel and frontbase's local-model code really use)
    "tokens", "generatedTokens", "checkpointTokens", "endTokens", "first_token_ms", "candidate_tokens", "forbidden_tokens",
    // about a secret, not the secret: its type, expiry, issuer or address; and a key that is not a credential
    "tokenType", "tokenExpiry", "tokenIdentifier", "jwtIssuer", "jwtAudience", "authorizationUrl", "sort_key", "primary_key",
    "storage_key", "credentialType", "passwordPolicy",
  ]) {
  // Known misses, on purpose: a word that is a credential as often as a setting.
  for (const ambiguous of ["cookie", "connection_string"]) assertEquals(isSecretKey(ambiguous), false, ambiguous);
    assertEquals(isSecretKey(key), false, key);
  }

  const nested = clone(valid());
  nested.spec.bindings[2]!.config = { whatever: { deeper: [{ Password: "hunter2" }] } };
  assertEquals(issuesOf(nested), [
    "spec.bindings[2].config.whatever.deeper[0].Password: A definition never contains a secret; name it instead (for example apiKeySecretName).",
  ]);

  const inAnnotations = clone(valid());
  inAnnotations.metadata.annotations.token = "eyJhbGciOi...";
  assert(issuesOf(inAnnotations)[0]!.startsWith("metadata.annotations.token: A definition never contains a secret"));

  // the spellings the first version of the rule let through, in the place a definition is most likely to hold one
  const header = clone(valid());
  header.spec.bindings[1]!.config = { baseUrl: "https://turn.example.test", "x-api-key": "sk-live-123" };
  assertEquals(issuesOf(header), ["spec.bindings[1].config.x-api-key: A definition never contains a secret; name it instead (for example apiKeySecretName)."]);
  for (const key of ["API_KEY_VALUE", "api_key_v2", "apiKey2", "id_token", "session_token", "auth_token", "api_token", "password_hash", "x-auth-token", "bearerToken", "accessTokenValue", "token_value"]) {
    const def = clone(valid());
    def.spec.bindings[2]!.config = { [key]: "sk-live-123" };
    const refusal = parseAgentDefinition(def);
    assertEquals(refusal.ok, false, key);
    assertEquals(refusal.ok ? [] : refusal.issues.map((i) => `${i.path}: ${i.message}`), [
      `spec.bindings[2].config.${key}: A definition never contains a secret; name it instead (for example apiKeySecretName).`,
    ], key);
  }

  // an empty or null value is not a secret
  const empty = clone(valid());
  empty.spec.bindings[2]!.config = { apiKey: null, password: "", tokens: [], credentials: {} };
  assertEquals(parseAgentDefinition(empty).ok, true);
  assertEquals(findSecrets({ list: [{ api_key: "k" }] }).map((i) => i.path), ["list[0].api_key"]);
  assertEquals(findSecrets({ apiKey: {}, list: [{ apiKey: null }, { apiKey: [] }] }), []);
  // a secret under an innocent key is not caught: the rule is about the key's name
  assertEquals(isSecretKey("note"), false);
});

Deno.test("validate: loop settings — an object whose every key is optional", () => {
  // The section may be left out, and is then the empty object.
  const absent = loose();
  delete absent.spec.loop;
  const parsed = parseAgentDefinition(absent);
  assert(parsed.ok);
  assertEquals(parsed.value.spec.loop, {});
  // each setting, as stored
  const stated = loose();
  stated.spec.loop = { toolCalling: "native", maxToolSteps: 12, turnBudgetMs: 90000 };
  acceptsQuietly(stated);
  const statedOut = parseAgentDefinition(stated);
  assert(statedOut.ok);
  assertEquals(statedOut.value.spec.loop, { toolCalling: "native", maxToolSteps: 12, turnBudgetMs: 90000 });
  // nothing is filled in, so what comes back is what went in
  const shapes: Record<string, unknown>[] = [{}, { maxToolSteps: 3 }, { toolCalling: "auto" }, { turnBudgetMs: null }, { maxToolSteps: null, turnBudgetMs: null }];
  for (const loop of shapes) {
    const def = loose();
    def.spec.loop = loop;
    const out = parseAgentDefinition(def);
    assert(out.ok, JSON.stringify(out.ok ? [] : out.issues));
    assertEquals(out.value.spec.loop, loop, JSON.stringify(loop));
  }
  // the section is one object
  for (const bad of [[], "x", 3, null]) {
    const def = loose();
    def.spec.loop = bad as never;
    assertEquals(issuesOf(def), ["spec.loop: must be an object"], JSON.stringify(bad));
  }
  // a tool-calling mode is one of three
  const mode = loose();
  mode.spec.loop = { toolCalling: "telepathy" };
  assertEquals(issuesOf(mode), ["spec.loop.toolCalling: must be one of native, text, auto"]);
  const nullMode = loose();
  nullMode.spec.loop = { toolCalling: null };
  assertEquals(issuesOf(nullMode), ["spec.loop.toolCalling: must be one of native, text, auto; leave it out for the runtime's default"]);
  // a step cap and a budget are whole numbers; not above zero means the default, and is warned about
  const zero = loose();
  zero.spec.loop = { maxToolSteps: 0, turnBudgetMs: -5 };
  const warned = parseAgentDefinition(zero);
  assert(warned.ok);
  assertEquals(warned.warnings.map((w) => w.path), ["spec.loop.maxToolSteps", "spec.loop.turnBudgetMs"]);
  const fraction = loose();
  fraction.spec.loop = { maxToolSteps: 1.5 };
  assertEquals(issuesOf(fraction), ["spec.loop.maxToolSteps: must be a whole number or null"]);
  // and the value is the caller's own
  const input = clone(valid());
  input.spec.loop = { maxToolSteps: 4 };
  const held = parseAgentDefinition(input);
  assert(held.ok);
  input.spec.loop.maxToolSteps = 9;
  assertEquals(held.value.spec.loop, { maxToolSteps: 4 });
});

Deno.test("validate: binding kinds", () => {
  // an unknown kind passes with any config, so a new surface needs no change here
  assertEquals(parseAgentDefinition(valid()).ok, true);
  // a visitor binding must say where it runs
  const noRuntime = clone(valid());
  delete noRuntime.spec.bindings[0]!.config.runtime;
  assertEquals(issuesOf(noRuntime), ["spec.bindings[0].config.runtime: is required: the embed needs to know where it runs (browser or docker)"]);
  // and is warned about, not refused, when it declares no public instructions
  const silent = clone(valid());
  silent.spec.bindings[0]!.config.instructions = "";
  const parsed = parseAgentDefinition(silent);
  assert(parsed.ok);
  assertEquals(parsed.warnings.map((w) => w.path), ["spec.bindings[0].config.instructions"]);
  assert(parsed.warnings[0]!.message.includes("Nothing is derived from the private identity"));
  // a wrong type is still an error
  const wrongClock = clone(valid());
  wrongClock.spec.bindings[0]!.config.clock = "yes";
  assertEquals(issuesOf(wrongClock), ["spec.bindings[0].config.clock: must be a boolean"]);
  // a workflow node's address is a URL without credentials
  for (const baseUrl of ["turn.example.test", "ftp://turn.example.test", "https://user:pw@turn.example.test"]) {
    const node = clone(valid());
    node.spec.bindings[1]!.config.baseUrl = baseUrl;
    assertEquals(issuesOf(node), ["spec.bindings[1].config.baseUrl: must be an http(s) URL without embedded credentials"], baseUrl);
  }
  // a key itself is a secret, even under a secret-like name that is not the naming form
  const node = clone(valid());
  (node.spec.bindings[1]!.config as Record<string, unknown>).bearer = "sk-live";
  assert(issuesOf(node)[0]!.startsWith("spec.bindings[1].config.bearer: A definition never contains a secret"));
});

Deno.test("validate: a stored revision's snapshot makes a definition the validator accepts", () => {
  const snapshot: RowSnapshot = {
    profile: {
      id: "p1", slug: "p1", name: "P1", consumer: "crm", tenant: null, is_active: true, created_at: null, org_id: null,
      persona: "x", objectives: "", guardrails: "", static_context: "", system_prompt_template: null, context_config: null,
      llm_account_id: null, model: null, fallback_llm_account_id: null, vision_llm_account_id: null,
      daily_turn_limit: null, daily_token_limit: null, passthrough_mode: false, show_tool_calls: true,
      expose_as_tool: false, tool_label: null, tool_description: null, sort_order: 10, avatar: null, channels: ["app_chat"],
    },
    tools: [], skills: [], subagents: [], external_tools: [], audiences: [], bindings: [],
  };
  assertEquals(parseAgentDefinition(definitionFromRowSnapshot(snapshot)).ok, true);
});

Deno.test("validate: tool catalog entries", () => {
  const entry: ToolCatalogEntry = { consumer: "frontbase", name: "pages_update", label: "Edit page", description: "Change page metadata.", action: "write", scopes: ["all"], alwaysOn: false, meta: {} };
  assertEquals(parseToolCatalogEntry(clone(entry)), { ok: true, value: entry, warnings: [] });
  assertEquals(parseToolCatalogEntry({ ...entry, scopes: ["all", "everywhere"] }).ok, false);
  assertEquals(parseToolCatalogEntry({ ...entry, action: "delete" }).ok, false);
  // a consumer name that is not kebab-case is taken, with a warning
  const odd = parseToolCatalogEntry({ ...entry, consumer: "Frontbase" });
  assert(odd.ok);
  assertEquals(odd.value.consumer, "Frontbase");
  assertEquals(odd.warnings.map((w) => w.path), ["consumer"]);
  assertEquals(parseToolCatalogEntry({ ...entry, consumer: "front base" }).ok, false);
  assertEquals(parseToolCatalogEntry({ ...entry, name: "" }).ok, false);
  // absent optional fields become their empty value
  const minimal = parseToolCatalogEntry({ consumer: "frontbase", name: "pages_list" });
  assert(minimal.ok);
  assertEquals(minimal.value, { consumer: "frontbase", name: "pages_list", label: null, description: null, action: null, scopes: [], alwaysOn: false, meta: {} });
  // the whole document is a definition's part: a secret anywhere in it is refused
  const leaky = parseToolCatalogEntry({ ...entry, meta: { apiKey: "sk-live" } });
  assertEquals(leaky.ok, false);
  assertEquals(leaky.ok ? [] : leaky.issues, [
    { path: "meta.apiKey", message: "A definition never contains a secret; name it instead (for example apiKeySecretName)." },
  ]);
  // and the value is the caller's own
  const meta = { note: "kept" };
  const held = parseToolCatalogEntry({ ...entry, meta });
  assert(held.ok);
  meta.note = "edited afterwards";
  assertEquals(held.value.meta, { note: "kept" });
});

Deno.test("validate: programmatic input the walk cannot read is refused, and never throws", () => {
  // JSON cannot express any of this. A caller that builds a definition in code
  // can, and the validator's promise does not stop at what the wire carries.
  const at = (make: (holder: Record<string, unknown>) => void, path: string, message: string) => {
    const holder: Record<string, unknown> = {};
    make(holder);
    const input = { ...clone(valid()), spec: { ...clone(valid()).spec, bindings: [{ kind: "k", enabled: true, config: holder }] } };
    const refusal = parseAgentDefinition(input);
    assertEquals(refusal.ok, false, `expected a refusal for ${message}`);
    if (refusal.ok) return;
    assertEquals(refusal.issues.length, 1, JSON.stringify(refusal.issues));
    assertEquals(refusal.issues[0]!.path, `spec.bindings[0].config.${path}`);
    assertEquals(refusal.issues[0]!.message, message);
  };
  // a getter is reported, not run
  let ran = 0;
  at((holder) => Object.defineProperty(holder, "x", { get: () => (ran++, 1), enumerable: true, configurable: true }), "x", "is a getter, which a definition cannot hold; a definition is JSON");
  assertEquals(ran, 0);
  at((holder) => Object.defineProperty(holder, "x", { set: () => {}, enumerable: true, configurable: true }), "x", "is a getter, which a definition cannot hold; a definition is JSON");
  at(
    (holder) => {
      const sparse = ["a", "c"];
      delete sparse[0];
      holder.x = sparse;
    },
    "x[0]",
    "is an empty slot; an array in a definition is dense",
  );
  at(
    (holder) => {
      const hijacked = [1, 2];
      Object.defineProperty(hijacked, "toJSON", { value: () => "HIJACKED", enumerable: true, configurable: true, writable: true });
      holder.x = hijacked;
    },
    "x.toJSON",
    "is not an item of this array; an array in a definition holds its items and nothing else",
  );
  at((holder) => (holder.x = Object.assign([1], { extra: 2 })), "x.extra", "is not an item of this array; an array in a definition holds its items and nothing else");
  at((holder) => (holder.x = "\ud800"), "x", "holds a broken character (half of a surrogate pair), which no text column can store");
  at((holder) => (holder.x = "fine \ud83d"), "x", "holds a broken character (half of a surrogate pair), which no text column can store");
  at((holder) => (holder.x = ["ok", "\udc00"]), "x[1]", "holds a broken character (half of a surrogate pair), which no text column can store");
  // a whole emoji is a fine character
  acceptsQuietly({ ...clone(valid()), spec: { ...clone(valid()).spec, identity: { ...clone(valid()).spec.identity, persona: "You counsel. 😀" } } });
  acceptsQuietly({ ...clone(valid()), metadata: { ...clone(valid()).metadata, name: "A😀B" } });
  // a getter that throws when read, on a field the validator reads itself
  const throwing = clone(valid());
  Object.defineProperty(throwing.metadata, "slug", {
    get() {
      throw new Error("boom");
    },
    enumerable: true,
    configurable: true,
  });
  const caught = parseAgentDefinition(throwing);
  assertEquals(caught.ok, false);
  assertEquals(caught.ok ? [] : caught.issues, [{ path: "", message: "could not be read: boom" }]);
  // a proxy whose traps throw
  const hostile = new Proxy(clone(valid()), {
    get() {
      throw new Error("no reading");
    },
  });
  const proxied = parseAgentDefinition(hostile);
  assertEquals(proxied.ok, false);
  assertEquals(proxied.ok ? [] : proxied.issues[0]!.message, "could not be read: no reading");
  // and the other parsers answer the same way
  const ownKey = new Proxy({}, { ownKeys() {
    throw new Error("no keys");
  } });
  for (const refusal of [parseToolCatalogEntry(ownKey), parseRowSnapshot({ profile: ownKey }), parseFrontbaseVisitorProfile(ownKey), parseFrontbaseWorkspaceDraft(ownKey)]) {
    assertEquals(refusal.ok, false);
    assertEquals(refusal.ok ? "" : refusal.issues[0]!.message, "could not be read: no keys");
  }
  // a sparse list where a compiler would read an item
  const sparseTools = loose();
  sparseTools.spec.tools[1] = undefined;
  const sparse = parseAgentDefinition(sparseTools);
  assertEquals(sparse.ok ? [] : sparse.issues.map((i) => i.path), ["spec.tools[1]"]);
  // a value that passes is the caller's own, and survives serialisation unchanged
  const held = parseAgentDefinition(clone(valid()));
  assert(held.ok);
  assertEquals(JSON.parse(JSON.stringify(held.value)), held.value);
});
