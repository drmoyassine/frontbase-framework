import {validMemoryPreset,type MemoryPreset} from '../memory.ts';
import { validContextAllocation, type ContextAllocation } from '../context-budget.ts';
/**
 * control-plane/adapters/frontbase — frontbase's FrontAgent stores, as
 * definitions.
 *
 * Frontbase keeps its agent configuration in three unrelated places. The
 * first two become definitions here; the third was never read by a runtime.
 *
 *   1. A workspace draft, one per administrator:
 *      `{name, systemPrompt, tools: string[], skills: uuid[]}`. Its loop runs
 *      in the browser and reads exactly those four fields.
 *   2. A visitor profile, published to a page:
 *      `{id, name, slug, visitor_instructions, visitor_clock, visitor_runtime,
 *      …}`. Its embed reads five fields: id, name, instructions, clock and
 *      runtime. The rest of what the editor saves for it (system prompt,
 *      permissions, endpoint exclusions, generation parameters) reaches no
 *      runtime today; they are carried so nothing is lost in the move.
 *   *  frontbase stores whatever key the editor posts, so an entry can hold
 *      keys this contract has never heard of. They are carried in the
 *      binding's config (`carried`) and come back as they went in.
 *   3. A legacy settings blob with generation parameters and "disabled"
 *      lists. `legacySettingsFromFrontbase` takes what a definition can hold
 *      and names every key it cannot.
 *
 * "Maps in and back for every field a runtime reads" is pinned by test for
 * both of the first two.
 */
import { compileWorkspace, VISITOR_BINDING_KIND, visitorBindings } from "../compile-browser.ts";
import { isBrowserModelId, type BrowserModel } from "../../browser-models.ts";
import type {
  AgentDefinition,
  FrontbaseVisitorConfig,
  GenerationParams,
  JsonObject,
  JsonValue,
  LoopSettings,
  ValidationIssue,
  ValidationResult,
} from "../types.ts";
import { emptyDefinition, WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS } from "../types.ts";
import { cloneJson, isJsonObject, refusing, scanJson, setKey } from "../validate.ts";

import { generationError, loopPolicyError, defaultGeneration, type WorkspaceGeneration } from "../workspace-policy.ts";

export const WORKSPACE_BINDING_KIND = "frontbase.workspace";

/** The consumer name definitions of frontbase origin carry. */
export const FRONTBASE_CONSUMER = "frontbase";

function invalid(issues: ValidationIssue[]): ValidationResult<never> {
  return { ok: false, value: null, warnings: [], issues };
}

// ── Workspace draft ────────────────────────────────────────────────────────

export interface FrontbaseWorkspaceDraft {
  name: string;
  systemPrompt: string;
  /** Dynamic context is opt-in and separate from the stored prompt. */
  context?: WorkspaceContext;
  /** Optional editor layout. Lengths use the same UTF-16 units as systemPrompt. */
  promptSections?: { title: string; length: number }[];
  /** Tool names as frontbase knows them: its built-ins, or `mcp:<serverId>:<tool>`. */
  tools: string[];
  /** Ids of frontbase's own `agent_skills` rows. */
  skills: string[];
  loop?: LoopSettings;
  generation?: WorkspaceGeneration;
}

/** frontbase's own limits on a draft, as its server validates a save. */
export const FRONTBASE_DRAFT_LIMITS = { name: 100, systemPrompt: 4000, toolName: 180, tools: 80, skills: 30 } as const;

export const PROMPT_SECTION_LIMIT = 32;
export const PROMPT_SECTION_TITLE_MAX = 80;
export const PROMPT_SECTION_BREAK = "\n\n";

// Keep both runtimes and the editable starter blocks in sync without sending labels to the model.
export const WORKSPACE_PROMPT_STARTERS = [
  { title: "Persona", text: "You are the Frontbase Workspace Agent." },
  { title: "Objectives", text: "Help users manage their workspace. Answer briefly." },
  { title: "Guardrails", text: "Answer greetings and ordinary conversation directly. Use a tool only when the request needs its data or action. Ask for missing details and confirm changes before writing." },
] as const;
export const WORKSPACE_DEFAULT_PROMPT = WORKSPACE_PROMPT_STARTERS.map(section => section.text).join(PROMPT_SECTION_BREAK);

