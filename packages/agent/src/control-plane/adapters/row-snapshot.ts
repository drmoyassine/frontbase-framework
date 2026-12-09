/**
 * control-plane/adapters/row-snapshot — an agent's rows, as the revision
 * trigger stores them, and the definition they make.
 *
 * The snapshot is the JSON the database writes into `agent_revisions` on
 * every change to an agent (agent-runtime migrations 0018–0019): the agent
 * row without `updated_at`, and its tool, skill, sub-agent, external-tool,
 * audience and binding rows. Snake_case throughout: it is the rows' own
 * shape. Booleans arrive as `true`/`false` from Postgres and as `1`/`0` from
 * the SQLite twin; `parseRowSnapshot` accepts both.
 *
 * The mapping is complete in both directions: every column of the agent
 * table has a home in the definition, a column this version does not model
 * is carried in `metadata.annotations`, and going snapshot → definition →
 * snapshot returns a snapshot equal, as a JSON value, to the one it was
 * given. Three things come back normalised rather than as they went in: the
 * twin's `1`/`0` come back as `true`/`false` (a definition spells a boolean
 * one way); the keys of `profile` come back in this module's order; and a
 * profile that lacked a modelled column comes back with it, at the value the
 * definition holds. Neither holder shares an object with the other. That is
 * what lets the definition replace the snapshot as the thing systems
 * exchange.
 *
 * A value the parser cannot carry unchanged is refused by its path, never
 * rewritten: a present column of the wrong type, a channel that is not a
 * string, a gate list holding something else, a count too large to hold.
 */
import type {
  ActiveWhen,
  AgentDefinition,
  ApprovalMode,
  AudienceKind,
  ContextConfig,
  JsonObject,
  LoopSettings,
  ToolScope,
  ValidationIssue,
  ValidationResult,
} from "../types.ts";
import { emptyDefinition } from "../types.ts";
import { cloneJson, isJsonObject, parseActiveWhen, refusing, scanJson, setKey } from "../validate.ts";

// ── The snapshot ───────────────────────────────────────────────────────────

export interface RowTool {
  tool_name: string;
  enabled: boolean;
  scope: ToolScope;
  active_when: ActiveWhen | null;
  approval_mode: ApprovalMode | null;
}

export interface RowSkill {
  skill_id: string;
  enabled: boolean;
  active_when: ActiveWhen | null;
}

export interface RowSubAgent {
  subagent_profile_id: string;
  enabled: boolean;
  description_override: string | null;
  deadline_ms: number | null;
  max_steps: number | null;
}

export interface RowExternalTool {
  tool_id: string;
  enabled: boolean;
}

export interface RowAudience {
  kind: AudienceKind;
  target: string;
}

export interface RowBinding {
  kind: string;
  key: string;
  config: JsonObject;
  enabled: boolean;
}

/** An agent's rows as the revision trigger stores them. */
export interface RowSnapshot {
  profile: Record<string, unknown>;
  tools: RowTool[];
  skills: RowSkill[];
  subagents: RowSubAgent[];
  external_tools: RowExternalTool[];
  audiences: RowAudience[];
  bindings: RowBinding[];
}

// ── Parsing untrusted JSON into a snapshot ─────────────────────────────────

class Snap {
  readonly issues: ValidationIssue[] = [];
  readonly warnings: ValidationIssue[] = [];
  error(path: string, message: string): void {
    this.issues.push({ path, message });
  }
}

/** Postgres sends booleans; the SQLite twin sends 1/0. Anything else is an error. */
function boolAt(c: Snap, path: string, value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value === 1) return true;
  if (value === 0) return false;
  c.error(path, "must be a boolean");
  return false;
}

/** A profile column that is a boolean: present as a boolean or 1/0, or absent. */
function flagAt(c: Snap, path: string, value: unknown): void {
  if (value === undefined || typeof value === "boolean" || value === 1 || value === 0) return;
  c.error(path, "must be a boolean");
}

/** A profile column that is a count: a whole number JavaScript can hold exactly, or null. */
function countAt(c: Snap, path: string, value: unknown): void {
  if (value === null || value === undefined || isCount(value)) return;
  c.error(path, "must be a whole number or null");
}

