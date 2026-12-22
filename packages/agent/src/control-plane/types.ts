/**
 * control-plane/types — the portable agent definition (v1), what it is
 * compiled with, and what it compiles to.
 *
 * This folder is the contract every system reads an agent through (DEC-009;
 * studygram DEC-139). It is deliberately DEPENDENCY-FREE and
 * RUNTIME-AGNOSTIC: no imports, no Deno API, no `npm:` specifier, erasable
 * TypeScript syntax only. It therefore runs unchanged in Deno, in Node and
 * under a bundler, and another repository can copy the folder as it is.
 * tests live beside the sources in `*_test.ts` files and are Deno-only.
 *
 * Three layers, which must not be mixed:
 *   - DEFINITION  what the agent is. References other things by id, slug or
 *                 name; never contains a secret, a URL with credentials, or
 *                 anything specific to one deployment.
 *   - RESOLUTION  what the references point at in one deployment: model
 *                 accounts, skills, the profiles callable as sub-agents,
 *                 external tools, and the turn's context.
 *   - BUNDLE      what one runtime tier receives: the kernel's own hydrated
 *                 profile, the browser loop's `{name, systemPrompt, tools,
 *                 skills}`, or rendered prompt text.
 */

// ── JSON ───────────────────────────────────────────────────────────────────

export type JsonPrimitive = string | number | boolean | null;
/** A JSON value: a primitive, an array, or an object. */
export type JsonValue = JsonPrimitive | JsonValue[] | JsonObject;
/**
 * A JSON object. A value may be `undefined`, which means the key is absent —
 * the same thing to any reader. It lets an optional typed field sit beside
 * keys this contract does not model.
 */
export type JsonObject = { [key: string]: JsonValue | undefined };

// ── Vocabulary shared with the kernel ──────────────────────────────────────

/** How much data a tool may touch (kernel `ToolScope`; the database default is `self`). */
export type ToolScope = "self" | "owned" | "territory" | "all";

/** When a write tool pauses for an approval card instead of running (DEC-115 in studygram). */
export type ApprovalMode = "off" | "always" | "smart";

/**
 * A context gate on a tool or a skill, evaluated against the turn. Absent,
 * null or empty means always active. Every PRESENT dimension must match (AND
 * across dimensions, OR within a list). Mirrors the kernel's `ActiveWhen`.
 */
export interface ActiveWhen {
  entityTypes?: string[] | undefined;
  routes?: string[] | undefined;
  channels?: string[] | undefined;
}

/** The turn-side facts an {@link ActiveWhen} gate is evaluated against. */
export interface ActiveContext {
  entityType?: string | null | undefined;
  route?: string | null | undefined;
  channel?: string | null | undefined;
}

export type AudienceKind = "contact_type" | "role" | "capability" | "user";

// ── Definition ─────────────────────────────────────────────────────────────

/** The schema version every definition carries. Bump on an incompatible change. */
export const API_VERSION = "agent.frontbase.dev/v1";

/**
 * A binding kind whose config the contract validates. Any other kind is
 * allowed through with an unvalidated config, so a new surface needs no change
 * here (DEC-121: an agent has bindings, not a type).
 */
export const KNOWN_BINDING_KINDS = [
  "frontbase.workspace",
  "frontbase.visitor",
  "frontbase.workflow-node",
] as const;

export type KnownBindingKind = typeof KNOWN_BINDING_KINDS[number];

/*
 * Optional properties of the definition accept an explicit `undefined` as
 * well as absence, so that a holder in a project with
 * `exactOptionalPropertyTypes` on can build a definition from data that may
 * be missing without a conditional spread.
 */

/** One tool grant: the tool is referenced by its name in the consumer's catalog. */
export interface ToolGrant {
  /** Tool name as the consumer's tool pack knows it. */
  ref: string;
  enabled: boolean;
  /** Absent means the column default, `self` — the least a tool can hold. */
  scope?: ToolScope | undefined;
  activeWhen?: ActiveWhen | null | undefined;
  /** Absent or null: the runtime's default for the tool's class. */
  approvalMode?: ApprovalMode | null | undefined;
}