// Never split on blank lines alone. Bodies may contain paragraphs, examples or code.
export function readPromptSections(prompt: string, layout: unknown) {
  if (!Array.isArray(layout) || !layout.length || layout.length > PROMPT_SECTION_LIMIT) return null;
  const sections: { title: string; text: string }[] = [];
  let start = 0;
  for (const entry of layout) {
    if (!isJsonObject(entry)) return null;
    const { title, length } = entry;
    if (typeof title !== "string" || !title.trim() || title.length > PROMPT_SECTION_TITLE_MAX || /[\r\n]/.test(title)) return null;
    if (typeof length !== "number" || !Number.isInteger(length) || length < 1) return null;
    if (start) {
      if (!prompt.startsWith(PROMPT_SECTION_BREAK, start)) return null;
      start += PROMPT_SECTION_BREAK.length;
    }
    const text = prompt.slice(start, start + length);
    if (text.length !== length || !text.trim()) return null;
    sections.push({ title: title.trim(), text });
    start += length;
  }
  return start === prompt.length ? sections : null;
}

export type WorkspaceContext = {
  memory?: MemoryPreset; working?:boolean; saveChats?:boolean; capture?:"manual"|"off";
  allocation?: ContextAllocation;
  referenceLimit?: number; referencePosition?: "before" | "after";
  role?: boolean; screen?: boolean; historyTurns?: number; compact?: boolean; budget?: number; notes?: boolean; pages?: boolean; savedViews?: boolean; components?: boolean };

function readWorkspaceContext(value: unknown): WorkspaceContext | undefined {
  if (!isJsonObject(value) || Object.keys(value).some(k => !["memory","working","saveChats","capture","role", "screen", "historyTurns", "referenceLimit", "referencePosition", "budget", "allocation", "compact", "notes", "pages", "savedViews", "components"].includes(k))) return undefined;
  const { role, screen, historyTurns } = value;
  const extras: WorkspaceContext = {};
  if(value.memory!==undefined){
    if(!validMemoryPreset(value.memory)||(value.memory.preset!=='personal' && value.notes===true))return undefined;
    extras.memory=value.memory;
  }
  if(value.capture!==undefined){
    if(value.capture!=='manual'&&value.capture!=='off')return undefined;
    extras.capture=value.capture;
  }
  if (value.allocation !== undefined) {
    if (!validContextAllocation(value.allocation)) return undefined;
    extras.allocation = value.allocation;
  }
  if (value.referenceLimit !== undefined) {
    if (typeof value.referenceLimit !== "number" || !Number.isInteger(value.referenceLimit) || value.referenceLimit < 1 || value.referenceLimit > 8) return undefined;
    extras.referenceLimit = value.referenceLimit;
  }
  if (value.referencePosition !== undefined) {
    if (value.referencePosition !== "before" && value.referencePosition !== "after") return undefined;
    extras.referencePosition = value.referencePosition;
  }
  if (value.budget !== undefined) {
    if (typeof value.budget !== "number" || ![4096,8192,16384,32768].includes(value.budget)) return undefined;
    extras.budget = value.budget;
  }
  for (const flag of ["saveChats", "working", "compact", "notes", "pages", "savedViews", "components"] as const) {
    const enabled = value[flag];
    if (enabled !== undefined && typeof enabled !== "boolean") return undefined;
    if (typeof enabled === "boolean") extras[flag] = enabled;
  }
  if (role !== undefined && typeof role !== "boolean") return undefined;
  if (screen !== undefined && typeof screen !== "boolean") return undefined;
  if (historyTurns !== undefined && (typeof historyTurns !== "number" || !Number.isInteger(historyTurns) || historyTurns < 0 || historyTurns > 49)) return undefined;
  return { ...extras, ...(typeof role === "boolean" && { role }), ...(typeof screen === "boolean" && { screen }),
    ...(typeof historyTurns === "number" && { historyTurns }) };
}

// Only fixed labels may enter the system instructions. Never insert URLs, query strings,
// user-provided labels, credentials or record contents. This text grants no permissions.
export const WORKSPACE_SCREENS = ["settings", "edge", "pages", "builder", "data-studio", "dashboard", "workflows", "storage"] as const;
export function workspaceContextSuffix(context?: WorkspaceContext, role?: string, screen?: string): string {
  const fields: string[] = [];
  if (context?.role && role && ["master", "master_admin", "owner", "tenant_admin", "admin", "editor", "viewer", "member"].includes(role))
    fields.push("Workspace role: " + role);
  if (context?.screen && screen && WORKSPACE_SCREENS.some(value => value === screen)) fields.push("Current screen: " + screen);
  return fields.length ? "\n\n" + fields.join("\n") : "";
}

