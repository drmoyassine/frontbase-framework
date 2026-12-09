import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: the usage reads ride the TurnStore port (raw clients
// normalize to an admin-only wrap — fetchTurnUsage always ran admin).
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";

/**
 * TASK-202 (AC-01): per-contact turn budgets for a profile, enforced at request
 * entry BEFORE any model call or persistence. Both limits are rolling 24h
 * windows scoped to (profile_id, contact_id) — a single user's consumption,
 * never the whole org's. NULL limits mean unlimited, which is the default, so
 * internal profiles are unaffected until an admin opts in.
 */

export const TURN_WINDOW_HOURS = 24;

export interface TurnBudgetLimits {
  dailyTurnLimit: number | null;
  dailyTokenLimit: number | null;
}

export interface TurnBudgetUsage {
  turns: number;
  totalTokens: number;
}

export type TurnBudgetVerdict =
  | { allowed: true }
  | {
    allowed: false;
    kind: "turns" | "tokens";
    limit: number;
    error: string;
  };

/**
 * Pure decision over (limits, usage). Checked BEFORE the turn runs: a user who
 * has already fired `dailyTurnLimit` turns in the window is blocked from the
 * next one; a user at/over the token budget likewise. Both limits null = always
 * allowed (no DB query needed upstream).
 */
export function evaluateTurnBudget(
  limits: TurnBudgetLimits,
  usage: TurnBudgetUsage,
): TurnBudgetVerdict {
  const turnLimit = limits.dailyTurnLimit;
  if (turnLimit != null && turnLimit > 0 && usage.turns >= turnLimit) {
    return {
      allowed: false,
      kind: "turns",
      limit: turnLimit,
      error:
        `Daily limit reached: you've sent the maximum of ${turnLimit.toLocaleString("en-US")} message${
          turnLimit === 1 ? "" : "s"
        } to this assistant in the last 24 hours. The window rolls — older messages stop counting as time passes, so you can try again later.`,
    };
  }

  const tokenLimit = limits.dailyTokenLimit;
  if (tokenLimit != null && tokenLimit > 0 && usage.totalTokens >= tokenLimit) {
    return {
      allowed: false,
      kind: "tokens",
      limit: tokenLimit,
      error:
        `Daily limit reached: this assistant has used its token budget for you in the last 24 hours (${usage.totalTokens.toLocaleString("en-US")} of ${tokenLimit.toLocaleString("en-US")} tokens). The window rolls — usage stops counting as it ages out, so you can try again later.`,
    };
  }

  return { allowed: true };
}

interface BudgetProfile {
  id: string;
  daily_turn_limit: number | null;
  daily_token_limit: number | null;
}

/**
 * Count this (profile, contact)'s consumption in the rolling window. Turns =
 * persisted user rows (metadata.source = agent-runtime); tokens = the sum of
 * metadata.usage.total_tokens over assistant rows — the numbers TASK-203
 * started persisting. Fails OPEN on query errors: the budget is a cost guard,
 * not a security boundary, and a broken check must not take the agent down.
 */
export async function fetchTurnUsage(
  admin: SupabaseClient | TurnStore,
  profileId: string,
  contactId: number,
): Promise<TurnBudgetUsage> {
  const store = toTurnStore(admin);
  const since = new Date(Date.now() - TURN_WINDOW_HOURS * 3_600_000).toISOString();
  try {
    const turnsRes = await store.countUserTurns(contactId, profileId, since);
    const turns = turnsRes.count ?? 0;

    // No token limit configured → skip the second query entirely.
    const { data } = await store.selectAssistantUsageRows(contactId, profileId, since);
    let totalTokens = 0;
    for (
      const row of (data ?? []) as Array<{ usage?: { total_tokens?: number | string | null } | null }>
    ) {
      const t = row?.usage?.total_tokens;
      if (typeof t === "number") totalTokens += t;
      else if (typeof t === "string" && t.trim() !== "" && Number.isFinite(Number(t))) {
        totalTokens += Number(t);
      }
    }

    return { turns, totalTokens };
  } catch (err) {
    console.error("fetchTurnUsage error (failing open)", err);
    return { turns: 0, totalTokens: 0 };
  }
}

/**
 * Compose the two halves for the request path: returns null when the turn may
 * proceed, or the {status, error} payload to answer with. Skips all DB work
 * when the profile has no limits configured.
 */
export async function enforceTurnBudget(
  admin: SupabaseClient | TurnStore,
  profile: BudgetProfile,
  contactId: number,
): Promise<{ status: number; error: string } | null> {
  const turnLimit = profile.daily_turn_limit ?? null;
  const tokenLimit = profile.daily_token_limit ?? null;
  if (turnLimit == null && tokenLimit == null) return null;

  const usage = await fetchTurnUsage(toTurnStore(admin), profile.id, contactId);
  const verdict = evaluateTurnBudget(
    { dailyTurnLimit: turnLimit, dailyTokenLimit: tokenLimit },
    usage,
  );
  if (verdict.allowed) return null;
  console.warn(
    `[agent-runtime] budget blocked (${verdict.kind}) profile=${profile.id} contact=${contactId} limit=${verdict.limit}`,
  );
  return { status: 429, error: verdict.error };
}

// ── TASK-231 phase 1 (DEC-093): stream watchdog ────────────────────────────
// Response-side budget enforcement: proxies kill a silent stream long before
// the turn deadline (Supabase ~150s IDLE, Cloudflare ~100s between bytes), so
// a long tool phase (a 60–120s parse batch streams nothing) cuts the client
// off early. An idle-triggered SSE comment frame (`: ping\n\n`) feeds every
// proxy's timer without touching the data framing — comment lines are ignored
// by SSE parsers and never reach UI-message part parsing, so history replay
// and the client are unaffected. The same transform reports the first DATA
// chunk (TTFT metric — comment frames never count). Host-agnostic pure Web
// Streams per the DEC-093 kernel constraint (edge and Docker identical).

const PING_FRAME = new TextEncoder().encode(": ping\n\n");

/** Byte-substring scan (frame-aligned chunks; used for the abort-frame match). */
function includesSequence(chunk: Uint8Array, pattern: Uint8Array): boolean {
  outer: for (let i = 0; i + pattern.length <= chunk.length; i++) {
    for (let j = 0; j < pattern.length; j++) {
      if (chunk[i + j] !== pattern[j]) continue outer;
    }
    return true;
  }
  return false;
}

export interface StreamWatchdogOptions {
  /** Idle gap after which a `: ping` comment is emitted. Default 20s — well
   *  under both the ~100s (Cloudflare) and 150s (Supabase) idle limits. */
  idleMs?: number;
  /** Called once, when the first DATA (non-comment) chunk flows. */
  onFirstData?: () => void;
  /** Decides which chunks count as DATA for onFirstData (TTFT). Default: any
   *  non-comment chunk. Pass a matcher to skip early framing frames (e.g. the
   *  SDK's `start` part) and open the clock on the first real content frame. */
  isDataChunk?: (chunk: Uint8Array) => boolean;
  /** TASK-231: SSE bytes to inject immediately BEFORE the `{type:"abort"}`
   *  frame passes through — the deadline note as text-start/delta/end frames,
   *  so the client sees the interrupted state live instead of a bare error. */
  injectBeforeAbort?: Uint8Array;
}

/**
 * Pipe a byte stream through the watchdog: chunks pass through unchanged;
 * whenever no chunk has arrived for `idleMs`, a `: ping` comment frame is
 * enqueued (and the idle clock re-arms). Timers are cleared on flush/cancel.
 */
export function attachStreamWatchdog(
  body: ReadableStream<Uint8Array>,
  options: StreamWatchdogOptions = {},
): ReadableStream<Uint8Array> {
  const idleMs = options.idleMs ?? 20_000;
  const onFirstData = options.onFirstData;
  const isDataChunk = options.isDataChunk ?? ((c: Uint8Array) => c.length > 0);
  const injectBeforeAbort = options.injectBeforeAbort;
  const ABORT_MARKER: Uint8Array = new TextEncoder().encode('"type":"abort"');
  let abortInjected = false;
  let sawFirstData = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const clearIdle = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };
  const armIdle = (controller: TransformStreamDefaultController<Uint8Array>) => {
    idleTimer = setTimeout(() => {
      try {
        controller.enqueue(PING_FRAME);
      } catch {
        // stream already closed — flush/cancel owns cleanup now
        return;
      }
      armIdle(controller);
    }, idleMs);
  };

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        clearIdle();
        // SSE frames are enqueued frame-aligned by the serializer: a frame is
        // either a comment (starts with ':') or a real event (data:/event:).
        // Only chunks passing isDataChunk open the TTFT clock.
        if (!sawFirstData && chunk.length > 0 && chunk[0] !== 0x3a /* ':' */ && isDataChunk(chunk)) {
          sawFirstData = true;
          onFirstData?.();
        }
        // TASK-231: deadline note injection — just before the abort frame
        // reaches the client, enqueue the note's text frames so the paused
        // card renders live (without waiting for a history reload).
        if (
          injectBeforeAbort && !abortInjected && chunk.length >= ABORT_MARKER.length &&
          includesSequence(chunk, ABORT_MARKER)
        ) {
          abortInjected = true;
          controller.enqueue(injectBeforeAbort);
        }
        controller.enqueue(chunk);
        armIdle(controller);
      },
      flush() {
        clearIdle();
      },
      cancel() {
        clearIdle();
      },
    // lib.dom's Transformer type predates the web-streams cancel() hook; the
    // runtime supports it. Assertion only — the hook stays attached.
    } as Transformer<Uint8Array, Uint8Array>),
  );
}
