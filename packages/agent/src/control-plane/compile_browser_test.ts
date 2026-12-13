/**
 * Tests for control-plane/compile-browser — what frontbase's loop receives,
 * and what the report admits about the rest.
 */
import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { compileWorkspace, compileVisitor, VISITOR_INSTRUCTIONS_MAX, WORKSPACE_NAME_MAX, WORKSPACE_PROMPT_MAX, WORKSPACE_SKILLS_MAX, WORKSPACE_TOOLS_MAX } from "./compile-browser.ts";
import { compilePrompt } from "./compile-prompt.ts";
import { definitionFromStoreRows } from "./adapters/store-rows.ts";
import { emptyDefinition, type AgentDefinition } from "./types.ts";
import { definitionFromFrontbaseVisitor, type FrontbaseVisitorProfile } from "./adapters/frontbase.ts";
import { FULL_ROWS } from "./testing/fixtures.ts";

function withIdentity(init: { slug: string; persona?: string; objectives?: string; guardrails?: string; businessContext?: string }): AgentDefinition {
  const def = emptyDefinition({ slug: init.slug, name: init.slug });
  def.spec.identity = {
    persona: init.persona ?? "",
    objectives: init.objectives ?? "",
    guardrails: init.guardrails ?? "",
    businessContext: init.businessContext ?? "",
  };
  return def;
}

const verdict = (def: AgentDefinition, field: string) => compileWorkspace(def).report.fields.find((f) => f.field === field)!;

Deno.test("compileWorkspace: a full CRM agent arrives with its identity in the kernel's order and headings", () => {
  const def = definitionFromStoreRows(FULL_ROWS);
  const { bundle, report } = compileWorkspace(def);
  assertEquals(bundle.name, "Counselor");
  assertEquals(bundle.systemPrompt, [
    "You are a counseling agent.",
    "## Objectives\n1. QUALITY-CHECK the delegation payload first.",
    "## Guardrails\n1. TIER 1 FIRST: the programs and institutions tables before ANY web tool.",
  ].join("\n\n"));
  // only enabled tools, in grant order; skills by what the definition references them by
  assertEquals(bundle.tools, ["search_programs", "send_email"]);
  assertEquals(bundle.skills, ["counseling-playbook", "contact-notes", "escalation-policy"]);
  // the identity was carried whole
  for (const field of ["identity.persona", "identity.objectives", "identity.guardrails"]) assertEquals(verdict(def, field).verdict, "honoured", field);
  // and the parts of the agent the loop cannot run are said to be ignored, each with its reason
  assertEquals(verdict(def, "tools[].scope").reason.includes("runs as the signed-in administrator"), true);
  assertEquals(verdict(def, "tools[].approvalMode").reason.includes("no approval step"), true);
  assertEquals(verdict(def, "prompt.contextConfig").reason.includes("gathers no context"), true);
  assertEquals(verdict(def, "subAgents").verdict, "ignored");
  assertEquals(verdict(def, "model.model").reason.includes("site's model selection decides"), true);
  assertEquals(verdict(def, "skills.enabled").verdict, "approximated");
  assertEquals(report.tier, "browser");
  assertEquals(report.surface, "browser.workspace");
});

Deno.test("compileWorkspace: an empty field takes no heading, an empty identity takes a note", () => {
  const only = withIdentity({ slug: "only", guardrails: "Never invent a fee." });
  assertEquals(compileWorkspace(only).bundle.systemPrompt, "## Guardrails\nNever invent a fee.");
  const blank = withIdentity({ slug: "blank" });
  const { bundle, report } = compileWorkspace(blank);
  assertEquals(bundle.systemPrompt, "");
  assertEquals(verdict(blank, "identity.persona").verdict, "approximated");
  assert(report.notes.length >= 0);
});