/** A skill is referenced by id and/or slug; at least one is required. */
export interface SkillRef {
  id?: string | null | undefined;
  slug?: string | null | undefined;
}

export interface SkillGrant {
  ref: SkillRef;
  enabled: boolean;
  activeWhen?: ActiveWhen | null | undefined;
}

/** Another agent this agent may call as a tool. `ref` is that agent's id. */
export interface SubAgentGrant {
  ref: string;
  enabled: boolean;
  descriptionOverride?: string | null | undefined;
  /** Time budget for one call, in milliseconds. Absent: the runtime default. */
  deadlineMs?: number | null | undefined;
  /** Tool-step cap for one run. Absent: the runtime default. */
  maxSteps?: number | null | undefined;
}

/** An entry of the consumer's external-tool registry (an MCP server or a templated HTTP call). */
export interface ExternalToolGrant {
  ref: string;
  enabled: boolean;
}

export interface Audience {
  kind: AudienceKind;
  target: string;
}

/**
 * How the agent is attached to a surface: a way it is woken or a place it is
 * published. `(kind, key)` identifies one binding; `key` is whatever tells two
 * bindings of a kind apart (a site, a job) and `""` for a kind an agent has one
 * of. `config` is the kind's own shape.
 */
export interface Binding {
  kind: string;
  key: string;
  enabled: boolean;
  config: JsonObject;
}

/** Config of a `frontbase.visitor` binding: what a published visitor embed reads. */
export interface FrontbaseVisitorConfig extends JsonObject {
  /** What the embed calls the agent in public. Absent or blank: the agent's own name is shown. */
  name?: string | undefined;
  /** The public persona. Never derived from the private identity. */
  instructions?: string | undefined;
  /** Whether the visitor's device may be asked for the date and time. */
  clock?: boolean | undefined;
  /** Display only literal rows supplied by this visitor. No database access. */
  views?: boolean | undefined;
  runtime?: string | undefined;
  browserModel?: import("../browser-models.ts").BrowserModel["id"] | undefined;
  /** Carried for frontbase, not enforced by its runtime today. */
  engineId?: string | undefined;
  role?: string | undefined;
  permissions?: JsonValue | undefined;
  excludedEndpoints?: JsonValue | undefined;
  /**
   * What a stored entry held and this contract does not model. Carried so the
   * entry comes back whole; never read by a compiler.
   */
  carried?: JsonObject | undefined;
}

/** Config of a `frontbase.workflow-node` binding: how a frontbase workflow's agent node reaches the engine. */
export interface FrontbaseWorkflowNodeConfig extends JsonObject {
  /** The engine host the node posts `/turn` to. A deployment fact, never a secret. */
  baseUrl?: string | undefined;
  agentSlug?: string | undefined;
  contactId?: number | undefined;
  /** Name of the secret that holds the node's bearer key — never the key. */
  apiKeySecretName?: string | undefined;
}

// ── Loop settings ───────────────────────────────────────────────────────────

/**
 * How the runtime asks the model for a tool call. `native`: structured tool
 * calls, as the provider's API defines them (studygram's engine). `text`: the
 * model writes a call in a fixed text format and the runtime parses it
 * (frontbase's browser loop). `auto`: whatever the runtime supports.
 */
export type ToolCallingMode = "native" | "text" | "auto";

export const WORKSPACE_PROMPT_BLOCKS = ["instructions", "context", "tools", "views", "skills"] as const;
// Five-block revisions remain valid and retain their original byte layout.
export const WORKSPACE_STUDIO_BLOCKS = ["instructions", "context", "screen", "tools", "views", "skills", "response"] as const;
export type WorkspacePromptBlock = typeof WORKSPACE_STUDIO_BLOCKS[number];

