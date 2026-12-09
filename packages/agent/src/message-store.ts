import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: DB access rides the TurnStore port. A raw SupabaseClient
// is normalized through toTurnStore (admin-only wrap — the exact authority
// these functions always used), so every pre-existing call site compiles and
// behaves byte-identically.
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";
// Failure seam: getHistory records a failed history read before rethrowing
// (writeFailure rides the store's admin authority via the same port).
import { writeFailure } from "./failure-store.ts";

export interface SaveMessageInput {
  entity_type: string;
  entity_id: number;
  interaction_type: string;
  channel: string;
  thread_id: string;
  sender_type: string;
  sender_id: string | null;
  sender_fullname: string | null;
  content: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  attachments?: unknown[];
  tool_calls?: Record<string, unknown>;
  /** TASK-230: was silently dropped before (the row builder whitelisted fields
   *  and the interface never declared it), leaving assistant rows unlinked to
   *  their user row — turn-latency joins and regenerate depend on it. */
  parent_interaction_id?: number | null;
}

export interface GetHistoryOptions {
  maxMessages?: number;
  tokenBudget?: number;
  /**
   * TASK-200 (DEC-085): row ids to exclude — the channel executor pre-persists
   * the inbound user row as its idempotency anchor BEFORE the turn, so replay
   * must drop it (the current message arrives via the request `messages`
   * instead). App chat never passes this; its user row is persisted after the
   * history read.
   */
  excludeIds?: number[];
}

export async function saveMessage(
  supabase: SupabaseClient | TurnStore,
  msg: SaveMessageInput,
): Promise<{ id: number }> {
  const store = toTurnStore(supabase);
  const row: Record<string, unknown> = {
    entity_type: msg.entity_type,
    entity_id: msg.entity_id,
    interaction_type: msg.interaction_type,
    channel: msg.channel,
    thread_id: msg.thread_id,
    sender_type: msg.sender_type,
    sender_id: msg.sender_id,
    sender_fullname: msg.sender_fullname,
    content: msg.content,
    metadata: msg.metadata ?? {},
    attachments: msg.attachments ?? [],
    mentioned_users: [],
    parent_interaction_id: msg.parent_interaction_id ?? null,
  };
  if (msg.tool_calls !== undefined) {
    row.tool_calls = msg.tool_calls;
  }

  const { data, error, count } = await store.insertInteraction(row);

  if (error) {
    throw new Error(`saveMessage insert failed: ${error.message}`);
  }
  if (count === 0 || !data || data.length === 0) {
    throw new Error("saveMessage insert returned no rows (possible RLS block)");
  }

  return { id: (data[0] as { id: number }).id };
}

/**
 * Pure token-budget pass over history rows, OLDEST-FIRST (the order getHistory
 * returns after reversing the newest-first DB fetch). Walks from the NEWEST row
 * backwards, keeping rows while the running total stays within `tokenBudget`;
 * the newest row is always kept even if it alone exceeds the budget (the break
 * requires kept.length > 0). `token_count` null counts as 0. A non-positive
 * budget is a no-op (returns the input array unchanged). Mirrors the loop
 * previously inlined in getHistory exactly (TASK-208 extraction).
 */
export function budgetHistoryRows<T extends { token_count: number | null }>(
  rows: T[],
  tokenBudget: number,
): T[] {
  if (tokenBudget <= 0 || rows.length === 0) return rows;
  const kept: T[] = [];
  let used = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const tc = rows[i].token_count ?? 0;
    if (used + tc > tokenBudget && kept.length > 0) break;
    used += tc;
    kept.push(rows[i]);
  }
  kept.reverse();
  return kept;
}

/**
 * TASK-207 (AC-05b): cap for replayed tool payloads. Persisted outputs are
 * already capped at 4k chars for STORAGE (agent-runtime onFinish); the replay
 * cap is tighter because these parts go back into EVERY subsequent turn's
 * context — a handful of old search results must never crowd out the current
 * turn.
 */
const MAX_REPLAY_TOOL_PAYLOAD_CHARS = 1_500;

function capReplayValue(v: unknown): unknown {
  try {
    const s = JSON.stringify(v ?? null) ?? "null";
    if (s.length <= MAX_REPLAY_TOOL_PAYLOAD_CHARS) return v;
    return {
      replay_truncated: true,
      original_length: s.length,
      preview: s.slice(0, MAX_REPLAY_TOOL_PAYLOAD_CHARS),
    };
  } catch {
    return { replay_truncated: true, unserializable: true };
  }
}

const TERMINAL_TOOL_STATES = new Set([
  "output-available",
  "output-error",
  "output-denied",
  "approval-responded",
]);

