/**
 * Tests for control-plane/fields — the report is complete and honest.
 */
import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fromFileUrl, join } from "https://deno.land/std@0.224.0/path/mod.ts";
import { buildReport, DEFINITION_FIELDS, isFaithful, SURFACES, tierOf, type DefinitionField, type FieldRule } from "./fields.ts";

Deno.test("fields: the list holds no field twice", () => {
  assertEquals(new Set(DEFINITION_FIELDS).size, DEFINITION_FIELDS.length);
});

Deno.test("fields: every surface reports every field exactly once, and the counts add up", () => {
  for (const surface of SURFACES) {
    const report = buildReport(surface);
    assertEquals(report.fields.map((f) => f.field), [...DEFINITION_FIELDS], surface);
    assertEquals(report.surface, surface);
    assertEquals(report.tier, tierOf(surface));
    const sum = report.counts.honoured + report.counts.approximated + report.counts.ignored;
    assertEquals(sum, DEFINITION_FIELDS.length, surface);
  }
});

/** The seven fields a kernel deployment reads from the agent tables, not from the bundle. */
const KERNEL_FROM_TABLES = [
  "behavior.exposeAsTool",
  "behavior.toolLabel",
  "behavior.toolDescription",
  "behavior.sortOrder",
  "channels",
  "audiences",
  "tools[].approvalMode",
] as const;

/** What each field is called on the profile the kernel hydrates. */
const BUNDLE_KEY: Record<DefinitionField, string> = {
  "identity.persona": "persona",
  "identity.objectives": "objectives",
  "identity.guardrails": "guardrails",
  "identity.businessContext": "static_context",
  "prompt.contextConfig": "context_config",
  "prompt.template": "system_prompt_template",
  "model.account": "llm_account",
  "model.model": "model",
  "model.fallbackAccount": "fallback_llm_account",
  "model.visionAccount": "vision_llm_account",
  "model.generation": "generation",
  "model.limits.dailyTurns": "daily_turn_limit",
  "model.limits.dailyTokens": "daily_token_limit",
  "behavior.passthroughMode": "passthrough_mode",
  "behavior.showToolCalls": "show_tool_calls",
  "behavior.exposeAsTool": "expose_as_tool",
  "behavior.toolLabel": "tool_label",
  "behavior.toolDescription": "tool_description",
  "behavior.sortOrder": "sort_order",
  "channels": "channels",
  "audiences": "audiences",
  // For a field the compile applies, the container the engine reads (`profile.tools`, `profile.skills`, …).
  "tools.enabled": "tools",
  "tools[].scope": "scope",
  "tools[].activeWhen": "active_when",
  "tools[].approvalMode": "approval_mode",
  "skills.enabled": "skills",
  "skills[].activeWhen": "skills",
  "subAgents": "subagents",
  "externalTools": "mcp_servers",
  "bindings": "bindings",
  // Loop settings: the engine reads the column off the profile through its limit helpers.
  "loop.toolCalling": "loop_config",
  "loop.maxToolSteps": "loop_config",
  "loop.turnBudgetMs": "loop_config",
};

Deno.test("fields: the kernel table claims only what the bundle carries", () => {
  const kernel = buildReport("kernel");
  const byVerdict = (verdict: string) => kernel.fields.filter((f) => f.verdict === verdict).map((f) => f.field);
  // Ignored: the engine has no mechanism for them.
  assertEquals(byVerdict("ignored"), ["model.generation", "bindings"]);
  // Approximated: a kernel deployment honours them, but by reading the agent
  // tables at turn time — routing, the approval gate, the parent's sub-agent
  // read — not through the bundle. A report that said "honoured" would
  // promise something a bundle handed over on its own cannot keep.
  assertEquals(byVerdict("approximated"), [...KERNEL_FROM_TABLES]);
  for (const field of KERNEL_FROM_TABLES) {
    const reason = kernel.fields.find((f) => f.field === field)!.reason;
    assert(reason.startsWith("Not read from this bundle:"), `${field}: ${reason}`);
    assert(reason.includes("from the agent tables"), `${field}: ${reason}`);
  }
  // Honoured: the other twenty-one. Each reason says which of two things that means.
  assertEquals(byVerdict("honoured"), DEFINITION_FIELDS.filter((f) => !(KERNEL_FROM_TABLES as readonly string[]).includes(f) && f !== "model.generation" && f !== "bindings"));
  assertEquals(kernel.counts, { honoured: 24, approximated: 7, ignored: 2 });
  for (const report of kernel.fields) {
    if (report.verdict !== "honoured") continue;
    assert(report.reason.startsWith("Read from this bundle") || report.reason.startsWith("Applied to the bundle"), `${report.field}: ${report.reason}`);
  }
});

// The test above states a rule about the kernel's own code. This one checks
// that rule against it, so the table cannot go stale in silence: a field is
// "honoured" only while the engine reads its key off a hydrated profile.
const CORE = fromFileUrl(new URL("../", import.meta.url));