/** A profile column that is text, nullable or not. */
function textAt(c: Snap, path: string, value: unknown): void {
  if (value === null || value === undefined || typeof value === "string") return;
  c.error(path, "must be a string or null");
}

function idAt(c: Snap, path: string, value: unknown): string {
  if (typeof value === "string" && value.length > 0) return value;
  c.error(path, "must be a non-empty string");
  return "";
}

function nullableAt<T>(c: Snap, path: string, value: unknown, test: (v: unknown) => v is T, fallback: T, what: string): T {
  if (value === null || value === undefined) return fallback;
  if (test(value)) return value;
  c.error(path, `must be ${what} or null`);
  return fallback;
}

const isString = (v: unknown): v is string => typeof v === "string";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);

function listAt<T>(c: Snap, path: string, value: unknown, parse: (row: unknown, at: string) => T, what: string): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    c.error(path, `must be an array of ${what}`);
    return [];
  }
  return value.map((row, i) => parse(row, `${path}[${i}]`));
}

function member<T extends string>(c: Snap, path: string, value: unknown, allowed: readonly T[], fallback: T): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  c.error(path, `must be one of ${allowed.join(", ")}`);
  return fallback;
}

const TOOL_SCOPES: readonly ToolScope[] = ["self", "owned", "territory", "all"];
const APPROVAL_MODES: readonly ApprovalMode[] = ["off", "always", "smart"];
const AUDIENCE_KINDS: readonly AudienceKind[] = ["contact_type", "role", "capability", "user"];
/** The text columns of the agent row besides `id`, `name` and `slug`. */
const PROFILE_TEXT_COLUMNS: readonly string[] = [
  "consumer",
  "tenant",
  "created_at",
  "persona",
  "objectives",
  "guardrails",
  "static_context",
  "system_prompt_template",
  "llm_account_id",
  "model",
  "fallback_llm_account_id",
  "vision_llm_account_id",
  "tool_label",
  "tool_description",
  "avatar",
];

/** A link row's `enabled` column. Absent means the default, `true`; present, it is a boolean or the twin's 1/0. */
function enabledAt(c: Snap, path: string, value: unknown): boolean {
  return value === undefined ? true : boolAt(c, path, value);
}

/** A link row's text column that cannot be null, such as a binding's key. Absent means `''`. */
function keyAt(c: Snap, path: string, value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  c.error(path, 'must be a string, or absent for ""');
  return "";
}

/** Validate untrusted JSON as a {@link RowSnapshot}. Never throws; see `refusing`. */
export function parseRowSnapshot(input: unknown): ValidationResult<RowSnapshot> {
  return refusing(() => parse(input));
}