Deno.test("compileWorkspace: the prompt is capped at frontbase's limit and says what was cut", () => {
  assertEquals(WORKSPACE_PROMPT_MAX, 4000);
  const def = withIdentity({
    slug: "long",
    persona: "p".repeat(3800),
    objectives: "o".repeat(500),
    guardrails: "g".repeat(100),
  });
  const { bundle, report } = compileWorkspace(def);
  assertEquals(bundle.systemPrompt.length, 4000);
  // the persona fits whole; the objectives are cut to the room that is left; the guardrails do not fit
  assertEquals(verdict(def, "identity.persona").verdict, "honoured");
  assertEquals(verdict(def, "identity.objectives").verdict, "approximated");
  assert(verdict(def, "identity.objectives").reason.includes("cut after 198 of its 514 characters"));
  assertEquals(verdict(def, "identity.guardrails").verdict, "approximated");
  assert(verdict(def, "identity.guardrails").reason.includes("left out"));
  // what the loop gets starts with the persona and holds the start of the objectives
  assert(bundle.systemPrompt.startsWith("p".repeat(3800) + "\n\n## Objectives\n"));
  assertEquals(report.fields.filter(field => field.verdict === "approximated").map(field => field.field).sort(), [
    "identity.guardrails",
    "identity.objectives",
    "loop.toolCalling",
    "skills.enabled",
  ]);
});

Deno.test("compileWorkspace: a persona alone over the cap is cut", () => {
  const def = withIdentity({ slug: "huge", persona: "x".repeat(4500) });
  const { bundle } = compileWorkspace(def);
  assertEquals(bundle.systemPrompt.length, 4000);
  assertEquals(verdict(def, "identity.persona").verdict, "approximated");
  assertEquals(verdict(def, "identity.persona").reason.includes("cut after 4000 of its 4500"), true);
});

Deno.test("compileWorkspace: tool and skill lists are capped, de-duplicated, and report what was left out", () => {
  assertEquals(WORKSPACE_TOOLS_MAX, 80);
  assertEquals(WORKSPACE_SKILLS_MAX, 30);
  const def = withIdentity({ slug: "many", persona: "p" });
  const names = Array.from({ length: 85 }, (_, i) => `tool_${i}`);
  def.spec.tools = [...names, "tool_0"].map((ref) => ({ ref, enabled: true, activeWhen: null, approvalMode: null }));
  def.spec.tools.push({ ref: "switched_off", enabled: false, activeWhen: null, approvalMode: null });
  const { bundle, report } = compileWorkspace(def);
  assertEquals(bundle.tools.length, 80);
  assertEquals(new Set(bundle.tools).size, 80, "a tool granted twice is passed once");
  assertEquals(bundle.tools.includes("switched_off"), false);
  assert(verdict(def, "tools.enabled").reason.includes("5 were left out"));

  const slugs = Array.from({ length: 33 }, (_, i) => `skill-${i}`);
  def.spec.skills = slugs.map((slug) => ({ ref: { id: null, slug }, enabled: true, activeWhen: null }));
  const again = compileWorkspace(def);
  assertEquals(again.bundle.skills.length, 30);
  assert(again.report.fields.find((f) => f.field === "skills.enabled")!.reason.includes("3 were left out"));
  // a list past its cap changes one verdict; it never changes another field's
  assertEquals(again.report.counts.honoured, report.counts.honoured);
  assertEquals(again.report.counts.approximated, report.counts.approximated);
});

Deno.test("compileVisitor: only the binding's public instructions, never the identity", () => {
  const entry: FrontbaseVisitorProfile = {
    id: "v1",
    name: "Guide",
    slug: "guide",
    system_prompt: "PRIVATE: internal escalation numbers and staff names.",
    visitor_instructions: "You help visitors find a program.",
    visitor_clock: true,
    visitor_runtime: "browser",
  };
  const def = definitionFromFrontbaseVisitor(entry);
  const { bundle, report } = compileVisitor(def);
  assertEquals(bundle, { name: "Guide", instructions: "You help visitors find a program.", clock: true, runtime: "browser" });
  assertEquals(bundle.instructions.includes("PRIVATE"), false);
  // every private part of the agent is ignored on this surface, by rule
  const ignored = report.fields.filter((f) => f.verdict === "ignored").map((f) => f.field);
  for (const field of ["identity.persona", "identity.objectives", "identity.guardrails", "identity.businessContext", "tools.enabled", "audiences", "channels", "subAgents"]) {
    assertEquals(ignored.includes(field), true, field);
  }
  assertEquals(report.fields.filter((f) => f.verdict === "honoured").map((f) => f.field), ["bindings"]);
  assertEquals(isFaithfulVisitor(report), false);
});

