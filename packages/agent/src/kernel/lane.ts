/**
 * Typed lane identity (0.4.8, systemic fix #7).
 *
 * Before this, "which lane is this turn on" was inferred from the SHAPE of the
 * thread key wherever it mattered — the app's send tools hardcoded a uuid
 * regex (UUID_THREAD_RE in crm-tools/send-email.ts) to decide whether an
 * approval card could exist, and every new consumer had to re-derive the same
 * rule. The kernel now owns it ONCE: a turn is `interactive` when its thread
 * key is a uuid (an agent_threads row — the chat surface, the only place an
 * approval card can be rendered and approved) and `headless` otherwise (the
 * tasks-runner's 'task-<id>' pseudo keys, channel/shadow keys, and the
 * '<profile>:<contact>:active' composite fallback — no user is watching).
 *
 * The regex is byte-identical to the shipped app-side rule so app surfaces can
 * swap their inline check for this predicate with zero behavior change.
 * Domain-free (DEC-103): nothing here knows what a "task" or a "channel" is —
 * only that uuid-shaped keys identify interactive threads.
 */

/** Which surface a turn runs on. */
export type Lane = "interactive" | "headless";

/**
 * A uuid-shaped key (8-4-4-4-12 hex, case-insensitive) — the shape of the v4
 * keys `agent_threads.id` mints. Also the storability check for uuid columns
 * (run-agent-turn reuses it for `agent_threads.profile_id`).
 */
export const UUID_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The single lane rule: does this thread key identify an INTERACTIVE thread
 * (a uuid agent_threads row)? Everything else — 'task-243006',
 * 'shadow-wa-2658', '4242', 'kareem:42:active', null — is headless. Exported
 * so app surfaces reuse the kernel's rule instead of re-deriving regexes.
 */
export function isInteractiveThreadKey(id: string | null | undefined): boolean {
  return typeof id === "string" && UUID_KEY_RE.test(id);
}

/** Derive the typed lane from a thread key (uuid → interactive, else headless). */
export function laneFromThreadKey(id: string | null | undefined): Lane {
  return isInteractiveThreadKey(id) ? "interactive" : "headless";
}
