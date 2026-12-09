/**
 * Tests for control-plane/compile-kernel — the bundle IS what the kernel's
 * own hydration builds.
 *
 * `resolveAgentProfile` (the kernel function that reads the tables) and
 * `compileKernel` are given the same rows and compared. If the two ever
 * disagree, an agent served through its definition behaves differently from
 * the same agent read from the tables, which is exactly what DEC-139 forbids.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DEFAULT_MAX_TOOL_STEPS, maxToolStepsFor, resolveAgentProfile, type AgentProfile } from "../agent-profile.ts";
import { configureBranding, type ConsumerBranding } from "../kernel/consumer-config.ts";
import { compileKernel } from "./compile-kernel.ts";
import { definitionFromStoreRows, resolutionFromStoreRows, type StoreRows } from "./adapters/store-rows.ts";
import { parseAgentDefinition } from "./validate.ts";
import { KERNEL_MAX_TOOL_STEPS, type KernelAgentProfile } from "./types.ts";
import { BARE_ROWS, DEAD_ID, FALLBACK_PERSONA, FULL_ROWS, HELPER_ID, MCP_ID, PROFILE_ID, RESEARCH_ID, stubStore } from "./testing/fixtures.ts";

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

type Turn = { channel: string; entityType?: string | null; route?: string | null };

/** What the kernel builds from these rows for this turn. */
async function kernelBundle(rows: StoreRows, profileId: string, turn: Turn): Promise<AgentProfile> {
  return await resolveAgentProfile(stubStore(rows), {
    authUserId: "auth-user-1",
    contactId: 42,
    channel: turn.channel,
    profileId,
    viewing: { entityType: turn.entityType ?? null, route: turn.route ?? null },
  });
}

/** What the contract builds from the same rows for the same turn. */
function contractBundle(rows: StoreRows, turn: Turn) {
  const definition = definitionFromStoreRows(rows);
  const resolution = resolutionFromStoreRows(rows, turn, { fallbackPersona: FALLBACK_PERSONA });
  return compileKernel(definition, resolution);
}

const TURNS: Turn[] = [
  { channel: "whatsapp" },
  { channel: "whatsapp", entityType: "contact", route: "/contacts/5" },
  { channel: "whatsapp", entityType: "institution", route: "/programs" },
  { channel: "app_chat" },
  { channel: "api", entityType: null, route: null },
];

Deno.test("compileKernel: equals the kernel's own hydration on every turn (full agent)", async () => {
  for (const turn of TURNS) {
    const kernel = await kernelBundle(FULL_ROWS, PROFILE_ID, turn);
    const { bundle } = contractBundle(FULL_ROWS, turn);
    assertEquals(bundle, kernel, JSON.stringify(turn));
  }
});

Deno.test("compileKernel: equals the kernel's own hydration for a minimal agent, including the fallback persona", async () => {
  const kernel = await kernelBundle(BARE_ROWS, HELPER_ID, { channel: "app_chat" });
  const { bundle } = contractBundle(BARE_ROWS, { channel: "app_chat" });
  assertEquals(bundle, kernel);
  assertEquals(bundle.persona, FALLBACK_PERSONA, "an empty persona falls back to the consumer's");
  assertEquals(bundle.tools, []);
  assertEquals(bundle.skills, []);
  assertEquals(bundle.subagents, []);
  assertEquals(bundle.llm_account, null);
  assertEquals(bundle.vision_llm_account?.id, bundle.vision_llm_account_id);
});

Deno.test("compileKernel: the hydration is right in its own right, not only equal", async () => {
  const { bundle } = contractBundle(FULL_ROWS, { channel: "app_chat" });
  // enabled tool rows only
  assertEquals(bundle.tools.map((t) => t.tool_name), ["search_programs", "send_email"]);
  // the gated attached skill is withheld on an unrouted turn; the duplicate slug loses to the global one
  assertEquals(bundle.skills.map((s) => s.name), ["Escalation Policy", "Counseling Playbook"]);
  // the route gate admits it on a contact page
  const routed = contractBundle(FULL_ROWS, { channel: "app_chat", route: "/contacts/5" }).bundle;
  assertEquals(routed.skills.map((s) => s.name), ["Escalation Policy", "Counseling Playbook", "Contact Notes"]);
  // only the sub-agent exposed as a tool is offered, with its budget
  assertEquals(bundle.subagents, [{
    subagentProfileId: bundle.subagents[0]!.subagentProfileId,
    slug: "counselor-research",
    toolLabel: null,
    toolDescription: "Research librarian.",
    descriptionOverride: null,
    deadlineMs: 120000,
    maxSteps: 15,
  }]);
  // the inactive registry row is not offered
  assertEquals(bundle.mcp_servers.map((s) => s.slug), ["memory-server"]);
  assertEquals(bundle.http_tools.map((s) => s.slug), ["post-lead"]);
  assertEquals(bundle.http_tools[0]!.read_only, false);
  assertEquals(bundle.llm_account?.id, bundle.llm_account_id);
  assertEquals(bundle.fallback_llm_account?.id, bundle.fallback_llm_account_id);
});

