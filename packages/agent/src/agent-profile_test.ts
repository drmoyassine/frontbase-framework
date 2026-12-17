// Unit tests for resolveSystemPrompt (and the buildToolset loop-guard wiring)
// — TASK-208 / AC-06. Pure fixtures: no DB, no network calls, no env reads.
// (Importing agent-profile.ts pulls npm:ai/zod/liquidjs via Deno's npm cache;
// nothing here executes network behavior.)
// Run: npx --yes deno@2.1.6 test --allow-all supabase/functions/_shared/agent-profile_test.ts
import {
  assert,
  assertEquals,
  assertStringIncludes,
  assertStrictEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildToolset,
  dropWritingAlwaysOnTools,
  getFallbackProfile,
  filterActiveSkills,
  isActiveWhen,
  invokeSubAgent,
  resolveSystemPrompt,
  routeMatches,
  type AgentProfile,
  type PromptContext,
} from "./agent-profile.ts";
import {
  configureBranding,
  configureBuiltinTools,
  configureFieldLabels,
  getAlwaysOnToolNames,
  getBuiltinToolMap,
  type ConsumerBranding,
} from "./kernel/consumer-config.ts";
// TASK-245 phase 2: label maps and branding are consumer data, injected at pack
// load. This suite deliberately runs a STUB tool pack (isolation from crm tool
// names), so it injects NEUTRAL stubs — proving the injection mechanics without
// importing any consumer pack (the app-side twin of this test pins the real
// Studygram values).
const STUB_FIELD_LABELS: Record<string, string> = { full_name: "Name", email: "Email" };
const STUB_BRANDING: ConsumerBranding = {
  fallbackProfileName: "Aster",
  fallbackPersona: "You are Aster, a helpful study-guidance assistant.",
  fallbackObjectives: "Help the caller with their question.",
  orgName: "Acme Tutoring",
  personaFallbackSuffix: "a helpful AI Assistant",
  senderName: "Acme AI Assistant",
  approvalReason: "This action modifies data and needs your approval before it runs.",
  agentName: "acme-agent",
  mcpClientName: "acme-agent-runtime",
};
configureFieldLabels(STUB_FIELD_LABELS);
configureBranding(STUB_BRANDING);
import { registerToolsetContributor } from "./toolset-registry.ts";
import type { CrmTool, SessionContext, ToolCtx } from "./kernel/tool-context.ts";
import { z } from "zod";

// ── Fixtures ────────────────────────────────────────────────────────────────

function makeProfile(over: Partial<AgentProfile> = {}): AgentProfile {
  return { ...getFallbackProfile(), ...over };
}

function makeCtx(over: Partial<PromptContext> = {}): PromptContext {
  return {
    caller: {
      id: "auth-user-1",
      contact_id: 42,
      full_name: "Test User",
      email: "test@example.com",
      contact_type: "internal",
      roles: ["internal_admin"],
      capabilities: ["tasks.write"],
      scope_kind: "all",
      scope_dimensions: [],
      is_admin: true,
    },
    viewing: {
      entity_type: undefined,
      entity_id: undefined,
      entity_label: undefined,
      entity_summary: undefined,
      entity_fields: {},
      entity_org_id: null,
    },
    tools: ["whoami"],
    profile: { name: "Aster", channel: "app_chat", persona: "You are Aster." },
    features: {},
    ...over,
  };
}

/** Extract the `## <heading>` section (up to the next heading) from a prompt. */
function section(prompt: string, heading: string): string {
  const start = prompt.indexOf(`## ${heading}`);
  if (start === -1) return "";
  const rest = prompt.slice(start);
  const next = rest.indexOf("\n\n## ", 1);
  return next === -1 ? rest : rest.slice(0, next);
}

const NOW = "2026-08-29 14:30";
const TZ = "Africa/Cairo";
const SESSION: SessionContext = {
  now: NOW,
  timezone: TZ,
  document_processing: [
    { filename: "transcript.pdf", docId: 9 },
    { filename: "passport.jpg" },
  ],
};
const EXPECTED_DATE_SECTION =
  `## Current date & time\nIt is currently ${NOW} (${TZ}). Use this as "today" when reasoning about dates, deadlines, and relative time.`;

// A block-path profile with no context blocks (sections only).
const BLOCK_PROFILE = makeProfile({
  context_config: { use_raw_template: false, blocks: [] },
});

// ── NO_HALLUCINATION_RULE is always present (all three prompt paths) ────────

Deno.test("resolveSystemPrompt: block path always includes the grounding rule + hardcoded guardrail + URL hint + ids/refusal rule", async () => {
  const out = await resolveSystemPrompt(BLOCK_PROFILE, makeCtx());
  assertStringIncludes(out, "## Grounding in application data");
  assertStringIncludes(out, "must come from a tool call's returned result");
  assertStringIncludes(out, "## Tool Error Handling");
  assertStringIncludes(out, "## App URLs & Navigation");
  assertStringIncludes(out, "## Record ids & tool refusals");
  assertStringIncludes(out, "never construct, guess, or copy one out of an error message");
});