function parse(input: unknown): ValidationResult<RowSnapshot> {
  const c = new Snap();
  if (!isJsonObject(input)) {
    c.error("", "must be an object");
    return { ok: false, value: null, warnings: c.warnings, issues: c.issues };
  }
  // JSON only: no value a store cannot hold, nothing too deep to serialise, no `__proto__`.
  // Secrets are the definition validator's rule, not a snapshot's.
  scanJson(input, c.error.bind(c), { secrets: false });
  const profile = input.profile;
  if (!isJsonObject(profile)) {
    c.error("profile", "must be an object");
  } else {
    for (const column of ["id", "name", "slug"]) {
      if (typeof profile[column] !== "string") c.error(`profile.${column}`, "must be a string");
    }
    // Every agent-table column this version reads is checked against its
    // type, so a snapshot that parses here is never quietly changed on its
    // way to a definition. A column that is absent takes its default; a
    // column that is present with the wrong type is refused.
    for (const column of PROFILE_TEXT_COLUMNS) textAt(c, `profile.${column}`, profile[column]);
    for (const column of ["org_id", "daily_turn_limit", "daily_token_limit", "sort_order"]) countAt(c, `profile.${column}`, profile[column]);
    for (const column of ["is_active", "passthrough_mode", "show_tool_calls", "expose_as_tool"]) flagAt(c, `profile.${column}`, profile[column]);
    // `channels` is NOT NULL: absent takes its default, a null is refused.
    if (profile.channels !== undefined) {
      if (!Array.isArray(profile.channels)) {
        c.error("profile.channels", "must be an array of strings");
      } else {
        profile.channels.forEach((item, i) => {
          if (typeof item !== "string") c.error(`profile.channels[${i}]`, "must be a string");
        });
      }
    }
    if (profile.context_config !== undefined && profile.context_config !== null && !isJsonObject(profile.context_config)) {
      c.error("profile.context_config", "must be an object or null");
    }
    // loop_config (0020) is NOT NULL and checked to be an object. A snapshot
    // taken before the column existed has no key; that is read as the defaults.
    if (profile.loop_config !== undefined && !isJsonObject(profile.loop_config)) {
      c.error("profile.loop_config", "must be an object");
    }
  }
  const tools = listAt(c, "tools", input.tools, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    return {
      tool_name: idAt(c, `${at}.tool_name`, r.tool_name),
      enabled: enabledAt(c, `${at}.enabled`, r.enabled),
      scope: r.scope === undefined ? "self" : member(c, `${at}.scope`, r.scope, TOOL_SCOPES, "self"),
      active_when: parseActiveWhen(c, `${at}.active_when`, r.active_when),
      approval_mode: nullableAt(c, `${at}.approval_mode`, r.approval_mode, (v): v is ApprovalMode => APPROVAL_MODES.includes(v as ApprovalMode), null, "off, always or smart"),
    };
  }, "tool rows");
  const skills = listAt(c, "skills", input.skills, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    return {
      skill_id: idAt(c, `${at}.skill_id`, r.skill_id),
      enabled: enabledAt(c, `${at}.enabled`, r.enabled),
      active_when: parseActiveWhen(c, `${at}.active_when`, r.active_when),
    };
  }, "skill rows");
  const subagents = listAt(c, "subagents", input.subagents, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    return {
      subagent_profile_id: idAt(c, `${at}.subagent_profile_id`, r.subagent_profile_id),
      enabled: enabledAt(c, `${at}.enabled`, r.enabled),
      description_override: nullableAt(c, `${at}.description_override`, r.description_override, isString, null, "a string"),
      // A stored value is kept as it is: the engine reads anything not above zero as its default.
      deadline_ms: nullableAt(c, `${at}.deadline_ms`, r.deadline_ms, isCount, null, "a whole number"),
      max_steps: nullableAt(c, `${at}.max_steps`, r.max_steps, isCount, null, "a whole number"),
    };
  }, "sub-agent rows");
  const external_tools = listAt(c, "external_tools", input.external_tools, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    return { tool_id: idAt(c, `${at}.tool_id`, r.tool_id), enabled: enabledAt(c, `${at}.enabled`, r.enabled) };
  }, "external-tool rows");
  const audiences = listAt(c, "audiences", input.audiences, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    const target = typeof r.target === "string" ? r.target : "";
    if (typeof r.target !== "string") c.error(`${at}.target`, "must be a string");
    return { kind: member(c, `${at}.kind`, r.kind, AUDIENCE_KINDS, "contact_type"), target };
  }, "audience rows");
  const bindings = listAt(c, "bindings", input.bindings, (row, at) => {
    const r = isJsonObject(row) ? row : {};
    // `config` is NOT NULL: absent takes its default, `{}`; anything present
    // that is not an object is refused — a null, an array, a scalar (the
    // column would hold the last two).
    const config = r.config === undefined ? {} : r.config;
    if (!isJsonObject(config)) c.error(`${at}.config`, "must be an object");
    return {
      kind: idAt(c, `${at}.kind`, r.kind),
      key: keyAt(c, `${at}.key`, r.key),
      config: config as JsonObject,
      enabled: enabledAt(c, `${at}.enabled`, r.enabled),
    };
  }, "binding rows");

  if (c.issues.length) return { ok: false, value: null, warnings: c.warnings, issues: c.issues };
  // A copy: the snapshot must not change under the holder when the input does.
  return {
    ok: true,
    value: cloneJson({ profile: (profile ?? {}) as Record<string, unknown>, tools, skills, subagents, external_tools, audiences, bindings }),
    warnings: c.warnings,
  };
}

// ── Snapshot → definition ──────────────────────────────────────────────────

/** `true` from Postgres, `1` from the twin. */
function truthy(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === 0) return value === 1;
  return fallback;
}
function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/**
 * The agent-table columns this version models, and nothing else. Every other
 * key of the profile row is carried unchanged in `metadata.annotations`.
 */
