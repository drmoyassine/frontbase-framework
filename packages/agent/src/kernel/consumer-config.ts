/**
 * Consumer configuration state (TASK-245 phase 1, seams S1/S3 — DEC-103).
 *
 * The kernel is domain-free: everything consumer-specific (the builtin tool
 * map, the always-on tool names, the tool-scope metadata) is INJECTED here by
 * the consumer's tool pack at module load (crm-tools/index.ts for Studygram),
 * and each edge/Docker entrypoint imports the pack for that side effect.
 *
 * One module so phase 2's extraction lifts exactly one config seam, and so
 * later seams (branding strings, subject resolvers — S4/S5) land in the same
 * place instead of sprouting module-level state across kernel files.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CrmTool } from "./tool-context.ts";
import type { McpToolMeta } from "./tool-meta.ts";
import type { PrepareNeedsCard } from "../approval-gate.ts";

let builtinToolMap: Record<string, CrmTool> = {};
let alwaysOnToolNames: string[] = [];
let toolMeta: Record<string, McpToolMeta> = {};
let toolMetaSupplied = false;
let writeClassifiedCache: Set<string> | null = null;
let writeClassifiedWarned = false;

/**
 * Register the consumer's builtin tool map (idempotent — later calls replace
 * the config wholesale; entrypoints import exactly one pack).
 *
 * - `alwaysOn`: tool names that bypass the profile's tool config entirely
 *   (the safety-valve set).
 * - `opts.toolMeta`: the consumer's tool metadata map — consumed by
 *   resolveToolScope (self-scope pinning) and by the write-classification
 *   gate (action === "write" → confirm_writes approval).
 */
export function configureBuiltinTools(
  map: Record<string, CrmTool>,
  alwaysOn: string[] = [],
  opts: { toolMeta?: Record<string, McpToolMeta> } = {},
): void {
  builtinToolMap = map;
  alwaysOnToolNames = alwaysOn;
  toolMeta = opts.toolMeta ?? {};
  toolMetaSupplied = opts.toolMeta !== undefined;
  writeClassifiedCache = null;
  writeClassifiedWarned = false;
}

export function getBuiltinToolMap(): Record<string, CrmTool> {
  return builtinToolMap;
}

export function getAlwaysOnToolNames(): string[] {
  return alwaysOnToolNames;
}

/** The consumer's metadata for one tool (undefined = unknown to the pack). */
export function getToolMeta(name: string): McpToolMeta | undefined {
  return toolMeta[name];
}

/**
 * Names the consumer classifies as WRITE (the confirm_writes approval-gate
 * set). Derived from toolMeta's action === "write" entries; cached until the
 * next configure call. Empty when no toolMeta was provided — profiles with
 * confirm_writes then approve nothing (fail-open to no-approval, the same
 * behavior as a pack that classifies nothing as write). This is the one seam
 * that fails SILENT-open, so an empty set warns once (same posture as
 * buildToolset's empty-toolset warning) instead of passing unnoticed.
 */
export function getWriteClassifiedToolNames(): Set<string> {
  if (!writeClassifiedCache) {
    writeClassifiedCache = new Set(
      Object.entries(toolMeta)
        .filter(([, meta]) => meta.action === "write")
        .map(([name]) => name),
    );
    // 2026-11-14: ext-http's non-read-only mutating tools join the gate set —
    // a POST/PUT/PATCH/DELETE http tool IS a write (fail-safe default: card).
    for (const k of extHttpWriteToolNames) writeClassifiedCache.add(k);
    if (writeClassifiedCache.size === 0 && !writeClassifiedWarned) {
      writeClassifiedWarned = true;
      console.warn(
        "[kernel] write-classified tool set is empty — confirm_writes profiles will approve nothing. " +
          (toolMetaSupplied
            ? "The consumer's toolMeta classifies no tools as action: 'write' (legal, but verify it is intended)."
            : "configureBuiltinTools() was never given toolMeta — did the entrypoint import the consumer's tool pack?"),
      );
    }
  }
  return writeClassifiedCache;
}

// ── ext-http write classification (2026-11-14) ─────────────────────────────
// External http tools carry their own side-effect signal on the registry row
// (read_only=0 + method != GET = write). The ext-http contributor owns the
// whole `ext_http_` key namespace, so it REPLACES this set on every
// contribute() — the latest toolset built in the process is authoritative
// for that namespace, and the gate snapshots the union once per turn after
// the main buildToolset (run-agent-turn reads it after contribute returns).
let extHttpWriteToolNames = new Set<string>();

/** Replace the ext-http-namespaced portion of the approval-gate write set. */
export function registerExtHttpWriteTools(keys: string[]): void {
  extHttpWriteToolNames = new Set(keys);
  writeClassifiedCache = null; // invalidate — the union changes
  // Not silent-open territory: an empty ext set is normal (no http tools
  // attached); the empty-warn above covers the genuinely-empty union.
}