export interface TrimHistoryOptions {
  /**
   * 2026-11-10 (the e3f02327 approval poison): approval-responded chips
   * WITHOUT an in-row output are only legitimate for the chips THIS turn is
   * answering — ai@7 executes an approved call straight from the converted
   * feed, so on any LATER turn a leftover approved-no-output chip either
   * re-executes (a send-class tool re-firing on an unrelated message) or
   * throws AI_MissingToolResultsError and bricks the thread (both observed
   * live, product_failures #934/#935). The caller passes the approval ids the
   * CURRENT request is answering (empty on normal sends); every other
   * approved-no-output chip is closed out as output-denied with an honest
   * reason, and kept chips keep their FULL input (never replay-capped — the
   * truncated stub failed the tool's schema validation and killed the turn).
   *
   * 2026-11-14 (second MissingToolResults shape): kept chips are only
   * executable on the thread's LAST row — the converter throws at the first
   * user/system boundary after an unanswered assistant tool-call, so a chip
   * answered after later rows landed (messages between the card and the
   * decision) closes out honestly instead of staying mid-history unresulted.
   */
  keepApprovedIds?: Set<string>;
}

const APPROVAL_EXECUTED_ELSEWHERE =
  "This approved call was already executed in a later turn.";
const APPROVAL_NEVER_EXECUTED =
  "This approved call was never executed — the turn it belonged to failed before it could run. Ask the user before re-issuing it.";
const APPROVAL_TOOL_GONE =
  "This approved call cannot run — its tool is not available on this turn. Ask the user before re-issuing it.";

/**
 * TASK-207 (AC-05b): normalize + cap persisted history before it is replayed
 * into `convertToModelMessages`. Two jobs, both about keeping the provider
 * protocol valid and the context lean:
 *
 *  1. Non-terminal tool parts (input-streaming / input-available from aborted
 *     turns, approval-requested where the user never answered) become
 *     `output-denied` with an honest reason. Providers reject an assistant
 *     tool-call that is never followed by a result, and silently dropping the
 *     part (what `ignoreIncompleteToolCalls` does) hides from the model that
 *     the call was attempted. `approval-responded` survives ONLY for the ids
 *     in `opts.keepApprovedIds` (see TrimHistoryOptions) — every other
 *     approved-no-output chip is stale by definition and closes out too.
 *  2. Tool inputs/outputs are capped at MAX_REPLAY_TOOL_PAYLOAD_CHARS with a
 *     truncation marker, so old tool traffic stays grounding without crowding
 *     out the current turn — EXCEPT the input of a chip that is about to be
 *     executed (kept approved ids): the schema validates the real input.
 *
 * Pure: returns new objects only for rows that actually changed.
 */
export function trimHistoryForReplay(
  history: Record<string, unknown>[],
  opts?: TrimHistoryOptions,
): Record<string, unknown>[] {
  // toolCallIds that carry a terminal output anywhere in this history — an
  // approval consumed by a later row's execution. Pass 0 over every part; the
  // row map below is pass 1.
  const executedCallIds = new Set<string>();
  for (const row of history) {
    const parts = (row as { parts?: unknown }).parts;
    if (!Array.isArray(parts)) continue;
    for (const raw of parts) {
      const p = raw as Record<string, unknown>;
      const type = typeof p?.type === "string" ? p.type : "";
      const isTool = type === "dynamic-tool" || type.startsWith("tool-");
      const state = typeof p?.state === "string" ? p.state : "";
      if (isTool && (state === "output-available" || state === "output-error") &&
        typeof p.toolCallId === "string") {
        executedCallIds.add(p.toolCallId);
      }
    }
  }

  return history.map((row, rowIndex) => {
    const parts = (row as { parts?: unknown }).parts;
    if (!Array.isArray(parts)) return row;

    let changed = false;
    const nextParts = parts.map((raw) => {
      const p = raw as Record<string, unknown>;
      const type = typeof p?.type === "string" ? p.type : "";
      const isTool = type === "dynamic-tool" || type.startsWith("tool-");
      if (!isTool) return raw;

      let next = p;
      const state = typeof p.state === "string" ? p.state : "";
      // A kept approval-responded chip skips input capping below (its full
      // input is what the SDK executes on the continuation). Kept means THIS
      // turn answers it AND its row is the thread's latest — history is
      // oldest-first, so only the last row can hand the SDK an executable
      // call; anything earlier closes out (2026-11-14, see TrimHistoryOptions).
      let keepApproved = false;
      if (state === "approval-responded" && next.output === undefined) {
        const approvalId = typeof (p.approval as { id?: unknown } | null | undefined)?.id === "string"
          ? (p.approval as { id: string }).id
          : "";
        if (opts?.keepApprovedIds?.has(approvalId) && rowIndex === history.length - 1) {
          keepApproved = true;
        } else {
          // Stale approved-no-output chip — close it out (TrimHistoryOptions).
          next = {
            ...p,
            state: "output-denied",
            approval: {
              ...((p.approval as Record<string, unknown> | null | undefined) ?? {}),
              reason: approvalId !== "" &&
                typeof p.toolCallId === "string" && executedCallIds.has(p.toolCallId)
                ? APPROVAL_EXECUTED_ELSEWHERE
                : APPROVAL_NEVER_EXECUTED,
            },
          };
        }
      } else if (!TERMINAL_TOOL_STATES.has(state)) {
        // Dangling call — replay as a denied result: honest ("never executed")
        // and protocol-safe (every tool-call keeps its result).
        next = {
          ...p,
          state: "output-denied",
          approval: {
            ...((p.approval as Record<string, unknown> | null | undefined) ?? {}),
            reason: "This call was never completed or approved in that turn.",
          },
        };
      }

      const input = keepApproved ? next.input : capReplayValue(next.input);
      const output = next.output === undefined ? undefined : capReplayValue(next.output);
      if (input !== next.input || output !== next.output) {
        next = {
          ...next,
          ...(input !== next.input ? { input } : {}),
          ...(output !== next.output ? { output } : {}),
        };
      }

      if (next !== p) changed = true;
      return next;
    });

    return changed ? { ...row, parts: nextParts } : row;
  });
}