Deno.test("compileKernel: the rows make a definition the validator accepts", () => {
  for (const rows of [FULL_ROWS, BARE_ROWS]) {
    const parsed = parseAgentDefinition(definitionFromStoreRows(rows));
    assert(parsed.ok, JSON.stringify(parsed.ok ? [] : parsed.issues));
    assertEquals(parsed.warnings, []);
  }
});

Deno.test("compileKernel: the report says what the bundle carries and what it does not, and notes what was held back", () => {
  const heldBack = [
    "1 disabled tool grant(s) were not passed.",
    "1 attached skill(s) are gated out for this turn.",
    "1 attached external tool(s) are inactive in the registry and were not passed.",
  ];
  // A turn with no page behind it: the route-gated skill is withheld.
  const unrouted = contractBundle(FULL_ROWS, { channel: "whatsapp" }).report;
  assertEquals(unrouted.tier, "kernel");
  assertEquals(unrouted.surface, "kernel");
  // Approximated: the seven fields a kernel deployment reads from the agent
  // tables rather than from the bundle, and the one attached agent that is
  // not exposed as a tool.
  assertEquals(unrouted.counts, { honoured: 23, approximated: 8, ignored: 2 });
  assertEquals(unrouted.fields.filter((f) => f.verdict === "approximated").map((f) => f.field), [
    "behavior.exposeAsTool",
    "behavior.toolLabel",
    "behavior.toolDescription",
    "behavior.sortOrder",
    "channels",
    "audiences",
    "tools[].approvalMode",
    "subAgents",
  ]);
  assert(unrouted.fields.find((f) => f.field === "subAgents")!.reason.includes("not exposed as tools"));
  assertEquals(unrouted.notes, heldBack);

  // On a contact page that skill is admitted, and its note goes away.
  const routed = contractBundle(FULL_ROWS, { channel: "whatsapp", route: "/contacts/5" }).report;
  assertEquals(routed.notes, [heldBack[0], heldBack[2]]);
  // a note never dresses up as a verdict: the counts are the table's
  assertEquals(routed.counts, unrouted.counts);
});

const verdictOf = (report: ReturnType<typeof contractBundle>["report"], field: string) => report.fields.find((f) => f.field === field)!;

Deno.test("compileKernel: nothing the engine will not receive leaves in silence", () => {
  // An empty persona: the engine answers with the consumer's default, and the report says so on that field.
  const bare = contractBundle(BARE_ROWS, { channel: "app_chat" }).report;
  assertEquals(verdictOf(bare, "identity.persona").verdict, "approximated");
  assert(verdictOf(bare, "identity.persona").reason.includes("persona is empty"));

  // An attached agent that is not exposed as a tool cannot be called. With every attached agent exposed, the field is honoured.
  const exposed = { ...FULL_ROWS, subagents: [FULL_ROWS.subagents[0]!] };
  assertEquals(verdictOf(contractBundle(exposed, { channel: "whatsapp" }).report, "subAgents").verdict, "honoured");
  const unexposed = { ...FULL_ROWS, subagents: [FULL_ROWS.subagents[1]!] };
  const unexposedField = verdictOf(contractBundle(unexposed, { channel: "whatsapp" }).report, "subAgents");
  assertEquals(unexposedField.verdict, "approximated");
  assert(unexposedField.reason.includes("1 attached agent(s) are not exposed as tools"));
  assert(unexposedField.reason.includes("expose as a tool"), "it names the next action");

  // An active registry row the engine cannot use (an MCP server with no endpoint) is not passed, and is counted.
  const retired = FULL_ROWS.externalTools[2]!.tool as Record<string, unknown>;
  const broken = { ...FULL_ROWS, externalTools: [...FULL_ROWS.externalTools, { tool: { ...retired, id: DEAD_ID, slug: "no-endpoint", is_active: true, endpoint_url: null } }] };
  const incomplete = contractBundle(broken, { channel: "whatsapp" });
  assertEquals(incomplete.bundle.mcp_servers.map((s) => s.slug), ["memory-server"]);
  const external = verdictOf(incomplete.report, "externalTools");
  assertEquals(external.verdict, "approximated");
  assert(external.reason.includes("1 attached external tool(s) are incomplete in the registry"));
  assert(external.reason.includes("Complete the tool's registry entry"), "it names the next action");
});