// ---------------------------------------------------------------------------
// S4 — caller authorization hook (TASK-245 phase 1, DEC-103).
//
// WHO may chat for a subject contact, and HOW the agent's own identity contact
// resolves, is consumer policy: which table holds subjects, which RPC names an
// admin predicate, what a "lead chats as itself" rule looks like. The kernel
// owns only the CONTRACT — the entrypoint (agent-turn-http) enforces
// "registered or 500", the pack's implementation produces the verdict.
// ---------------------------------------------------------------------------

/** Input to the consumer's caller-authorization hook. */
export interface CallerAuthInput {
  /** Service-role client (subject-row reads the hook's policy requires). */
  admin: SupabaseClient;
  /** Caller-scoped client (admin/access RPCs must resolve auth.uid()). */
  userClient: SupabaseClient;
  authUserId: string;
  contactId: number;
  /** Host-provided agent identity contact (opts.env), pre-parsed; may be null. */
  agentContactId: number | null;
}

export type CallerAuthVerdict =
  | {
    ok: true;
    /** The subject row (kernel treats it as an opaque record). */
    contactRow: Record<string, unknown>;
    /** Hydrated caller permissions (never client-sent). */
    callerAccess: Record<string, unknown>;
    isInternalAdmin: boolean;
    agentContactId: number | null;
  }
  | { ok: false; status: number; error: string };

let callerAuthorizer:
  | ((input: CallerAuthInput) => Promise<CallerAuthVerdict>)
  | null = null;

/** Register the consumer's caller-authorization policy (called at pack load). */
export function configureCallerAuth(
  fn: (input: CallerAuthInput) => Promise<CallerAuthVerdict>,
): void {
  callerAuthorizer = fn;
}

/** The registered hook, or null when no consumer pack has loaded. */
export function getCallerAuth():
  | ((input: CallerAuthInput) => Promise<CallerAuthVerdict>)
  | null {
  return callerAuthorizer;
}

// ---------------------------------------------------------------------------
// S4 — entity context providers.
//
// The viewing/summary blocks in run-agent-turn hardcode per-entity queries and
// label formats (contacts/institutions/programs/providers/countries/knowledge
// — all prompt-affecting). Those per-entity BODIES are domain; the MECHANICS
// (config discovery, detail_fields prefix-filter, page/label fallbacks) stay
// kernel. The pack registers one provider per entity type; unregistered types
// keep the generic entity_label fallback.
// ---------------------------------------------------------------------------

export interface EntityContextProvider {
  /**
   * Table the profile's viewing `detail_fields` block reads (the kernel
   * prefix-filters the configured columns and selects them by id).
   */
  table: string;
  /**
   * Fallback summary when no detail_fields are configured (or the row is
   * absent). Return undefined to fall through to the generic label fallback.
   * Must apply its own id-type guard (the domain knows whether ids are numeric).
   */
  summarize?: (
    admin: SupabaseClient,
    entityId: number | string,
    context: { entity_label?: string },
  ) => Promise<string | undefined>;
}

let entityProviders: Record<string, EntityContextProvider> = {};

/** Replace the entity-provider map wholesale (called at pack load). */
export function configureEntityProviders(
  map: Record<string, EntityContextProvider>,
): void {
  entityProviders = map;
}

export function getEntityProvider(
  type: string,
): EntityContextProvider | undefined {
  return entityProviders[type];
}

// ---------------------------------------------------------------------------
// S6 — subject/caller field label map.
//
// formatField renders context-block columns as "Label: value"; the label map
// (full_name → "Name", tuition_fee → "Tuition", …) is consumer vocabulary.
// Prompt-affecting: the pack must register it before any prompt compiles
// (both the snapshot harness and the entrypoints import the pack).
// ---------------------------------------------------------------------------

let fieldLabels: Record<string, string> = {};

/** Replace the field-label map wholesale (called at pack load). */
export function configureFieldLabels(map: Record<string, string>): void {
  fieldLabels = map;
}

export function getFieldLabels(): Record<string, string> {
  return fieldLabels;
}

// ---------------------------------------------------------------------------
// S5 — consumer identity/branding strings (TASK-245 phase 1, DEC-103).
//
// The agent's NAME is consumer identity: the fallback profile persona
// (Kareem), the "working on behalf of X" org line, outbound sender display
// names, approval-card copy, the persisted agent_name, the MCP client id.
// ALL are prompt- or record-affecting → snapshot-gated. Reads are LAZY
// (getBranding() at use time) because module-level consts would capture the
// empty config before the pack loads. Unconfigured = programming error: throw.
// ---------------------------------------------------------------------------

