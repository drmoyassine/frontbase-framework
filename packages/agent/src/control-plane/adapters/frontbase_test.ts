/**
 * Tests for control-plane/adapters/frontbase — frontbase's stores map into a
 * definition and back, for every field its runtimes read.
 */
import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  definitionFromFrontbaseVisitor,
  definitionFromFrontbaseWorkspace,
  FRONTBASE_DRAFT_LIMITS,
  frontbaseVisitorFromDefinition,
  frontbaseWorkspaceFromDefinition,
  legacySettingsFromFrontbase,
  parseFrontbaseVisitorProfile,
  parseFrontbaseWorkspaceDraft,
  type FrontbaseVisitorProfile,
  WORKSPACE_BINDING_KIND,
} from "./frontbase.ts";
import { compileVisitor, compileWorkspace, VISITOR_BINDING_KIND } from "../compile-browser.ts";
import { parseAgentDefinition } from "../validate.ts";
import type { AgentDefinition } from "../types.ts";

const SKILL_ID = "11111111-1111-4111-8111-111111111111";

const DRAFT = {
  name: "Sales Assistant",
  systemPrompt: "You are a helpful assistant for Example Ltd. Answer briefly and never invent prices.",
  tools: ["local_date", "pages_list", "pages_update", "mcp:abc123:search"],
  skills: [SKILL_ID],
};

function accepted(definition: AgentDefinition): AgentDefinition {
  const parsed = parseAgentDefinition(definition);
  assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
  return parsed.value;
}

// ── Workspace draft ────────────────────────────────────────────────────────

Deno.test("frontbase workspace: draft → definition → draft, field for field", () => {
  const definition = accepted(definitionFromFrontbaseWorkspace(DRAFT, { tenant: "study-in-usa" }));
  assertEquals(frontbaseWorkspaceFromDefinition(definition), DRAFT);
  // and what the browser loop would be handed is the same four values
  const { bundle } = compileWorkspace(definition);
  assertEquals(bundle, { name: DRAFT.name, systemPrompt: DRAFT.systemPrompt, tools: DRAFT.tools, skills: DRAFT.skills });
});

Deno.test("workspace section boundaries survive definitions without adding titles to the runtime prompt", () => {
  const promptSections = [{ title: "Role", length: 3 }, { title: "Rules", length: 4 }];
  const draft = { ...DRAFT, systemPrompt: "A🌍\n\nB\n\nC", promptSections };
  const parsed = parseFrontbaseWorkspaceDraft(draft);
  assert(parsed.ok);
  const definition = accepted(definitionFromFrontbaseWorkspace(parsed.value));
  assertEquals(frontbaseWorkspaceFromDefinition(definition), draft);
  assertEquals(compileWorkspace(definition).bundle, { ...DRAFT, systemPrompt: draft.systemPrompt });
  definition.spec.identity.persona = "Edited externally.";
  assertEquals(frontbaseWorkspaceFromDefinition(definition), { ...DRAFT, systemPrompt: "Edited externally." });
  for (const bad of [[], null, [null], [{ title: "x", length: 1.5 }], [{ title: "x".repeat(81), length: 9 }],
    [{ title: "a", length: 1 }, { title: "b", length: 6 }], Array(33).fill({ title: "a", length: 1 })]) {
    assert(!parseFrontbaseWorkspaceDraft({ ...draft, promptSections: bad }).ok);
  }
});