Deno.test("compileKernel: a grant that nothing in this deployment holds is said, not skipped", () => {
  // The rows decide what the engine can be handed. A grant for a sub-agent,
  // an external tool or a skill that has no row here is not passed — exactly
  // like a model account the deployment does not have — and is reported on
  // its own field, with what to do about it.
  const rows = FULL_ROWS;
  const definition = definitionFromStoreRows(rows);
  definition.spec.subAgents.push({ ref: "ghost-agent", enabled: true });
  definition.spec.externalTools.push({ ref: "ghost-tool", enabled: true });
  definition.spec.skills.push({ ref: { id: null, slug: "not-attached" }, enabled: true });
  const { bundle, report } = compileKernel(definition, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(bundle.subagents.map((s) => s.subagentProfileId), [RESEARCH_ID]);
  assertEquals(bundle.mcp_servers.map((s) => s.id), [MCP_ID]);
  assertEquals(bundle.skills.some((s) => s.slug === "not-attached"), false);
  for (const [field, what] of [
    ["subAgents", "1 granted agent(s) are not attached"],
    ["externalTools", "1 granted external tool(s) are not attached"],
    ["skills.enabled", "1 granted skill(s) match no skill this deployment holds"],
  ] as const) {
    const entry = verdictOf(report, field);
    assertEquals(entry.verdict, "approximated", field);
    assert(entry.reason.includes(what), `${field}: ${entry.reason}`);
    assert(entry.reason.includes("or remove the grant"), `${field}: it names the next action`);
  }
  // Two things degrade `subAgents` in this compile — the attached agent that
  // is not exposed, and the granted one that is not attached — and both are said.
  const subAgents = verdictOf(report, "subAgents").reason;
  assert(subAgents.includes("not exposed as tools") && subAgents.includes("not attached"), subAgents);
  // …and a skill named by id alone, against rows that carry no id. Whether it
  // is attached cannot be checked here; it is still not passed, so it is said.
  const byId = definitionFromStoreRows(rows);
  byId.spec.skills.push({ ref: { id: "sk-not-attached", slug: null }, enabled: true });
  const idOnly = compileKernel(byId, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(idOnly.bundle.skills.length, bundle.skills.length);
  const idOnlyField = verdictOf(idOnly.report, "skills.enabled");
  assertEquals(idOnlyField.verdict, "approximated");
  assert(idOnlyField.reason.includes("1 granted skill(s) match no skill"), idOnlyField.reason);
  assert(idOnlyField.reason.includes("named by id alone, and the rows carry no skill id"), idOnlyField.reason);
  assert(idOnlyField.reason.includes("give the rows their skill ids"), "it names the next action");
  // a disabled grant needs no row
  const off = definitionFromStoreRows(rows);
  off.spec.subAgents.push({ ref: HELPER_ID, enabled: false });
  off.spec.externalTools.push({ ref: DEAD_ID, enabled: false });
  const quiet = compileKernel(off, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA })).report;
  // the seven the bundle never carries, and the fixture's one attached agent that is not exposed — nothing about the grants just added
  assertEquals(quiet.fields.filter((f) => f.verdict === "approximated").map((f) => f.field).length, 8);
  assertEquals(verdictOf(quiet, "subAgents").reason.includes("granted agent(s) are not attached"), false);
  // and a global skill satisfies a grant by slug: the engine lists it anyway
  const global = definitionFromStoreRows(rows);
  global.spec.skills.push({ ref: { id: null, slug: "escalation-policy" }, enabled: true });
  assertEquals(
    verdictOf(compileKernel(global, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA })).report, "skills.enabled").verdict,
    "honoured",
  );
});