/**
 * How an agent's turn loop behaves where its runtime lets it choose
 * (DEC-010). The same shape as the agent table's `loop_config`, key for key:
 * an absent key IS the runtime's default, so what was stored comes back as it
 * went in. An agent can only tighten — a runtime cuts a value above its own
 * limit and says so.
 */
export interface LoopSettings extends JsonObject {
  promptOrder?: WorkspacePromptBlock[] | undefined;
  toolGuidance?: string | undefined;
  responseGuidance?: string | undefined;
  maxModelPasses?: number | null | undefined;
  parallelReads?: boolean | undefined;
  stopSequences?: string[] | undefined;
  browserRepetitionPenalty?: number | undefined;
  browserRetentionMinutes?: number | undefined;
  browserThreads?: number | undefined;
  browserMinP?: number | undefined;
  browserTopK?: number | undefined;
  reusePrefix?: boolean | undefined;
  handoff?: "off" | "ask" | undefined;
  directWhen?: "never" | "first" | "followup" | "image" | undefined;
  calculation?: "auto" | "exact" | "model" | undefined;
  thinking?: "default" | "off" | "adaptive" | undefined;
  views?: boolean | undefined;
  mode?: "direct" | "tools" | "smart" | undefined;
  writePolicy?: "review" | "deny" | undefined;
  readRetries?: number | undefined;
  readFailure?: "error" | "explain" | undefined;
  /** Legacy name for destinations permitted to receive a reviewed second opinion. */
  fallbackModels?: {source:string;model:string}[] | undefined;
  /** Ordered standby models for an explicitly reviewed text-only recovery. */
  recoveryModels?: {source:string;model:string}[] | undefined;
  skillMode?: "always" | "relevant" | "off" | undefined;
  skillPosition?: "before" | "after" | undefined;
  toolCalling?: ToolCallingMode | undefined;
  /** Tool steps one main turn may take. */
  maxToolSteps?: number | null | undefined;
  /** Wall-clock budget for one main turn, in milliseconds. */
  turnBudgetMs?: number | null | undefined;
}

/** Generation parameters. Null means "the runtime or account default". */
export interface GenerationParams {
  temperature: number | null;
  topP: number | null;
  maxOutputTokens: number | null;
  reasoningEffort: string | null;
}

/**
 * A context block of the kernel's block-based prompt path (caller, viewing,
 * history, custom, …), exactly as the kernel types it. A type alias, so an
 * object carrying more keys is still assignable.
 */
export type KernelContextBlock = {
  id: string;
  type: string;
  enabled: boolean;
  title?: string;
  fields?: string[];
  detail_fields?: string[];
  include_list_filters?: boolean;
  content?: string;
  max_messages?: number;
  token_budget?: number;
};

/** The kernel's `context_config`, exactly as the kernel types it. */
export type KernelContextConfig = {
  use_raw_template: boolean;
  blocks: KernelContextBlock[];
};

/**
 * The same two shapes inside a definition. Both are partial: the kernel's
 * type names `use_raw_template` and `blocks`, and a block's `id`, `type` and
 * `enabled`, but its prompt builder also runs a config or a block that lacks
 * them (a config without `blocks` renders none; a block that is not `enabled`
 * never renders). A definition read from a stored row may therefore lack
 * them too. A stored block may also carry keys this contract does not model;
 * nothing here strips keys, so they pass through.
 */
export type ContextBlock = Partial<KernelContextBlock>;
export type ContextConfig = Partial<KernelContextConfig>;