Deno.test("frontbase workspace: the definition says what frontbase's store does not", () => {
  const definition = definitionFromFrontbaseWorkspace(DRAFT, { tenant: "acme", id: null, slug: "sales-assistant" });
  assertEquals(definition.metadata, {
    id: null, slug: "sales-assistant", name: DRAFT.name, consumer: "frontbase", tenant: "acme", revision: null,
    isActive: true, createdAt: null, orgId: null, annotations: {},
  });
  assertEquals(definition.spec.bindings, [{ kind: WORKSPACE_BINDING_KIND, key: "", enabled: true, config: {} }]);
  // skills are frontbase's own rows, referenced by id
  assertEquals(definition.spec.skills, [{ ref: { id: SKILL_ID, slug: null }, enabled: true, activeWhen: null }]);
  // no scope: the browser loop applies none, and unset is the least a tool can hold elsewhere
  for (const grant of definition.spec.tools) assertEquals(grant.scope, undefined);
  // the loop reads nothing else, and the report says so
  const { report } = compileWorkspace(definition);
  assertEquals(report.surface, "browser.workspace");
  assertEquals(report.fields.find((f) => f.field === "tools[].approvalMode")!.verdict, "ignored");
  assertEquals(report.fields.find((f) => f.field === "skills.enabled")!.verdict, "approximated");
  assertEquals(report.fields.find((f) => f.field === "model.model")!.verdict, "ignored");
  assertEquals(report.fields.find((f) => f.field === "bindings")!.verdict, "honoured");
});

Deno.test("frontbase workspace: a draft with no tools and no skills", () => {
  const draft = { name: "Bare", systemPrompt: "Bare.", tools: [], skills: [] };
  const parsed = parseFrontbaseWorkspaceDraft({ name: "Bare", systemPrompt: "Bare." });
  assert(parsed.ok);
  assertEquals(parsed.value, draft);
  assertEquals(frontbaseWorkspaceFromDefinition(definitionFromFrontbaseWorkspace(draft)), draft);
});

Deno.test("frontbase workspace: a tool or a skill listed twice is one grant", () => {
  // frontbase accepts a duplicate in either list. A grant is one per tool or
  // skill, so the definition holds it once and the draft comes back without it.
  const draft = { name: "Twice", systemPrompt: "You help.", tools: ["local_date", "local_date", "pages_list", "local_date"], skills: [SKILL_ID, SKILL_ID] };
  const parsed = parseFrontbaseWorkspaceDraft(draft);
  assert(parsed.ok);
  const definition = accepted(definitionFromFrontbaseWorkspace(parsed.value));
  assertEquals(definition.spec.tools.map((g) => g.ref), ["local_date", "pages_list"]);
  assertEquals(definition.spec.skills.length, 1);
  assertEquals(frontbaseWorkspaceFromDefinition(definition), { name: "Twice", systemPrompt: "You help.", tools: ["local_date", "pages_list"], skills: [SKILL_ID] });
});

Deno.test("frontbase workspace: the draft is validated by frontbase's own rules", () => {
  const limits = FRONTBASE_DRAFT_LIMITS;
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "", systemPrompt: "x", tools: [], skills: [] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "   ", tools: [], skills: [] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "n".repeat(limits.name + 1), systemPrompt: "x", tools: [], skills: [] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "n".repeat(limits.name), systemPrompt: "x", tools: [], skills: [] }).ok, true);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p".repeat(limits.systemPrompt + 1), tools: [], skills: [] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p".repeat(limits.systemPrompt), tools: [], skills: [] }).ok, true);
  const tooMany = Array.from({ length: limits.tools + 1 }, (_, i) => `tool_${i}`);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: tooMany, skills: [] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: ["ok", ""], skills: [] }).ok, false);
  // a tool name has its own limit
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: ["t".repeat(180)], skills: [] }).ok, true);
  const tooLong = parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: ["t".repeat(181)], skills: [] });
  assertEquals(tooLong.ok, false);
  assertEquals(tooLong.ok ? [] : tooLong.issues, [{ path: "tools", message: "every tool name must be at most 180 characters" }]);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: [], skills: ["not-a-uuid"] }).ok, false);
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "x", systemPrompt: "p", tools: [], skills: [SKILL_ID.toUpperCase()] }).ok, true, "uuids are case-insensitive");
  assertEquals(parseFrontbaseWorkspaceDraft("nope").ok, false);
  // a valid draft is trimmed the way the server's rules imply
  assertEquals(parseFrontbaseWorkspaceDraft({ name: "  Sales  ", systemPrompt: " You help. " }).value, { name: "Sales", systemPrompt: "You help.", tools: [], skills: [] });
});

// ── Visitor profile ────────────────────────────────────────────────────────