/**
 * 2026-11-14 hardening (the second MissingToolResults shape, observed live):
 * a KEPT approval-responded-no-output chip whose tool has no entry in THIS
 * turn's toolset cannot execute on the continuation — the SDK resolves no
 * tool, produces no tool-result, and convertToLanguageModelPrompt throws
 * AI_MissingToolResultsError at the next user/system boundary, burning the
 * full turn budget (a tool-less profile, or a tool removed between the card
 * turn and the decision). Demote such chips to output-denied with an honest
 * reason BEFORE convertToModelMessages. The human's decision itself stays
 * recorded on the persisted row (persistApprovalResponses already flipped
 * it) — this governs only the replay feed. Must run AFTER buildToolset (it
 * needs the resolved tool names) and BEFORE the model messages assemble;
 * pure — returns the input array untouched when nothing changes.
 */
export function demoteKeptChipsWithUnknownTools(
  history: Record<string, unknown>[],
  toolNames: Set<string>,
): Record<string, unknown>[] {
  let changed = false;
  const next = history.map((row) => {
    const parts = (row as { parts?: unknown }).parts;
    if (!Array.isArray(parts)) return row;
    let rowChanged = false;
    const nextParts = parts.map((raw) => {
      const p = raw as Record<string, unknown>;
      const type = typeof p?.type === "string" ? p.type : "";
      const isTool = type === "dynamic-tool" || type.startsWith("tool-");
      const state = typeof p?.state === "string" ? p.state : "";
      // Post-trim, the only approval-responded-no-output chips left ARE the
      // kept ones (trimHistoryForReplay closed out every other) — so this
      // state check is exactly "a kept chip". DENIED chips are skipped: the
      // call is closed either way, and overwriting the human's denial reason
      // with TOOL_GONE would nudge the model to re-request a declined call
      // (verify pass, 2026-11-14).
      if (!isTool || state !== "approval-responded" || p.output !== undefined) return raw;
      if ((p.approval as { approved?: unknown } | null | undefined)?.approved === false) return raw;
      const toolName = type === "dynamic-tool"
        ? (typeof p.toolName === "string" ? p.toolName : "")
        : type.slice("tool-".length);
      if (toolNames.has(toolName)) return raw;
      rowChanged = true;
      return {
        ...p,
        state: "output-denied",
        approval: {
          ...((p.approval as Record<string, unknown> | null | undefined) ?? {}),
          reason: APPROVAL_TOOL_GONE,
        },
      };
    });
    if (!rowChanged) return row;
    changed = true;
    return { ...(row as Record<string, unknown>), parts: nextParts };
  });
  return changed ? next : history;
}

export async function getHistory(
  supabase: SupabaseClient | TurnStore,
  threadId: string,
  opts: GetHistoryOptions = {},
): Promise<Record<string, unknown>[]> {
  const store = toTurnStore(supabase);
  const maxMessages = Math.min(opts.maxMessages ?? 20, 100);
  const tokenBudget = opts.tokenBudget ?? 0;

  const { data, error } = await store.selectHistoryRows(threadId, opts.excludeIds ?? [], maxMessages);

  if (error) {
    // A transient read failure used to degrade SILENTLY to an empty thread —
    // the turn ran amnesiac (the agent answered with no memory) and nothing
    // recorded why. Record the failure through the seam, then rethrow so the
    // caller's error handling sees it: a turn without its history must fail
    // loudly, not quietly forget.
    console.error("getHistory error", error);
    const message = error.message || "history read failed";
    try {
      await writeFailure(store, {
        source: "http",
        kind: "history_read",
        message,
        threadId,
      });
    } catch (failErr) {
      console.error("getHistory failure-row write error", failErr);
    }
    throw new Error(`getHistory read failed: ${message}`);
  }

  type HistoryRow = { content: Record<string, unknown>; token_count: number | null };
  const rows: HistoryRow[] = budgetHistoryRows(
    ((data ?? []) as HistoryRow[]).reverse(),
    tokenBudget,
  );

  return rows.map((r) => r.content);
}