export interface AgentDefinition {
  apiVersion: typeof API_VERSION;
  kind: "Agent";
  metadata: {
    /** The agent's id where one exists (studygram: `agent_profiles.id`). Null for a definition not yet stored. */
    id: string | null;
    slug: string;
    name: string;
    /** Who owns the agent: `crm` for the database's own agents, or another system's name. */
    consumer: string;
    /** A consumer's own subdivision (a frontbase site). Null for the CRM. */
    tenant: string | null;
    /** The revision this definition was read from. Null for one being authored. */
    revision: number | null;
    isActive: boolean;
    createdAt: string | null;
    /** The organisation the agent belongs to, where the consumer has one. */
    orgId: number | null;
    /**
     * Values this contract does not model, carried unchanged (a column added
     * to the agent table after this version). Never read by a compiler.
     */
    annotations: JsonObject;
  };
  spec: {
    identity: {
      persona: string;
      objectives: string;
      guardrails: string;
      /** Always-included context text: policies, product facts. */
      businessContext: string;
    };
    prompt: {
      /** A Liquid template used when the prompt runs in raw mode; null on the block path. */
      template: string | null;
      /** Null means the kernel's default prompt path with no block configuration. */
      contextConfig: ContextConfig | null;
    };
    model: {
      /** Catalog id of the model account; null for the platform default. */
      account: string | null;
      /** Model id on that account; null for the account's default. */
      model: string | null;
      fallbackAccount: string | null;
      visionAccount: string | null;
      limits: {
        dailyTurns: number | null;
        dailyTokens: number | null;
      };
      generation: GenerationParams;
    };
    behavior: {
      passthroughMode: boolean;
      showToolCalls: boolean;
      /** Whether other agents may call this agent as a tool. */
      exposeAsTool: boolean;
      toolLabel: string | null;
      toolDescription: string | null;
      sortOrder: number;
      avatar: string | null;
    };
    /** The surfaces the agent answers on, where the consumer keeps them on the agent (`app_chat`, `whatsapp`, …). */
    channels: string[];
    audiences: Audience[];
    tools: ToolGrant[];
    skills: SkillGrant[];
    subAgents: SubAgentGrant[];
    externalTools: ExternalToolGrant[];
    bindings: Binding[];
    /** The agent's loop settings. `{}` is every default. */
    loop: LoopSettings;
  };
}

/** A definition being authored: `id` and `revision` are not known yet. */
export function emptyDefinition(init: {
  slug: string;
  name: string;
  consumer?: string | undefined;
  tenant?: string | null | undefined;
}): AgentDefinition {
  return {
    apiVersion: API_VERSION,
    kind: "Agent",
    metadata: {
      id: null,
      slug: init.slug,
      name: init.name,
      consumer: init.consumer ?? "crm",
      tenant: init.tenant ?? null,
      revision: null,
      isActive: true,
      createdAt: null,
      orgId: null,
      annotations: {},
    },
    spec: {
      identity: { persona: "", objectives: "", guardrails: "", businessContext: "" },
      prompt: { template: null, contextConfig: null },
      model: {
        account: null,
        model: null,
        fallbackAccount: null,
        visionAccount: null,
        limits: { dailyTurns: null, dailyTokens: null },
        generation: { temperature: null, topP: null, maxOutputTokens: null, reasoningEffort: null },
      },
      behavior: {
        passthroughMode: false,
        showToolCalls: true,
        exposeAsTool: false,
        toolLabel: null,
        toolDescription: null,
        sortOrder: 100,
        avatar: null,
      },
      channels: [],
      audiences: [],
      tools: [],
      skills: [],
      subAgents: [],
      externalTools: [],
      bindings: [],
      loop: {},
    },
  };
}

// ── Resolution (deployment facts a definition references) ─────────────────

/**
 * The kernel's model account, exactly as the kernel types `LlmAccount`
 * (optionality included, so the two can be proven identical). Snake_case
 * because this is the row's own shape.
 */
export interface KernelLlmAccount {
  id: string;
  name: string;
  kind: "lovable" | "openai_compatible";
  endpoint_url: string | null;
  api_key_secret_name: string | null;
  extra_headers: Record<string, string> | null;
  default_model: string | null;
  supports_vision: boolean | null;
  /** The wire format; undefined means `chat_completions`. */
  api_shape?: "chat_completions" | "responses" | null;
  /** Optional reasoning knob; null or undefined is never sent. */
  reasoning_effort?: string | null;
  /** Output budget per request; undefined means the kernel default. */
  max_output_tokens?: number | null;
}