export function workspaceHistoryWindow<T>(messages: T[], context?: WorkspaceContext): T[] {
  const turns = context?.historyTurns;
  return turns == null ? messages : messages.slice(-(turns * 2 + 1));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function listOf(
  input: JsonObject,
  key: string,
  test: (item: string) => boolean,
  max: number,
  what: string,
  issues: ValidationIssue[],
): string[] {
  const value: unknown = input[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    issues.push({ path: key, message: `must be an array of ${what}` });
    return [];
  }
  if (value.length > max) issues.push({ path: key, message: `must hold at most ${max} ${what}` });
  const out: string[] = [];
  for (const raw of value as unknown[]) {
    const item = typeof raw === "string" ? raw : "";
    if (!item || !test(item)) {
      issues.push({ path: key, message: `every entry must be ${what === "tools" ? "a tool name" : "a skill id"}` });
      continue;
    }
    out.push(item);
  }
  return out;
}

/** Validate untrusted JSON as frontbase's workspace draft (its server's own rules). Never throws; see `refusing`. */
export function parseFrontbaseWorkspaceDraft(input: unknown): ValidationResult<FrontbaseWorkspaceDraft> {
  return refusing(() => validateWorkspaceDraft(input));
}

function validateWorkspaceDraft(input: unknown): ValidationResult<FrontbaseWorkspaceDraft> {
  if (!isJsonObject(input)) return invalid([{ path: "", message: "must be an object" }]);
  const issues: ValidationIssue[] = [];
  // Nothing enters a definition unannounced: not a secret, not a non-JSON value, not a `__proto__` key.
  scanJson(input, (path, message) => issues.push({ path, message }));
  // frontbase trims the name and the prompt first, and measures what is left.
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) issues.push({ path: "name", message: "is required" });
  if (name.length > FRONTBASE_DRAFT_LIMITS.name) issues.push({ path: "name", message: `must be at most ${FRONTBASE_DRAFT_LIMITS.name} characters` });
  const systemPrompt = typeof input.systemPrompt === "string" ? input.systemPrompt.trim() : "";
  if (!systemPrompt) issues.push({ path: "systemPrompt", message: "is required" });
  if (systemPrompt.length > FRONTBASE_DRAFT_LIMITS.systemPrompt) {
    issues.push({ path: "systemPrompt", message: `must be at most ${FRONTBASE_DRAFT_LIMITS.systemPrompt} characters` });
  }
  const context = readWorkspaceContext(input.context);
  if (input.context !== undefined && !context) issues.push({ path: "context", message: "invalid workspace context" });
  const sections = readPromptSections(systemPrompt, input.promptSections);
  if (input.promptSections !== undefined && !sections) {
    issues.push({ path: "promptSections", message: "must describe the complete system prompt in order" });
  }
  const tools = listOf(input, "tools", (item) => item.length > 0, FRONTBASE_DRAFT_LIMITS.tools, "tools", issues);
  if (tools.some((tool) => tool.length > FRONTBASE_DRAFT_LIMITS.toolName)) {
    issues.push({ path: "tools", message: `every tool name must be at most ${FRONTBASE_DRAFT_LIMITS.toolName} characters` });
  }
  const skills = listOf(input, "skills", (item) => UUID.test(item), FRONTBASE_DRAFT_LIMITS.skills, "skills", issues);
  const loop: LoopSettings = {};
  if (input.loop !== undefined) {
    if (!isJsonObject(input.loop)) {
      issues.push({ path: "loop", message: "must be an object" });
    } else {
      const policyError = loopPolicyError(input.loop);
      if (policyError) issues.push({ path: "loop", message: policyError });
      for (const field of [
        "browserRepetitionPenalty", "stopSequences", "browserRetentionMinutes", "browserThreads",
        "browserMinP", "browserTopK", "reusePrefix", "handoff", "directWhen", "thinking", "views", "calculation",
        "mode", "writePolicy", "skillMode", "skillPosition", "readRetries", "readFailure", "fallbackModels", "recoveryModels", "promptOrder",
        "toolGuidance", "responseGuidance", "maxModelPasses", "parallelReads",
      ]) {
        if (input.loop[field] !== undefined) loop[field] = input.loop[field];
      }
      const mode = input.loop.toolCalling;
      if (mode === "auto" || mode === "native" || mode === "text") loop.toolCalling = mode;
      else if (mode !== undefined) issues.push({ path: "loop.toolCalling", message: "must be auto, native or text" });
      for (const [key, maximum] of [["maxToolSteps", WORKSPACE_MAX_TOOL_CALLS], ["turnBudgetMs", WORKSPACE_MAX_TURN_MS]] as const) {
        const value = input.loop[key];
        if (value === undefined) continue;
        if (value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= maximum)) loop[key] = value;
        else issues.push({ path: "loop." + key, message: "must be a positive integer up to " + maximum });
      }
    }
  }
  if (issues.length) return invalid(issues);
  const value: FrontbaseWorkspaceDraft = { name, systemPrompt, tools, skills, ...(Object.keys(loop).length && { loop }) };
  if (input.generation !== undefined) {
    if (!isJsonObject(input.generation) || Object.keys(input.generation).some(k => !Object.hasOwn(defaultGeneration, k)))
      return invalid([{ path: "generation", message: "expected workspace generation settings" }]);
    const params = { ...defaultGeneration, ...input.generation };
    const error = generationError(params);
    if (error) return invalid([{ path: "generation", message: error }]);
    value.generation = params;
  }
  if (context) value.context = context;
  if (sections) value.promptSections = sections.map(({ title, text }) => ({ title, length: text.length }));
  return { ok: true, value, warnings: [] };
}

