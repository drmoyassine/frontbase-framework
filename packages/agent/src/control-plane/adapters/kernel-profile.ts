/**
 * control-plane/adapters/kernel-profile — a profile the kernel has already
 * hydrated, as a definition.
 *
 * The reverse of `compileKernel`: for a consumer that holds a hydrated
 * `AgentProfile` — the kernel's eval fixtures, a host that caches hydration —
 * and wants the definition behind it. Compiling that definition back with
 * the resolution beside it gives the profile it came from; that round trip is
 * what pins the two as one.
 *
 * Two things a hydrated profile does not carry, and so a definition built
 * from it does not have: the agent's audiences and its bindings (the kernel's
 * hydration reads neither), and the per-tool approval mode (its tool read
 * does not select the column). A consumer that needs those starts from the
 * rows (`store-rows`) or from a stored revision (`row-snapshot`).
 */
import type {
  ActiveContext,
  AgentDefinition,
  ExternalToolRecord,
  KernelAgentProfile,
  KernelLlmAccount,
  KernelResolution,
  LoopSettings,
} from "../types.ts";
import { emptyDefinition } from "../types.ts";
import { cloneJson, isJsonObject, setKey } from "../validate.ts";

/** The consumer an agent of the database itself belongs to. */
const DEFAULT_CONSUMER = "crm";

/**
 * The definition a hydrated profile is. Never throws.
 */
export function definitionFromKernelProfile(
  profile: KernelAgentProfile,
  init: { consumer?: string | undefined; tenant?: string | null | undefined } = {},
): AgentDefinition {
  // Columns the kernel's type does not name ride along on the object.
  const wide = profile as unknown as Record<string, unknown>;
  const consumer = typeof wide.consumer === "string" && wide.consumer ? wide.consumer : init.consumer ?? DEFAULT_CONSUMER;
  const tenant = typeof wide.tenant === "string" && wide.tenant ? wide.tenant : init.tenant ?? null;
  const def = emptyDefinition({ slug: profile.slug, name: profile.name, consumer, tenant });
  def.metadata.id = profile.id;
  def.metadata.orgId = profile.org_id;
  if (typeof wide.is_active === "boolean") def.metadata.isActive = wide.is_active;
  if (typeof wide.created_at === "string") def.metadata.createdAt = wide.created_at;
  def.spec.identity = {
    persona: profile.persona,
    objectives: profile.objectives,
    guardrails: profile.guardrails,
    businessContext: profile.static_context,
  };
  def.spec.prompt.template = profile.system_prompt_template;
  // A copy, not the profile's own object.
  def.spec.prompt.contextConfig = cloneJson(profile.context_config);
  def.spec.model.account = profile.llm_account_id;
  def.spec.model.model = profile.model;
  def.spec.model.fallbackAccount = profile.fallback_llm_account_id;
  def.spec.model.visionAccount = profile.vision_llm_account_id;
  def.spec.model.limits.dailyTurns = profile.daily_turn_limit;
  def.spec.model.limits.dailyTokens = profile.daily_token_limit;
  def.spec.behavior.passthroughMode = profile.passthrough_mode;
  def.spec.behavior.showToolCalls = profile.show_tool_calls;
  def.spec.behavior.exposeAsTool = profile.expose_as_tool;
  def.spec.behavior.toolLabel = profile.tool_label;
  def.spec.behavior.toolDescription = profile.tool_description;
  // Columns beside the kernel's type that the definition models.
  if (typeof wide.sort_order === "number") def.spec.behavior.sortOrder = wide.sort_order;
  if (typeof wide.avatar === "string") def.spec.behavior.avatar = wide.avatar;
  def.spec.channels = [...profile.channels];
  // Loop settings ride along on the hydrated object under their column name.
  const loopConfig = wide.loop_config;
  def.spec.loop = cloneJson(isJsonObject(loopConfig) ? (loopConfig as unknown as LoopSettings) : {});
  // The kernel keeps enabled tool rows only, so every tool it holds is granted.
  // A gate and a budget are kept as the profile has them — null stays null and
  // an absent key stays absent — so compiling back gives the profile itself.
  def.spec.tools = profile.tools.map((t) => {
    const grant: AgentDefinition["spec"]["tools"][number] = { ref: t.tool_name, enabled: t.enabled, scope: t.scope, approvalMode: null };
    if (t.active_when !== undefined) grant.activeWhen = t.active_when;
    return grant;
  });
  // Skills reach a profile by slug alone.
  def.spec.skills = profile.skills.map((s) => ({ ref: { id: null, slug: s.slug }, enabled: true, activeWhen: null }));
  def.spec.subAgents = profile.subagents.map((s) => {
    const grant: AgentDefinition["spec"]["subAgents"][number] = { ref: s.subagentProfileId, enabled: true };
    if (s.descriptionOverride !== undefined) grant.descriptionOverride = s.descriptionOverride;
    if (s.deadlineMs !== undefined) grant.deadlineMs = s.deadlineMs;
    if (s.maxSteps !== undefined) grant.maxSteps = s.maxSteps;
    return grant;
  });
  def.spec.externalTools = [...profile.mcp_servers, ...profile.http_tools].map((t) => ({ ref: t.id, enabled: true }));
  return def;
}