export const MODELLED_PROFILE_COLUMNS: readonly string[] = [
  "id",
  "slug",
  "name",
  "consumer",
  "tenant",
  "is_active",
  "created_at",
  "org_id",
  "persona",
  "objectives",
  "guardrails",
  "static_context",
  "system_prompt_template",
  "context_config",
  "llm_account_id",
  "model",
  "fallback_llm_account_id",
  "vision_llm_account_id",
  "daily_turn_limit",
  "daily_token_limit",
  "passthrough_mode",
  "show_tool_calls",
  "expose_as_tool",
  "tool_label",
  "tool_description",
  "sort_order",
  "avatar",
  "channels",
  "loop_config",
];

/** The consumer every agent of the database itself belongs to. */
export const DEFAULT_CONSUMER = "crm";

/**
 * The definition a stored agent is. The snapshot is assumed valid: call
 * `parseRowSnapshot` on untrusted JSON first. Never throws.
 */
export function definitionFromRowSnapshot(snapshot: RowSnapshot): AgentDefinition {
  const p = snapshot.profile;
  const def = emptyDefinition({
    slug: text(p.slug) ?? "",
    name: text(p.name) ?? "",
    consumer: text(p.consumer) ?? DEFAULT_CONSUMER,
    tenant: text(p.tenant),
  });
  const meta = def.metadata;
  meta.id = text(p.id);
  meta.isActive = truthy(p.is_active, true);
  meta.createdAt = text(p.created_at);
  meta.orgId = count(p.org_id);
  for (const [key, value] of Object.entries(p)) {
    // A column this version does not model. The key comes from data, so it is
    // set without an ordinary assignment (see `setKey`).
    if (!MODELLED_PROFILE_COLUMNS.includes(key)) setKey(meta.annotations, key, cloneJson(value) as JsonObject[keyof JsonObject]);
  }

  const spec = def.spec;
  spec.identity = {
    persona: text(p.persona) ?? "",
    objectives: text(p.objectives) ?? "",
    guardrails: text(p.guardrails) ?? "",
    businessContext: text(p.static_context) ?? "",
  };
  spec.prompt.template = text(p.system_prompt_template);
  // A copy, not the snapshot's own object: the two must not be able to change each other.
  spec.prompt.contextConfig = cloneJson((p.context_config as ContextConfig | null | undefined) ?? null);
  spec.model.account = text(p.llm_account_id);
  spec.model.model = text(p.model);
  spec.model.fallbackAccount = text(p.fallback_llm_account_id);
  spec.model.visionAccount = text(p.vision_llm_account_id);
  spec.model.limits.dailyTurns = count(p.daily_turn_limit);
  spec.model.limits.dailyTokens = count(p.daily_token_limit);
  spec.behavior.passthroughMode = truthy(p.passthrough_mode, false);
  spec.behavior.showToolCalls = truthy(p.show_tool_calls, true);
  spec.behavior.exposeAsTool = truthy(p.expose_as_tool, false);
  spec.behavior.toolLabel = text(p.tool_label);
  spec.behavior.toolDescription = text(p.tool_description);
  spec.behavior.sortOrder = count(p.sort_order) ?? 100;
  spec.behavior.avatar = text(p.avatar);
  spec.channels = Array.isArray(p.channels) ? p.channels.filter((c): c is string => typeof c === "string") : [];
  // Key for key, as stored: an absent key is the runtime's default.
  spec.loop = cloneJson(isJsonObject(p.loop_config) ? (p.loop_config as LoopSettings) : {});

  spec.tools = snapshot.tools.map((row) => ({
    ref: row.tool_name,
    enabled: row.enabled,
    scope: row.scope,
    activeWhen: row.active_when ?? null,
    approvalMode: row.approval_mode ?? null,
  }));
  spec.skills = snapshot.skills.map((row) => ({
    ref: { id: row.skill_id, slug: null },
    enabled: row.enabled,
    activeWhen: row.active_when ?? null,
  }));
  spec.subAgents = snapshot.subagents.map((row) => ({
    ref: row.subagent_profile_id,
    enabled: row.enabled,
    descriptionOverride: row.description_override ?? null,
    deadlineMs: row.deadline_ms ?? null,
    maxSteps: row.max_steps ?? null,
  }));
  spec.externalTools = snapshot.external_tools.map((row) => ({ ref: row.tool_id, enabled: row.enabled }));
  spec.audiences = snapshot.audiences.map((row) => ({ kind: row.kind, target: row.target }));
  spec.bindings = snapshot.bindings.map((row) => ({ kind: row.kind, key: row.key, config: cloneJson(row.config), enabled: row.enabled }));
  return def;
}