/** Keep first occurrences, in order. */
function unique<T>(values: readonly T[]): T[] {
  const seen = new Set<T>();
  return values.filter((v) => (seen.has(v) ? false : (seen.add(v), true)));
}

/**
 * The definition a workspace draft is. It carries one binding,
 * `frontbase.workspace`, because the draft is the agent's presence in that
 * one surface. Tool scopes are left unset: the browser loop applies none, and
 * an unset scope is the least a tool can hold if the kernel ever serves this
 * agent.
 *
 * A draft may list a tool or a skill twice (frontbase accepts it); a grant is
 * one per tool or skill, so the definition holds it once.
 */
export function definitionFromFrontbaseWorkspace(
  draft: FrontbaseWorkspaceDraft,
  init: { tenant?: string | null | undefined; slug?: string | undefined; id?: string | null | undefined } = {},
): AgentDefinition {
  const def = emptyDefinition({
    slug: init.slug ?? "frontbase-workspace",
    name: draft.name,
    consumer: FRONTBASE_CONSUMER,
    tenant: init.tenant ?? null,
  });
  def.metadata.id = init.id ?? null;
  def.spec.identity.persona = draft.systemPrompt;
  if (draft.generation) def.spec.model.generation = { ...draft.generation, reasoningEffort: null };
  if (draft.loop) def.spec.loop = { ...draft.loop };
  def.spec.tools = unique(draft.tools).map((ref) => ({ ref, enabled: true, activeWhen: null, approvalMode: null }));
  def.spec.skills = unique(draft.skills).map((id) => ({ ref: { id, slug: null }, enabled: true, activeWhen: null }));
  const config: JsonObject = {};
  if (draft.context) config.context = { ...draft.context };
  if (draft.promptSections) config.promptSections = draft.promptSections.map(({ title, length }) => ({ title, length }));
  def.spec.bindings = [{ kind: WORKSPACE_BINDING_KIND, key: "", enabled: true, config }];
  return def;
}

/**
 * Restore the editor layout only when it still matches the compiled persona.
 * Older definitions and edited imports remain usable as a single plain prompt.
 */
export function frontbaseWorkspaceFromDefinition(def: AgentDefinition): FrontbaseWorkspaceDraft {
  const { bundle } = compileWorkspace(def);
  const draft: FrontbaseWorkspaceDraft = { ...bundle, name: bundle.name.trim(), systemPrompt: bundle.systemPrompt.trim() };
  const config = def.spec.bindings.find(binding => binding.kind === WORKSPACE_BINDING_KIND)?.config;
  const context = readWorkspaceContext(config?.context);
  if (context) draft.context = context;
  const layout = config?.promptSections;
  const sections = readPromptSections(draft.systemPrompt, layout);
  if (sections) draft.promptSections = sections.map(({ title, text }) => ({ title, length: text.length }));
  return draft;
}

// ── Visitor profile ────────────────────────────────────────────────────────

/** A visitor profile as frontbase stores it (one entry of its `agent_profiles` array). */
export interface FrontbaseVisitorProfile {
  id?: string | null;
  engine_id?: string | null;
  name: string;
  slug?: string | null;
  role?: string | null;
  system_prompt?: string | null;
  /** The public persona. The embed keeps at most 2000 characters of it. */
  visitor_instructions?: string;
  visitor_clock?: boolean;
  visitor_views?: boolean;
  /** `browser` or `docker`. Absent on the oldest entries; frontbase reads that as the browser. */
  visitor_runtime?: string;
  visitor_model?: BrowserModel["id"];
  permissions?: Record<string, string[]> | null;
  excluded_endpoints?: string[] | null;
  temperature?: number | null;
  max_tokens?: number | null;
  top_p?: number | null;
  created_at?: string | null;
  /** frontbase stores every key the editor posts, including ones nobody reads. */
  [key: string]: JsonValue | undefined;
}