Deno.test("compileKernel: an account id is looked up among the deployment's accounts only", () => {
  // A plain object also answers to `constructor` and the like; none of them is a model account.
  for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    const definition = definitionFromStoreRows(FULL_ROWS);
    definition.spec.model.account = id;
    definition.spec.model.fallbackAccount = id;
    definition.spec.model.visionAccount = id;
    const { bundle, report } = compileKernel(definition, resolutionFromStoreRows(FULL_ROWS, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
    assertEquals(bundle.llm_account, null, id);
    assertEquals(bundle.fallback_llm_account, null, id);
    assertEquals(bundle.vision_llm_account, null, id);
    for (const field of ["model.account", "model.fallbackAccount", "model.visionAccount"]) {
      assertEquals(verdictOf(report, field).verdict, "approximated", `${field}: ${id}`);
    }
  }
});

Deno.test("compileKernel: a skill grant the rows cannot be matched to is said, not skipped", () => {
  // A definition read from a stored revision names a skill by id. The kernel's
  // skill read returns no id, so the grant cannot be found and its decision
  // cannot be applied. The skill is passed (the store returns enabled rows)
  // and the report says the definition's decision was not applied.
  const rows: StoreRows = { ...FULL_ROWS, skillRows: [{ skill_id: "sk-notes", enabled: false, active_when: null }] };
  const definition = definitionFromStoreRows(rows);
  assertEquals(definition.spec.skills, [{ ref: { id: "sk-notes", slug: null }, enabled: false, activeWhen: null }]);
  const turn = { channel: "app_chat", route: "/contacts/5" };
  const blind = contractBundle(rows, turn);
  assertEquals(blind.bundle.skills.map((s) => s.slug), ["escalation-policy", "counseling-playbook", "contact-notes"]);
  const skills = verdictOf(blind.report, "skills.enabled");
  assertEquals(skills.verdict, "approximated");
  assert(skills.reason.includes("3 attached skill(s) could not be matched to a grant"));

  // A host that joins the junction gives each row its skill id; now the grant is found and applied.
  const joined: StoreRows = { ...rows, skills: rows.skills.map((r) => ({ ...r, skill_id: (r.skill as { slug: string }).slug === "contact-notes" ? "sk-notes" : "sk-other" })) };
  const seen = contractBundle(joined, turn);
  assertEquals(seen.bundle.skills.map((s) => s.slug), ["escalation-policy", "counseling-playbook"]);
  assertEquals(verdictOf(seen.report, "skills.enabled").verdict, "honoured");
  assertEquals(verdictOf(seen.report, "skills[].activeWhen").verdict, "honoured");
  assert(seen.report.notes.includes("1 attached skill(s) are disabled in the definition and were not passed."));
  // blind, the gate that decided was the row's own
  assertEquals(verdictOf(blind.report, "skills[].activeWhen").verdict, "approximated");
});

Deno.test("compileKernel: what the definition says wins over the rows", () => {
  const rows = FULL_ROWS;
  const definition = definitionFromStoreRows(rows);
  definition.spec.tools.find((t) => t.ref === "send_email")!.enabled = false;
  definition.spec.subAgents[0]!.enabled = false;
  definition.spec.externalTools.find((t) => t.ref === bundleToolId(rows))!.enabled = false;
  const { bundle, report } = compileKernel(definition, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(bundle.tools.map((t) => t.tool_name), ["search_programs"]);
  assertEquals(bundle.subagents, []);
  assertEquals(bundle.mcp_servers, []);
  assert(report.notes.some((n) => n.includes("disabled tool grant")));
  assert(report.notes.some((n) => n.includes("sub-agent attachment")));
  // an external tool switched off in the definition is counted too
  assert(report.notes.some((n) => n.includes("1 external tool attachment(s) are disabled")));
});

Deno.test("compileKernel: a sub-agent's budget and description come from the grant where it states them", () => {
  const rows = FULL_ROWS;
  const definition = definitionFromStoreRows(rows);
  // the stored attachment: 120000 ms, 15 steps, no description override
  definition.spec.subAgents = [definition.spec.subAgents[0]!];
  definition.spec.subAgents[0] = { ...definition.spec.subAgents[0]!, deadlineMs: 5000, maxSteps: 3, descriptionOverride: "Kept short." };
  const { bundle } = compileKernel(definition, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(bundle.subagents[0]!.deadlineMs, 5000);
  assertEquals(bundle.subagents[0]!.maxSteps, 3);
  assertEquals(bundle.subagents[0]!.descriptionOverride, "Kept short.");
  // a grant that states no budget leaves the row's in place
  const unstated = definitionFromStoreRows(rows);
  unstated.spec.subAgents = [{ ref: RESEARCH_ID, enabled: true }];
  const fromRow = compileKernel(unstated, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(fromRow.bundle.subagents[0]!.deadlineMs, 120000);
  assertEquals(fromRow.bundle.subagents[0]!.maxSteps, 15);
});

function bundleToolId(rows: StoreRows): string {
  const tool = rows.externalTools[0]!.tool as { id: string };
  return tool.id;
}

Deno.test("compileKernel: the agent's loop settings ride in the bundle, and what the runtime cannot honour is said", () => {
  // The fixture's agent set its own step cap (12): it is in the bundle as the
  // column's own shape, which is also why the bundle still equals hydration.
  const definition = definitionFromStoreRows(FULL_ROWS);
  assertEquals(definition.spec.loop, { maxToolSteps: 12 });
  const resolution = resolutionFromStoreRows(FULL_ROWS, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA });
  const plain = compileKernel(definition, resolution);
  assertEquals(plain.bundle.loop_config, { maxToolSteps: 12 });
  for (const field of ["loop.toolCalling", "loop.maxToolSteps", "loop.turnBudgetMs"]) {
    assertEquals(verdictOf(plain.report, field).verdict, "honoured", field);
  }
  // This runtime has one tool-calling mode. An agent that asks for the other gets this one, and the report says so.
  definition.spec.loop = { toolCalling: "text" };
  const text = compileKernel(definition, resolution);
  assertEquals(text.bundle.loop_config, { toolCalling: "text" }, "the setting is carried as asked; the engine decides what it can do with it");
  const calling = verdictOf(text.report, "loop.toolCalling");
  assertEquals(calling.verdict, "approximated");
  assert(calling.reason.includes("native function calling"), calling.reason);
  // An agent can only tighten: a step cap above the runtime's is cut, and reported.
  definition.spec.loop = { maxToolSteps: KERNEL_MAX_TOOL_STEPS + 50 };
  const raised = compileKernel(definition, resolution);
  const steps = verdictOf(raised.report, "loop.maxToolSteps");
  assertEquals(steps.verdict, "approximated");
  assert(steps.reason.includes(`this runtime's limit is ${KERNEL_MAX_TOOL_STEPS}`), steps.reason);
  assertEquals(steps.reason.includes("Lower it to"), true, "it names the next action");
  definition.spec.loop = { maxToolSteps: KERNEL_MAX_TOOL_STEPS };
  assertEquals(verdictOf(compileKernel(definition, resolution).report, "loop.maxToolSteps").verdict, "honoured", "the limit itself is allowed");
  // a turn budget is read as asked; whether the deployment's wall clock is shorter is the deployment's to say
  definition.spec.loop = { turnBudgetMs: 20_000 };
  assertEquals(compileKernel(definition, resolution).bundle.loop_config, { turnBudgetMs: 20_000 });
  assertEquals(verdictOf(compileKernel(definition, resolution).report, "loop.turnBudgetMs").verdict, "honoured");
});

Deno.test("compileKernel: the engine really stops at the step cap the bundle carries", async () => {
  // Not only a report: the kernel's own limit helpers read the hydrated profile.
  const hydrated = await resolveAgentProfile(stubStore(FULL_ROWS), {
    authUserId: "auth-user-1",
    contactId: 42,
    channel: "whatsapp",
    profileId: PROFILE_ID,
  });
  assertEquals(maxToolStepsFor(hydrated), 12, "the agent's own cap");
  const widened = { ...FULL_ROWS, profile: { ...FULL_ROWS.profile!, loop_config: { maxToolSteps: 500 } } };
  assertEquals(maxToolStepsFor(await resolveAgentProfile(stubStore(widened), { authUserId: "u", contactId: 1, channel: "whatsapp", profileId: PROFILE_ID })), KERNEL_MAX_TOOL_STEPS, "never above the runtime's");
  assertEquals(KERNEL_MAX_TOOL_STEPS, DEFAULT_MAX_TOOL_STEPS, "the contract's figure is the kernel's");
});

Deno.test("compileKernel: a model account the deployment does not have resolves to none and is reported", () => {
  const rows = FULL_ROWS;
  const definition = definitionFromStoreRows(rows);
  definition.spec.model.account = "00000000-0000-4000-8000-000000000000";
  const { bundle, report } = compileKernel(definition, resolutionFromStoreRows(rows, { channel: "whatsapp" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(bundle.llm_account, null);
  assertEquals(bundle.llm_account_id, "00000000-0000-4000-8000-000000000000", "the reference itself is kept");
  const entry = report.fields.find((f) => f.field === "model.account")!;
  assertEquals(entry.verdict, "approximated");
  assert(entry.reason.includes("00000000-0000-4000-8000-000000000000"));
});

/** The pass-through columns are not part of the kernel's type; they ride along as the row has them. */
type Wide = KernelAgentProfile & {
  updated_at?: unknown;
  created_at?: unknown;
  flag_for_later?: unknown;
  is_active?: unknown;
  sort_order?: unknown;
};

Deno.test("compileKernel: columns the contract does not model pass through from the stored row", () => {
  const rows = FULL_ROWS;
  const { bundle } = contractBundle(rows, { channel: "whatsapp" });
  assertEquals((bundle as Wide).updated_at, "2026-12-01T00:00:00+00:00");
  // and a column added after this version would too
  const withExtra = { ...rows, profile: { ...rows.profile!, flag_for_later: "kept" } };
  const later = contractBundle(withExtra, { channel: "whatsapp" }).bundle as Wide;
  assertEquals(later.flag_for_later, "kept");
});

Deno.test("compileKernel: a definition that was never stored compiles without a row", () => {
  const definition = definitionFromStoreRows(BARE_ROWS);
  definition.metadata.id = null;
  definition.metadata.revision = null;
  definition.metadata.createdAt = null;
  definition.metadata.isActive = true;
  definition.metadata.annotations = {};
  const { bundle, report } = compileKernel(definition, resolutionFromStoreRows({ ...BARE_ROWS, profile: null }, { channel: "app_chat" }, { fallbackPersona: FALLBACK_PERSONA }));
  assertEquals(bundle.id, "");
  assertEquals((bundle as Wide).created_at, undefined);
  assertEquals((bundle as Wide).updated_at, undefined);
  // The bundle holds exactly the keys the kernel's type names: the agent-table
  // columns that type does not name are added only where the definition says
  // something other than their default, or the stored row had them.
  for (const key of ["avatar", "is_active", "sort_order", "created_at", "consumer", "tenant", "loop_config"]) {
    assertEquals(key in (bundle as object), false, key);
  }
  // Reported, each by name: the vision account this deployment does not have,
  // the empty persona, and the seven fields a bundle does not carry.
  assertEquals(report.fields.filter((f) => f.verdict === "approximated").map((f) => f.field), [
    "identity.persona",
    "model.visionAccount",
    "behavior.exposeAsTool",
    "behavior.toolLabel",
    "behavior.toolDescription",
    "behavior.sortOrder",
    "channels",
    "audiences",
    "tools[].approvalMode",
  ]);
  assertEquals(report.counts, { honoured: 22, approximated: 9, ignored: 2 });
  // …and the reverse: a definition that states one of those columns puts it in the bundle.
  definition.metadata.isActive = false;
  definition.spec.behavior.sortOrder = 5;
  const stated = compileKernel(definition, resolutionFromStoreRows({ ...BARE_ROWS, profile: null }, { channel: "app_chat" }, { fallbackPersona: FALLBACK_PERSONA })).bundle as Wide;
  assertEquals(stated.is_active, false);
  assertEquals(stated.sort_order, 5);
  assertEquals("created_at" in stated, false);
});

Deno.test("compileKernel: the bundle type IS the kernel's AgentProfile type", () => {
  // True only when the two types are identical, nesting included. A field
  // added to the kernel's type without the mirror (or the reverse) fails here.
  type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
  const mirrorIsExact: Equals<KernelAgentProfile, AgentProfile> = true;
  const mirrorIsAssignable: KernelAgentProfile = null as unknown as AgentProfile;
  const kernelIsAssignable: AgentProfile = null as unknown as KernelAgentProfile;
  assert(mirrorIsExact && typeof mirrorIsAssignable === "object" && typeof kernelIsAssignable === "object");
});