/** The kernel's turn-time sources: everything under `core/` except tests, the stores (which read rows, not profiles), the vendored workflow engine and this folder. */
function kernelSources(dir = CORE, out: string[] = []): string[] {
  for (const entry of Deno.readDirSync(dir)) {
    const full = join(dir, entry.name);
    if (entry.isDirectory) {
      if (["control-plane", "backends", "workflow", "npm", "node_modules", "kernel-bundle"].includes(entry.name)) continue;
      kernelSources(full, out);
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts") && entry.name !== "schema_sql.ts") {
      out.push(full);
    }
  }
  return out;
}

Deno.test("fields: a field the kernel table calls honoured is read off a profile by the engine, and one it calls approximated is not", () => {
  const sources = kernelSources();
  assert(sources.length > 10, `found ${sources.length} kernel sources`);
  const text = sources.map((file) => Deno.readTextFileSync(file)).join("\n");
  const kernel = buildReport("kernel");
  const readOff = (key: string) => new RegExp(`\\bprofile\\.${key}\\b`).test(text);
  for (const report of kernel.fields) {
    if (report.verdict !== "honoured") continue;
    const key = BUNDLE_KEY[report.field as DefinitionField];
    if (report.reason.startsWith("Applied to the bundle")) {
      // The bundle holds what the grants admit, in this container, and the engine reads the container.
      assertEquals(readOff(key), true, `${report.field} is applied into "profile.${key}", and no kernel source reads that any more: update fields.ts or the kernel`);
    } else if (key === "scope" || key === "active_when") {
      // A tool's scope and gate are read off the profile's tool rows when the toolset is composed.
      assertEquals(readOff("tools") && new RegExp(`\\brow\\.${key}\\b`).test(text), true, `${report.field} is marked honoured, and no kernel source reads "row.${key}" off profile.tools any more: update fields.ts or the kernel`);
    } else {
      assertEquals(readOff(key), true, `${report.field} is marked honoured, and no kernel source reads "profile.${key}" any more: update fields.ts or the kernel`);
    }
  }
  // The agent's own channels, order, exposure and audiences, and a tool's
  // approval mode, are never read off the profile a turn runs on. (A parent
  // reads a child's exposure through its sub-agent rows, and routing reads
  // the tables.)
  for (const key of ["expose_as_tool", "tool_label", "tool_description", "channels", "sort_order", "audiences", "approval_mode"]) {
    assertEquals(new RegExp(`\\bprofile\\.${key}\\b`).test(text), false, `the engine now reads profile.${key}: update fields.ts`);
  }
});

Deno.test("fields: no reduced surface claims to honour what it cannot", () => {
  for (const surface of ["browser.visitor", "prompt"] as const) {
    const honoured = buildReport(surface).fields.filter((f) => f.verdict === "honoured").map((f) => f.field);
    // A visitor reads only its binding; a prompt-only consumer reads only the identity.
    assertEquals(honoured, surface === "prompt" ? ["identity.persona", "identity.objectives", "identity.guardrails", "identity.businessContext"] : ["bindings"]);
  }
});

Deno.test("fields: a visitor surface never reads the private identity", () => {
  const visitor = buildReport("browser.visitor");
  for (const field of ["identity.persona", "identity.objectives", "identity.guardrails", "identity.businessContext"] as const) {
    const entry = visitor.fields.find((f) => f.field === field)!;
    assertEquals(entry.verdict, "ignored", field);
    assert(entry.reason.includes("nothing is derived from the private identity"), field);
  }
});

Deno.test("fields: every non-honoured verdict carries a reason a person can act on", () => {
  for (const surface of SURFACES) {
    for (const f of buildReport(surface).fields) {
      if (f.verdict === "honoured") continue;
      assert(f.reason.length >= 20, `${surface} ${f.field}: reason too short to act on`);
      assert(!/^(ignored|approximated|not supported|n\/a)$/i.test(f.reason), `${surface} ${f.field}: reason is a label`);
    }
  }
});

Deno.test("fields: overrides replace the table for that field only", () => {
  const overrides: Partial<Record<DefinitionField, FieldRule>> = {
    "identity.persona": { verdict: "approximated", reason: "capped" },
  };
  const report = buildReport("browser.workspace", overrides, ["a note"]);
  const persona = report.fields.find((f) => f.field === "identity.persona")!;
  assertEquals(persona, { field: "identity.persona", verdict: "approximated", reason: "capped" });
  assertEquals(report.counts.approximated, buildReport("browser.workspace").counts.approximated + 1);
  assertEquals(report.notes, ["a note"]);
});

Deno.test("fields: an override naming a field outside the list throws", () => {
  const stray = { "spec.something": { verdict: "ignored", reason: "x" } } as unknown as Partial<Record<DefinitionField, FieldRule>>;
  assertThrows(() => buildReport("kernel", stray), Error, "unknown field");
});

Deno.test("fields: isFaithful is false as soon as one field is dropped or degraded", () => {
  assert(isFaithful({ tier: "kernel", surface: "kernel", fields: [], notes: [], counts: { honoured: 30, approximated: 0, ignored: 0 } }));
  assertEquals(isFaithful({ tier: "kernel", surface: "kernel", fields: [], notes: [], counts: { honoured: 29, approximated: 1, ignored: 0 } }), false);
  assertEquals(isFaithful({ tier: "kernel", surface: "kernel", fields: [], notes: [], counts: { honoured: 29, approximated: 0, ignored: 1 } }), false);
});