/** The keys of an entry this contract models: each has a home in the definition. */
const VISITOR_MODELLED_KEYS: readonly string[] = [
  "id",
  "name",
  "slug",
  "created_at",
  "system_prompt",
  "visitor_instructions",
  "visitor_clock",
  "visitor_views",
  "visitor_runtime",
  "visitor_model",
  "engine_id",
  "role",
  "permissions",
  "excluded_endpoints",
  "temperature",
  "max_tokens",
  "top_p",
];

/** Entry key → config key, for what is carried in the binding's config. */
const VISITOR_CONFIG_KEYS: ReadonlyArray<readonly [string, string]> = [
  ["engine_id", "engineId"],
  ["role", "role"],
  ["permissions", "permissions"],
  ["excluded_endpoints", "excludedEndpoints"],
];

/** Validate untrusted JSON as a frontbase visitor profile entry. Never throws; see `refusing`. */
export function parseFrontbaseVisitorProfile(input: unknown): ValidationResult<FrontbaseVisitorProfile> {
  return refusing(() => validateVisitorProfile(input));
}

function validateVisitorProfile(input: unknown): ValidationResult<FrontbaseVisitorProfile> {
  if (!isJsonObject(input)) return invalid([{ path: "", message: "must be an object" }]);
  const issues: ValidationIssue[] = [];
  // Nothing enters a definition unannounced: not a secret, not a non-JSON value, not a `__proto__` key.
  scanJson(input, (path, message) => issues.push({ path, message }));
  if (typeof input.name !== "string" || !input.name.trim()) issues.push({ path: "name", message: "is required" });
  for (const key of ["id", "slug", "role", "system_prompt", "created_at"]) {
    if (input[key] !== undefined && input[key] !== null && typeof input[key] !== "string") {
      issues.push({ path: key, message: "must be a string or null" });
    }
  }
  // frontbase writes an empty string where it has no instructions; a null here
  // is not one of its values, and a definition has no place for it.
  if (input.visitor_instructions !== undefined && typeof input.visitor_instructions !== "string") {
    issues.push({ path: "visitor_instructions", message: "must be a string" });
  }
  if (input.visitor_policy !== undefined) {
    const message = visitorPolicyError(input.visitor_policy);
    if (message) issues.push({ path: 'visitor_policy', message });
  }
  if (input.visitor_views !== undefined && typeof input.visitor_views !== "boolean") {
    issues.push({ path: "visitor_views", message: "must be a boolean" });
  }
  if (input.visitor_clock !== undefined && typeof input.visitor_clock !== "boolean") {
    issues.push({ path: "visitor_clock", message: "must be a boolean" });
  }
  if (input.visitor_runtime !== undefined && input.visitor_runtime !== "browser" && input.visitor_runtime !== "docker") {
    issues.push({ path: "visitor_runtime", message: 'must be "browser" or "docker"' });
  }
  if (input.visitor_model !== undefined && !isBrowserModelId(input.visitor_model)) {
    issues.push({ path: "visitor_model", message: "must be a known browser model" });
  }
  const permissions = input.permissions;
  if (permissions !== undefined && permissions !== null) {
    const ok =
      isJsonObject(permissions) && Object.values(permissions).every((list) => Array.isArray(list) && list.every((v) => typeof v === "string"));
    if (!ok) issues.push({ path: "permissions", message: "must be an object of string lists, or null" });
  }
  const excluded = input.excluded_endpoints;
  if (excluded !== undefined && excluded !== null && !(Array.isArray(excluded) && excluded.every((v) => typeof v === "string"))) {
    issues.push({ path: "excluded_endpoints", message: "must be an array of strings, or null" });
  }
  // A string where a number belongs is a corrupt entry, not a value to carry.
  for (const key of ["temperature", "max_tokens", "top_p"]) {
    if (input[key] !== undefined && input[key] !== null && typeof input[key] !== "number") {
      issues.push({ path: key, message: "must be a number or null" });
    }
  }
  if (issues.length) return invalid(issues);
  // A copy: an edit to the caller's object after the parse must not reach what was validated.
  return { ok: true, value: cloneJson(input) as unknown as FrontbaseVisitorProfile, warnings: [] };
}