// ── Definition → snapshot ──────────────────────────────────────────────────

/**
 * The snapshot a definition stores as. The inverse of
 * {@link definitionFromRowSnapshot} for a valid definition: the two together
 * return what they were given, as a JSON value. The profile comes back with
 * every column this version models present — a snapshot that lacked some of
 * them gains them, at the value the definition holds.
 *
 * Throws when a skill grant names its skill by slug alone: the junction stores
 * a skill's id, so the slug has to be resolved to one before there are rows to
 * write. That resolution belongs to the store.
 */
export function rowSnapshotFromDefinition(def: AgentDefinition): RowSnapshot {
  const meta = def.metadata;
  const spec = def.spec;
  const profile: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta.annotations)) setKey(profile, key, cloneJson(value));
  profile.id = meta.id;
  profile.slug = meta.slug;
  profile.name = meta.name;
  profile.consumer = meta.consumer;
  profile.tenant = meta.tenant;
  profile.is_active = meta.isActive;
  profile.created_at = meta.createdAt;
  profile.org_id = meta.orgId;
  profile.persona = spec.identity.persona;
  profile.objectives = spec.identity.objectives;
  profile.guardrails = spec.identity.guardrails;
  profile.static_context = spec.identity.businessContext;
  profile.system_prompt_template = spec.prompt.template;
  profile.context_config = cloneJson(spec.prompt.contextConfig);
  profile.llm_account_id = spec.model.account;
  profile.model = spec.model.model;
  profile.fallback_llm_account_id = spec.model.fallbackAccount;
  profile.vision_llm_account_id = spec.model.visionAccount;
  profile.daily_turn_limit = spec.model.limits.dailyTurns;
  profile.daily_token_limit = spec.model.limits.dailyTokens;
  profile.passthrough_mode = spec.behavior.passthroughMode;
  profile.show_tool_calls = spec.behavior.showToolCalls;
  profile.expose_as_tool = spec.behavior.exposeAsTool;
  profile.tool_label = spec.behavior.toolLabel;
  profile.tool_description = spec.behavior.toolDescription;
  profile.sort_order = spec.behavior.sortOrder;
  profile.avatar = spec.behavior.avatar;
  profile.channels = [...spec.channels];
  profile.loop_config = cloneJson(spec.loop);
  // The junction stores a skill's id. A grant by slug alone cannot be written
  // as a row until something resolves the slug; writing "" would lose it.
  const unresolved = spec.skills.filter((g) => !g.ref.id);
  if (unresolved.length > 0) {
    throw new Error(
      `rowSnapshotFromDefinition: ${unresolved.length} skill grant(s) name a skill by slug alone (${
        unresolved.map((g) => g.ref.slug ?? "?").join(", ")
      }). The junction stores a skill's id: resolve the slug to the id before writing rows.`,
    );
  }
  return {
    profile,
    tools: spec.tools.map((g) => ({
      tool_name: g.ref,
      enabled: g.enabled,
      scope: g.scope ?? "self",
      active_when: g.activeWhen ?? null,
      approval_mode: g.approvalMode ?? null,
    })),
    skills: spec.skills.map((g) => ({
      skill_id: g.ref.id!,
      enabled: g.enabled,
      active_when: g.activeWhen ?? null,
    })),
    subagents: spec.subAgents.map((g) => ({
      subagent_profile_id: g.ref,
      enabled: g.enabled,
      description_override: g.descriptionOverride ?? null,
      deadline_ms: g.deadlineMs ?? null,
      max_steps: g.maxSteps ?? null,
    })),
    external_tools: spec.externalTools.map((g) => ({ tool_id: g.ref, enabled: g.enabled })),
    audiences: spec.audiences.map((a) => ({ kind: a.kind, target: a.target })),
    bindings: spec.bindings.map((b) => ({ kind: b.kind, key: b.key, config: cloneJson(b.config), enabled: b.enabled })),
  };
}
