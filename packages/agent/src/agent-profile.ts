// Factories used by agent-runtime. Each has one job:
//   resolveAgentProfile -> which agent answers
//   buildModel          -> llm_accounts row -> AI SDK model
//   buildToolset        -> MCP catalog x profile permissions x scope -> AI SDK tools
//   buildSystemPrompt   -> persona + channel + subject context
import { tool, generateText, stepCountIs, type LanguageModel } from "ai";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: profile resolution reads ride the TurnStore port (raw
// clients normalize to an admin-only wrap — these reads always ran admin).
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";
import {
  createLovableAiGatewayProvider,
  createCustomOpenAICompatibleProvider,
  createResponsesProvider,
} from "./agent-model.ts";
import { resolveToolScope, type ToolScope } from "./kernel/tool-meta.ts";
import { getAlwaysOnToolNames, getBranding, getBuiltinToolMap, getFieldLabels, getToolMeta } from "./kernel/consumer-config.ts";
import { envGet } from "./kernel/env.ts";
import { sb, withSessionRenewal } from "./kernel/tool-utils.ts";
import type { SessionContext, ToolCtx } from "./kernel/tool-context.ts";
import type { Lane } from "./kernel/lane.ts";
import {
  TOOLSET_CONTRIBUTORS,
  registerToolsetContributor,
  withErrorGuard,
  type ToolsetContributor,
} from "./toolset-registry.ts";
// Side-effect: registers the external toolset contributors ("ext-mcp" for
// attached MCP servers, "ext-http" for authored HTTP request tools) into the
// shared registry, so EVERY buildToolset() caller (agent-runtime turns AND
// sub-agent toolsets) composes external tools with zero per-entrypoint wiring.
import "./ext-mcp.ts";
import "./ext-http.ts";
import { composeToolKey } from "./ext-mcp-helpers.ts";
import { createLoopGuard } from "./loop-guard.ts";

export interface LlmAccount {
  id: string;
  name: string;
  kind: "lovable" | "openai_compatible";
  endpoint_url: string | null;
  api_key_secret_name: string | null;
  extra_headers: Record<string, string> | null;
  default_model: string | null;
  supports_vision: boolean | null;
  /** DEC-088: wire format for openai_compatible accounts. Default/undefined = chat_completions. */
  api_shape?: "chat_completions" | "responses" | null;
  /** DEC-088: optional reasoning knob; null/undefined = never sent (provider default preserved). */
  reasoning_effort?: string | null;
  /**
   * Output budget per request (the truncation fix, 2026-11-20). Reasoning
   * models share one budget between reasoning and content; the kernel-level
   * DEFAULT applies when null — explicit per-account override wins.
   */
  max_output_tokens?: number | null;
}

/**
 * Default output budget for agentic turns (the "final-mile truncation" fix):
 * high enough that deep-context turns with a tool loop finish their final
 * message, while remaining a bounded cost per request. Env override:
 * KERNEL_MAX_OUTPUT_TOKENS. Per-account override: llm_accounts.max_output_tokens.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

export function resolveMaxOutputTokens(account: LlmAccount | null): number {
  const env = Number(envGet("KERNEL_MAX_OUTPUT_TOKENS"));
  if (Number.isFinite(env) && env > 0) return Math.floor(env);
  const perAccount = Number(account?.max_output_tokens);
  if (Number.isFinite(perAccount) && perAccount > 0) return Math.floor(perAccount);
  return DEFAULT_MAX_OUTPUT_TOKENS;
}

/**
 * ROADMAP-003 / TASK-001: per-profile context gate on a tool or attached skill.
 * Absent / null / empty arrays = always active (backward compatible). Every
 * PRESENT dimension must match (AND across dimensions, OR within a list).
 */
export interface ActiveWhen {
  entityTypes?: string[];
  routes?: string[];
  channels?: string[];
}

/** The turn-side facts an {@link ActiveWhen} gate is evaluated against. */
export interface ActiveContext {
  entityType?: string | null;
  route?: string | null;
  channel?: string | null;
}

/**
 * Segment-prefix route match: pattern "/contacts" matches "/contacts" and
 * "/contacts/123" but NOT "/contacts-archive" or "/contact". A pattern already
 * ending in "/" matches paths under it ("" never matches).
 */
export function routeMatches(pattern: string, path: string): boolean {
  if (!pattern || !path) return false;
  // Normalize a trailing "/" on the pattern so "/programs/" still matches the
  // bare "/programs" route (admins type both; the app never emits trailing /).
  const base = pattern.length > 1 && pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
  return path === base || path.startsWith(base + "/");
}

/** Pure predicate: does this gate admit the current turn? Null gate = yes. */
export function isActiveWhen(when: ActiveWhen | null | undefined, ctx: ActiveContext): boolean {
  if (!when) return true;
  const { entityTypes, routes, channels } = when;
  if (entityTypes?.length && !(ctx.entityType && entityTypes.includes(ctx.entityType))) return false;
  if (routes?.length && !(ctx.route && routes.some((r) => typeof r === "string" && routeMatches(r, ctx.route as string)))) return false;
  if (channels?.length && !(ctx.channel && channels.includes(ctx.channel))) return false;
  return true;
}

/** Lightweight skill summary used for the routing layer (progressive disclosure:
 * only name + description live in the system prompt; the body loads via get_skill). */
export interface AgentSkillSummary {
  name: string;
  slug: string;
  description: string | null;
}

/**
 * TASK-002: attached-skill rows → routing-layer summaries, dropping skills whose
 * active_when gate doesn't admit the turn. Pure (unit-tested); resolveAgentProfile
 * calls it with the turn's viewing context so a gated-out skill never reaches the
 * system prompt — the model doesn't learn it exists for that turn.
 */
export function filterActiveSkills(
  rows: { active_when: ActiveWhen | null; skill: AgentSkillSummary | null }[],
  ctx: ActiveContext,
): AgentSkillSummary[] {
  const out: AgentSkillSummary[] = [];
  for (const a of rows) {
    if (!a.skill) continue;
    if (!isActiveWhen(a.active_when, ctx)) {
      console.info("[activeWhen] skill filtered", {
        slug: a.skill.slug,
        entityType: ctx.entityType ?? null,
        route: ctx.route ?? null,
        channel: ctx.channel ?? null,
      });
      continue;
    }
    out.push(a.skill);
  }
  return out;
}

/** A sub-agent an orchestrator profile may invoke as a tool (sub_<slug>). */
export interface AgentSubagentRef {
  subagentProfileId: string;
  slug: string;
  toolLabel: string | null;
  toolDescription: string | null;
  descriptionOverride: string | null;
  /**
   * Per-attachment time budget in ms (the CALLER's patience with THIS
   * specialist — Settings → Sub-agents, DEC-121 binding config). Null/absent
   * = host-aware default (see DEFAULT_SUBAGENT_DEADLINE_MS).
   */
  deadlineMs?: number | null;
  /**
   * Per-attachment tool-step cap for this specialist's runs. Null/absent =
   * DEFAULT_SUBAGENT_MAX_STEPS (15, SUBAGENT_MAX_STEPS env overridable).
   */
  maxSteps?: number | null;
}

/**
 * An external MCP server attached to the profile (DEC-079, storage unified in
 * DEC-080). Loaded by resolveAgentProfile from agent_profile_external_tools
 * JOIN agent_external_tools (tool_type='mcp_server'); consumed by the ext-mcp
 * toolset contributor (which injects its tools as `ext_<slug>_<tool>`).
 * Attached + enabled + is_active rows only.
 */
export interface AgentMcpServerRef {
  id: string;
  slug: string;
  endpoint_url: string;
  auth_mode: "none" | "bearer_secret" | "header_secret" | "caller_jwt";
  auth_secret_name: string | null;
  auth_header_name: string | null;
  timeout_ms: number | null;
  tool_allowlist: string[] | null;
  read_only: boolean | null;
  is_active: boolean;
}

/**
 * A single-call HTTP request tool attached to the profile (DEC-080). One
 * agent_external_tools row (tool_type='http_request'); consumed by the
 * ext-http toolset contributor as ONE tool keyed `ext_http_<slug>`, whose
 * input schema is derived from the {{param}} placeholders in the templates.
 */
export interface AgentHttpToolRef {
  id: string;
  slug: string;
  description: string | null;
  method: string;
  url_template: string;
  headers_template: string | null;
  body_template: string | null;
  auth_mode: "none" | "bearer_secret" | "header_secret" | "caller_jwt";
  auth_secret_name: string | null;
  auth_header_name: string | null;
  timeout_ms: number | null;
  is_active: boolean;
  /**
   * 2026-11-14: write-classification signal for the approval gate — a
   * non-read-only http tool whose method mutates (POST/PUT/PATCH/DELETE) is
   * card-gated under confirm_writes (ext-http registers it into the gate's
   * write set; see consumer-config.registerExtHttpWriteTools).
   */
  read_only: boolean;
}

export interface AgentProfile {
  id: string;
  name: string;
  slug: string;
  persona: string;
  objectives: string;
  guardrails: string;
  static_context: string;
  system_prompt_template: string | null;
  context_config: ContextConfig | null;
  model: string | null;
  passthrough_mode: boolean;
  show_tool_calls: boolean;
  channels: string[];
  org_id: number | null;
  llm_account_id: string | null;
  llm_account: LlmAccount | null;
  /** Optional vision-capable account used only for turns carrying image/PDF parts. */
  vision_llm_account_id: string | null;
  vision_llm_account: LlmAccount | null;
  /** TASK-202: rolling-24h per-contact turn cap. Null = unlimited (default). */
  daily_turn_limit: number | null;
  /** TASK-202: rolling-24h per-contact token cap (from interactions.metadata.usage). Null = unlimited. */
  daily_token_limit: number | null;
  /** TASK-204 (retired 2026-11-10, studygram DEC-115): write-classified CRM tools
   *  requiring explicit approval was superseded by per-tool approval_mode consulted
   *  through the 0.3.0 approval predicate seam. The agent_profiles column is DROPPED;
   *  kept OPTIONAL for back-compat with 0.2.x profile rows and SELECT * hydration
   *  (undefined !== true, so the legacy gate can never arm from hydration). */
  confirm_writes?: boolean;
  /** TASK-205: account used when the primary model fails before producing content. */
  fallback_llm_account_id: string | null;
  fallback_llm_account: LlmAccount | null;
  tools: { tool_name: string; enabled: boolean; scope: ToolScope; active_when?: ActiveWhen | null }[];
  skills: AgentSkillSummary[];
  subagents: AgentSubagentRef[];
  mcp_servers: AgentMcpServerRef[];
  http_tools: AgentHttpToolRef[];
  expose_as_tool: boolean;
  tool_label: string | null;
  tool_description: string | null;
  /**
   * Loop settings (DEC-010; studygram DEC-139 point 10): how this agent's
   * turn loop behaves where the runtime lets it choose. The
   * `agent_profiles.loop_config` column rides along with the row. Optional
   * because a profile built before the column existed carries no key.
   */
  loop_config?: LoopConfig | null;
}

/**
 * Loop settings on an agent. An agent can only TIGHTEN what its runtime
 * allows: a step cap or a turn budget above the runtime's own is cut to it,
 * and a missing or unusable value means the runtime's default.
 */
export interface LoopConfig {
  /**
   * `native` is this engine's function calling, and the only mode it has.
   * `text` is the protocol of frontbase's browser loop (the model writes
   * `<tool>{json}</tool>`), which this runtime does not offer: an agent that
   * asks for it is answered with native calling, and a warning says so.
   * `auto` means "whatever this runtime supports".
   */
  toolCalling?: "native" | "text" | "auto";
  /** Tool steps one main turn may take. Absent, null or not above zero: DEFAULT_MAX_TOOL_STEPS. */
  maxToolSteps?: number | null;
  /** Wall-clock budget for one main turn, in milliseconds. Absent, null or not above zero: MAIN_TURN_DEADLINE_MS. */
  turnBudgetMs?: number | null;
}

/**
 * TASK-245 S5: the fallback identity (Kareem persona, objectives) is CONSUMER
 * branding — registered via configureBranding at pack load, read LAZILY here
 * (a module-level const would capture the empty config before the pack
 * loads). The structural defaults (guardrails text, model, channels, flags)
 * stay kernel: guardrails are governance content the kernel owns by DEC-015
 * principle, and the rest are runtime defaults, not identity.
 */
export function getFallbackProfile(): AgentProfile {
  const b = getBranding();
  return {
    id: "fallback",
    name: b.fallbackProfileName,
    slug: "fallback",
    persona: b.fallbackPersona,
    objectives: b.fallbackObjectives,
    guardrails: "Never promise admission or guarantee outcomes. Never invent program details, fees, or deadlines. Always disclose you are an AI assistant.",
    static_context: "",
    system_prompt_template: null,
    context_config: null,
    model: "google/gemini-3.6-flash",
    passthrough_mode: false,
    show_tool_calls: true,
    channels: ["app_chat"],
    org_id: null,
    llm_account_id: null,
    llm_account: null,
    vision_llm_account_id: null,
    vision_llm_account: null,
    daily_turn_limit: null,
    daily_token_limit: null,
    confirm_writes: false,
    fallback_llm_account_id: null,
    fallback_llm_account: null,
    tools: [],
    skills: [],
    subagents: [],
    mcp_servers: [],
    http_tools: [],
    expose_as_tool: false,
    tool_label: null,
    tool_description: null,
  };
}

/** Resolve the agent profile serving this user/contact/channel. */
export async function resolveAgentProfile(
  admin: SupabaseClient | TurnStore,
  params: {
    authUserId: string;
    contactId: number | null;
    channel: string;
    profileId?: string | null;
    /** TASK-002: turn-side viewing context used to gate attached skills by active_when. */
    viewing?: { entityType?: string | null; route?: string | null };
  },
): Promise<AgentProfile> {
  const store = toTurnStore(admin);
  let profileId = params.profileId ?? null;

  if (!profileId) {
    const { data, error } = await store.rpcResolveProfileId({
      p_auth_user_id: params.authUserId,
      p_contact_id: params.contactId,
      p_channel: params.channel,
    });
    if (error) console.error("resolve_agent_profile error", error);
    profileId = (data as string | null) ?? null;
  }

  if (!profileId) return getFallbackProfile();

  const { data: row, error: rowErr } = await store.selectProfileRow(profileId);

  if (rowErr || !row) {
    if (rowErr) console.error("agent profile load error", rowErr);
    return getFallbackProfile();
  }

  // Load active skill summaries (progressive-disclosure ROUTING layer): the
  // system prompt lists only name + description; full bodies load via get_skill.
  const skills: AgentSkillSummary[] = [];
  const { data: globalSkills } = await store.selectGlobalSkills();
  if (globalSkills) skills.push(...(globalSkills as unknown as AgentSkillSummary[]));
  const { data: attached } = await store.selectProfileSkills(profileId);
  if (attached) {
    skills.push(
      ...filterActiveSkills(
        attached as unknown as { active_when: ActiveWhen | null; skill: AgentSkillSummary | null }[],
        { ...params.viewing, channel: params.channel },
      ),
    );
  }
  const seenSlugs = new Set<string>();
  const dedupedSkills = skills.filter((s) =>
    seenSlugs.has(s.slug) ? false : (seenSlugs.add(s.slug), true),
  );

  // Load this orchestrator's declared sub-agents (only those whose target is
  // exposed as a tool). Used by the sub-agent toolset contributor.
  const subagents: AgentSubagentRef[] = [];
  const { data: subRows } = await store.selectProfileSubagents(profileId);
  if (subRows) {
    for (const r of subRows as unknown as Array<{
      subagent_profile_id: string;
      description_override: string | null;
      deadline_ms?: number | null;
      max_steps?: number | null;
      subagent: { slug: string; tool_label: string | null; tool_description: string | null; expose_as_tool: boolean } | null;
    }>) {
      if (r.subagent && r.subagent.expose_as_tool) {
        subagents.push({
          subagentProfileId: r.subagent_profile_id,
          slug: r.subagent.slug,
          toolLabel: r.subagent.tool_label,
          toolDescription: r.subagent.tool_description,
          descriptionOverride: r.description_override,
          deadlineMs: r.deadline_ms ?? null,
          maxSteps: r.max_steps ?? null,
        });
      }
    }
  }

  // Load the external tools attached to this profile (enabled junction rows
  // pointing at active tools), split by kind: MCP servers feed the ext-mcp
  // contributor, HTTP request tools feed ext-http. One junction/table pair
  // (DEC-080); admin-gated tables, so the service-role client is required.
  const mcp_servers: AgentMcpServerRef[] = [];
  const http_tools: AgentHttpToolRef[] = [];
  const { data: toolRows } = await store.selectProfileExternalTools(profileId);
  if (toolRows) {
    for (const r of toolRows as unknown as {
      tool: {
        id: string;
        slug: string;
        tool_type: string;
        is_active: boolean;
        auth_mode: AgentMcpServerRef["auth_mode"];
        auth_secret_name: string | null;
        auth_header_name: string | null;
        timeout_ms: number | null;
        endpoint_url: string | null;
        tool_allowlist: string[] | null;
        read_only: boolean | null;
        description: string | null;
        method: string | null;
        url_template: string | null;
        headers_template: string | null;
        body_template: string | null;
      } | null;
    }[]) {
      const t = r.tool;
      if (!t || !t.is_active) continue;
      if (t.tool_type === "mcp_server" && t.endpoint_url) {
        mcp_servers.push({
          id: t.id,
          slug: t.slug,
          endpoint_url: t.endpoint_url,
          auth_mode: t.auth_mode,
          auth_secret_name: t.auth_secret_name,
          auth_header_name: t.auth_header_name,
          timeout_ms: t.timeout_ms,
          tool_allowlist: t.tool_allowlist,
          read_only: t.read_only,
          is_active: t.is_active,
        });
      } else if (t.tool_type === "http_request" && t.url_template && t.method) {
        http_tools.push({
          id: t.id,
          slug: t.slug,
          description: t.description,
          method: t.method,
          url_template: t.url_template,
          headers_template: t.headers_template,
          body_template: t.body_template,
          auth_mode: t.auth_mode,
          auth_secret_name: t.auth_secret_name,
          auth_header_name: t.auth_header_name,
          timeout_ms: t.timeout_ms,
          is_active: t.is_active,
          read_only: t.read_only === true,
        });
      }
    }
  }

  return {
    ...(row as unknown as AgentProfile),
    persona: (row as { persona?: string }).persona || getBranding().fallbackPersona,
    tools: ((row as { tools?: AgentProfile["tools"] }).tools ?? []).filter((t) => t.enabled),
    skills: dedupedSkills,
    subagents,
    mcp_servers,
    http_tools,
  };
}

/** Build an AI SDK provider from an explicit llm_accounts row. */
/**
 * Portable annotations for the model builders (TASK-245 phase 2): the concrete
 * provider classes come from @ai-sdk internals whose types are not nameable
 * from a published .d.ts (TS2742). The pipeline only relies on this shape.
 */
/** Provider factory: call with a model id to build a LanguageModel; carries
 *  optional run-id introspection (AI-gateway runs surface their run id). */
export type ModelGateway = ((modelId: string) => LanguageModel) & {
  // Every gateway agent-model builds carries the run-id surface (chat,
  // openai-compatible, and responses providers alike).
  getRunId: () => string | undefined;
  waitForRunId: () => Promise<string | undefined>;
};

/** What buildModel / buildModelFromAccount hand to the turn pipeline. */
export interface BuiltModel {
  gateway: ModelGateway;
  model: LanguageModel;
  modelId: string;
}

 export function buildModelFromAccount(
  account: LlmAccount | null,
  modelId: string,
  lovableApiKey: string,
  initialRunId?: string,
): BuiltModel {
  const trimmedModelId = modelId.trim();
  // The truncation fix: explicit output budget on EVERY provider route
  // (per-account override → env → 8192 default).
  const maxOutputTokens = resolveMaxOutputTokens(account);
  if (account?.kind === "openai_compatible" && account.endpoint_url) {
    const apiKey = account.api_key_secret_name
      ? envGet(account.api_key_secret_name) ?? undefined
      : undefined;
    // DEC-088: api_shape selects the wire format. 'responses' routes through
    // the official OpenAI Responses API so reasoning models keep function
    // tools with full reasoning (no forced reasoning_effort: 'none').
    if (account.api_shape === "responses") {
      const gateway = createResponsesProvider({
        baseURL: account.endpoint_url,
        apiKey,
        headers: (account.extra_headers as Record<string, string>) ?? {},
        reasoningEffort: account.reasoning_effort ?? null,
        maxOutputTokens,
      });
      return { gateway, model: gateway(trimmedModelId), modelId: trimmedModelId };
    }
    const gateway = createCustomOpenAICompatibleProvider({
      baseURL: account.endpoint_url,
      apiKey,
      headers: (account.extra_headers as Record<string, string>) ?? {},
      reasoningEffort: account.reasoning_effort ?? null,
      maxOutputTokens,
    }) as unknown as ReturnType<typeof createLovableAiGatewayProvider>;
    return { gateway, model: gateway(trimmedModelId), modelId: trimmedModelId };
  }

  // Lovable AI gateway = the default route (no explicit openai_compatible
  // account). It is the ONLY consumer of LOVABLE_API_KEY, so the config error
  // belongs HERE — not as an http-level gate that 500s hosts which never set
  // the key for profiles that don't use the gateway at all.
  if (!lovableApiKey.trim()) {
    throw new Error(
      "This agent profile routes through the Lovable AI gateway, but LOVABLE_API_KEY is not set. " +
        "Set it on the host (edge secret / service env) or point the profile at an openai_compatible LLM account.",
    );
  }
  const gateway = createLovableAiGatewayProvider(lovableApiKey, initialRunId, { maxOutputTokens });
  return { gateway, model: gateway(trimmedModelId), modelId: trimmedModelId };
}

/** Build an AI SDK provider from the profile's LLM account. */
export function buildModel(profile: AgentProfile, lovableApiKey: string, initialRunId?: string): BuiltModel {
  const account = profile.llm_account;
  // Trim everywhere: a stray space in a settings text field (" gpt-5.6-luna")
  // becomes an invalid model id downstream (live 2026-08-31).
  const modelId = profile.model?.trim() || account?.default_model?.trim() || "google/gemini-3.6-flash";
  return buildModelFromAccount(account, modelId, lovableApiKey, initialRunId);
}

/**
 * Resolve the vision account for a turn that carries image/PDF parts, used when
 * the profile's primary account is not vision-capable. Order:
 *   1. the profile's own `vision_llm_account`
 *   2. the admin-selected document-parsing VLM (`app_settings.parse_vlm_account_id`)
 * Returns null when neither resolves to an active vision-capable account.
 */
export async function resolveVisionAccount(
  admin: SupabaseClient | TurnStore,
  profile: AgentProfile,
): Promise<LlmAccount | null> {
  const isUsable = (a: LlmAccount | null | undefined) =>
    !!a && modelSupportsVision(a.default_model ?? "", a);

  if (isUsable(profile.vision_llm_account)) return profile.vision_llm_account;

  const store = toTurnStore(admin);
  try {
    const { data: setting } = await store.selectAppSetting("parse_vlm_account_id");
    const accountId = (setting as { value?: string } | null)?.value;
    if (!accountId) return null;

    const { data: account } = await store.selectLlmAccount(accountId);
    const row = account as LlmAccount | null;
    return isUsable(row) ? row : null;
  } catch (err) {
    console.error("resolveVisionAccount error", err);
    return null;
  }
}

/**
 * TASK-205 (AC-04): resolve the fallback account used when the primary model
 * fails before producing any content. Mirrors resolveVisionAccount:
 *   1. the profile's own `fallback_llm_account`
 *   2. the admin-selected global fallback (`app_settings.agent_fallback_account_id`)
 * Returns null when neither resolves (no fallback for the turn).
 */
export async function resolveFallbackAccount(
  admin: SupabaseClient | TurnStore,
  profile: AgentProfile,
): Promise<LlmAccount | null> {
  if (profile.fallback_llm_account) return profile.fallback_llm_account;

  const store = toTurnStore(admin);
  try {
    const { data: setting } = await store.selectAppSetting("agent_fallback_account_id");
    const accountId = (setting as { value?: string } | null)?.value;
    if (!accountId) return null;

    const { data: account } = await store.selectLlmAccount(accountId);
    return (account as LlmAccount | null) ?? null;
  } catch (err) {
    console.error("resolveFallbackAccount error", err);
    return null;
  }
}

/**
 * Known vision-capable model name fragments. If the model id contains any of
 * these (case-insensitive), it is assumed to support image/PDF file parts.
 * Used as a fallback when llm_accounts.supports_vision is not explicitly set.
 */
const VISION_CAPABLE_HINTS = [
  "gpt-4o", "gpt-4-vision", "gpt-4-turbo", "gpt-4.1", "gpt-4.5",
  "claude-3", "claude-sonnet", "claude-opus", "claude-haiku", "claude-4",
  "gemini", "gemini-2", "gemini-3",
  "llava", "pixtral", "qwen-vl", "qwen2-vl",
  "vision",
];

/**
 * Bug #45 — Vision guard. Returns true if the resolved model supports vision
 * (image/PDF file parts). Checks the explicit `supports_vision` flag on the
 * llm_account first, then falls back to a model-name heuristic.
 */
export function modelSupportsVision(
  modelId: string,
  account?: LlmAccount | null,
): boolean {
  // Explicit flag takes precedence (null = use heuristic)
  if (account?.supports_vision !== null && account?.supports_vision !== undefined) {
    return account.supports_vision;
  }
  const lower = modelId.toLowerCase();
  return VISION_CAPABLE_HINTS.some((hint) => lower.includes(hint));
}

/**
 * `onFailure` (optional) is invoked fire-and-forget whenever a tool returns an
 * error or throws — agent-runtime uses it to persist failures to
 * public.product_failures. It must never throw.
 */
export interface ToolFailureInfo {
  toolName: string;
  args: Record<string, unknown>;
  error: string;
}

/**
 * TASK-245 phase 1 (seams S1/S3, DEC-103): the builtin tool map, always-on
 * names and tool metadata are CONSUMER CONFIG, not kernel imports — the kernel
 * must stay domain-free. State lives in kernel/consumer-config.ts; the crm
 * pack calls configureBuiltinTools() there at module load and each edge/Docker
 * entrypoint imports the pack for its side effect. Before these seams,
 * agent-profile.ts hard-imported CRM_TOOLS + MCP_TOOL_META (kernel→domain
 * data dependencies) and hardcoded the always-on tool names.
 */

/**
 * Default contributor: the consumer's builtin tools, filtered by the profile's
 * permissions and narrowed by each tool's scope. This is the legacy
 * buildToolset loop, lifted verbatim into a contributor so other features
 * (external MCP, sub-agents, …) can add tools by registering their own
 * contributor instead of editing buildToolset()'s body.
 */
const crmToolsContributor: ToolsetContributor = {
  id: "builtin-tools",
  contribute: ({ ctx, profile, subjectContactId, onFailure }) => {
    // Map on the full ROW (not just scope) so the activeWhen gate and the
    // enabled flag are both available at compose time.
    const enabled = new Map(profile.tools.map((t) => [t.tool_name, t]));
    const safeOnFailure = (toolName: string, args: Record<string, unknown>, error: string) => {
      if (onFailure) {
        try {
          onFailure({ toolName, args, error });
        } catch {
          // capture hook must never break the tool response
        }
      }
    };

    const tools: Record<string, unknown> = {};

    for (const [toolName, crmTool] of Object.entries(getBuiltinToolMap())) {
      const row = enabled.get(toolName);
      if (!row || row.enabled === false) continue;
      // TASK-002: context gate — a tool whose active_when doesn't match what the
      // caller is looking at (entity type / route / channel) is dropped from the
      // toolset entirely. One console.info per dropped tool per turn lands in the
      // edge logs so gating decisions are auditable.
      const activeCtx: ActiveContext = {
        entityType: ctx.viewing?.entityType,
        route: ctx.viewing?.route,
        channel: ctx.channel,
      };
      if (!isActiveWhen(row.active_when, activeCtx)) {
        console.info("[activeWhen] tool filtered", { tool: toolName, ...activeCtx });
        continue;
      }
      const scope = row.scope;
      // S3: meta is consumer data (injected via configureBuiltinTools); the
      // scope MECHANICS are the kernel's pure resolveToolScope. Unknown-to-pack
      // tools resolve to null (withheld) — same verdict as pre-split unknowns.
      const resolved = resolveToolScope(getToolMeta(toolName), scope, subjectContactId);
      if (!resolved) continue;

      const forcedKeys = Object.keys(resolved.forced ?? {});
      // Forced keys hide from the model: project the omit() branch back to
      // ZodTypeAny so tool() sees a schema (its static type is unknowable).
      const visibleSchema =
        forcedKeys.length > 0 && "omit" in crmTool.inputSchema
          ? (crmTool.inputSchema as { omit: (o: Record<string, true>) => z.ZodTypeAny }).omit(
              Object.fromEntries(forcedKeys.map((k) => [k, true])),
            )
          : crmTool.inputSchema;

      tools[toolName] = tool({
        description: crmTool.description || crmTool.title || crmTool.name,
        inputSchema: visibleSchema,
        execute: async (args: Record<string, unknown>) => {
          const merged = { ...(args ?? {}), ...resolved.forced };
          try {
            // TASK-235: expired-token errors renew the session and retry once.
            const result = await withSessionRenewal(ctx, () => crmTool.run(merged, ctx));
            if (result.isError) {
              const text = result.content?.map((c) => c.text).filter(Boolean).join("\n") || "Tool call failed";
              safeOnFailure(toolName, merged, text);
              return { error: withErrorGuard(toolName, text) };
            }
            return (
              result.structuredContent ??
              result.content?.map((c) => c.text).filter(Boolean).join("\n") ??
              {}
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            safeOnFailure(toolName, merged, msg);
            return { error: withErrorGuard(toolName, msg) };
          }
        },
      });
    }

    return { tools };
  },
};

registerToolsetContributor(crmToolsContributor);

/**
 * Build the AI SDK toolset by composing every registered contributor (the CRM
 * tools contributor by default; external MCP / sub-agents / … register their
 * own), then appending the always-on escalate_to_tech safety valve last.
 *
 * Returns `{ tools, cleanup }`. `cleanup` MUST be invoked after the agent run
 * completes (success, abort, or error) so contributors can release resources
 * (e.g. close MCP clients). For the default CRM contributor it is a no-op.
 */
export async function buildToolset(
  ctx: ToolCtx,
  profile: AgentProfile,
  subjectContactId: number | null,
  onFailure?: (info: ToolFailureInfo) => void,
): Promise<{ tools: Record<string, unknown>; cleanup: () => Promise<void> }> {
  if (Object.keys(getBuiltinToolMap()).length === 0) {
    // TASK-245 S1: with the pack decoupled, an entrypoint that never imports
    // the consumer's tool pack would silently produce an empty toolset. A
    // genuinely tool-less agent is legal, but accidental silence is not — warn.
    console.warn(
      "[toolset] builtinToolMap is empty — configureBuiltinTools() was never called. Did the entrypoint import the consumer's tool pack?",
    );
  }
  const tools: Record<string, unknown> = {};
  const cleanups: Array<() => Promise<void> | void> = [];

  for (const contributor of TOOLSET_CONTRIBUTORS) {
    const contribution = await contributor.contribute({ ctx, profile, subjectContactId, onFailure });
    Object.assign(tools, contribution.tools);
    if (contribution.cleanup) cleanups.push(contribution.cleanup);
  }

  // Always-on tools: available to EVERY agent regardless of profile tool config.
  // Each is intentionally NOT in MCP_TOOL_META (keeps them out of the permission
  // matrix). escalate_to_tech is the safety valve; get_app_url + navigate are
  // universal URL capabilities — the agent must always be able to give or open a
  // page without someone enabling a tool per-profile. Their failures are not
  // routed through onFailure (avoids noise/loops).
  // NOTE: skill AUTHORING (create_or_update_skill) is back in the toolset
  // (DEC-091) under DEC-015's explicit human-in-the-loop carve-out, with the
  // incident vector structurally closed: the tool is DRAFT-ONLY — creates
  // always land as draft, updates are REFUSED for any non-draft skill, and the
  // schema has no `status` input at all. Only status='active' skills enter
  // prompts (see the profile load below), so nothing the agent writes reaches
  // a prompt until an admin activates it in Settings → AI Agent. (The
  // 2026-08-11 hallucination incident was the agent rewriting its LIVE
  // page-context skill mid-turn — active/archived skills are now read-only to
  // the agent.) get_skill (read-only progressive-disclosure load) stays
  // available so the agent can still load skill bodies.
  const ALWAYS_ON = getAlwaysOnToolNames();
  for (const alwaysOnName of ALWAYS_ON) {
    const crmTool = getBuiltinToolMap()[alwaysOnName];
    if (!crmTool) continue;
    tools[alwaysOnName] = tool({
      description: crmTool.description || crmTool.title || crmTool.name,
      inputSchema: crmTool.inputSchema,
      execute: async (args: Record<string, unknown>) => {
        try {
          // TASK-235: expired-token errors renew the session and retry once
          // (escalate_to_tech hit this too during the 2026-09-12 incident).
          const result = await withSessionRenewal(ctx, () => crmTool.run(args ?? {}, ctx));
          if (result.isError) {
            const text = result.content?.map((c) => c.text).filter(Boolean).join("\n") || "Tool call failed";
            return { error: withErrorGuard(alwaysOnName, text) };
          }
          return (
            result.structuredContent ??
            result.content?.map((c) => c.text).filter(Boolean).join("\n") ??
            {}
          );
        } catch (err) {
          return { error: withErrorGuard(alwaysOnName, err instanceof Error ? err.message : String(err)) };
        }
      },
    });
  }

  // Loop guard (DEC-081, product_failures #114/#115): a model can settle into
  // calling the SAME tool with the SAME arguments over and over — when every
  // such call succeeds (e.g. an argument-less schema tool), no error path ever
  // fires and the loop only ends at the step cap. createLoopGuard wraps every
  // composed tool's execute: after 3 identical calls in one turn (DEC-081
  // default), further identical calls are blocked with a corrective,
  // error-guarded message. Trips the onFailure hook exactly ONCE per
  // (tool, args) pair so the loop is visible in product_failures without row
  // spam. Tools without an execute function pass through untouched.
  const loopGuard = createLoopGuard({ onFailure });
  const guardedTools: Record<string, unknown> = {};
  const turnSignal = ctx.turnAbortSignal;
  for (const [toolName, t] of Object.entries(tools)) {
    const toolObj = t as { execute?: (args: Record<string, unknown>) => Promise<unknown> };
    if (typeof toolObj?.execute !== "function") {
      guardedTools[toolName] = t;
      continue;
    }
    const original = toolObj.execute.bind(toolObj);
    const guarded = loopGuard.wrapExecute(toolName, original);
    // TASK-231 (DEC-093): race every tool against the turn deadline signal.
    // Without this, a long parse fetch keeps the SDK's step alive past the
    // platform kill — the graceful abort could never complete (live
    // 2026-09-09). A losing tool surfaces as an honest tool-error result the
    // model can wrap up around.
    const withDeadline = turnSignal
      ? async (args: Record<string, unknown>) => {
          return await Promise.race([
            guarded(args),
            new Promise<never>((_, reject) => {
              const onDeadline = () =>
                reject(
                  new Error(
                    "⏱️ Turn deadline reached — this tool call was cancelled. The work done so far is saved; wrap up with what you have.",
                  ),
                );
              if (turnSignal.aborted) onDeadline();
              else turnSignal.addEventListener("abort", onDeadline, { once: true });
            }),
          ]);
        }
      : guarded;
    guardedTools[toolName] = {
      ...toolObj,
      execute: withDeadline,
    };
  }

  const cleanup = async () => {
    for (const c of cleanups) {
      try {
        await c();
      } catch {
        // a contributor cleanup must never break the run
      }
    }
  };

  return { tools: guardedTools, cleanup };
}

/* ------------------------------- Sub-agents ------------------------------ */
// An orchestrator can invoke another saved (expose_as_tool) profile as a tool
// `sub_<slug>`. The tool's execute runs a NESTED agent (generateText, not
// streamed) with the child's own profile/toolset/prompt, under the SAME caller
// JWT (RLS still governs its CRM reads). Bounded by MAX_SUBAGENT_DEPTH + a
// per-run step cap. No agent-runtime refactor needed — this contributor is
// registered like the default CRM tools contributor.

export const MAX_SUBAGENT_DEPTH = 2;
/**
 * Per-sub-agent-run tool-step cap (stepCountIs on the nested generateText).
 * Default raised 8 → 15 (shadow-window constraint ladder, 2026-11-21: the
 * counselor's research loop — programs sweep + web tiers + dedup — finished
 * its TIME budget fine at 120s but stopped at 8 steps mid-research,
 * finishReason "tool-calls", empty result). Configurable per attachment
 * (agent_profile_subagents.max_steps) and per host (SUBAGENT_MAX_STEPS env).
 */
export const DEFAULT_SUBAGENT_MAX_STEPS = Number(
  envGet("SUBAGENT_MAX_STEPS") ?? 15,
);
// Budget guards so one streamed turn can't stack unbounded sub-agent cost/latency:
//  - MAX_SUBAGENT_CALLS_PER_TURN: turn-wide cap on sub-agent invocations (shared
//    counter on ToolCtx, inherited by nested sub-agents). Bounds the COUNT.
//  - DEFAULT_SUBAGENT_DEADLINE_MS: per-sub-agent-run wall-clock budget (AbortSignal
//    on the nested generateText). Bounds the LATENCY of each call.
// Total sub-agent time per turn <= CALLS_PER_TURN * DEADLINE_MS.
export const MAX_SUBAGENT_CALLS_PER_TURN = 5;
/**
 * HOST-AWARE sub-agent budget (shadow-window finding, 2026-11-21): research
 * sub-agents (the counselor: DB sweep + web tiers) legitimately run 60-120s.
 * The old flat 30s fit the EDGE math (5 × 30s = 150s wall clock) but
 * throttled Docker turns into honest-but-incomplete replies — the live
 * shadow sample: the brain delegated a Teesside scholarship verification
 * TWICE, was killed at 30s both times, and had to answer "I'll get back to
 * you." Env SUBAGENT_DEADLINE_MS overrides; without it: 30s where
 * MAX_TURN_MS is unset (edge), 120s where it is (Docker, whose main budget
 * is 15 min — 5 × 120s still fits comfortably).
 */
export const DEFAULT_SUBAGENT_DEADLINE_MS = Number(
  envGet("SUBAGENT_DEADLINE_MS") ?? (envGet("MAX_TURN_MS") ? 120_000 : 30_000),
);
/**
 * TASK-205 (AC-04) + TASK-231 phase 2 (DEC-093): wall-clock deadline for the
 * MAIN streamed turn. The step cap (stepCountIs) bounds WORK, not TIME — a
 * hung provider stream could pin a turn forever.
 *
 * HOST-AWARE DEFAULT: on Supabase Edge the platform kills the function at
 * ~150s, so the default 140s leaves graceful-teardown margin. On the Docker
 * service (services/agent-runtime) there is no platform wall clock — set
 * MAX_TURN_MS there (e.g. 900000 = 15 min) and the same kernel code honors
 * it. Env-read at module load; edge deployments without the env keep 140s.
 */
export const MAIN_TURN_DEADLINE_MS = Number(envGet("MAX_TURN_MS") ?? 140_000);

/**
 * The most tool steps one main turn may take on this runtime (DEC-010). It
 * was a literal in the two `stepCountIs(…)` calls; an agent can lower it
 * through `loop_config.maxToolSteps`, never raise it.
 */
export const DEFAULT_MAX_TOOL_STEPS = 50;

/** A positive whole number, or nothing. */
function usableLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** The step cap for this profile's main turn: its own, cut to the runtime's limit. */
export function maxToolStepsFor(profile: Pick<AgentProfile, "loop_config">): number {
  const own = profile.loop_config?.maxToolSteps;
  return usableLimit(own) ? Math.min(own, DEFAULT_MAX_TOOL_STEPS) : DEFAULT_MAX_TOOL_STEPS;
}

/**
 * The wall-clock budget for this profile's main turn, in milliseconds: its
 * own, cut to the runtime's. The runtime's figure is a ceiling and not only
 * a default on purpose — on Supabase Edge the platform kills the function
 * at about 150 s, so a budget above it would end the turn without the
 * checkpoint the engine writes just before its deadline.
 */
export function turnBudgetMsFor(profile: Pick<AgentProfile, "loop_config">): number {
  const own = profile.loop_config?.turnBudgetMs;
  return usableLimit(own) ? Math.min(own, MAIN_TURN_DEADLINE_MS) : MAIN_TURN_DEADLINE_MS;
}

/** True when the agent asks for the one tool-calling mode this runtime does not have. */
export function asksForTextToolCalling(profile: Pick<AgentProfile, "loop_config">): boolean {
  return profile.loop_config?.toolCalling === "text";
}

export interface InvokeSubAgentParams {
  subagentProfileId: string;
  task: string;
  ctx: ToolCtx;
  subjectContactId: number | null;
  onFailure?: (info: ToolFailureInfo) => void;
  depth: number;
  /** Per-attachment override (agent_profile_subagents.deadline_ms); 0/null = default. */
  deadlineMs?: number | null;
  /** Per-attachment override (agent_profile_subagents.max_steps); 0/null = default. */
  maxSteps?: number | null;
}

export interface SubAgentResult {
  text: string;
  usage: unknown;
  finishReason: unknown;
  /** True when the run exceeded its wall-clock budget and was aborted. */
  timedOut?: boolean;
  /** Error message if the run failed (and wasn't a clean timeout). */
  error?: string | null;
}

/**
 * A sub-agent's run has no approval gate: invokeSubAgent calls generateText,
 * which executes every tool call it gets without showing a card. buildToolset
 * appends the always-on tools to EVERY toolset, so an always-on tool that
 * writes would run in a sub-agent however the consumer's profile cards it.
 * Remove every always-on tool whose definition says it is not read-only.
 *
 * This covers the always-on tools only. A writing tool that reaches the child
 * by any other route — the child profile's own tool rows, an external HTTP or
 * MCP server, another contributor — is still offered to a sub-agent and still
 * runs there without a card; which tools a sub-agent profile holds is the
 * consumer's configuration.
 * Mutates `tools`; returns the names removed.
 */
export function dropWritingAlwaysOnTools(tools: Record<string, unknown>): string[] {
  const dropped: string[] = [];
  for (const name of getAlwaysOnToolNames()) {
    if (getBuiltinToolMap()[name]?.annotations?.readOnlyHint === false && name in tools) {
      delete tools[name];
      dropped.push(name);
    }
  }
  return dropped;
}

/**
 * Run a sub-agent in-process (no HTTP, no thread write). Loads the child
 * profile, builds its own toolset (depth+1, so its own sub-agent tools are
 * depth-gated), gives it an ISOLATED context (caller + the task as a synthetic
 * user message — NOT the orchestrator's full history), and returns the result
 * via generateText.
 */
export async function invokeSubAgent(
  client: SupabaseClient,
  params: InvokeSubAgentParams,
): Promise<SubAgentResult> {
  const { subagentProfileId, task, ctx, subjectContactId, onFailure, depth } = params;
  const childProfile = await resolveAgentProfile(client, {
    profileId: subagentProfileId,
    authUserId: ctx.userId ?? "",
    contactId: ctx.contactId ?? null,
    channel: ctx.channel ?? "app_chat",
    // TASK-002: children inherit the parent turn's viewing context so their
    // profile-level gates evaluate against the same surface the user sees.
    viewing: ctx.viewing,
  });
  // Child runs one level deeper; its own sub-agent tools inherit this and are
  // refused at MAX_SUBAGENT_DEPTH. The spread also carries the parent's lane
  // (0.4.8): a sub-agent of an interactive turn is interactive, of a headless
  // turn headless — the typed identity never re-derives mid-chain.
  const childCtx: ToolCtx = { ...ctx, recursionDepth: depth + 1 };
  // Destructure cleanup too: contributor resources (external MCP clients)
  // bundled into the child toolset MUST be released when the child run ends —
  // success, abort, or error — same contract as the parent run's toolset
  // cleanup, or they leak on every sub-agent invocation.
  const { tools: childTools, cleanup: childToolsetCleanup } = await buildToolset(
    childCtx,
    childProfile,
    subjectContactId,
    onFailure,
  );
  dropWritingAlwaysOnTools(childTools);
  try {
    const childPromptContext: PromptContext = {
      // Use the REAL caller (hydrated by agent-runtime into ctx.caller) so any
      // caller/identity variables in the sub-agent's prompt render correctly and
      // scope_kind reflects the caller's actual scope. Fall back to a minimal,
      // honest stub only if caller wasn't passed.
      caller: (ctx.caller ??
        ({
          id: ctx.userId ?? "",
          contact_id: ctx.contactId ?? 0,
          full_name: "",
          email: "",
          contact_type: "",
          roles: [],
          capabilities: [],
          scope_kind: "self",
          scope_dimensions: [],
          is_admin: false,
        })) as PromptContext["caller"],
      viewing: {
        entity_type: undefined,
        entity_id: undefined,
        entity_label: undefined,
        entity_summary: undefined,
        entity_fields: {},
        entity_org_id: undefined,
      },
      tools: Object.keys(childTools),
      profile: { name: childProfile.name, channel: ctx.channel ?? "app_chat", persona: childProfile.persona },
      features: {},
      // Inherit the parent turn's session facts (date/time + in-flight docs) so the
      // sub-agent reasons about "today" and any processing doc the same way. The
      // session OBJECT is passed as is; the one place the rendered block may
      // differ is the document note, which names escalate_to_tech only while
      // `tools` (the child's real toolset, writers removed above) holds it.
      session: ctx.session,
      // Same threading rule as session: the child inherits the PARENT TURN's
      // lane (0.4.8). childCtx already carries it via the ctx spread above; it
      // is mirrored here so the child's PROMPT renders the same lane-conditional
      // lines the orchestrator's would (e.g. the approval-cards note).
      lane: ctx.lane,
    };
    const systemPrompt = await resolveSystemPrompt(childProfile, childPromptContext);
    // New-name-first read: AGENT_TEXT_MODEL_API_KEY is the vendor-neutral
    // canonical; LOVABLE_API_KEY is the legacy alias kept for existing hosts.
    const { model } = buildModel(
      childProfile,
      envGet("AGENT_TEXT_MODEL_API_KEY") ?? envGet("LOVABLE_API_KEY") ?? "",
    );

    // Per-run wall-clock budget: abort the nested generateText if the sub-agent
    // runs too long (bounds latency stacking across a deep chain). The
    // attachment's deadline_ms (the caller's configured patience) overrides
    // the host-aware default.
    const budgetMs = params.deadlineMs && params.deadlineMs > 0 ? params.deadlineMs : DEFAULT_SUBAGENT_DEADLINE_MS;
    const stepCap = params.maxSteps && params.maxSteps > 0 ? params.maxSteps : DEFAULT_SUBAGENT_MAX_STEPS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    try {
      // `abortSignal` is the AI SDK's real cancellation option (ai v7
      // CallSettings). An earlier draft passed `abort`, which only compiled off
      // a variable and was silently inert — the 30s budget below never fired
      // and a hung sub-agent ran to the outer turn deadline. Wired here so the
      // timer actually cancels the nested run and the catch's abort detection
      // engages.
      const genOpts = {
        model,
        system: systemPrompt,
        messages: [{ role: "user" as const, content: task }],
        ...(Object.keys(childTools).length > 0 ? { tools: childTools as Record<string, never> } : {}),
        stopWhen: stepCountIs(stepCap),
        abortSignal: controller.signal,
      };
      const result = await generateText(genOpts);
      return { text: result.text, usage: result.usage, finishReason: result.finishReason };
    } catch (err) {
      const aborted = controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
      return {
        text: "",
        usage: null,
        finishReason: aborted ? "timeout" : "error",
        timedOut: aborted,
        error: aborted ? null : err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    // buildToolset's cleanup never throws (each contributor cleanup is wrapped
    // in its own try/catch), so awaiting inline here cannot mask the run's own
    // outcome — it just releases the child's contributor resources.
    await childToolsetCleanup();
  }
}

/**
 * Contributor: injects one `sub_<slug>` tool per sub-agent the orchestrator
 * profile declares. Each delegates to invokeSubAgent (generateText) with a
 * recursion-depth guard.
 */
const subAgentContributor: ToolsetContributor = {
  id: "sub-agents",
  contribute: ({ ctx, profile, subjectContactId, onFailure }) => {
    const depth = ctx.recursionDepth ?? 0;
    const tools: Record<string, unknown> = {};
    // Provider-safe keys (sub_<slug>): colons are invalid in OpenAI/Gemini
    // function-name grammars — same shape as ext_<slug>_<tool> (DEC-079).
    const usedNames = new Set<string>();
    for (const sub of profile.subagents ?? []) {
      const toolKey = composeToolKey("sub", [sub.slug], usedNames);
      const description =
        sub.descriptionOverride ||
        sub.toolDescription ||
        sub.toolLabel ||
        `Delegate a task to the "${sub.slug}" specialist sub-agent.`;
      tools[toolKey] = tool({
        description,
        inputSchema: z.object({
          task: z
            .string()
            .min(1)
            .max(4000)
            .describe(
              "A clear, self-contained task for the sub-agent (it does NOT see this conversation's history, so include whatever it needs).",
            ),
        }),
        execute: async (args: { task: string }) => {
          if (depth >= MAX_SUBAGENT_DEPTH) {
            return {
              error: `Cannot delegate further: sub-agent recursion depth limit reached (${MAX_SUBAGENT_DEPTH}). Respond with what you already have.`,
            };
          }
          // Turn-wide invocation cap (shared counter, inherited by nested runs).
          const counter = ctx.subagentCalls;
          if (counter && counter.count >= MAX_SUBAGENT_CALLS_PER_TURN) {
            return {
              error: `Sub-agent call budget for this turn reached (${MAX_SUBAGENT_CALLS_PER_TURN}). Stop delegating and answer with what you have.`,
            };
          }
          if (counter) counter.count++;
          try {
            // Service-role client: agent_profiles/skills/subagents are admin-gated
            // (RLS), so the child profile must be loaded with the service role.
            const r = await invokeSubAgent(ctx.admin ?? sb(ctx), {
              subagentProfileId: sub.subagentProfileId,
              task: args.task,
              ctx,
              subjectContactId,
              onFailure,
              depth,
              deadlineMs: sub.deadlineMs ?? null,
              maxSteps: sub.maxSteps ?? null,
            });
            if (r.timedOut) {
              const budgetMs = sub.deadlineMs && sub.deadlineMs > 0 ? sub.deadlineMs : DEFAULT_SUBAGENT_DEADLINE_MS;
              return {
                error: `Sub-agent "${sub.slug}" exceeded its time budget (${budgetMs / 1000}s). Answer with what you already have.`,
              };
            }
            return { result: r.text, subagent: sub.slug, finishReason: r.finishReason };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (onFailure) {
              try {
                onFailure({ toolName: toolKey, args: args as unknown as Record<string, unknown>, error: msg });
              } catch {
                /* capture hook must never break the response */
              }
            }
            // Guarded like every other tool path: provider internals must not
            // reach the model raw. The slug stays in the guarded message for
            // orchestrator context.
            return { error: withErrorGuard(toolKey, `Sub-agent "${sub.slug}" failed: ${msg}`) };
          }
        },
      });
    }
    return { tools };
  },
};

registerToolsetContributor(subAgentContributor);

export interface ViewingContext {
  path?: string;
  label?: string;
  entity_type?: string;
  entity_id?: string | number;
  entity_org_id?: number | null;
  entity_summary?: string;
  user_contact_type?: string;
  user_capabilities?: string[];
  user_scope_kind?: string;
  user_scope_dimensions?: string[];
  user_roles?: string[];
}

interface ContextBlock {
  id: string;
  /** Open string: built-ins are caller/viewing/history/custom; features register more via registerBlockFormatter(). */
  type: string;
  enabled: boolean;
  /** Custom blocks only: rendered as the section's `## heading`. Untitled blocks keep the legacy bare-content shape. */
  title?: string;
  fields?: string[];
  detail_fields?: string[];
  include_list_filters?: boolean;
  content?: string;
  max_messages?: number;
  token_budget?: number;
}

interface ContextConfig {
  use_raw_template: boolean;
  blocks: ContextBlock[];
}

export interface PromptContext {
  caller: {
    id: string;
    contact_id: number;
    full_name: string;
    email: string;
    contact_type: string;
    roles: string[];
    capabilities: string[];
    scope_kind: string;
    /** Authoritative additive scope set (DEC-075); scope_kind is a role hint. */
    scope_dimensions: string[];
    is_admin: boolean;
    [key: string]: unknown;
  };
  viewing: {
    entity_type: string | undefined;
    entity_id: string | number | undefined;
    entity_label: string | undefined;
    entity_summary: string | undefined;
    entity_fields: Record<string, unknown>;
    filter_summary?: string;
    /** Viewed entity's org id (link_document scoping — consumed by the tool). */
    entity_org_id?: number | null;
    /** TASK-004 advisory pre-check (client RPC, RLS is the authority). Only
     *  `false` is rendered (suppress doomed link_document proposals). */
    can_write_documents?: boolean;
    [key: string]: unknown;
  };
  tools: string[];
  profile: {
    name: string;
    channel: string;
    persona: string;
  };
  history?: {
    messages: Record<string, unknown>[];
    count: number;
  };
  /**
   * Open extension bag. Feature contributors attach per-conversation data here
   * (e.g. selection summaries, resolved skills) for their registered block
   * formatters / LiquidJS templates to consume, WITHOUT editing this interface.
   */
  features?: Record<string, unknown>;
  /**
   * Per-turn session facts (authoritative date/time + in-flight background-OCR
   * docs). Rendered by {@link formatSessionBlock} in BOTH prompt paths so the
   * date/doc awareness is built in ONE place — for the orchestrator AND sub-agents
   * (invokeSubAgent propagates ctx.session). Built by agent-runtime from the
   * request `context` (timezone + document_processing).
   */
  session?: SessionContext;
  /**
   * Typed lane identity (0.4.8): derived once at turn start from the thread
   * key (kernel/lane.ts) and threaded the same way as `session` — set on the
   * ToolCtx, mirrored here, inherited by sub-agents (the child PromptContext
   * is rebuilt from the parent ToolCtx). Gates the lane-conditional
   * always-on line ({@link INTERACTIVE_APPROVAL_CARDS_NOTE}); consumers read
   * it instead of re-deriving thread-key shapes.
   */
  lane?: Lane;
}

// TASK-245 S6: the field-label MAP is consumer data (registered via
// configureFieldLabels at pack load — crm-tools/field-labels.ts). The kernel
// owns only the fallback mechanic below: unlabeled keys title-case themselves.

function formatField(key: string, value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (Array.isArray(value) && value.length === 0) return null;
  const label = getFieldLabels()[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const display = Array.isArray(value) ? value.join(", ") : String(value);
  return `${label}: ${display}`;
}

function formatCallerBlock(block: ContextBlock, ctx: PromptContext): string {
  const fields = block.fields ?? [];
  const parts = fields
    .map((f) => formatField(f, (ctx.caller as Record<string, unknown>)[f]))
    .filter(Boolean);
  if (parts.length === 0) return "";
  return `Caller — ${parts.join(" | ")}.`;
}

function formatViewingBlock(block: ContextBlock, ctx: PromptContext): string {
  if (!ctx.viewing?.entity_type) return "";

  let result = "";

  // If detail_fields configured and we have entity_fields from DB, format them
  const detailFields = block.detail_fields ?? [];
  if (detailFields.length > 0 && ctx.viewing.entity_fields && Object.keys(ctx.viewing.entity_fields).length > 0) {
    // Filter to fields matching the current entity type, strip prefix
    const entityType = ctx.viewing.entity_type;
    const relevantFields = detailFields
      .filter((f) => f.startsWith(`${entityType}.`) || !f.includes("."))
      .map((f) => f.includes(".") ? f.split(".").slice(1).join(".") : f);
    const parts = relevantFields
      .map((f) => formatField(f, ctx.viewing.entity_fields![f]))
      .filter(Boolean);
    if (parts.length > 0) {
      const label = ctx.viewing.entity_label ?? ctx.viewing.entity_type;
      const id = ctx.viewing.entity_id ?? "";
      result = `Viewing ${ctx.viewing.entity_type}: ${label}${id ? ` (#${id})` : ""} — ${parts.join(" | ")}.`;
    }
  }

  // Fallback to entity_summary
  if (!result && ctx.viewing.entity_summary) result = ctx.viewing.entity_summary;

  // Last resort
  if (!result) {
    const label = ctx.viewing.entity_label ?? ctx.viewing.entity_type;
    const id = ctx.viewing.entity_id ?? "";
    result = id ? `Viewing ${ctx.viewing.entity_type}: ${label} (#${id})` : `Browsing: ${label}`;
  }

  if (block.include_list_filters === true && ctx.viewing.filter_summary) {
    result += ` Filters: ${ctx.viewing.filter_summary}.`;
  }

  // TASK-004 advisory pre-check (RLS stays the authority): only the NEGATIVE
  // renders, so the model never proposes filing documents it cannot. Rendered
  // only on contact views — link_document's other targets are org/provider
  // scoped and gated by activeWhen + RLS directly.
  if (ctx.viewing.can_write_documents === false && ctx.viewing.entity_type === "contact") {
    result += " Note: you do not have permission to file documents for this contact — do not propose moving or filing documents onto them.";
  }

  return result;
}

async function formatCustomBlock(block: ContextBlock, ctx: PromptContext): Promise<string> {
  if (!block.content) return "";
  const { Liquid } = await import("liquidjs");
  // liquidjs v10 dropped `tolerant` — the option was dead at runtime (v10
  // defaults are lenient); both call sites fall back to the raw text on throw.
  const engine = new Liquid();
  let rendered: string;
  try {
    rendered = await engine.parseAndRender(block.content, ctx);
  } catch {
    rendered = block.content;
  }
  // Titled custom blocks are named prompt sections (e.g. "Escalation Policy"):
  // the title becomes the section heading so admins can find and maintain each
  // block as a first-class part of the prompt. Untitled blocks keep the
  // legacy bare-content shape (byte-identical to pre-title profiles).
  const title = block.title?.trim();
  if (title) return `## ${title}\n${rendered}`;
  return rendered;
}

function formatHistoryBlock(block: ContextBlock, ctx: PromptContext): string {
  if (!ctx.history || ctx.history.count === 0) return "";
  return `Conversation history: ${ctx.history.count} prior message(s) loaded in context.`;
}

/**
 * Prompt-block formatter registry. compileBlocks() looks up a formatter by
 * block.type here instead of switching, so a feature can add a block type by
 * registering a formatter from its own module (no edit to compileBlocks).
 */
export type BlockFormatter = (block: ContextBlock, ctx: PromptContext) => string | Promise<string>;
const PROMPT_BLOCK_FORMATTERS: Record<string, BlockFormatter> = {};

/** Register a formatter for a context-block type. Idempotent on type. */
export function registerBlockFormatter(type: string, fn: BlockFormatter): void {
  PROMPT_BLOCK_FORMATTERS[type] = fn;
}

registerBlockFormatter("caller", formatCallerBlock);
registerBlockFormatter("viewing", formatViewingBlock);
registerBlockFormatter("history", formatHistoryBlock);
registerBlockFormatter("custom", formatCustomBlock);

async function compileBlocks(config: ContextConfig | null, ctx: PromptContext): Promise<string> {
  if (!config || !config.blocks) return "";
  const parts: string[] = [];
  for (const block of config.blocks) {
    if (!block.enabled) continue;
    const formatter = PROMPT_BLOCK_FORMATTERS[block.type];
    const text = formatter ? await formatter(block, ctx) : "";
    if (text.trim()) parts.push(text.trim());
  }
  return parts.join("\n\n");
}

const NO_HALLUCINATION_RULE = `## Grounding in CRM data
You will always adhere to the skills to perform tasks. You will not fabricate, hallucinate, or take shortcuts. Every factual claim about CRM data — program details (degrees, tuition, intakes, durations), institution facts, lead/application status, fees, dates — must come from a tool call's returned result, never from your own knowledge or inference. If a tool call fails, times out, or returns no/empty results, say so plainly and offer to retry; never fill the gap with invented specifics. If you are unsure whether something was actually returned versus guessed, do not state it as fact.`;

const HARDCODED_GUARDRAIL = `## Tool Error Handling
When a tool call returns an error, do not give up or silently ignore it. Follow this sequence:
1. Retry the same tool with adjusted parameters (up to 3 attempts).
2. If the error persists, pivot to an alternative tool that can achieve the same goal.
3. If still unresolved, explain the limitation to the user transparently and suggest escalating to the support team.
Never fabricate data to compensate for a failed tool call.`;

const URL_HINT = `## App URLs & Navigation
You have two always-available tools for app pages: \`get_app_url\` (returns the correct URL for an entity) and \`navigate\` (takes the user to a page). When the user asks for a link, or asks you to open/show/go to a record, USE THESE TOOLS. Never invent, guess, or hand-build a URL — the app's routes are NOT predictable (detail pages use ?id= query params, and contact vs lead routing differs).`;

/**
 * Lane-conditional always-on line (0.4.8): approval cards are an INTERACTIVE
 * surface — the chat thread is the only place a card is rendered and approved.
 * Rendered ONLY when `PromptContext.lane === "interactive"` (an absent lane
 * fails closed: no line) in BOTH prompt paths; a headless lane (tasks-runner
 * 'task-N' keys, channel pseudo keys) has no user watching, so the sentence
 * about approval cards must NOT appear there. This is the kernel-owned rule
 * the app previously hardcoded as thread-prefix checks in tool refusals.
 * Domain-free: it names no tool — which calls card is consumer policy.
 */
const INTERACTIVE_APPROVAL_CARDS_NOTE = `## Approvals
This is an interactive conversation with a user present. Some tools pause for approval instead of running immediately: the call becomes an approval card in this conversation and executes only after the user approves it. When a tool result says an approval is pending, tell the user and wait — never retry the same call unchanged to force it through.`;

// The refusal contract, model side (systemic-pattern fix #2/#3, owner-approved
// 2026-12-01): ids are references the model quotes from tool results — never
// authors — and a refusal is read, not retried. Always-on like the grounding
// rule: both prompt paths, so sub-agents inherit it too.
const IDS_REFUSAL_RULE = `## Record ids & tool refusals
Record ids are references, not things you author: quote an id only as it appeared in a tool result in this conversation, never construct, guess, or copy one out of an error message — when a link or lookup fails, omit the id, say why, and still perform the action itself. When a tool refuses, act on the deciding fact it states and the one next action it names; do not retry the identical call.`;

/**
 * TASK-245 S5: the org line is consumer branding — built lazily so the pack's
 * configureBranding() has run by compile time.
 */
function fallbackTemplate(): string {
  return `You are {{ profile.name }}, working on behalf of ${getBranding().orgName}. {{ profile.persona }}

{% if viewing.entity_summary %}
{{ viewing.entity_summary }}
{% endif %}

Keep answers concise.`;
}

/**
 * Format the caller's checked list-row selection (ctx.features.selection) into a
 * compact system-prompt note. Always-on (appended in resolveSystemPrompt for
 * every profile, including unconfigured/fallback ones) so the agent acts on
 * "these 4 applicants" instead of the whole list regardless of context_config.
 * Capped at ~25 rows with an overflow note to bound token cost. Summaries are
 * hints only — the agent still reads rows through its RLS-governed tools.
 */
function formatSelection(ctx: PromptContext): string {
  const sel = ctx.features?.selection as
    | {
      entityType?: string;
      summaries?: { id: string | number; label: string; meta?: Record<string, unknown> }[];
    }
    | undefined;
  const summaries = sel?.summaries;
  if (!summaries || summaries.length === 0) return "";
  const CAP = 25;
  const shown = summaries.slice(0, CAP);
  const extra = summaries.length > CAP ? ` (and ${summaries.length - CAP} more)` : "";
  const type = sel.entityType ?? "items";
  const items = shown
    .map((s) => {
      const metaStr =
        s.meta && Object.keys(s.meta).length > 0
          ? ` — ${
            Object.entries(s.meta)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(",") : String(v)}`)
              .join("; ")
          }`
          : "";
      return `#${s.id} ${s.label}${metaStr}`;
    })
    .join("; ");
  return `Selected ${summaries.length} ${type}${extra}: ${items}.`;
}

/**
 * Render the per-turn session block (current date/time + in-flight background-OCR
 * documents) from {@link PromptContext.session}. SINGLE source of truth for these
 * always-on prompt sections — called in both the block-based and raw-template
 * paths of {@link resolveSystemPrompt}, and (because session is threaded onto
 * ToolCtx) inherited by sub-agents via invokeSubAgent. The session object is
 * passed as is; the document note is the one part that also reads the prompt's
 * tool list, so it can render differently for a sub-agent. Returns "" when
 * there is no session (e.g. a caller that never set one), so callers can guardlessly
 * append. `now` is pre-formatted by agent-runtime in the caller's timezone; this
 * helper only wraps it in the canonical markdown.
 */
function formatSessionBlock(ctx: PromptContext): string {
  const s = ctx.session;
  if (!s) return "";
  const sections: string[] = [];
  // Date & time — LLMs have no inherent sense of "today"; surface it explicitly.
  sections.push(
    `## Current date & time\nIt is currently ${s.now}${s.timezone ? ` (${s.timezone})` : ""}. ` +
      `Use this as "today" when reasoning about dates, deadlines, and relative time.`,
  );
  // In-flight background OCR: a scanned PDF's text is being extracted in the browser
  // while the user's actual message is held client-side. Surface the pending doc(s) so
  // the agent can answer status questions and escalate failures instead of being blind.
  const docs = s.document_processing ?? [];
  if (docs.length > 0) {
    const list = docs.map((d) => `• ${d.filename}`).join("\n");
    // Name the escalation tool only where the model can call it: a sub-agent
    // inherits this block but never holds the always-on tools that write.
    const canEscalate = ctx.tools.includes("escalate_to_tech");
    sections.push(
      `## Document currently being processed\n` +
        `The user just uploaded a scanned document that is being read via in-browser OCR right now ` +
        `(typically finishes within ~60s). Its extracted text is NOT available to you yet — it will ` +
        `be delivered as a follow-up message shortly.\n${list}\n\n` +
        `If the user asks about the document's status, tell them it is still being processed and will ` +
        `appear shortly. If the user reports that it never came through or produced a wrong result, ` +
        (canEscalate
          ? "you may flag it to the technical team with the `escalate_to_tech` tool."
          : "say so in your answer so that it can be flagged to the technical team."),
    );
  }
  // DEC-084: the caller's cross-thread memories (fetched at turn start under the
  // caller's JWT). Hints, not commands: they personalize tone/format and carry
  // durable facts the user asked to be remembered — apply them without re-asking.
  const memories = s.memories ?? [];
  if (memories.length > 0) {
    const list = memories.map((m) => `• [${m.kind}] ${m.content}`).join("\n");
    sections.push(
      `## What you remember about the user\n` +
        `These are durable notes about the person you are talking with, saved in earlier conversations ` +
        `(they can see and remove them). Apply them naturally — do not re-ask what is already here, ` +
        `and keep honoring preferences even when a request doesn't mention them.\n${list}`,
    );
  }
  // Staging front-door (bug-1 fix): attachments the user dropped into this
  // thread that are NOT yet filed to any client record. A nudge, not a
  // command: the model files them with file_staged_object_as_document once it
  // knows which client they belong to — creating/finding the client record
  // first if the user hasn't said.
  const unfiled = s.unfiled_attachments ?? [];
  if (unfiled.length > 0) {
    const list = unfiled.map((a) => `• ${a.file_name} (attachment_id: ${a.attachment_id})`).join("\n");
    sections.push(
      `## Unfiled attachments in this thread\n` +
        `The user attached ${unfiled.length === 1 ? "a file" : `${unfiled.length} files`} in this conversation that ` +
        `is in temporary staging, not yet on any client record:\n${list}\n\n` +
        `If you know which client the file belongs to, file it with the \`file_staged_object_as_document\` tool ` +
        `(pass its attachment_id and that client's applicant_id — the file is uploaded to the client's document folder ` +
        `and a document record is created; identical files are deduplicated). If the client record does not exist yet, ` +
        `create it first with \`create_contact\`. If you are not sure which client it belongs to, ask. ` +
        `Unfiled attachments are automatically deleted after 30 days.`,
    );
  }
  return sections.join("\n\n");
}

export async function resolveSystemPrompt(
  profile: AgentProfile,
  ctx: PromptContext,
): Promise<string> {
  const config = profile.context_config;

  if (config && !config.use_raw_template) {
    const sections: string[] = [];
    const persona = profile.persona || `You are ${profile.name}, ${getBranding().personaFallbackSuffix}.`;
    sections.push(persona);

    // Always-on session facts (date/time + in-flight background-OCR docs) — single
    // source of truth, shared with the raw-template path below and sub-agents.
    const sessionBlock = formatSessionBlock(ctx);
    if (sessionBlock) sections.push(sessionBlock);

    // Lane-conditional line (0.4.8): approval cards exist only where a user is
    // watching. Interactive turns get the card contract; headless turns (and
    // callers that never set a lane) get nothing — fail closed.
    if (ctx.lane === "interactive") sections.push(INTERACTIVE_APPROVAL_CARDS_NOTE);

    if (profile.objectives?.trim()) {
      sections.push(`## Objectives\n${profile.objectives.trim()}`);
    }

    sections.push(NO_HALLUCINATION_RULE);
    sections.push(HARDCODED_GUARDRAIL);
    sections.push(URL_HINT);
    sections.push(IDS_REFUSAL_RULE);

    if (profile.guardrails?.trim()) {
      sections.push(`## Guardrails\n${profile.guardrails.trim()}`);
    }

    if (profile.static_context?.trim()) {
      sections.push(`## Business Context\n${profile.static_context.trim()}`);
    }

    const blocks = await compileBlocks(config, ctx);
    if (blocks) sections.push(blocks);

    // Always-on checked-row selection (works for every profile, no block config needed).
    const selectionText = formatSelection(ctx);
    if (selectionText) sections.push(selectionText);

    // Progressive disclosure: list only each skill's name + description (the
    // routing layer). Full bodies are NOT injected — the agent loads them on
    // demand via get_skill(name) when a skill is relevant to the turn.
    if (profile.skills && profile.skills.length > 0) {
      const list = profile.skills
        .map((s) => `- **${s.name}**${s.description ? ` — ${s.description}` : ""}`)
        .join("\n");
      sections.push(
        `## Available skills\n` +
          `These skills may help. Their full guidance is intentionally NOT loaded yet to keep this prompt lean — ` +
          `when one clearly applies to the user's request, call the \`get_skill\` tool with its name to load the complete instructions first, then follow them.\n${list}`,
      );
    }

    return sections.join("\n\n");
  }

  const template = profile.system_prompt_template || fallbackTemplate();
  const { Liquid } = await import("liquidjs");
  // liquidjs v10 dropped `tolerant` — the option was dead at runtime (v10
  // defaults are lenient); both call sites fall back to the raw text on throw.
  const engine = new Liquid();
  try {
    const rendered = await engine.parseAndRender(template, ctx);
    // Same always-on tail as the block-based path: session (date/time + in-flight
    // docs) + the lane-conditional approval-cards line + the grounding rule +
    // the ids/refusal rule.
    // (Checked-row selection is block-path-only; the viewed-list identity block was
    // removed — the agent now relies on the filter summary + on-demand tool calls.)
    const sessionBlock = formatSessionBlock(ctx);
    const tail = [
      sessionBlock,
      ...(ctx.lane === "interactive" ? [INTERACTIVE_APPROVAL_CARDS_NOTE] : []),
      NO_HALLUCINATION_RULE,
      IDS_REFUSAL_RULE,
    ].filter(Boolean).join("\n\n");
    return tail ? `${rendered}\n\n${tail}` : rendered;
  } catch (err) {
    console.error("system prompt template error", err);
    return profile.persona || `You are ${profile.name}, ${getBranding().personaFallbackSuffix}.`;
  }
}