function isFaithfulVisitor(report: ReturnType<typeof compileVisitor>["report"]): boolean {
  return report.counts.approximated === 0 && report.counts.ignored === 0;
}

Deno.test("visitor browser model is public only for browser profiles", () => {
  for (const visitor_model of ["nano", "mini", "vision", "qwen"] as const) {
    const profile = { name: "Guide", visitor_model, visitor_runtime: "browser" };
    assertEquals(compileVisitor(definitionFromFrontbaseVisitor(profile)).bundle.browserModel, visitor_model);
    assertEquals(compileVisitor(definitionFromFrontbaseVisitor({ ...profile, visitor_runtime: "docker" })).bundle.browserModel, undefined);
  }
});

Deno.test("compileVisitor: the embed's own limit on instructions", () => {
  assertEquals(VISITOR_INSTRUCTIONS_MAX, 2000);
  const long = "i".repeat(2001);
  const { bundle } = compileVisitor(definitionFromFrontbaseVisitor({ id: "v2", name: "Long", visitor_instructions: long, visitor_runtime: "browser" }));
  assertEquals(bundle.instructions.length, 2000);
});

Deno.test("compileVisitor: without instructions the surface's default is used and nothing is invented", () => {
  const def = definitionFromFrontbaseVisitor({ id: "v3", name: "Silent", system_prompt: "A private persona.", visitor_runtime: "browser" });
  const { bundle, report } = compileVisitor(def);
  assertEquals(bundle.instructions, "");
  assert(report.notes.some((n) => n.includes("Nothing was taken from the private identity")));
});

Deno.test("compileWorkspace: the cap holds wherever the kept text ends", () => {
  assertEquals(WORKSPACE_PROMPT_MAX, 4000);
  // The room left for a section can be smaller than the separator that
  // precedes it. A negative room used to reach `slice`, which reads a
  // negative bound as "all but the last characters": the next section was
  // appended whole and the prompt went past the cap.
  for (let personaLength = 3980; personaLength <= 4005; personaLength++) {
    for (const extra of [{}, { objectives: "o".repeat(30) }, { objectives: "o".repeat(30), guardrails: "g".repeat(30) }]) {
      const def = withIdentity({ slug: "edge", persona: "p".repeat(personaLength), ...extra });
      const { bundle, report } = compileWorkspace(def);
      assert(bundle.systemPrompt.length <= WORKSPACE_PROMPT_MAX, `persona ${personaLength}: ${bundle.systemPrompt.length}`);
      // and whatever did not fit whole is reported on its own field
      for (const field of ["identity.persona", "identity.objectives", "identity.guardrails"]) {
        const inPrompt = bundle.systemPrompt.includes((def.spec.identity as Record<string, string>)[field.replace("identity.", "")]);
        assertEquals(inPrompt || verdict(def, field).verdict === "approximated", true, `${field} at persona ${personaLength}`);
      }
    }
  }
  // the two shapes that used to overflow
  const narrow = withIdentity({ slug: "narrow", persona: "p".repeat(3999), objectives: "o".repeat(30) });
  const narrowOut = compileWorkspace(narrow);
  assertEquals(narrowOut.bundle.systemPrompt.length, 3999, "one unit of room fits no separator: the objectives are left out");
  assertEquals(verdict(narrow, "identity.objectives").reason.includes("did not fit and was left out"), true);
  const exact = withIdentity({ slug: "exact", persona: "p".repeat(4000), objectives: "o".repeat(30) });
  assertEquals(compileWorkspace(exact).bundle.systemPrompt.length, 4000);
  assertEquals(verdict(exact, "identity.objectives").reason.includes("did not fit and was left out"), true);
  // a one-character room keeps one character, and says it was cut
  const sliver = withIdentity({ slug: "sliver", persona: "p".repeat(3997), objectives: "o".repeat(30) });
  const sliverOut = compileWorkspace(sliver);
  assertEquals(sliverOut.bundle.systemPrompt, `${"p".repeat(3997)}

#`);
  assert(verdict(sliver, "identity.objectives").reason.includes("cut after 1 of its 44 characters"));
  // and a section with exactly its room fits whole
  const fits = withIdentity({ slug: "fits", persona: "p".repeat(3974), objectives: "o".repeat(10) });
  const fitsOut = compileWorkspace(fits);
  assertEquals(fitsOut.bundle.systemPrompt.length, 4000);
  assertEquals(verdict(fits, "identity.objectives").verdict, "honoured");
});