Deno.test("resolveSystemPrompt: raw-template path renders the template, appends session + grounding rule + ids/refusal rule", async () => {
  const profile = makeProfile({
    system_prompt_template:
      "You are {{ profile.name }} on channel {{ profile.channel }} talking to {{ caller.full_name }}.",
    // blocks are IGNORED on the raw path — the caller block below must NOT render
    context_config: {
      use_raw_template: true,
      blocks: [{ id: "c", type: "caller", enabled: true, fields: ["full_name"] }],
    },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assert(out.startsWith("You are Aster on channel app_chat talking to Test User."));
  assertStringIncludes(out, "## Grounding in application data");
  assertStringIncludes(out, "## Record ids & tool refusals");
  // The raw tail carries ONLY session + grounding rule + ids/refusal rule — not the other block-path sections.
  assertEquals(out.includes("## Tool Error Handling"), false);
  assertEquals(out.includes("## App URLs & Navigation"), false);
  assertEquals(out.includes("Caller —"), false);
});

Deno.test("resolveSystemPrompt: use_raw_template=false wins over a set system_prompt_template (block path)", async () => {
  const profile = makeProfile({
    system_prompt_template: "RAW TEMPLATE SHOULD NOT RENDER",
    context_config: { use_raw_template: false, blocks: [] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assertEquals(out.includes("RAW TEMPLATE SHOULD NOT RENDER"), false);
  assertStringIncludes(out, "## Grounding in application data");
});

Deno.test("resolveSystemPrompt: fallback profile (no config, no template) still gets the grounding rule", async () => {
  const ctx = makeCtx({
    viewing: { ...makeCtx().viewing, entity_summary: "Viewing lead: Ziad (#9). Stage: Contacted." },
  });
  const out = await resolveSystemPrompt(getFallbackProfile(), ctx);
  assertStringIncludes(out, "You are Aster, working on behalf of Acme Tutoring.");
  assertStringIncludes(out, "Viewing lead: Ziad (#9). Stage: Contacted."); // FALLBACK_TEMPLATE surfaces the summary
  assertStringIncludes(out, "Keep answers concise.");
  assertStringIncludes(out, "## Grounding in application data");
});

// ── Session block (SessionContext threading) ────────────────────────────────

Deno.test("resolveSystemPrompt: no session block when ctx.session is unset (both paths)", async () => {
  const rawProfile = makeProfile({
    system_prompt_template: "Hi {{ caller.full_name }}.",
    context_config: { use_raw_template: true, blocks: [] },
  });
  for (const out of [await resolveSystemPrompt(BLOCK_PROFILE, makeCtx()), await resolveSystemPrompt(rawProfile, makeCtx())]) {
    assertEquals(out.includes("## Current date & time"), false);
    assertEquals(out.includes("Document currently being processed"), false);
  }
});

Deno.test("resolveSystemPrompt: session block renders fixed now + timezone (block path)", async () => {
  const out = await resolveSystemPrompt(BLOCK_PROFILE, makeCtx({ session: SESSION }));
  assertEquals(section(out, "Current date & time"), EXPECTED_DATE_SECTION);
});

Deno.test("resolveSystemPrompt: session block without timezone omits the parenthetical", async () => {
  const out = await resolveSystemPrompt(BLOCK_PROFILE, makeCtx({ session: { now: "2026-01-01 00:00" } }));
  assertStringIncludes(out, "It is currently 2026-01-01 00:00. Use this as \"today\"");
  assertEquals(out.includes("(Africa/Cairo)"), false);
});

Deno.test("resolveSystemPrompt: session block lists in-flight document_processing docs", async () => {
  // The main turn always holds the always-on escalation tool.
  const out = await resolveSystemPrompt(
    BLOCK_PROFILE,
    makeCtx({ session: SESSION, tools: ["whoami", "escalate_to_tech"] }),
  );
  assertStringIncludes(out, "## Document currently being processed");
  assertStringIncludes(out, "• transcript.pdf");
  assertStringIncludes(out, "• passport.jpg");
  assertStringIncludes(out, "you may flag it to the technical team with the `escalate_to_tech` tool.");
});

Deno.test("resolveSystemPrompt: the session block names the escalation tool only where the model holds it", async () => {
  // A prompt must not point at a tool the model cannot call: a sub-agent
  // inherits the document note but never holds the always-on tools that write.
  const without = await resolveSystemPrompt(BLOCK_PROFILE, makeCtx({ session: SESSION, tools: ["whoami", "search_programs"] }));
  const doc = section(without, "Document currently being processed");
  assertStringIncludes(doc, "• transcript.pdf");
  assertEquals(doc.includes("escalate_to_tech"), false, "no tool name the model does not have");
  assertStringIncludes(
    doc,
    "If the user reports that it never came through or produced a wrong result, say so in your answer so that it can be flagged to the technical team.",
  );
  // The date section is the same whatever the tools are.
  assertEquals(section(without, "Current date & time"), EXPECTED_DATE_SECTION);
});

Deno.test("resolveSystemPrompt: raw-template path also appends the session block", async () => {
  const profile = makeProfile({
    system_prompt_template: "Hi.",
    context_config: { use_raw_template: true, blocks: [] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx({ session: SESSION }));
  assert(out.startsWith("Hi."));
  assertEquals(section(out, "Current date & time"), EXPECTED_DATE_SECTION);
});

// ── 0.4.8: typed lane identity — the approval-cards line is lane-conditional ──

Deno.test("resolveSystemPrompt: the approval-cards line renders ONLY on the interactive lane (both paths)", async () => {
  const RAW_PROFILE = makeProfile({
    system_prompt_template: "Hi.",
    context_config: { use_raw_template: true, blocks: [] },
  });
  for (const profile of [BLOCK_PROFILE, RAW_PROFILE]) {
    const label = profile === BLOCK_PROFILE ? "block path" : "raw-template path";
    // Interactive: the line renders.
    const interactive = await resolveSystemPrompt(profile, makeCtx({ lane: "interactive" }));
    assertStringIncludes(interactive, "## Approvals", `${label}: interactive turns get the approval-cards section`);
    assertStringIncludes(interactive, "approval card", `${label}: the sentence about approval cards is present`);
    // Headless: the sentence about approval cards must NOT appear.
    const headless = await resolveSystemPrompt(profile, makeCtx({ lane: "headless" }));
    assertEquals(headless.includes("approval card"), false, `${label}: headless lanes get no approval-cards sentence`);
    assertEquals(headless.includes("## Approvals"), false, `${label}: no orphan heading either`);
    // Fail-closed: a caller that never set a lane gets NO line (only a
    // positively-interactive turn may claim a user is watching).
    const unset = await resolveSystemPrompt(profile, makeCtx());
    assertEquals(unset.includes("approval card"), false, `${label}: absent lane fails closed`);
    // Sanity: the rest of the always-on tail is lane-independent.
    assertStringIncludes(headless, "Grounding in application data");
  }
});

Deno.test("resolveSystemPrompt: sub-agent threading — the session block depends on the session object and the tool list only", async () => {
  // invokeSubAgent rebuilds the child PromptContext from ToolCtx (not the
  // parent PromptContext) but propagates ctx.session verbatim. Pin that the
  // session block depends ONLY on the session object and the tool names — not
  // on caller or viewing.
  const viewing = {
    entity_type: "lead" as const,
    entity_id: 9,
    entity_label: "Ziad",
    entity_summary: "Viewing lead: Ziad (#9).",
    entity_fields: { full_name: "Ziad" },
    entity_org_id: 3,
  };
  // The main turn holds the always-on escalation tool.
  const parentCtx = makeCtx({
    session: SESSION,
    tools: ["whoami", "search_contacts", "get_contacts", "escalate_to_tech"],
    viewing,
  });
  // The child's toolset is its own (buildToolset minus the always-on writers).
  const childCtx = makeCtx({
    session: SESSION, // SAME object reference, like invokeSubAgent's `session: ctx.session`
    caller: {
      ...makeCtx().caller,
      id: "auth-user-1", // same real caller (hydrated from ctx.caller)…
    },
    tools: ["whoami"],
    viewing: makeCtx().viewing, // reset to empty (invokeSubAgent zeroes viewing)
  });

  const parent = await resolveSystemPrompt(BLOCK_PROFILE, parentCtx);
  const child = await resolveSystemPrompt(BLOCK_PROFILE, childCtx);
  assertEquals(section(child, "Current date & time"), section(parent, "Current date & time"));
  assertEquals(section(child, "Current date & time"), EXPECTED_DATE_SECTION);
  // Same session, same tool names → the same document note, whatever the caller
  // and the page show.
  const siblingCtx = makeCtx({
    session: SESSION,
    tools: ["whoami"],
    caller: { ...makeCtx().caller, id: "auth-user-2", contact_id: 77, is_admin: false, scope_kind: "self" },
    viewing,
  });
  const sibling = await resolveSystemPrompt(BLOCK_PROFILE, siblingCtx);
  assertEquals(
    section(child, "Document currently being processed"),
    section(sibling, "Document currently being processed"),
  );
  // The one difference the tool list makes: the parent names the escalation
  // tool it holds, the child does not.
  const parentDoc = section(parent, "Document currently being processed");
  const childDoc = section(child, "Document currently being processed");
  assertEquals(childDoc.includes("escalate_to_tech"), false);
  assertStringIncludes(parentDoc, "with the `escalate_to_tech` tool.");
  assertEquals(
    childDoc.split("\n\n")[0],
    parentDoc.split("\n\n")[0],
    "the document list itself is the same for the child",
  );
});

// ── Checked-row selection (always-on, block path only) ─────────────────────

Deno.test("resolveSystemPrompt: selection is capped at 25 rows with an overflow note", async () => {
  const summaries = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    label: `App ${i + 1}`,
    ...(i === 2 ? { meta: { status: "open", tags: ["a", "b"] } } : {}),
  }));
  const out = await resolveSystemPrompt(
    BLOCK_PROFILE,
    makeCtx({ features: { selection: { entityType: "applications", summaries } } }),
  );
  assertStringIncludes(out, "Selected 30 applications (and 5 more):");
  assertStringIncludes(out, "#25 App 25"); // last shown row
  assertStringIncludes(out, "#3 App 3 — status: open; tags: a,b"); // meta rendering (arrays comma-joined)
  assertEquals(out.includes("#26"), false); // overflow rows omitted
  assertEquals(out.includes("App 26"), false);
});

Deno.test("resolveSystemPrompt: selection at or under the cap has no overflow note; entityType defaults to items", async () => {
  const out = await resolveSystemPrompt(
    BLOCK_PROFILE,
    makeCtx({
      features: { selection: { summaries: [{ id: 1, label: "A" }, { id: 2, label: "B" }, { id: 3, label: "C" }] } },
    }),
  );
  assertStringIncludes(out, "Selected 3 items: #1 A; #2 B; #3 C.");
  assertEquals(out.includes("(and"), false);
});

Deno.test("resolveSystemPrompt: selection is block-path only (absent on the raw-template path)", async () => {
  const profile = makeProfile({
    system_prompt_template: "Hi.",
    context_config: { use_raw_template: true, blocks: [] },
  });
  const out = await resolveSystemPrompt(
    profile,
    makeCtx({ features: { selection: { entityType: "applications", summaries: [{ id: 1, label: "A" }] } } }),
  );
  assertEquals(out.includes("Selected"), false);
});

Deno.test("resolveSystemPrompt: no selection section without a selection feature", async () => {
  const out = await resolveSystemPrompt(BLOCK_PROFILE, makeCtx());
  assertEquals(out.includes("Selected "), false);
});

// ── Viewing block: detail_fields path vs entity_summary fallback ────────────

Deno.test("resolveSystemPrompt: viewing block formats detail_fields from entity_fields", async () => {
  const profile = makeProfile({
    context_config: {
      use_raw_template: false,
      blocks: [{ id: "v", type: "viewing", enabled: true, detail_fields: ["contact.full_name", "contact.email"] }],
    },
  });
  const out = await resolveSystemPrompt(
    profile,
    makeCtx({
      viewing: {
        entity_type: "contact",
        entity_id: 7,
        entity_label: "Ada Lovelace",
        entity_summary: "SHOULD NOT BE USED WHEN DETAIL FIELDS RENDER",
        entity_fields: { full_name: "Ada Lovelace", email: "ada@example.com", phone: "+20100" },
        entity_org_id: null,
      },
    }),
  );
  // FIELD_LABELS map full_name→"Name", email→"Email"; phone not in detail_fields.
  assertStringIncludes(out, "Viewing contact: Ada Lovelace (#7) — Name: Ada Lovelace | Email: ada@example.com.");
  assertEquals(out.includes("Phone"), false);
  assertEquals(out.includes("SHOULD NOT BE USED"), false);
});

Deno.test("resolveSystemPrompt: viewing detail_fields filter to the entity type (other-entity prefixes dropped)", async () => {
  const profile = makeProfile({
    context_config: {
      use_raw_template: false,
      blocks: [{
        id: "v",
        type: "viewing",
        enabled: true,
        detail_fields: ["contact.full_name", "program.program_name", "status"],
      }],
    },
  });
  const out = await resolveSystemPrompt(
    profile,
    makeCtx({
      viewing: {
        entity_type: "contact",
        entity_id: 7,
        entity_label: "Ada",
        entity_summary: undefined,
        entity_fields: { full_name: "Ada", program_name: "BSc", status: "active" },
        entity_org_id: null,
      },
    }),
  );
  assertStringIncludes(out, "Viewing contact: Ada (#7) — Name: Ada | Status: active.");
  assertEquals(out.includes("Program:"), false); // program.* prefix filtered for a contact entity
});

Deno.test("resolveSystemPrompt: viewing block falls back to entity_summary (no detail_fields, or empty entity_fields)", async () => {
  const summary = "Viewing lead: Ziad (#9) — Stage: Contacted.";
  const noDetail = makeProfile({
    context_config: { use_raw_template: false, blocks: [{ id: "v", type: "viewing", enabled: true }] },
  });
  const out1 = await resolveSystemPrompt(
    noDetail,
    makeCtx({ viewing: { entity_type: "lead", entity_id: 9, entity_label: "Ziad", entity_summary: summary, entity_fields: { lead_stage: "contacted" }, entity_org_id: null } }),
  );
  assertStringIncludes(out1, summary);

  // detail_fields configured but entity_fields EMPTY → still falls back to the summary.
  const withDetail = makeProfile({
    context_config: { use_raw_template: false, blocks: [{ id: "v", type: "viewing", enabled: true, detail_fields: ["contact.full_name"] }] },
  });
  const out2 = await resolveSystemPrompt(
    withDetail,
    makeCtx({ viewing: { entity_type: "contact", entity_id: 9, entity_label: "Ziad", entity_summary: summary, entity_fields: {}, entity_org_id: null } }),
  );
  assertStringIncludes(out2, summary);
});

Deno.test("resolveSystemPrompt: viewing block last resort — label+id line, or Browsing without an id", async () => {
  const profile = makeProfile({
    context_config: { use_raw_template: false, blocks: [{ id: "v", type: "viewing", enabled: true }] },
  });
  const withId = await resolveSystemPrompt(
    profile,
    makeCtx({ viewing: { entity_type: "contact", entity_id: 7, entity_label: "Ada", entity_summary: undefined, entity_fields: {}, entity_org_id: null } }),
  );
  assertStringIncludes(withId, "Viewing contact: Ada (#7)");

  const noId = await resolveSystemPrompt(
    profile,
    makeCtx({ viewing: { entity_type: "contact", entity_id: undefined, entity_label: "Ada", entity_summary: undefined, entity_fields: {}, entity_org_id: null } }),
  );
  assertStringIncludes(noId, "Browsing: Ada");
});

Deno.test("resolveSystemPrompt: viewing block appends filter_summary only when include_list_filters", async () => {
  const mk = (include: boolean) =>
    makeProfile({
      context_config: { use_raw_template: false, blocks: [{ id: "v", type: "viewing", enabled: true, include_list_filters: include }] },
    });
  const ctx = makeCtx({
    viewing: {
      entity_type: "lead",
      entity_id: 9,
      entity_label: "Ziad",
      entity_summary: undefined,
      entity_fields: {},
      filter_summary: "stage=contacted",
      entity_org_id: null,
    },
  });
  assertStringIncludes(await resolveSystemPrompt(mk(true), ctx), "Viewing lead: Ziad (#9) Filters: stage=contacted.");
  const out = await resolveSystemPrompt(mk(false), ctx);
  assertEquals(out.includes("Filters:"), false);
});

Deno.test("resolveSystemPrompt: viewing block empty when no entity_type", async () => {
  const profile = makeProfile({
    context_config: { use_raw_template: false, blocks: [{ id: "v", type: "viewing", enabled: true }] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assertEquals(out.includes("Viewing "), false);
  assertEquals(out.includes("Browsing:"), false);
});

// ── Other context blocks + profile sections ────────────────────────────────

Deno.test("resolveSystemPrompt: caller block formats the configured fields in order", async () => {
  const profile = makeProfile({
    context_config: {
      use_raw_template: false,
      blocks: [{ id: "c", type: "caller", enabled: true, fields: ["full_name", "roles", "email"] }],
    },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assertStringIncludes(out, "Caller — Name: Test User | Roles: internal_admin | Email: test@example.com.");
});

Deno.test("resolveSystemPrompt: history block reports the loaded count", async () => {
  const profile = makeProfile({
    context_config: { use_raw_template: false, blocks: [{ id: "h", type: "history", enabled: true }] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx({ history: { messages: [{}, {}, {}], count: 3 } }));
  assertStringIncludes(out, "Conversation history: 3 prior message(s) loaded in context.");
});

Deno.test("resolveSystemPrompt: custom block renders Liquid against the ctx; disabled blocks are skipped", async () => {
  const profile = makeProfile({
    context_config: {
      use_raw_template: false,
      blocks: [
        { id: "on", type: "custom", enabled: true, content: "Tip: caller is {{ caller.contact_type }} ({{ caller.contact_id }})." },
        { id: "off", type: "custom", enabled: false, content: "NEVER RENDER ME" },
      ],
    },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assertStringIncludes(out, "Tip: caller is internal (42).");
  assertEquals(out.includes("NEVER RENDER ME"), false);
});

Deno.test("resolveSystemPrompt: block path composes persona/objectives/guardrails/business-context/skills", async () => {
  const profile = makeProfile({
    objectives: "  Help students match programs.  ",
    guardrails: "  Never promise admission.  ",
    static_context: "  All fees are in USD.  ",
    skills: [{ name: "Visa Rules", slug: "visa-rules", description: "How to answer visa timing questions." }],
    context_config: { use_raw_template: false, blocks: [] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assert(out.startsWith(profile.persona));
  assertStringIncludes(out, "## Objectives\nHelp students match programs.");
  assertStringIncludes(out, "## Guardrails\nNever promise admission.");
  assertStringIncludes(out, "## Business Context\nAll fees are in USD.");
  assertStringIncludes(out, "## Available skills");
  assertStringIncludes(out, "- **Visa Rules** — How to answer visa timing questions.");
  assertStringIncludes(out, "get_skill");
});

Deno.test("resolveSystemPrompt: empty objectives/guardrails omit their sections", async () => {
  // getFallbackProfile() ships non-empty objectives/guardrails — blank them out.
  const profile = makeProfile({
    objectives: "",
    guardrails: "",
    static_context: "",
    context_config: { use_raw_template: false, blocks: [] },
  });
  const out = await resolveSystemPrompt(profile, makeCtx());
  assertEquals(out.includes("## Objectives"), false);
  assertEquals(out.includes("## Guardrails"), false);
  assertEquals(out.includes("## Business Context"), false);
  assertEquals(out.includes("## Available skills"), false);
});

// ── buildToolset: loop-guard wiring (extraction integration) ────────────────

// TASK-245 S1: the kernel no longer knows domain tool names — the consumer
// configures its own pack. This test registers a MINIMAL stub pack (keeping
// the test domain-free) to prove the always-on + builtin composition works
// with ANY consumer's tools.
function stubTool(name: string): CrmTool {
  return {
    name,
    title: name,
    description: `stub ${name}`,
    inputSchema: z.object({}),
    run: async () => ({ content: [{ type: "text", text: name }] }),
  };
}
configureBuiltinTools(
  { escalate_to_tech: stubTool("escalate_to_tech"), get_skill: stubTool("get_skill") },
  ["escalate_to_tech", "get_skill"],
);

// Contribute two controlled tools: one WITHOUT execute (must pass through
// untouched) and one WITH execute (must be wrapped by the loop guard).
const passthroughTool = { description: "no execute function on this one" };
let counterCalls = 0;
const counterTool = {
  description: "counts invocations",
  execute: async (_args: Record<string, unknown>) => ({ calls: ++counterCalls }),
};
registerToolsetContributor({
  id: "loop-guard-test-contributor",
  contribute: () => ({ tools: { lg_test_passthrough: passthroughTool, lg_test_counter: counterTool } }),
});

Deno.test("buildToolset: loop guard wraps execute; tools without execute pass through untouched", async () => {
  // Empty profile tools/skills/subagents/mcp_servers/http_tools → the CRM,
  // sub-agent, ext-mcp and ext-http contributors all no-op; no DB/env needed.
  const { tools } = await buildToolset({ token: "test-token" }, makeProfile(), null);

  // Always-on tools composed (sanity that the toolset built).
  assert("escalate_to_tech" in tools);
  assert("get_skill" in tools);

  // No execute → untouched, same object reference.
  assertStrictEquals(tools.lg_test_passthrough, passthroughTool);

  // With execute → wrapped by the extracted loop guard: 3 identical allowed, 4th blocked.
  // 0.4.7: the 2nd identical call's result carries the vary-or-conclude notice.
  counterCalls = 0;
  const exec = (tools.lg_test_counter as { execute: (a: Record<string, unknown>) => Promise<unknown> }).execute;
  assertEquals(await exec({ q: 1 }), { calls: 1 });
  const second = await exec({ q: 1 }) as { calls: number; notice?: string };
  assertEquals(second.calls, 2);
  assertStringIncludes(second.notice ?? "", "2nd identical call");
  assertEquals(await exec({ q: 1 }), { calls: 3 });
  const blocked = await exec({ q: 1 }) as { error: string };
  assertStringIncludes(blocked.error, "loop guard: this exact call");
  assertStringIncludes(blocked.error, "4 times this turn");
  assertEquals(counterCalls, 3, "wrapped original must stop running after the cap");
});

// ── 0.4.6: a sub-agent never holds an always-on tool that writes ───────────

Deno.test("dropWritingAlwaysOnTools: removes always-on tools that write, keeps the rest, and runs once", async () => {
  // A sub-agent's run has no approval gate, so an always-on tool that writes
  // would execute there however the consumer's profile cards it.
  const annotated = (name: string, readOnlyHint?: boolean): CrmTool => ({
    ...stubTool(name),
    ...(readOnlyHint === undefined ? {} : { annotations: { readOnlyHint } }),
  });
  const previous = getBuiltinToolMap();
  const previousAlwaysOn = getAlwaysOnToolNames();
  configureBuiltinTools(
    {
      reader: annotated("reader", true),
      writer: annotated("writer", false),
      unknown: annotated("unknown"),
    },
    ["reader", "writer", "unknown"],
  );
  try {
    const { tools } = await buildToolset({ token: "test-token" }, makeProfile(), null);
    assertEquals(["reader", "writer", "unknown"].filter((n) => n in tools), ["reader", "writer", "unknown"], "buildToolset appends every always-on tool");
    assertEquals(dropWritingAlwaysOnTools(tools), ["writer"]);
    assertEquals("writer" in tools, false);
    assertEquals("reader" in tools, true, "a read-only always-on tool stays");
    assertEquals("unknown" in tools, true, "a tool that does not say it writes stays — the rule removes only what is known to write");
    assertEquals(dropWritingAlwaysOnTools(tools), [], "running it again removes nothing");
  } finally {
    configureBuiltinTools(previous, previousAlwaysOn);
  }
});

/** One OpenAI-compatible chat completion as JSON (the wire shape of a
 *  non-streaming call — a sub-agent runs through generateText). */
function jsonReply(text: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-kernel-test",
      object: "chat.completion",
      created: 1,
      model: "test-model",
      choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

Deno.test("invokeSubAgent: the child's run is offered the read-only always-on tool and never the one that writes", async () => {
  // The helper proves nothing about the run on its own. This drives
  // invokeSubAgent end to end — the child profile comes from a stub store, the
  // gateway is stubbed — and reads the tool names the child model is sent.
  const previous = getBuiltinToolMap();
  const previousAlwaysOn = getAlwaysOnToolNames();
  configureBuiltinTools(
    {
      reader: { ...stubTool("reader"), annotations: { readOnlyHint: true } },
      escalate_to_tech: { ...stubTool("escalate_to_tech"), annotations: { readOnlyHint: false } },
    },
    ["escalate_to_tech", "reader"],
  );
  // The chat-completion wire shape: { type: "function", function: { name, … } }.
  const sent: Array<{ tools?: Array<{ name?: string; function?: { name?: string } }> }> = [];
  const orig = globalThis.fetch;
  // The fallback profile routes through the Lovable gateway, which refuses to
  // build without a key on the host; a placeholder satisfies it (the fetch
  // below never leaves the process).
  const previousKey = Deno.env.get("AGENT_TEXT_MODEL_API_KEY");
  Deno.env.set("AGENT_TEXT_MODEL_API_KEY", "test-key");
  globalThis.fetch = ((input, init) => {
    const url = String(input);
    if (!url.includes("ai.gateway.lovable.dev")) throw new Error(`unexpected fetch in kernel test: ${url}`);
    sent.push(JSON.parse(String(init?.body ?? "{}")) as (typeof sent)[number]);
    return Promise.resolve(jsonReply("Researched."));
  }) as typeof fetch;
  try {
    const CHILD_ID = "0e28db3d-9623-4198-ad8e-c960acbf36eb";
    const childProfile = { ...getFallbackProfile(), id: CHILD_ID, name: "Researcher", tools: [] };
    // A TurnStore passes through toTurnStore untouched, so a stub store stands
    // in for the database here.
    const store = {
      insertInteraction: async () => ({ data: null, error: { message: "not used in this test" } }),
      selectProfileRow: async () => ({ data: childProfile, error: null }),
      selectGlobalSkills: async () => ({ data: [], error: null }),
      selectProfileSkills: async () => ({ data: [], error: null }),
      selectProfileSubagents: async () => ({ data: [], error: null }),
      selectProfileExternalTools: async () => ({ data: [], error: null }),
      rpcResolveProfileId: async () => ({ data: CHILD_ID, error: null }),
    };
    const out = await invokeSubAgent(store as unknown as SupabaseClient, {
      subagentProfileId: CHILD_ID,
      task: "Look up the tuition.",
      // A document is in flight, so the inherited session block carries the
      // document note.
      ctx: { token: "test-token", channel: "app_chat", session: SESSION } as ToolCtx,
      subjectContactId: null,
      depth: 0,
    });
    assertEquals(out.error ?? null, null);
    assertEquals(out.text, "Researched.");
    assertEquals(sent.length, 1, "one request to the child model");
    assertEquals(
      (sent[0]!.tools ?? []).map((t) => t.function?.name ?? t.name).sort(),
      ["lg_test_counter", "lg_test_passthrough", "reader"],
      "the read-only always-on tool and the test contributor's tools are offered; the always-on tool that writes is not",
    );
    // The prompt is built AFTER the drop: a document is in flight, and the
    // child's note must not point at the escalation tool it no longer holds.
    const wire = JSON.stringify(sent[0]);
    assertStringIncludes(wire, "Document currently being processed", "the child still inherits the document note");
    assertEquals(wire.includes("escalate_to_tech"), false, "nothing in the child's request names the dropped tool");
    assertStringIncludes(wire, "say so in your answer so that it can be flagged to the technical team.");
  } finally {
    globalThis.fetch = orig;
    if (previousKey === undefined) Deno.env.delete("AGENT_TEXT_MODEL_API_KEY");
    else Deno.env.set("AGENT_TEXT_MODEL_API_KEY", previousKey);
    configureBuiltinTools(previous, previousAlwaysOn);
  }
});

Deno.test("invokeSubAgent: the child PromptContext inherits the parent ToolCtx's lane (0.4.8)", async () => {
  // Same scaffolding as the test above (stub store, stubbed gateway fetch) —
  // but the assertion target is the child's COMPILED SYSTEM PROMPT: the
  // approval-cards line renders iff the parent turn's ctx.lane was
  // interactive. That proves the lane crossed the ToolCtx → child
  // PromptContext seam (invokeSubAgent mirrors ctx.lane the same way it
  // mirrors ctx.session).
  const previous = getBuiltinToolMap();
  const previousAlwaysOn = getAlwaysOnToolNames();
  configureBuiltinTools(
    { reader: { ...stubTool("reader"), annotations: { readOnlyHint: true } } },
    ["reader"],
  );
  const orig = globalThis.fetch;
  const previousKey = Deno.env.get("AGENT_TEXT_MODEL_API_KEY");
  Deno.env.set("AGENT_TEXT_MODEL_API_KEY", "test-key");
  const sent: Array<{ messages?: Array<{ role: string; content: string }> }> = [];
  globalThis.fetch = ((input, init) => {
    const url = String(input);
    if (!url.includes("ai.gateway.lovable.dev")) throw new Error(`unexpected fetch in kernel test: ${url}`);
    sent.push(JSON.parse(String(init?.body ?? "{}")) as (typeof sent)[number]);
    return Promise.resolve(jsonReply("Researched."));
  }) as typeof fetch;
  const CHILD_ID = "0e28db3d-9623-4198-ad8e-c960acbf36eb";
  const childProfile = { ...getFallbackProfile(), id: CHILD_ID, name: "Researcher", tools: [] };
  const store = {
    insertInteraction: async () => ({ data: null, error: { message: "not used in this test" } }),
    selectProfileRow: async () => ({ data: childProfile, error: null }),
    selectGlobalSkills: async () => ({ data: [], error: null }),
    selectProfileSkills: async () => ({ data: [], error: null }),
    selectProfileSubagents: async () => ({ data: [], error: null }),
    selectProfileExternalTools: async () => ({ data: [], error: null }),
    rpcResolveProfileId: async () => ({ data: CHILD_ID, error: null }),
  };
  const runChild = async (lane: "interactive" | "headless") => {
    sent.length = 0;
    const out = await invokeSubAgent(store as unknown as SupabaseClient, {
      subagentProfileId: CHILD_ID,
      task: "Look up the tuition.",
      ctx: { token: "test-token", channel: "app_chat", session: SESSION, lane } as ToolCtx,
      subjectContactId: null,
      depth: 0,
    });
    assertEquals(out.error ?? null, null);
    assertEquals(sent.length, 1, "one request to the child model");
    return (sent[0]!.messages ?? []).find((m) => m.role === "system")?.content ?? "";
  };
  try {
    // Headless parent ('task-N' runner turn) → headless child: NO card sentence.
    const headlessPrompt = await runChild("headless");
    assertEquals(headlessPrompt.includes("approval card"), false, "a sub-agent of a headless turn inherits the headless lane");
    assertEquals(headlessPrompt.includes("## Approvals"), false);
    // Interactive parent (uuid chat thread) → interactive child: the card
    // sentence renders in the child's prompt too.
    const interactivePrompt = await runChild("interactive");
    assertStringIncludes(interactivePrompt, "## Approvals", "a sub-agent of an interactive turn inherits the interactive lane");
    assertStringIncludes(interactivePrompt, "approval card");
    // Both children still share the always-on session facts.
    assertStringIncludes(headlessPrompt, EXPECTED_DATE_SECTION);
    assertStringIncludes(interactivePrompt, EXPECTED_DATE_SECTION);
  } finally {
    globalThis.fetch = orig;
    if (previousKey === undefined) Deno.env.delete("AGENT_TEXT_MODEL_API_KEY");
    else Deno.env.set("AGENT_TEXT_MODEL_API_KEY", previousKey);
    configureBuiltinTools(previous, previousAlwaysOn);
  }
});

// ── TASK-002 activeWhen: predicate + skill-filter semantics ─────────────────

Deno.test("isActiveWhen: null/undefined/empty gates are always active (backward compatible)", () => {
  assertEquals(isActiveWhen(null, {}), true);
  assertEquals(isActiveWhen(undefined, {}), true);
  assertEquals(isActiveWhen({}, {}), true);
  assertEquals(
    isActiveWhen({ entityTypes: [], routes: [], channels: [] }, { entityType: null, route: null, channel: null }),
    true,
  );
  // An empty context admits a profile that only ever has null gates.
  assertEquals(isActiveWhen(null, { entityType: "contact", route: "/contacts", channel: "app_chat" }), true);
});

Deno.test("isActiveWhen: AND across dimensions, OR within a list", () => {
  const gate = { entityTypes: ["program", "institution"], routes: ["/programs"], channels: ["app_chat"] };
  // Both OR arms + all three dimensions match → active.
  assertEquals(isActiveWhen(gate, { entityType: "program", route: "/programs", channel: "app_chat" }), true);
  assertEquals(isActiveWhen(gate, { entityType: "institution", route: "/programs/6101", channel: "app_chat" }), true);
  // Any ONE dimension mismatching → inactive (AND semantics).
  assertEquals(isActiveWhen(gate, { entityType: "contact", route: "/programs", channel: "app_chat" }), false);
  assertEquals(isActiveWhen(gate, { entityType: "program", route: "/contacts", channel: "app_chat" }), false);
  assertEquals(isActiveWhen(gate, { entityType: "program", route: "/programs", channel: "whatsapp" }), false);
  // A gated dimension with NO context fact → inactive (can't match what isn't known).
  assertEquals(isActiveWhen(gate, {}), false);
});

Deno.test("routeMatches: segment-prefix, not substring; trailing-slash patterns normalize", () => {
  assertEquals(routeMatches("/programs", "/programs"), true);
  assertEquals(routeMatches("/programs", "/programs/6101"), true);
  assertEquals(routeMatches("/programs", "/programs-archive"), false);
  assertEquals(routeMatches("/programs", "/program"), false);
  assertEquals(routeMatches("/programs/", "/programs"), true, "trailing-slash pattern matches the bare route");
  assertEquals(routeMatches("/programs/", "/programs/6101"), true);
  assertEquals(routeMatches("", "/programs"), false);
  assertEquals(routeMatches("/programs", ""), false);
});

Deno.test("filterActiveSkills: gated-out attached skills never reach the routing layer", () => {
  const rows = [
    { active_when: null, skill: { name: "Always", slug: "always", description: null } },
    { active_when: { routes: ["/programs"] }, skill: { name: "Programs", slug: "programs", description: null } },
    { active_when: { entityTypes: ["contact"] }, skill: { name: "Contacts", slug: "contacts", description: null } },
    { active_when: { channels: ["app_chat"] }, skill: { name: "Chat", slug: "chat", description: null } },
    { active_when: null, skill: null }, // dangling join row — skipped, not crashed
  ];
  assertEquals(
    filterActiveSkills(rows, { route: "/contacts/9001", entityType: "contact", channel: "app_chat" }).map((s) => s.slug),
    ["always", "contacts", "chat"],
  );
  assertEquals(
    filterActiveSkills(rows, { route: "/programs", entityType: "program", channel: "app_chat" }).map((s) => s.slug),
    ["always", "programs", "chat"],
  );
  // No context at all: only the ungated skill survives.
  assertEquals(filterActiveSkills(rows, {}).map((s) => s.slug), ["always"]);
});