/** A slug fit for the definition: the entry's own made URL-safe, else one made from its id. */
function visitorSlug(entry: { slug?: string | null; id?: string | null }): string {
  const candidate = (entry.slug || (entry.id ? `frontagent-${entry.id}` : "frontagent")).toLowerCase();
  return candidate.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "frontagent";
}

function asGeneration(entry: FrontbaseVisitorProfile): GenerationParams {
  const number = (value: unknown): number | null => (typeof value === "number" ? value : null);
  return {
    temperature: number(entry.temperature),
    topP: number(entry.top_p),
    maxOutputTokens: number(entry.max_tokens),
    reasoningEffort: null,
  };
}

/**
 * The definition a visitor profile is. Its public persona lives in the
 * `frontbase.visitor` binding and never in the identity: a visitor is
 * anonymous, and the identity is private. What the editor also saved for the
 * entry is carried in the binding's config and in the generation parameters,
 * so {@link frontbaseVisitorFromDefinition} gives the entry back.
 *
 * What comes back, and how:
 *   - every key the entry holds comes back with the value it went in with —
 *     a key this contract does not model is carried in the binding's
 *     `config.carried`;
 *   - a value the contract models but holds differently (a null id, a null
 *     system prompt, a slug that is not URL-safe) is held as the definition's
 *     value and the original is carried; it comes back for as long as nobody
 *     edits that field;
 *   - where the entry had no slug and no id, a slug is made for it; where it
 *     had no runtime, the runtime is the browser.
 */
export function definitionFromFrontbaseVisitor(
  entry: FrontbaseVisitorProfile,
  init: { tenant?: string | null | undefined } = {},
): AgentDefinition {
  // The definition's slug is always fit for a URL. An entry's slug that was
  // not is carried below, so it comes back as it went in.
  const slug = visitorSlug(entry);
  const def = emptyDefinition({
    slug,
    name: entry.name,
    consumer: FRONTBASE_CONSUMER,
    tenant: init.tenant ?? null,
  });
  def.metadata.createdAt = entry.created_at ?? null;
  def.spec.identity.persona = entry.system_prompt ?? "";
  def.spec.model.generation = asGeneration(entry);

  // The embed has to know where it runs. frontbase's own save coerces an
  // absent runtime to the browser; the definition does the same.
  const config: FrontbaseVisitorConfig = { runtime: entry.visitor_runtime ?? "browser" };
  if (entry.visitor_instructions !== undefined) config.instructions = entry.visitor_instructions;
  if (entry.visitor_clock !== undefined) config.clock = entry.visitor_clock;
  if (entry.visitor_views !== undefined) config.views = entry.visitor_views;
  if (entry.visitor_model !== undefined) config.browserModel = entry.visitor_model;
  for (const [entryKey, configKey] of VISITOR_CONFIG_KEYS) {
    const value = entry[entryKey];
    if (value !== undefined && value !== null) config[configKey] = cloneJson(value) as JsonValue;
  }

  const carried: JsonObject = {};
  for (const [key, value] of Object.entries(entry)) {
    if (value === undefined) continue;
    // The keys come from data: each is set without an ordinary assignment
    // (`obj["__proto__"] = v` would change the object's prototype).
    if (!VISITOR_MODELLED_KEYS.includes(key)) {
      setKey(carried, key, cloneJson(value) as JsonValue);
    } else if (value === null) {
      setKey(carried, key, null);
    } else if ((key === "id" || key === "slug") && value === "") {
      setKey(carried, key, "");
    } else if (key === "slug" && value !== slug) {
      setKey(carried, key, value as JsonValue);
    }
  }
  if (Object.keys(carried).length > 0) config.carried = carried;

  def.spec.bindings = [{ kind: VISITOR_BINDING_KIND, key: entry.id ?? "", enabled: true, config }];
  return def;
}

/** A carried value is put back only while the definition still holds what was made from it. */
function restoreCarried(out: Record<string, JsonValue | undefined>, carried: JsonObject, key: string, unchanged: boolean): void {
  if (carried[key] !== undefined && unchanged) setKey(out, key, carried[key] as JsonValue);
}

/**
 * The visitor profile entry one visitor binding of a definition stores as.
 *
 * `key` names the binding when the definition has more than one; without it
 * there has to be exactly one. Throws when there is none, and when there are
 * several and no key was given — writing one of them and dropping the rest
 * would lose a published place.
 */
