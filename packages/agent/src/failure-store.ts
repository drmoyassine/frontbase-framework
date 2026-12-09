// Failure capture for the agent platform (and, later, frontend/http).
// Writes to public.product_failures via a service-role (admin) client, so it
// bypasses RLS and always succeeds. Used by agent-runtime's tool + model error
// paths. Keep this import-safe (no env reads / I/O at module top).
import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: the failure insert rides the TurnStore port (raw clients
// normalize to an admin-only wrap — writeFailure always ran admin-authority).
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";

export type FailureSource = "agent_tool" | "agent_model" | "frontend" | "http" | "escalation" | "channel_media" | "email_media";
export type FailureSeverity = "low" | "medium" | "high";

export interface WriteFailureInput {
  source: FailureSource;
  /** Fine-grain label: tool name, "uncaught", "query", "mutation", etc. */
  kind?: string;
  severity?: FailureSeverity;
  /** Error message or escalation description. */
  message: string;
  /** Already-redacted structured detail (args, stack, {profile_id,model,run_id,…}). */
  details?: Record<string, unknown>;
  contactId?: number | null;
  authUserId?: string | null;
  threadId?: string | null;
  channel?: string | null;
}

/** Keys whose values are scrubbed from captured tool args / payloads. */
const SENSITIVE_KEYS = new Set([
  "message_content", "content", "email", "phone", "whatsapp_link", "note",
  "description", "body", "password", "token", "access_token", "refresh_token",
  "first_name", "last_name", "full_name", "api_key",
]);

/**
 * Normalize a captured key to the snake_case shape of SENSITIVE_KEYS before
 * lookup. Tool args arrive in whatever casing the tool schema uses (apiKey,
 * firstName, message-content), and a plain toLowerCase() left camelCase
 * secrets matching nothing — i.e. landing UNREDACTED in
 * product_failures.details. Acronym runs split too (APIKey → api_key), and
 * non-alphanumeric runs fold to `_` so kebab/spaced keys join the same set.
 */
function normalizeSensitiveKey(k: string): string {
  return k
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
}

/**
 * Deep-walk a value and replace sensitive keys' values with "[redacted]".
 * Returns a shallow-safe copy; never mutates the input. Cycles are guarded.
 */
export function redact<T>(value: T, seen = new WeakMap<object, true>()): T {
  if (Array.isArray(value)) {
    return value.map((v) => redact(v, seen)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) return "[redacted]" as unknown as T;
    seen.set(obj, true);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = SENSITIVE_KEYS.has(normalizeSensitiveKey(k)) ? "[redacted]" : redact(v, seen);
    }
    return out as unknown as T;
  }
  return value;
}

/**
 * Insert a failure row. Fire-and-forget from the caller's perspective
 * (wrap in EdgeRuntime.waitUntil). Throws on insert error so the caller's
 * .catch() logs it — it must never break the agent response.
 */
export async function writeFailure(
  admin: SupabaseClient | TurnStore,
  input: WriteFailureInput,
): Promise<{ id: number } | null> {
  const store = toTurnStore(admin);
  const row: Record<string, unknown> = {
    source: input.source,
    kind: input.kind ?? null,
    severity: input.severity ?? "medium",
    message: input.message,
    details: input.details ?? {},
    contact_id: input.contactId ?? null,
    auth_user_id: input.authUserId ?? null,
    thread_id: input.threadId ?? null,
    channel: input.channel ?? null,
    is_escalation: false,
    status: "open",
  };

  const { data, error } = await store.insertFailure(row);

  if (error) {
    throw new Error(`writeFailure insert failed: ${error.message}`);
  }
  if (!data || data.length === 0) return null;
  return { id: (data[0] as { id: number }).id };
}

export interface ResolveFailureInput {
  /** The row id writeFailure returned for THIS turn's own insert — never a
   *  bulk or foreign id (that scoping is by construction: callers only ever
   *  pass ids they captured from their own writeFailure call). */
  id: number;
  /** The exact details object the insert carried (the caller still holds it);
   *  the recovery keys merge ON TOP so nothing already recorded is lost. */
  details?: Record<string, unknown>;
  /** Which lane served the recovered turn: "fallback" (the TASK-205 swap) or
   *  "primary" (the stream finished despite the captured error). */
  recoveredVia: string;
}

/**
 * Mark a failure row this turn wrote as resolved, recording how the turn
 * recovered (0.4.7: the agent_model/streamText 429 class — the row used to
 * stay open forever even though the fallback served the turn, reading like an
 * outage in /studygram-check-failures). Columns touched are status/resolved_at
 * plus the merged details; the uuid `resolved_by` column stays null (no human
 * resolved it — `resolved_by: "kernel-auto"` rides in details instead).
 * Same contract as writeFailure: throws on update error so the caller's
 * .catch() logs it — a resolution failure must never break the turn.
 */
export async function resolveFailure(
  admin: SupabaseClient | TurnStore,
  input: ResolveFailureInput,
): Promise<boolean> {
  const store = toTurnStore(admin);
  // OPTIONAL slice: a backend without failure-row updates keeps its rows open
  // (pre-0.4.7 behavior) rather than failing the turn.
  if (typeof store.updateFailureRow !== "function") return false;
  const resolvedAt = new Date().toISOString();
  const { error } = await store.updateFailureRow(input.id, {
    status: "resolved",
    resolved_at: resolvedAt,
    details: {
      ...(input.details ?? {}),
      recovered_via: input.recoveredVia,
      resolved_by: "kernel-auto",
      resolved_at: resolvedAt,
    },
  });
  if (error) {
    throw new Error(`resolveFailure update failed: ${error.message}`);
  }
  return true;
}