const ENTRY: FrontbaseVisitorProfile = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  engine_id: "eng-1",
  name: "Site Helper",
  slug: "site-helper",
  role: "assistant",
  system_prompt: "A private persona that must never reach a visitor.",
  visitor_instructions: "You help visitors find the right program. Answer briefly.",
  visitor_clock: true,
  visitor_runtime: "docker",
  permissions: { datasources: ["all"], stateDb: ["read"] },
  excluded_endpoints: ["/internal"],
  temperature: 0.4,
  max_tokens: 512,
  top_p: 0.9,
  created_at: "2026-12-01T00:00:00.000Z",
};

Deno.test("frontbase visitor: entry → definition → entry, every field it came with", () => {
  const definition = accepted(definitionFromFrontbaseVisitor(ENTRY, { tenant: "study-in-usa" }));
  assertEquals(frontbaseVisitorFromDefinition(definition), ENTRY);
});

Deno.test("frontbase visitor: what the embed reads is what the entry says", () => {
  const { bundle, report } = compileVisitor(definitionFromFrontbaseVisitor(ENTRY));
  assertEquals(bundle, {
    name: ENTRY.name,
    instructions: ENTRY.visitor_instructions,
    clock: true,
    runtime: "docker",
  });
  // the private identity never reaches the embed, and the report says it was not derived
  assertEquals(bundle.instructions.includes(ENTRY.system_prompt!), false);
  assertEquals(report.surface, "browser.visitor");
  assertEquals(report.fields.filter((f) => f.verdict === "honoured").map((f) => f.field), ["bindings"]);
  // The name is public here, and it is the agent's own: the report says so, and how to change it.
  assertEquals(report.notes.length, 1);
  assert(report.notes[0]!.includes('"Site Helper"'));
  assert(report.notes[0]!.includes("can set another public name"), "it names the next action");
  // a binding can give the embed another name; then the note is not needed
  const renamed = definitionFromFrontbaseVisitor(ENTRY);
  renamed.spec.bindings[0]!.config.name = "Study Guide";
  const again = compileVisitor(renamed);
  assertEquals(again.bundle.name, "Study Guide");
  assertEquals(again.report.notes, []);
});

Deno.test("frontbase visitor: the public persona lives in the binding, not in the identity", () => {
  const definition = definitionFromFrontbaseVisitor(ENTRY);
  assertEquals(definition.spec.identity.persona, ENTRY.system_prompt);
  const binding = definition.spec.bindings[0]!;
  assertEquals(binding.kind, VISITOR_BINDING_KIND);
  assertEquals(binding.key, ENTRY.id);
  assertEquals(binding.config.instructions, ENTRY.visitor_instructions);
  // what no runtime enforces today is carried, not dropped
  assertEquals(binding.config.engineId, "eng-1");
  assertEquals(binding.config.permissions, ENTRY.permissions);
  assertEquals(definition.spec.model.generation, { temperature: 0.4, topP: 0.9, maxOutputTokens: 512, reasoningEffort: null });
});

Deno.test("frontbase visitor: the oldest entries — no runtime, no instructions, no clock", () => {
  const old: FrontbaseVisitorProfile = { name: "Legacy", system_prompt: "Old." };
  const definition = accepted(definitionFromFrontbaseVisitor(old));
  const back = frontbaseVisitorFromDefinition(definition);
  // A key that was absent stays absent — except two the definition cannot be
  // without: the runtime (frontbase's own save writes the browser in) and the
  // slug (made from the id). Everything the entry said is still what it said.
  assertEquals(back, { name: "Legacy", system_prompt: "Old.", slug: "frontagent", visitor_runtime: "browser" });
  const { bundle, report } = compileVisitor(definition);
  assertEquals(bundle, { name: "Legacy", instructions: "", clock: false, runtime: "browser" });
  assert(report.notes.some((n) => n.includes("declares no public instructions")));
  // and the validator warns rather than guesses
  const parsed = parseAgentDefinition(definition);
  assert(parsed.ok);
  assertEquals(parsed.warnings.map((w) => w.path), ["spec.bindings[0].config.instructions"]);
});