export interface ConsumerBranding {
  /** Fallback profile display name (no agent_profiles row resolved). */
  fallbackProfileName: string;
  /** Fallback profile persona (also inherited by blank DB personas). */
  fallbackPersona: string;
  /** Fallback profile objectives. */
  fallbackObjectives: string;
  /** The org line in the compiled fallback template ("working on behalf of …"). */
  orgName: string;
  /**
   * Persona fallback suffix: `You are ${profile.name}, <suffix>.` — rendered
   * when a DB profile row has no persona text.
   */
  personaFallbackSuffix: string;
  /** Outbound sender display name for agent-sent communications. */
  senderName: string;
  /** Approval-card reason copy for write-classified tool calls. */
  approvalReason: string;
  /** Identity stamped on persisted turns (interactions metadata). */
  agentName: string;
  /** Client identification sent to attached MCP servers. */
  mcpClientName: string;
}

let branding: ConsumerBranding | null = null;

/** Register the consumer's identity strings (called at pack load). */
export function configureBranding(b: ConsumerBranding): void {
  branding = b;
}

/** The registered branding — throws when no consumer pack has loaded. */
export function getBranding(): ConsumerBranding {
  if (!branding) {
    throw new Error(
      "[kernel] no consumer branding registered — did the entrypoint import the consumer's tool pack?",
    );
  }
  return branding;
}

// ---------------------------------------------------------------------------
// DEC-115 — approval-gate predicate seam (0.3.0).
//
// The approval gate (run-agent-turn) consults a consumer-injected per-call
// predicate when the pack registers one. The kernel stays domain-free: it
// asks "does this call need a card?" and logs WHICH signal decided; the pack
// owns the policy (per-tool approval modes, institution classification, …).
// Prepare ONCE per turn (async — profile approval-mode reads belong there);
// per-call verdicts are sync. No registration = byte-identical 0.2.x
// behavior (static write-classification under confirm_writes).
// ---------------------------------------------------------------------------

let prepareNeedsCard: PrepareNeedsCard | null = null;

/** Register the consumer's approval-gate policy (called at pack load). */
export function configureApprovalGate(prepare: PrepareNeedsCard): void {
  prepareNeedsCard = prepare;
}

/** The registered prepare hook, or null when no consumer pack has loaded. */
export function getApprovalGatePrepare(): PrepareNeedsCard | null {
  return prepareNeedsCard;
}

// ── S7 — the auto-CRUD registration seam (T2, ROADMAP-005; 2026-11-19) ──────
// Same pattern as S1-S6: the host (service boot or a consumer pack) registers
// config data or a loader; the kernel never reads tenant storage. DEGRADED-
// PATH-SKIP semantics (attack-hardened design): registerAutoCrudWriteTools is
// called ONLY from a healthy contribute — absent port, loader throw, or total
// validation failure leaves the namespace UNTOUCHED (never cleared mid-flight
// of a concurrent port-bearing turn). Slice 1 (types/port/builder) ships the
// seam; the contributor (slice 2) is its only intended caller.
import type { AutoCrudRegistration } from "../auto-crud/types.ts";

let autoCrudRegistration: AutoCrudRegistration | null = null;
let autoCrudWriteToolNames = new Set<string>();

/** Register (or clear, with null) the T2 auto-CRUD registration. */
export function configureAutoCrud(
  registration: AutoCrudRegistration | null,
): void {
  autoCrudRegistration = registration;
}

/** The registered registration, or null when no host configured T2. */
export function getAutoCrudRegistration(): AutoCrudRegistration | null {
  return autoCrudRegistration;
}

/**
 * Replace the auto-crud-namespaced write-classification set. ONLY a healthy
 * contribute() may call this; degraded paths SKIP the call entirely so a
 * broken turn cannot clear a namespace a concurrent turn may be reading
 * (stale keys are inert under the turn-local gate union — design §security).
 */
export function registerAutoCrudWriteTools(keys: string[]): void {
  autoCrudWriteToolNames = new Set(keys);
}

/** The auto-crud write-classified keys (for gate composition + diagnostics). */
export function getAutoCrudWriteToolNames(): ReadonlySet<string> {
  return autoCrudWriteToolNames;
}

/**
 * Invalidate T2 caches. Slice 1: clears the write-name namespace (the only
 * cache that exists — the registration itself is data, not a cache).
 * Slice 2's contributor routes its config TTL cache and shape
 * (introspection) cache through this same hook, so the twin console's DDL
 * handlers (dropColumn / setColumnComment / runSql) can reach every cache
 * with one call when schema mutations must reach the next contribute.
 */
export function invalidateAutoCrudConfig(): void {
  autoCrudWriteToolNames = new Set();
}