export function frontbaseVisitorFromDefinition(def: AgentDefinition, key?: string | undefined): FrontbaseVisitorProfile {
  const found = visitorBindings(def, key);
  const chosen = found[0];
  if (!chosen) {
    throw new Error(
      key === undefined
        ? "frontbaseVisitorFromDefinition: the definition has no frontbase.visitor binding."
        : `frontbaseVisitorFromDefinition: the definition has no frontbase.visitor binding with the key "${key}".`,
    );
  }
  if (found.length > 1) {
    const listed = found.map((f) => `("${VISITOR_BINDING_KIND}", "${f.key}")`).join(", ");
    throw new Error(
      `frontbaseVisitorFromDefinition: the definition has ${found.length} frontbase.visitor bindings, ${listed}. Name the one to write with its key.`,
    );
  }
  const c = chosen.binding;
  const carried: JsonObject = isJsonObject(c.carried) ? c.carried : {};
  const entry: Record<string, JsonValue | undefined> = {};
  // What the entry came with and the contract does not model.
  for (const [key, value] of Object.entries(carried)) {
    if (!VISITOR_MODELLED_KEYS.includes(key)) setKey(entry, key, cloneJson(value) as JsonValue);
  }
  entry.name = def.metadata.name;
  entry.slug = def.metadata.slug;
  if (chosen.key) entry.id = chosen.key;
  entry.system_prompt = def.spec.identity.persona;
  if (def.metadata.createdAt !== null) entry.created_at = def.metadata.createdAt;
  for (const [entryKey, configKey] of VISITOR_CONFIG_KEYS) {
    if (c[configKey] !== undefined) setKey(entry, entryKey, cloneJson(c[configKey]) as JsonValue);
  }
  if (c.instructions !== undefined) entry.visitor_instructions = c.instructions;
  if (c.clock !== undefined) entry.visitor_clock = c.clock;
  if (c.views !== undefined) entry.visitor_views = c.views;
  entry.visitor_runtime = c.runtime ?? "browser";
  if (c.browserModel !== undefined) entry.visitor_model = c.browserModel;
  const g = def.spec.model.generation;
  if (g.temperature !== null) entry.temperature = g.temperature;
  if (g.maxOutputTokens !== null) entry.max_tokens = g.maxOutputTokens;
  if (g.topP !== null) entry.top_p = g.topP;

  // Carried originals, each only while its field still holds what was made from it.
  restoreCarried(entry, carried, "id", !chosen.key);
  restoreCarried(entry, carried, "system_prompt", def.spec.identity.persona === "");
  restoreCarried(entry, carried, "created_at", def.metadata.createdAt === null);
  for (const [entryKey, configKey] of VISITOR_CONFIG_KEYS) restoreCarried(entry, carried, entryKey, c[configKey] === undefined);
  restoreCarried(entry, carried, "temperature", g.temperature === null);
  restoreCarried(entry, carried, "max_tokens", g.maxOutputTokens === null);
  restoreCarried(entry, carried, "top_p", g.topP === null);
  // The slug: back to none, to "", or to the entry's own spelling, for as long as it is unchanged.
  const originalSlug = typeof carried.slug === "string" ? carried.slug : null;
  if (def.metadata.slug === visitorSlug({ id: chosen.key || null, slug: originalSlug })) {
    restoreCarried(entry, carried, "slug", true);
  }

  return entry as unknown as FrontbaseVisitorProfile;
}

// ── Legacy settings blob ───────────────────────────────────────────────────

/** What frontbase's legacy `agent_settings` blob comes to. */
export interface LegacySettingsResult {
  /** The generation parameters the blob held, as a definition carries them. */
  generation: GenerationParams;
  /** Every key of the blob a definition has no place for, named so nobody assumes it survived. */
  unsupported: string[];
}

/** The three keys of the blob's `general` section a definition holds, and where each goes. */
const LEGACY_PARAMETERS: Readonly<Record<string, keyof GenerationParams>> = {
  temperature: "temperature",
  top_p: "topP",
  max_tokens: "maxOutputTokens",
};

/**
 * The legacy `agent_settings` blob: generation parameters, and some "disabled"
 * lists no runtime ever applied. The parameters are returned; every other key
 * is reported as unsupported — a definition grants tools and skills rather
 * than disabling them, and which tools those lists named is frontbase's to
 * resolve against its catalog. Nothing in the blob is dropped without being
 * named: a section that is not an object, and a parameter that is not a
 * number, are reported too.
 */