/** A skill as the kernel lists it in a prompt: the routing layer, never the body. */
export interface SkillSummary {
  name: string;
  slug: string;
  description: string | null;
}

/** An attached skill as the kernel's store returns it: enabled, active, with its gate. */
export interface AttachedSkill {
  /** Null when the store's row does not carry it. */
  skillId: string | null;
  skill: SkillSummary;
  activeWhen: ActiveWhen | null;
}

/** A sub-agent attachment as the kernel's store returns it: enabled rows only. */
export interface SubAgentRow {
  subagentProfileId: string;
  descriptionOverride: string | null;
  /** Absent where the source carried no key (the kernel's own field is optional). */
  deadlineMs?: number | null;
  maxSteps?: number | null;
  subagent: {
    slug: string;
    toolLabel: string | null;
    toolDescription: string | null;
    exposeAsTool: boolean;
  } | null;
}

/** A row of the consumer's external-tool registry. Snake_case: the row's own shape. */
export interface ExternalToolRecord {
  id: string;
  slug: string;
  tool_type: "mcp_server" | "http_request";
  is_active: boolean;
  endpoint_url: string | null;
  tool_allowlist: string[] | null;
  read_only: boolean | null;
  description: string | null;
  method: string | null;
  url_template: string | null;
  headers_template: string | null;
  body_template: string | null;
  auth_mode: "none" | "bearer_secret" | "header_secret" | "caller_jwt";
  auth_secret_name: string | null;
  auth_header_name: string | null;
  timeout_ms: number | null;
}

/** An attached external tool as the kernel's store returns it: enabled rows only. */
export interface ExternalToolRow {
  tool: ExternalToolRecord | null;
}

/** What the kernel's compiler needs beyond the definition. */
export interface KernelResolution {
  /** The turn the gates are evaluated against. `channel` is the wake-up channel. */
  turn: ActiveContext;
  /** The consumer's fallback persona, used when the definition's persona is empty. */
  fallbackPersona: string;
  /** Active model accounts by id. */
  accounts: Readonly<Record<string, KernelLlmAccount>>;
  skills: {
    /** Skills active for every agent (scope `global`, status `active`). */
    global: SkillSummary[];
    attached: AttachedSkill[];
  };
  subagents: SubAgentRow[];
  externalTools: ExternalToolRow[];
  /**
   * The stored agent row, for columns this contract does not model (today
   * `updated_at`): they pass through to the bundle unchanged. Absent for a
   * definition that was never stored.
   */
  row?: Record<string, unknown>;
}

/** An agent as the kernel hydrates it for one turn. A structural mirror of the kernel's `AgentProfile`. */
export interface KernelAgentProfile {
  id: string;
  name: string;
  slug: string;
  persona: string;
  objectives: string;
  guardrails: string;
  static_context: string;
  system_prompt_template: string | null;
  context_config: KernelContextConfig | null;
  model: string | null;
  passthrough_mode: boolean;
  show_tool_calls: boolean;
  channels: string[];
  org_id: number | null;
  llm_account_id: string | null;
  llm_account: KernelLlmAccount | null;
  vision_llm_account_id: string | null;
  vision_llm_account: KernelLlmAccount | null;
  daily_turn_limit: number | null;
  daily_token_limit: number | null;
  /** Retired by the kernel (its DEC-115) and absent from the hydrated row; typed optional so the mirror stays exact. */
  confirm_writes?: boolean;
  fallback_llm_account_id: string | null;
  fallback_llm_account: KernelLlmAccount | null;
  tools: { tool_name: string; enabled: boolean; scope: ToolScope; active_when?: ActiveWhen | null }[];
  skills: SkillSummary[];
  subagents: {
    subagentProfileId: string;
    slug: string;
    toolLabel: string | null;
    toolDescription: string | null;
    descriptionOverride: string | null;
    deadlineMs?: number | null;
    maxSteps?: number | null;
  }[];
  mcp_servers: {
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
  }[];
  http_tools: {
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
    read_only: boolean;
  }[];
  expose_as_tool: boolean;
  tool_label: string | null;
  tool_description: string | null;
  /** The kernel's `LoopConfig` (agent-profile.ts), exactly as the kernel types it: a missing key is the default. */
  loop_config?: {
    toolCalling?: "native" | "text" | "auto" | undefined;
    maxToolSteps?: number | null | undefined;
    turnBudgetMs?: number | null | undefined;
  } | null;
}