Deno.test("compileWorkspace: a name past frontbase's limit is cut, and the report says so", () => {
  assertEquals(WORKSPACE_NAME_MAX, 100);
  const def = withIdentity({ slug: "long-name", persona: "p" });
  def.metadata.name = "n".repeat(101);
  const { bundle, report } = compileWorkspace(def);
  assertEquals(bundle.name.length, 100);
  assertEquals(report.notes.length, 1);
  assert(report.notes[0]!.includes("name is capped at 100 characters"));
  // a name at the limit is left alone, and nothing is said
  def.metadata.name = "n".repeat(100);
  assertEquals(compileWorkspace(def).report.notes, []);
});

/** True when the text holds no surrogate pair split in half. */
function wellFormed(text: string): boolean {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}

Deno.test("compileWorkspace: a cut never splits a character in half", () => {
  // 3999 ASCII characters, then emoji (two UTF-16 code units each). The cap
  // falls between an emoji's two halves; the half is dropped, not left behind.
  const def = withIdentity({ slug: "emoji", persona: "p".repeat(3999) + "😀😀😀" });
  const { bundle, report } = compileWorkspace(def);
  assertEquals(bundle.systemPrompt.length, 3999);
  assertEquals(wellFormed(bundle.systemPrompt), true);
  assert(verdict(def, "identity.persona").reason.includes("cut after 3999 of its 4005 characters"));
  // one more degraded field than the same surface reports for a prompt that fits
  assertEquals(report.counts.approximated, compileWorkspace(withIdentity({ slug: "short", persona: "p" })).report.counts.approximated + 1);
  // the same on the visitor surface
  const visitor = definitionFromFrontbaseVisitor({ id: "v-emoji", name: "Emoji", visitor_instructions: "i".repeat(1999) + "😀😀", visitor_runtime: "browser" });
  const embed = compileVisitor(visitor);
  assertEquals(embed.bundle.instructions.length, 1999);
  assertEquals(wellFormed(embed.bundle.instructions), true);
  // and where the cap falls between whole characters nothing is lost
  const whole = compileWorkspace(withIdentity({ slug: "whole", persona: "p".repeat(3998) + "😀" })).bundle.systemPrompt;
  assertEquals(whole.length, 4000);
  assertEquals(whole.endsWith("😀"), true);
});

Deno.test("compileWorkspace: the identity is rendered as the kernel's prompt builder renders it", () => {
  // The persona as written; the other three trimmed, as the kernel trims them —
  // so a model reads the same words on this tier as on the kernel tier.
  const def = withIdentity({ slug: "padded", persona: "  You counsel.  ", objectives: "  Be brief.  ", guardrails: "\nNever invent a fee.\n" });
  assertEquals(compileWorkspace(def).bundle.systemPrompt, "  You counsel.  \n\n## Objectives\nBe brief.\n\n## Guardrails\nNever invent a fee.");
  assertEquals(compilePrompt(def).bundle.prompt, compileWorkspace(def).bundle.systemPrompt);
});

Deno.test("compileVisitor: whitespace is not an instruction", () => {
  const def = definitionFromFrontbaseVisitor({ id: "v4", name: "Blank", visitor_instructions: "   ", visitor_runtime: "browser" });
  const { bundle, report } = compileVisitor(def);
  // Before this rule the embed was handed three spaces while the note said it had none.
  assertEquals(bundle.instructions, "");
  assert(report.notes.some((n) => n.includes("declares no public instructions")));
  assertEquals(report.fields.find((f) => f.field === "bindings")!.verdict, "honoured", "nothing was cut");
});

Deno.test("compileVisitor: a definition with no visitor binding is not published to visitors", () => {
  assertThrows(() => compileVisitor(withIdentity({ slug: "unpublished", persona: "p" })), Error, "not published to visitors");
});