/**
 * What the kernel compiler needs to resolve that definition, from the same
 * profile: its model accounts, skills, sub-agents and external tools. No
 * skill gate survives hydration (the withheld skills are simply absent), so
 * none is applied.
 */
export function resolutionFromKernelProfile(profile: KernelAgentProfile, turn: ActiveContext = {}): KernelResolution {
  const accounts: Record<string, KernelLlmAccount> = {};
  for (const acct of [profile.llm_account, profile.vision_llm_account, profile.fallback_llm_account]) {
    // The id comes from data: set without an ordinary assignment (see `setKey`).
    if (acct && acct.id) setKey(accounts, acct.id, acct);
  }
  const mcp: ExternalToolRecord[] = profile.mcp_servers.map((t) => ({
    id: t.id,
    slug: t.slug,
    tool_type: "mcp_server",
    is_active: t.is_active,
    endpoint_url: t.endpoint_url,
    tool_allowlist: t.tool_allowlist,
    read_only: t.read_only,
    description: null,
    method: null,
    url_template: null,
    headers_template: null,
    body_template: null,
    auth_mode: t.auth_mode,
    auth_secret_name: t.auth_secret_name,
    auth_header_name: t.auth_header_name,
    timeout_ms: t.timeout_ms,
  }));
  const http: ExternalToolRecord[] = profile.http_tools.map((t) => ({
    id: t.id,
    slug: t.slug,
    tool_type: "http_request",
    is_active: t.is_active,
    endpoint_url: null,
    tool_allowlist: null,
    read_only: t.read_only,
    description: t.description,
    method: t.method,
    url_template: t.url_template,
    headers_template: t.headers_template,
    body_template: t.body_template,
    auth_mode: t.auth_mode,
    auth_secret_name: t.auth_secret_name,
    auth_header_name: t.auth_header_name,
    timeout_ms: t.timeout_ms,
  }));
  return {
    turn,
    // The persona in a hydrated profile is already the fallback when the
    // stored one was empty; the compiler must not apply a second fallback.
    fallbackPersona: profile.persona,
    accounts,
    skills: {
      global: [],
      attached: profile.skills.map((skill) => ({ skillId: null, skill, activeWhen: null })),
    },
    subagents: profile.subagents.map((s) => ({
      subagentProfileId: s.subagentProfileId,
      descriptionOverride: s.descriptionOverride,
      ...(s.deadlineMs === undefined ? {} : { deadlineMs: s.deadlineMs }),
      ...(s.maxSteps === undefined ? {} : { maxSteps: s.maxSteps }),
      subagent: { slug: s.slug, toolLabel: s.toolLabel, toolDescription: s.toolDescription, exposeAsTool: true },
    })),
    externalTools: [...mcp, ...http].map((tool) => ({ tool })),
    row: profile as unknown as Record<string, unknown>,
  };
}