Deno.test("frontbase visitor: a key frontbase stored and nobody reads comes back", () => {
  // frontbase's save spreads whatever the editor posts, so an entry can hold
  // keys this contract has never heard of. They are carried, not dropped.
  const entry: FrontbaseVisitorProfile = { ...ENTRY, site_id: "site-1", model: { id: "gpt-5", nested: [1, { keep: true }] }, max_iterations: 3 };
  const definition = accepted(definitionFromFrontbaseVisitor(entry));
  assertEquals(frontbaseVisitorFromDefinition(definition), entry);
  // a secret under an unknown key is still a secret: refused, by path
  const leaky = definitionFromFrontbaseVisitor({ ...ENTRY, "x-api-key": "sk-live-123" });
  const parsed = parseAgentDefinition(leaky);
  assertEquals(parsed.ok, false);
  assertEquals(parsed.ok ? [] : parsed.issues.map((i) => i.path), ["spec.bindings[0].config.carried.x-api-key"]);
});

Deno.test("frontbase visitor: a null where the contract models a value comes back as that null", () => {
  // The definition holds "no id" and "no system prompt" as its empty values;
  // the nulls are carried so the entry comes back as it went in.
  const entry: FrontbaseVisitorProfile = { ...ENTRY, id: null, slug: null, system_prompt: null, created_at: null, role: null, permissions: null, top_p: null };
  const definition = accepted(definitionFromFrontbaseVisitor(entry));
  assertEquals(definition.spec.identity.persona, "");
  assertEquals(definition.spec.bindings[0]!.key, "");
  assertEquals(frontbaseVisitorFromDefinition(definition), entry);
  // …for as long as nobody edits the field. An edited persona is the persona.
  const edited = definitionFromFrontbaseVisitor(entry);
  edited.spec.identity.persona = "Now it has one.";
  const back = frontbaseVisitorFromDefinition(edited);
  assertEquals(back.system_prompt, "Now it has one.");
  assertEquals(back.id, null);
  assertEquals(back.top_p, null);
  // an id given to the definition is the id
  const identified = definitionFromFrontbaseVisitor(entry);
  identified.spec.bindings[0]!.key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assertEquals(frontbaseVisitorFromDefinition(identified).id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});

Deno.test("frontbase visitor: what frontbase stores out of range round-trips and validates", () => {
  // frontbase does not check its generation inputs. `0` is stored as written.
  const entry: FrontbaseVisitorProfile = { ...ENTRY, top_p: 0, max_tokens: 0 };
  const definition = accepted(definitionFromFrontbaseVisitor(entry));
  assertEquals(definition.spec.model.generation, { temperature: 0.4, topP: 0, maxOutputTokens: 0, reasoningEffort: null });
  assertEquals(frontbaseVisitorFromDefinition(definition), entry);
});

Deno.test("frontbase visitor: instructions past the embed's limit are cut and reported", () => {
  const long = "x".repeat(2500);
  const { bundle, report } = compileVisitor(definitionFromFrontbaseVisitor({ ...ENTRY, visitor_instructions: long }));
  assertEquals(bundle.instructions.length, 2000);
  const field = report.fields.find((f) => f.field === "bindings")!;
  assertEquals(field.verdict, "approximated");
  assert(field.reason.includes("2000"));
});

Deno.test("frontbase visitor: picking the binding when there are several, or none", () => {
  const a = definitionFromFrontbaseVisitor({ ...ENTRY, id: "a", visitor_instructions: "Instructions of A." });
  const b = definitionFromFrontbaseVisitor({ ...ENTRY, id: "b", visitor_instructions: "Instructions of B." });
  // One definition, two published places. Its name is its own; which binding was compiled shows in the instructions.
  const two: AgentDefinition = { ...a, spec: { ...a.spec, bindings: [...b.spec.bindings, ...a.spec.bindings] } };
  assertEquals(compileVisitor(two).bundle.instructions, "Instructions of B.", "the first enabled binding in definition order");
  assertEquals(compileVisitor(two, "a").bundle.instructions, "Instructions of A.", "a key selects one");
  assert(compileVisitor(two).report.notes.some((n) => n.includes("2 visitor bindings")));
  assertThrows(() => compileVisitor(a, "nope"), Error, 'no frontbase.visitor binding with the key "nope"');
  assertThrows(() => compileVisitor(definitionFromFrontbaseWorkspace(DRAFT)), Error, "not published to visitors");
  assertThrows(() => frontbaseVisitorFromDefinition(definitionFromFrontbaseWorkspace(DRAFT)), Error, "no frontbase.visitor binding");
  // a disabled binding is still compiled, and the report says it is disabled
  const off = definitionFromFrontbaseVisitor(ENTRY);
  off.spec.bindings[0]!.enabled = false;
  assert(compileVisitor(off).report.notes.some((n) => n.includes("disabled")));
});

Deno.test("frontbase visitor: an entry needs a name and a known runtime, and each key its own type", () => {
  assertEquals(parseFrontbaseVisitorProfile({ visitor_instructions: "x" }).ok, false);
  assertEquals(parseFrontbaseVisitorProfile({ name: "x", visitor_runtime: "satellite" }).ok, false);
  assertEquals(parseFrontbaseVisitorProfile({ name: "x", visitor_runtime: "browser", visitor_clock: "yes" }).ok, false);
  assertEquals(parseFrontbaseVisitorProfile(ENTRY).ok, true);
  // A string where a number belongs was dropped in silence; a null instruction
  // passed here and then failed the definition; 1 is not a boolean.
  const entryIssues = (entry: unknown) => {
    const parsed = parseFrontbaseVisitorProfile(entry);
    return parsed.ok ? [] : parsed.issues.map((i) => `${i.path}: ${i.message}`);
  };
  assertEquals(entryIssues({ ...ENTRY, temperature: "0.4" }), ["temperature: must be a number or null"]);
  assertEquals(entryIssues({ ...ENTRY, max_tokens: "512" }), ["max_tokens: must be a number or null"]);
  assertEquals(entryIssues({ ...ENTRY, visitor_instructions: null }), ["visitor_instructions: must be a string"]);
  assertEquals(entryIssues({ ...ENTRY, visitor_clock: 1 }), ["visitor_clock: must be a boolean"]);
  assertEquals(entryIssues({ ...ENTRY, visitor_runtime: null }), ['visitor_runtime: must be "browser" or "docker"']);
  assertEquals(entryIssues({ ...ENTRY, permissions: { datasources: "all" } }), ["permissions: must be an object of string lists, or null"]);
  assertEquals(entryIssues({ ...ENTRY, excluded_endpoints: ["/internal", 7] }), ["excluded_endpoints: must be an array of strings, or null"]);
  assertEquals(entryIssues({ ...ENTRY, id: 17 }), ["id: must be a string or null"]);
  // the nullable keys take a null
  assertEquals(parseFrontbaseVisitorProfile({ ...ENTRY, id: null, slug: null, system_prompt: null, role: null, created_at: null, temperature: null }).ok, true);
  // a slug that is not URL-safe is made fit for the definition, and the entry's own is kept
  const odd = accepted(definitionFromFrontbaseVisitor({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Odd", slug: "Site Helper!" }));
  assertEquals(odd.metadata.slug, "site-helper");
  assertEquals(frontbaseVisitorFromDefinition(odd).slug, "Site Helper!");
  const none = definitionFromFrontbaseVisitor({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "NoSlug" });
  assertEquals(none.metadata.slug, "frontagent-cccccccc-cccc-4ccc-8ccc-cccccccccccc");
  // a key no holder can store safely is refused where it sits
  const proto = parseFrontbaseVisitorProfile(JSON.parse('{"name":"N","__proto__":{"apiKey":"sk-live"},"unknown":2}'));
  assertEquals(proto.ok, false);
  assertEquals(proto.ok ? [] : proto.issues.map((i) => i.path), ["__proto__"]);
  assertEquals(parseFrontbaseWorkspaceDraft(JSON.parse('{"name":"N","systemPrompt":"p","__proto__":{"x":1}}')).ok, false);
});

Deno.test("frontbase visitor: the entry's own slug and an empty id come back", () => {
  // The definition's slug is always URL-safe; an entry's that was not is carried, not rewritten.
  const underscored = accepted(definitionFromFrontbaseVisitor({ ...ENTRY, slug: "Site_Helper" }));
  assertEquals(underscored.metadata.slug, "site-helper");
  assertEquals(frontbaseVisitorFromDefinition(underscored), { ...ENTRY, slug: "Site_Helper" });
  // …for as long as nobody renames it
  const renamed = definitionFromFrontbaseVisitor({ ...ENTRY, slug: "Site_Helper" });
  renamed.metadata.slug = "renamed";
  assertEquals(frontbaseVisitorFromDefinition(renamed).slug, "renamed");
  // an empty id, like a null one, is "no id" to the definition and comes back empty
  const blank = accepted(definitionFromFrontbaseVisitor({ ...ENTRY, id: "" }));
  assertEquals(blank.spec.bindings[0]!.key, "");
  assertEquals(frontbaseVisitorFromDefinition(blank).id, "");
  const noSlug = accepted(definitionFromFrontbaseVisitor({ ...ENTRY, slug: "" }));
  assertEquals(frontbaseVisitorFromDefinition(noSlug), { ...ENTRY, slug: "" });
});

Deno.test("frontbase visitor: called with an entry that was never parsed, a __proto__ key changes nothing", () => {
  // The adapter sets keys that come from data. An ordinary assignment would
  // turn a `__proto__` key into a changed prototype and lose what sat beside it.
  const entry = JSON.parse('{"name":"N","system_prompt":"p","visitor_runtime":"browser","__proto__":{"injected":true},"unknown":2,"alsoUnknown":[3]}') as FrontbaseVisitorProfile;
  const definition = definitionFromFrontbaseVisitor(entry);
  const config = definition.spec.bindings[0]!.config as Record<string, unknown>;
  assertEquals(Object.getPrototypeOf(config.carried as object), Object.prototype, "the carried bag's prototype is untouched");
  assertEquals(Object.keys(config.carried as object).sort(), ["__proto__", "alsoUnknown", "unknown"]);
  const back = frontbaseVisitorFromDefinition(definition) as Record<string, unknown>;
  assertEquals(Object.getPrototypeOf(back), Object.prototype);
  assertEquals(Object.prototype.hasOwnProperty.call(back, "__proto__"), true);
  // (with the one key the definition cannot be without: a slug made where the entry had none)
  assertEquals(JSON.parse(JSON.stringify(back)), { ...entry, slug: "frontagent" }, "the entry comes back as it went in");
  // and the definition validator refuses to carry that key further, by path
  const refused = parseAgentDefinition(definition);
  assertEquals(refused.ok, false);
  assertEquals(refused.ok ? [] : refused.issues.map((i) => i.path), ["spec.bindings[0].config.carried.__proto__"]);
});

Deno.test("frontbase visitor: a definition published in several places names the place it is written for", () => {
  // Two visitor bindings are two published entries. Writing "the first" and
  // dropping the other would lose a published place, so the adapter refuses
  // until the binding is named.
  const a = definitionFromFrontbaseVisitor({ ...ENTRY, id: "a", visitor_instructions: "Instructions of A." });
  const b = definitionFromFrontbaseVisitor({ ...ENTRY, id: "b", visitor_instructions: "Instructions of B." });
  const two: AgentDefinition = { ...a, spec: { ...a.spec, bindings: [...b.spec.bindings, ...a.spec.bindings] } };
  assertThrows(() => frontbaseVisitorFromDefinition(two), Error, "2 frontbase.visitor bindings, (\"frontbase.visitor\", \"b\"), (\"frontbase.visitor\", \"a\"). Name the one to write with its key.");
  assertEquals(frontbaseVisitorFromDefinition(two, "a").visitor_instructions, "Instructions of A.");
  assertEquals(frontbaseVisitorFromDefinition(two, "a").id, "a");
  assertEquals(frontbaseVisitorFromDefinition(two, "b").id, "b");
  assertThrows(() => frontbaseVisitorFromDefinition(two, "c"), Error, 'no frontbase.visitor binding with the key "c"');
});

Deno.test("frontbase: a parsed entry is the caller's own, and a workspace draft comes trimmed as frontbase leaves it", () => {
  // An edit to the caller's object after the parse used to reach what had been validated.
  const raw: Record<string, unknown> = { ...ENTRY };
  const parsed = parseFrontbaseVisitorProfile(raw);
  assert(parsed.ok);
  raw.visitor_instructions = "edited afterwards";
  assertEquals(parsed.value.visitor_instructions, ENTRY.visitor_instructions);
  // frontbase's save trims the name and the prompt; the draft a definition compiles to is what its parser takes back
  const padded = definitionFromFrontbaseWorkspace(DRAFT);
  padded.metadata.name = `  ${DRAFT.name}  `;
  padded.spec.identity.persona = `  ${DRAFT.systemPrompt}  \n`;
  const draft = frontbaseWorkspaceFromDefinition(padded);
  assertEquals(draft, DRAFT);
  assert(parseFrontbaseWorkspaceDraft(draft).ok);
});

Deno.test("frontbase visitor: a blank public name is no name", () => {
  // The validator refuses a blank one; a hand-built definition that carries
  // one must not hand the embed an empty name.
  const blank = looseVisitorDefinition();
  blank.spec.bindings[0]!.config.name = "";
  assertEquals(parseAgentDefinition(blank).ok, false);
  const { bundle, report } = compileVisitor(blank);
  assertEquals(bundle.name, ENTRY.name);
  assertEquals(report.notes.length, 1);
  assert(report.notes[0]!.includes("the agent's own name"));
  const spaced = looseVisitorDefinition();
  spaced.spec.bindings[0]!.config.name = "   ";
  assertEquals(compileVisitor(spaced).bundle.name, ENTRY.name);
});

/** A definition built by the adapter is typed; this one is loose enough to write a blank name into. */
function looseVisitorDefinition(): AgentDefinition {
  return definitionFromFrontbaseVisitor(ENTRY);
}

Deno.test("frontbase legacy settings: a section that is not an object, and a parameter that is not a number, are named", () => {
  const corrupt = legacySettingsFromFrontbase({ general: "corrupt", system: "corrupt" });
  assertEquals(corrupt.unsupported.sort(), ["general (not an object)", "system (not an object)"]);
  const stringly = legacySettingsFromFrontbase({ general: { temperature: "0.7", max_tokens: 512 } });
  assertEquals(stringly.generation, { temperature: null, topP: null, maxOutputTokens: 512, reasoningEffort: null });
  assertEquals(stringly.unsupported, ["general.temperature (not a number)"]);
});

// ── Legacy settings blob ───────────────────────────────────────────────────

Deno.test("frontbase legacy settings: parameters are taken, every other key is named as unsupported", () => {
  const blob = {
    general: { temperature: 0.3, max_tokens: 256, top_p: 0.95, timeout_seconds: 20 },
    system: { disabled_tools: ["pages_update"], disabled_skills: [], disabled_mcp_servers: ["x"] },
    leftover: true,
  };
  const result = legacySettingsFromFrontbase(blob);
  assertEquals(result.generation, { temperature: 0.3, topP: 0.95, maxOutputTokens: 256, reasoningEffort: null });
  assertEquals(
    [...result.unsupported].sort(),
    ["general.timeout_seconds", "leftover", "system.disabled_mcp_servers", "system.disabled_skills", "system.disabled_tools"],
  );
  assertEquals(legacySettingsFromFrontbase(null), {
    generation: { temperature: null, topP: null, maxOutputTokens: null, reasoningEffort: null },
    unsupported: ["(the blob is not an object)"],
  });
  // A key inside a section that is not one of the three parameters is named
  // too; the first version listed only the three it had heard of.
  const unknown = legacySettingsFromFrontbase({ general: { model: "gpt-5", top_k: 4 }, system: { prompt: "x" } });
  assertEquals(unknown.generation, { temperature: null, topP: null, maxOutputTokens: null, reasoningEffort: null });
  assertEquals([...unknown.unsupported].sort(), ["general.model", "general.top_k", "system.prompt"]);
});
