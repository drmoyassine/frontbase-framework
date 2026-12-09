/**
 * Tests for control-plane/compile-prompt — the identity as text, and no hole
 * left where a variable had no value.
 */
import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { compileWorkspace } from "./compile-browser.ts";
import { MissingVariablesError, compilePrompt, promptVariables } from "./compile-prompt.ts";
import { emptyDefinition, type AgentDefinition } from "./types.ts";
import { definitionFromStoreRows } from "./adapters/store-rows.ts";
import { FULL_ROWS } from "./testing/fixtures.ts";

function withIdentity(init: Partial<AgentDefinition["spec"]["identity"]>): AgentDefinition {
  const def = emptyDefinition({ slug: "prompted", name: "Prompted" });
  def.spec.identity = { ...def.spec.identity, ...init };
  // the parts a prompt cannot carry, so the report has something to refuse
  def.spec.tools.push({ ref: "search_programs", enabled: true, scope: "all", activeWhen: null, approvalMode: null });
  def.spec.bindings.push({ kind: "frontbase.workspace", key: "", enabled: true, config: {} });
  def.spec.model.model = "glm-4.6";
  return def;
}

Deno.test("compilePrompt: the identity in the kernel's order and with the kernel's headings", () => {
  const def = definitionFromStoreRows(FULL_ROWS);
  const { bundle, report } = compilePrompt(def);
  assertEquals(bundle.prompt, [
    "You are a counseling agent.",
    "## Objectives\n1. QUALITY-CHECK the delegation payload first.",
    "## Guardrails\n1. TIER 1 FIRST: the programs and institutions tables before ANY web tool.",
  ].join("\n\n"));
  assertEquals(bundle.sections, [
    { heading: null, field: "identity.persona" },
    { heading: "## Objectives", field: "identity.objectives" },
    { heading: "## Guardrails", field: "identity.guardrails" },
  ]);
  // the same words as the browser tier receives (this text is far below its cap)
  assertEquals(bundle.prompt, compileWorkspace(def).bundle.systemPrompt, "both tiers read the identity alike");
  assertEquals(report.tier, "prompt");
  assertEquals(report.surface, "prompt");
  assertEquals(report.counts, { honoured: 4, approximated: 0, ignored: 29 });
});

Deno.test("compilePrompt: empty fields take no heading; an empty identity is an empty prompt, with a note", () => {
  const { bundle } = compilePrompt(withIdentity({ guardrails: "Never promise admission." }));
  assertEquals(bundle.prompt, "## Guardrails\nNever promise admission.");
  const blank = compilePrompt(withIdentity({}));
  assertEquals(blank.bundle.prompt, "");
  assertEquals(blank.bundle.sections, []);
  assert(blank.report.notes.some((n) => n.includes("no identity text")));
});

Deno.test("compilePrompt: variables are filled, and one without a value stops the compile", () => {
  const def = withIdentity({ persona: "You are the {{org}} counselor for {{region}}.", objectives: "Serve {{region}} only." });
  assertEquals(promptVariables(def), ["org", "region"]);
  const { bundle } = compilePrompt(def, { variables: { org: "Acme", region: "Lebanon" } });
  assertEquals(bundle.prompt, "You are the Acme counselor for Lebanon.\n\n## Objectives\nServe Lebanon only.");
  // a number is rendered; null and undefined are "no value"
  const numbered = compilePrompt(withIdentity({ persona: "Help at most {{count}} people." }), { variables: { count: 25 } });
  assertEquals(numbered.bundle.prompt, "Help at most 25 people.");
  const error = assertThrows(
    () => compilePrompt(def, { variables: { org: "Acme" } }),
    MissingVariablesError,
  ) as MissingVariablesError;
  assertEquals(error.names, ["region"]);
  assertThrows(() => compilePrompt(def), MissingVariablesError);
  assertThrows(
    () => compilePrompt(withIdentity({ persona: "Help {{who}}." }), { variables: { who: null } }),
    MissingVariablesError,
  );
});