export function legacySettingsFromFrontbase(blob: unknown): LegacySettingsResult {
  const generation: { [K in keyof GenerationParams]: GenerationParams[K] } = {
    temperature: null,
    topP: null,
    maxOutputTokens: null,
    reasoningEffort: null,
  };
  const unsupported: string[] = [];
  if (!isJsonObject(blob)) return { generation, unsupported: ["(the blob is not an object)"] };
  for (const section of ["general", "system"]) {
    const value = blob[section];
    if (value === undefined) continue;
    if (!isJsonObject(value)) {
      unsupported.push(`${section} (not an object)`);
      continue;
    }
    for (const key of Object.keys(value)) {
      const parameter = section === "general" ? LEGACY_PARAMETERS[key] : undefined;
      const held = value[key];
      if (parameter && typeof held === "number") {
        // A union key writes to the intersection of its property types; this one is a number either way.
        (generation as Record<string, unknown>)[parameter] = held;
        continue;
      }
      unsupported.push(`${section}.${key}${parameter ? " (not a number)" : ""}`);
    }
  }
  for (const key of Object.keys(blob)) {
    if (key !== "general" && key !== "system") unsupported.push(key);
  }
  return { generation, unsupported };
}

// A public revision is a capability allowlist, never a serialized workspace profile.
// Keep the existing visitor contract unchanged for revisions without a policy.
export type PublicEntry = { name: string; description: string };
export type VisitorPolicy = {
  version: 1;
  loop: LoopSettings;
  context: Pick<WorkspaceContext, "historyTurns" | "notes" | "allocation" | "budget" | "compact">;
  generation: WorkspaceGeneration;
  skills: PublicEntry[];
  answers: PublicEntry[];
  calculator: boolean;
};

export function defaultVisitorPolicy(): VisitorPolicy {
  return {
    version: 1, loop: { mode: 'smart', writePolicy: 'deny', handoff: 'off', maxToolSteps: 2, turnBudgetMs: 90000 },
    context: { historyTurns: 4, notes: true },
    generation: { temperature: 0, topP: null, maxOutputTokens: 384 },
    skills: [], answers: [], calculator: false,
  };
}

function publicEntries(input: unknown) {
  return Array.isArray(input) && input.length <= 12 && input.every(e =>
    isJsonObject(e) && Object.keys(e).every(k => k === 'name' || k === 'description') &&
    typeof e.name === 'string' && e.name.trim() && e.name.length <= 80 &&
    typeof e.description === 'string' && e.description.trim() && e.description.length <= 600) &&
    new Set(input.map(e => e.name.trim().toLowerCase())).size === input.length;
}

export function visitorPolicyError(input: unknown): string {
  if (!isJsonObject(input) || input.version !== 1 || typeof input.calculator !== 'boolean' ||
      Object.keys(input).some(k => !['version','calculator','loop','context','generation','skills','answers'].includes(k)))
    return 'Invalid visitor settings.';
  if (!publicEntries(input.skills) || !publicEntries(input.answers))
    return 'Give each public skill and answer a unique name and description. Use up to 12 of each.';
  if (!isJsonObject(input.context) || Object.keys(input.context).some(k => !['historyTurns','notes','allocation','budget','compact'].includes(k)) ||
      typeof input.context.historyTurns !== 'number' || input.context.historyTurns > 14)
    return 'Keep between 0 and 14 previous exchanges.';
  const loop = input.loop;
  if (!isJsonObject(loop) || loop.writePolicy !== 'deny' || loop.handoff !== 'off' ||
      Object.keys(loop).some(k => !['mode','writePolicy','handoff','toolCalling','directWhen','maxModelPasses',
        'maxToolSteps','turnBudgetMs','toolGuidance','responseGuidance','promptOrder','skillMode','skillPosition',
        'parallelReads','readRetries','readFailure','browserRepetitionPenalty','stopSequences','browserThreads',
        'browserTopK','browserMinP','reusePrefix','thinking'].includes(k)))
    return 'Only public read tools can run. Workspace actions and provider transfers are disabled.';
  if (typeof loop.turnBudgetMs === 'number' && loop.turnBudgetMs > 90000) return 'Visitor turns are limited to 90 seconds.';
  if (!isJsonObject(input.generation)) return 'Invalid generation settings.';
  const parsed = parseFrontbaseWorkspaceDraft({
    name: 'Visitor', systemPrompt: 'Public instructions', tools: [], skills: [],
    loop, context: input.context, generation: input.generation,
  });
  if (!parsed.ok) return parsed.issues[0]?.message ?? 'Invalid visitor settings.';
  if (JSON.stringify(input).length > 6000) return 'Keep public settings and skills within 6,000 characters.';
  return '';
}
export function isVisitorPolicy(input: unknown): input is VisitorPolicy {
  return visitorPolicyError(input) === '';
}
