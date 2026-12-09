/**
 * Tests for control-plane/adapters/kernel-profile — a profile the kernel
 * hydrated, through a definition and back, is the same profile.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { getFallbackProfile, resolveAgentProfile, type AgentProfile } from "../../agent-profile.ts";
import { configureBranding, type ConsumerBranding } from "../../kernel/consumer-config.ts";
import { compileKernel } from "../compile-kernel.ts";
import { parseAgentDefinition } from "../validate.ts";
import { definitionFromKernelProfile, resolutionFromKernelProfile } from "./kernel-profile.ts";
import type { KernelAgentProfile } from "../types.ts";
import { BARE_ROWS, FALLBACK_PERSONA, FULL_ROWS, PROFILE_ID, stubStore } from "../testing/fixtures.ts";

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

function roundTrip(profile: KernelAgentProfile): KernelAgentProfile {
  return compileKernel(definitionFromKernelProfile(profile), resolutionFromKernelProfile(profile, { channel: "app_chat" })).bundle;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

Deno.test("kernel-profile: a hydrated profile comes back from its definition, on every fixture turn", async () => {
  for (const turn of [{ channel: "whatsapp" }, { channel: "app_chat", route: "/contacts/5" }, { channel: "api" }]) {
    const hydrated = await resolveAgentProfile(stubStore(FULL_ROWS), {
      authUserId: "auth-user-1",
      contactId: 42,
      channel: turn.channel,
      profileId: PROFILE_ID,
      viewing: { entityType: null, route: (turn as { route?: string }).route ?? null },
    });
    assertEquals(roundTrip(hydrated as unknown as KernelAgentProfile), hydrated, JSON.stringify(turn));
  }
  const bare = await resolveAgentProfile(stubStore(BARE_ROWS), { authUserId: "u", contactId: 1, channel: "app_chat", profileId: BARE_ROWS.profile!.id as string });
  assertEquals(roundTrip(bare as unknown as KernelAgentProfile), bare);
});

Deno.test("kernel-profile: a profile that fell back to the default persona is not defaulted twice", async () => {
  const bare = await resolveAgentProfile(stubStore(BARE_ROWS), { authUserId: "u", contactId: 1, channel: "app_chat", profileId: BARE_ROWS.profile!.id as string });
  assertEquals(bare.persona, FALLBACK_PERSONA);
  // the definition holds the fallback text as its persona, which is what the kernel saw
  assertEquals(definitionFromKernelProfile(bare).spec.identity.persona, FALLBACK_PERSONA);
  assertEquals(roundTrip(bare as unknown as KernelAgentProfile).persona, FALLBACK_PERSONA);
});

Deno.test("kernel-profile: a hand-built profile with no gate and no budget keys comes back without them", () => {
  // The kernel's fallback profile, with one tool and one sub-agent written by hand —
  // the shape studygram's eval fixtures have.
  const profile = getFallbackProfile();
  profile.tools = [{ tool_name: "whoami", enabled: true, scope: "all" }];
  profile.subagents = [{
    subagentProfileId: "sub-1",
    slug: "helper",
    toolLabel: null,
    toolDescription: "A helper.",
    descriptionOverride: null,
  }];
  profile.skills = [{ name: "Playbook", slug: "playbook", description: null }];
  const definition = definitionFromKernelProfile(profile);
  // the definition says "no key", not "null"
  assertEquals("activeWhen" in definition.spec.tools[0]!, false);
  assertEquals("deadlineMs" in definition.spec.subAgents[0]!, false);
  assertEquals("maxSteps" in definition.spec.subAgents[0]!, false);
  const { bundle } = compileKernel(definition, resolutionFromKernelProfile(profile));
  // the profile itself, key for key — nothing dropped, and nothing added
  // either (no `avatar`, `is_active`, `consumer`… the profile never had)
  assertEquals(bundle, profile);
  assertEquals("active_when" in bundle.tools[0]!, false);
  assertEquals("deadlineMs" in bundle.subagents[0]!, false);
  // and a null in the profile is kept as null, not dropped
  profile.tools[0]!.active_when = null;
  profile.subagents[0]!.deadlineMs = null;
  const again = compileKernel(definitionFromKernelProfile(profile), resolutionFromKernelProfile(profile)).bundle;
  assertEquals(again.tools[0]!.active_when, null);
  assertEquals("active_when" in again.tools[0]!, true);
  assertEquals(again.subagents[0]!.deadlineMs, null);
  assertEquals(again, profile);
});

Deno.test("kernel-profile: an edit to the definition reaches the bundle, the columns the kernel's type does not name included", () => {
  const profile = getFallbackProfile();
  const definition = definitionFromKernelProfile(profile);
  definition.metadata.isActive = false;
  definition.metadata.consumer = "frontbase";
  definition.spec.behavior.sortOrder = 7;
  definition.spec.behavior.avatar = "https://cdn.example.test/a.png";
  definition.spec.model.model = "glm-4.6";
  const { bundle } = compileKernel(definition, resolutionFromKernelProfile(profile));
  const wide = asRecord(bundle);
  assertEquals(wide.is_active, false);
  assertEquals(wide.consumer, "frontbase");
  assertEquals(wide.sort_order, 7);
  assertEquals(wide.avatar, "https://cdn.example.test/a.png");
  assertEquals(bundle.model, "glm-4.6");
  // …while the ones the definition leaves at their default are not added
  assertEquals("created_at" in wide, false);
  assertEquals("tenant" in wide, false);
});

Deno.test("kernel-profile: the definition shares no object with the profile it was read from", () => {
  const profile = getFallbackProfile();
  profile.context_config = { use_raw_template: false, blocks: [{ id: "caller", type: "caller", enabled: true, fields: ["full_name"] }] };
  const definition = definitionFromKernelProfile(profile);
  definition.spec.prompt.contextConfig!.blocks![0]!.fields!.push("edited");
  assertEquals(profile.context_config.blocks[0]!.fields, ["full_name"]);
});

Deno.test("kernel-profile: loop settings on the hydrated object are the definition's loop settings", () => {
  const profile = getFallbackProfile();
  assertEquals(definitionFromKernelProfile(profile).spec.loop, {}, "a profile from before the column carries nothing");
  const withLoop = { ...profile, loop_config: { toolCalling: "text", maxToolSteps: 3, turnBudgetMs: null } } as AgentProfile;
  const definition = definitionFromKernelProfile(withLoop as unknown as KernelAgentProfile);
  assertEquals(definition.spec.loop, { toolCalling: "text", maxToolSteps: 3, turnBudgetMs: null });
  const { bundle, report } = compileKernel(definition, resolutionFromKernelProfile(withLoop as unknown as KernelAgentProfile));
  assertEquals(asRecord(bundle), asRecord(withLoop), "the profile itself, key for key");
  assertEquals(report.fields.find((f) => f.field === "loop.toolCalling")!.verdict, "approximated", "and the report says this runtime used native calling");
});

Deno.test("kernel-profile: what a hydrated profile does not carry is not invented", () => {
  const definition = definitionFromKernelProfile(getFallbackProfile());
  assertEquals(definition.spec.audiences, []);
  assertEquals(definition.spec.bindings, []);
  for (const grant of definition.spec.tools) assertEquals("approvalMode" in grant && grant.approvalMode !== null, false);
  // and the definition is valid
  assert(parseAgentDefinition(definition).ok);
});

Deno.test("kernel-profile: pass-through columns on the hydrated object are read into the definition", () => {
  const profile = getFallbackProfile();
  const wide = {
    ...profile,
    consumer: "frontbase",
    tenant: "study-in-usa",
    is_active: false,
    created_at: "2026-12-08T00:00:00Z",
    org_id: 9,
  } as AgentProfile;
  const definition = definitionFromKernelProfile(wide as unknown as KernelAgentProfile);
  assertEquals(definition.metadata, {
    id: profile.id, slug: profile.slug, name: profile.name, consumer: "frontbase", tenant: "study-in-usa", revision: null,
    isActive: false, createdAt: "2026-12-08T00:00:00Z", orgId: 9, annotations: {},
  });
  // and the bundle is that profile again, key for key
  const { bundle } = compileKernel(definition, resolutionFromKernelProfile(wide as unknown as KernelAgentProfile));
  assertEquals(asRecord(bundle), asRecord(wide));
});