Deno.test("compilePrompt: a placeholder never reaches the output as written", () => {
  // The first version knew identifier-shaped names only. A dotted name, a
  // hyphenated one, a padded one or an empty one was left in the text, unreported.
  const dotted = withIdentity({ persona: "Hello {{contact.first_name}}, welcome to {{ x y }}." });
  assertEquals(promptVariables(dotted), ["contact.first_name", "x y"]);
  const filled = compilePrompt(dotted, { variables: { "contact.first_name": "Ada", "x y": "the lab" } }).bundle.prompt;
  assertEquals(filled, "Hello Ada, welcome to the lab.");
  // without a value it is refused, each named as it was written
  const error = assertThrows(() => compilePrompt(dotted), MissingVariablesError) as MissingVariablesError;
  assertEquals(error.names, ["contact.first_name", "x y"]);
  assert(error.message.includes("{{contact.first_name}}, {{x y}}"));
  for (const [text, name] of [["Use {{a-b}}.", "a-b"], ["Fill {{}} in.", ""], ["Template {{ name }}.", "name"], ["Path {{a.b.c}}.", "a.b.c"], ["Unicode {{اسم}}.", "اسم"]] as const) {
    const def = withIdentity({ persona: text });
    const err = assertThrows(() => compilePrompt(def), MissingVariablesError) as MissingVariablesError;
    assertEquals(err.names, [name], text);
  }
  // so a compiled prompt never holds a terminated placeholder that came from the definition
  for (const text of ["Use {{a-b}}.", "Fill {{}} in.", "Template {{ name }}.", "Hello {{contact.first_name}}."]) {
    const def = withIdentity({ persona: text });
    assertThrows(() => compilePrompt(def), MissingVariablesError);
  }
  // an unterminated `{{` is text, not a placeholder: there is nothing to fill
  assertEquals(compilePrompt(withIdentity({ persona: "Odd {{ a." })).bundle.prompt, "Odd {{ a.");
  // a value that itself looks like a placeholder is text the caller supplied, not a second variable
  const supplied = withIdentity({ persona: "Say {{a}}." });
  assertEquals(compilePrompt(supplied, { variables: { a: "{{b}}" } }).bundle.prompt, "Say {{b}}.");
  // a single brace is not a placeholder: studygram's reply schema passes as it is
  const schema = withIdentity({ businessContext: 'Reply with {"reply_text": "…"} only.' });
  assertEquals(compilePrompt(schema).bundle.prompt, '## Business Context\nReply with {"reply_text": "…"} only.');
});

Deno.test("compilePrompt: skill descriptions are included only when the caller passes them", () => {
  const def = withIdentity({ persona: "You help." });
  const without = compilePrompt(def);
  assertEquals(without.bundle.prompt, "You help.");
  assertEquals(without.report.fields.find((f) => f.field === "skills.enabled")!.verdict, "ignored");
  const described = compilePrompt(def, { skillDescriptions: ["- **Playbook** — how to counsel", "- **Policy** — when to escalate"] });
  assertEquals(described.bundle.prompt, "You help.\n\n## Available skills\n- **Playbook** — how to counsel\n- **Policy** — when to escalate");
  const skills = described.report.fields.find((f) => f.field === "skills.enabled")!;
  assertEquals(skills.verdict, "approximated");
  assert(skills.reason.includes("bodies are never rendered"));
});

Deno.test("compilePrompt: nothing but the identity is honoured", () => {
  const def = withIdentity({ businessContext: "We operate in 3 countries." });
  const { report } = compilePrompt(def);
  assertEquals(report.fields.filter((f) => f.verdict === "honoured").map((f) => f.field), [
    "identity.persona",
    "identity.objectives",
    "identity.guardrails",
    "identity.businessContext",
  ]);
  assert(report.fields.find((f) => f.field === "tools.enabled")!.reason.includes("has no tools"));
  assert(report.fields.find((f) => f.field === "model.model")!.reason.includes("picks its own model"));
});
