/**
 * The handoff fixture: one definition carrying a visitor binding (DEC-013).
 *
 * `schema/examples/agent-with-bindings.json` is the definition the systems
 * that adopt this contract are given first. It is synthetic, it is in the
 * form a saved definition is read back in, and it carries all three binding
 * kinds this version knows. These checks keep it saying what it is said to:
 * a definition the validator takes as it is, whose visitor binding compiles
 * to its public persona and to nothing private.
 *
 * Run: deno task test (from core/)
 */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  compileKernel,
  compilePrompt,
  compileVisitor,
  compileWorkspace,
  type KernelResolution,
  parseAgentDefinition,
} from "./index.ts";

const definition: unknown = JSON.parse(
  Deno.readTextFileSync(
    new URL("./schema/examples/agent-with-bindings.json", import.meta.url),
  ),
);

function parsed() {
  const result = parseAgentDefinition(definition);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

Deno.test("the fixture: a definition the validator takes as it is, with no warning and nothing added", () => {
  const result = parseAgentDefinition(definition);
  assertEquals(result.ok, true);
  assertEquals(result.warnings, []);
  assertEquals(
    result.value,
    definition,
    "the fixture is already in the form a saved definition is read back in",
  );
});

Deno.test("the fixture: it carries all three binding kinds this version knows", () => {
  const def = parsed();
  assertEquals(
    def.spec.bindings.map((b) => `${b.kind}:${b.key}:${b.enabled}`),
    [
      "frontbase.workspace::true",
      "frontbase.visitor:7c1e3a4b-9d2f-4b6a-8e11-2f0a5c7d9e31:true",
      "frontbase.workflow-node:new-inquiry:false",
    ],
  );
});

Deno.test("the fixture: its visitor binding compiles to the public persona, and to nothing private", () => {
  const def = parsed();
  const visitor = compileVisitor(def);
  const binding = def.spec.bindings[1]!;
  assertEquals(visitor.bundle, {
    name: "Practice Assistant",
    instructions: binding.config.instructions,
    clock: true,
    runtime: "browser",
  });
  assertEquals(
    visitor.bundle.instructions.includes(def.spec.identity.persona),
    false,
    "the private persona never reaches a visitor",
  );
  for (const tool of def.spec.tools) {
    assertEquals(
      visitor.bundle.instructions.includes(tool.ref),
      false,
      `the tool name ${tool.ref} never reaches a visitor`,
    );
  }
  // The report says what this surface does not carry.
  assertEquals(visitor.report.counts.ignored > 0, true);
  const scopes = visitor.report.fields.find((f) => f.field === "tools[].scope");
  assertEquals(scopes?.verdict, "ignored", "a visitor embed honours no scope");
});

Deno.test("the fixture: the workspace surface takes the enabled tools and the skill, the prompt surface the identity text", () => {
  const def = parsed();
  const workspace = compileWorkspace(def);
  assertEquals(workspace.bundle.name, "Site Assistant");
  assertEquals(workspace.bundle.tools, [
    "search_projects",
    "book_consultation",
  ]);
  assertEquals(
    workspace.bundle.skills,
    ["consultation-playbook"],
    "a skill named by slug alone travels by its slug",
  );
  assertEquals(
    workspace.report.fields.find((f) => f.field === "tools[].approvalMode")
      ?.verdict,
    "ignored",
    "the browser loop has no approval step",
  );

  const prompt = compilePrompt(def);
  assertStringIncludes(prompt.bundle.prompt, def.spec.identity.persona);
  assertStringIncludes(
    prompt.bundle.prompt,
    "## Guardrails\n" + def.spec.identity.guardrails,
  );
  assertEquals(prompt.bundle.sections.map((s) => s.field), [
    "identity.persona",
    "identity.objectives",
    "identity.guardrails",
    "identity.businessContext",
  ]);
});

Deno.test("the fixture: on the kernel surface, its loop settings travel as written and the report says what the runtime substitutes", () => {
  const def = parsed();
  const resolution: KernelResolution = {
    turn: { channel: "app_chat" },
    fallbackPersona: "x",
    accounts: {},
    skills: { global: [], attached: [] },
    subagents: [],
    externalTools: [],
  };
  const kernel = compileKernel(def, resolution);
  assertEquals(kernel.bundle.loop_config, {
    toolCalling: "text",
    maxToolSteps: 8,
    turnBudgetMs: 60000,
  });
  assertEquals(
    kernel.report.fields.find((f) => f.field === "loop.toolCalling")?.verdict,
    "approximated",
    "this runtime has native tool calling only",
  );
  assertEquals(
    kernel.report.fields.find((f) => f.field === "loop.maxToolSteps")?.verdict,
    "honoured",
    "8 is under the runtime's 50",
  );
  assertEquals(
    kernel.report.fields.find((f) => f.field === "bindings")?.verdict,
    "ignored",
    "the engine does not read bindings yet",
  );
});