/** The most tool steps one main turn may take on the kernel runtime: the kernel's `DEFAULT_MAX_TOOL_STEPS`. */
export const KERNEL_MAX_TOOL_STEPS = 50;

// ── Bundles of the reduced tiers ───────────────────────────────────────────

/** What frontbase's workspace agent reads: one system prompt, tool names, skill ids. */
export const WORKSPACE_DEFAULT_TOOL_CALLS = 2;
export const WORKSPACE_MAX_TOOL_CALLS = KERNEL_MAX_TOOL_STEPS - 1;
export const WORKSPACE_MAX_TURN_MS = 600_000;

export interface WorkspaceBundle {
  generation?: import("./workspace-policy.ts").WorkspaceGeneration;
  name: string;
  systemPrompt: string;
  tools: string[];
  skills: string[];
  loop?: LoopSettings;
}

/** What a published frontbase visitor embed reads. */
export interface VisitorBundle {
  name: string;
  /** The public persona, at most 2000 characters. Empty when the binding declares none. */
  instructions: string;
  clock: boolean;
  views?: true;
  runtime: string;
  browserModel?: import("../browser-models.ts").BrowserModel["id"];
}

/** What a prompt-only consumer reads (an n8n node, a pipeline task, a one-shot classifier). */
export interface PromptBundle {
  /** The rendered system prompt. */
  prompt: string;
  /** The heading each identity text was rendered under, in order. */
  sections: { heading: string | null; field: string }[];
}

// ── Catalog ────────────────────────────────────────────────────────────────

/**
 * One tool a consumer can grant, as that consumer mirrors it (`agent_tool_catalog`).
 * The editor draws another system's toggles from these.
 */
export interface ToolCatalogEntry {
  consumer: string;
  name: string;
  label: string | null;
  description: string | null;
  action: "read" | "write" | null;
  scopes: ToolScope[];
  /** True for a tool the system always provides; it is not granted per agent. */
  alwaysOn: boolean;
  meta: JsonObject;
}

// ── Report ─────────────────────────────────────────────────────────────────

export type RuntimeTier = "kernel" | "browser" | "prompt";

export type Verdict = "honoured" | "approximated" | "ignored";

/** How one definition field fared on one tier. */
export interface FieldReport {
  /** A path into the definition, e.g. `tools[].scope`. */
  field: string;
  verdict: Verdict;
  /** One sentence a person can act on. */
  reason: string;
}

/**
 * The honesty half of a compiled bundle. The bundle is what the runtime gets;
 * the report says, field by field, whether that is the definition's intent.
 */
export interface CompileReport {
  tier: RuntimeTier;
  /** The surface compiled for: `kernel`, `browser.workspace`, `browser.visitor` or `prompt`. */
  surface: string;
  fields: FieldReport[];
  /** Things that are true of this compile but of no single field. */
  notes: string[];
  counts: Record<Verdict, number>;
}

export interface Compiled<B> {
  bundle: B;
  report: CompileReport;
}

// ── Validation ─────────────────────────────────────────────────────────────

export interface ValidationIssue {
  /** A path into the input, e.g. `spec.tools[3].ref`. */
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T; warnings: ValidationIssue[] }
  | { ok: false; value: null; warnings: ValidationIssue[]; issues: ValidationIssue[] };
