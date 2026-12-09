import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: the persist read/update ride the TurnStore port (raw
// clients normalize to an admin-only wrap — the exact pre-fold authority).
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";
// K2 failure seam: a persist that silently dies leaves the chip approval-requested
// in the DB forever (the 2026-11-09 send-approval double-death: the app-side
// hasApprovedSendChip invariant was UNREACHABLE because no chip ever flipped).
// Surface it through the kernel's product_failures writer — the same seam
// message-store.getHistory uses for history-read failures.
import { writeFailure } from "./failure-store.ts";

/**
 * TASK-204 (AC-03): server-side glue for the AI SDK v7 tool-approval round
 * trip inside our server-authoritative-history architecture.
 *
 * The SDK's stock flow assumes the server rebuilds context from the CLIENT's
 * message list; we rebuild from the `interactions` table instead. So the
 * approval response — which only ever exists in the client payload — has to be
 * folded back into server history before the continuation turn runs:
 *
 *   1. collectApprovalResponses(uiMessages) — approval-responded chips carry
 *      { approval: { id, approved, reason? } }.
 *   2. isApprovalContinuation — the follow-up request the panel fires after
 *      addToolApprovalResponse has the assistant message LAST (no new user
 *      text); a normal send always ends with a user message.
 *   3. mergeApprovalResponses — rewrite the matching persisted chip (state
 *      approval-requested → approval-responded) in memory AND in the DB row,
 *      so convertToModelMessages then emits the trailing tool-approval-response
 *      the runtime's `toolApproval` callback matches against.
 *
 * K1 correction (2026-11-09, product_failures #925-#928): the match does NOT
 * read converted messages — ai@7 strips or reshapes tool-approval-response
 * parts for local (non-provider-executed) tools, so the converted feed carries
 * no usable (toolName, input). approvalsFromSideChannel walks the RAW request
 * messages instead (same current-turn boundary, approvalId-joined decisions,
 * canonical key order), and the gate matches against its keys. See the K1
 * block above approvalsFromSideChannel for the shape evidence.
 */

export interface ApprovalResponse {
  approvalId: string;
  toolCallId: string;
  approved: boolean;
  reason?: string;
}

type LooseMessage = { role?: string; parts?: unknown };

type LooseToolPart = {
  type?: string;
  state?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  approval?: { id?: string; approved?: boolean; reason?: string } | null;
};

/** Pull every approval decision out of the client's message list (assistant messages only). */
export function collectApprovalResponses(uiMessages: LooseMessage[]): ApprovalResponse[] {
  const out: ApprovalResponse[] = [];
  for (const m of uiMessages) {
    if (!m || m.role !== "assistant" || !Array.isArray(m.parts)) continue;
    for (const raw of m.parts as LooseToolPart[]) {
      const p = raw as LooseToolPart | null;
      if (
        p && typeof p === "object" && p.state === "approval-responded" &&
        p.approval && typeof p.approval.id === "string" &&
        typeof p.approval.approved === "boolean"
      ) {
        out.push({
          approvalId: p.approval.id,
          toolCallId: typeof p.toolCallId === "string" ? p.toolCallId : "",
          approved: p.approval.approved,
          ...(typeof p.approval.reason === "string" && p.approval.reason
            ? { reason: p.approval.reason }
            : {}),
        });
      }
    }
  }
  return out;
}

/**
 * An approval continuation is a request whose LAST message is an assistant
 * message (the one holding the responded chips). Normal sends always end with
 * the user's message.
 */
export function isApprovalContinuation(
  uiMessages: LooseMessage[],
  responses: ApprovalResponse[],
): boolean {
  if (responses.length === 0) return false;
  const last = uiMessages[uiMessages.length - 1];
  return !!last && last.role === "assistant";
}

// ── K1 (2026-11-09): the approvalId → (toolName, input) side-channel ─────────
//
// The gate's (toolName, input) decision match CANNOT read converted messages:
// ai@7's convertToModelMessages emits surviving tool-approval-response parts as
// {approvalId, approved, reason} with NO toolName/input, and drops them
// ENTIRELY for non-provider-executed tools (verified against ai@7.0.139 dist —
// same shapes the investigation pinned on 7.0.41). Scanning the converted feed
// (the pre-2026-11-09 behavior) therefore matched nothing and EVERY
// write-classified call re-blocked on a confirm_writes profile
// (product_failures #925-#928).
//
// The RAW UIMessage payload still carries the full identity: a chip is
// {type: "tool-<name>" | "dynamic-tool", toolCallId, toolName, input,
//  state: "approval-requested" | "approval-responded", approval: {id, …}}.
// Both fixes below work on that raw feed — never on converted messages, and
// never on replayed server history (trimHistoryForReplay truncates inputs at
// 1500 chars; the real #925 send body exceeds it, so history-derived inputs
// would still mismatch the model's re-issued full input).

/**
 * Deterministic JSON serialization: object keys sorted recursively, arrays in
 * order, undefined/function values dropped like JSON.stringify does. The model
 * re-issues an approved call with freshly generated JSON — key ORDER differs
 * from the approved chip's — so gate identity comparison must be
 * key-order-insensitive (the app canonicalizes with sorted-key JSON too; this
 * is the in-kernel equivalent so no hook is required).
 */
export function canonicalJsonStringify(value: unknown): string {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        out[k] = walk((v as Record<string, unknown>)[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value) ?? null);
}

/**
 * TASK-204 hardening (sticky approvals): the (toolName, input) identity an
 * approval decision matches on. The model re-issues an approved call with a
 * NEW toolCallId, so the match can never use the id — only this key. Inputs
 * are canonicalized (sorted keys) because the re-issued call's JSON key order
 * is free to differ from the approved chip's. Lives here (not run-agent-turn)
 * so the side-channel and the gate share ONE definition; run-agent-turn
 * re-exports it for back-compat.
 */
export function approvalMatchKey(toolName: string, input: unknown): string {
  return `${toolName}:${canonicalJsonStringify(input ?? {})}`;
}

/**
 * Resolve THIS turn's approval decisions into gate keys. The current-turn
 * boundary is the SAME rule the legacy scan applied (only messages after the
 * last genuine user message may auto-approve — sticky-approval hardening), but
 * walked over the RAW request messages, joined with the client's decisions by
 * approvalId:
 *
 *   - `uiMessages` — the request payload as sent by the panel (assistant-last
 *     on a continuation). Its chips carry {toolName, input, approval.id}
 *     UNtruncated (the request payload is never replay-trimmed).
 *   - `responses` — collectApprovalResponses' output (the decisions).
 *
 * A response whose chip (or whose chip's toolName) cannot be resolved in the
 * window is silently skipped — the caller logs that case; the gate then
 * re-blocks, which is the safe direction.
 */
export function approvalsFromSideChannel(
  uiMessages: LooseMessage[],
  responses: ApprovalResponse[],
): Map<string, boolean> {
  const out = new Map<string, boolean>();
  if (responses.length === 0) return out;
  const byId = new Map(responses.map((r) => [r.approvalId, r]));
  for (let i = uiMessages.length - 1; i >= 0; i--) {
    const m = uiMessages[i];
    if (!m) continue;
    if (m.role === "user") break; // last genuine user message = the boundary
    const parts = Array.isArray(m.parts) ? m.parts as LooseToolPart[] : [];
    for (const p of parts) {
      if (!p || typeof p !== "object") continue;
      const id = typeof p.approval?.id === "string" ? p.approval.id : undefined;
      if (!id || !byId.has(id)) continue;
      const toolName = typeof p.toolName === "string" ? p.toolName : "";
      if (!toolName) continue; // identity incomplete — cannot match a re-issued call
      out.set(approvalMatchKey(toolName, p.input ?? {}), byId.get(id)!.approved === true);
    }
  }
  return out;
}

/**
 * Fold the responses into history rows (records shaped like persisted
 * `interactions.content`: { role, content, parts, createdAt }). Idempotent — a
 * chip already in approval-responded state no longer matches, so re-sending an
 * old response is a no-op. Returns the input array untouched when nothing
 * matched.
 */
export function mergeApprovalResponses(
  history: Record<string, unknown>[],
  responses: ApprovalResponse[],
): Record<string, unknown>[] {
  if (responses.length === 0) return history;
  const byId = new Map(responses.map((r) => [r.approvalId, r]));

  return history.map((row) => {
    const parts = (row as { parts?: unknown }).parts;
    if (!Array.isArray(parts)) return row;

    let changed = false;
    const nextParts = parts.map((raw) => {
      const p = raw as LooseToolPart;
      const id = p?.approval?.id;
      if (p?.state === "approval-requested" && typeof id === "string" && byId.has(id)) {
        const r = byId.get(id)!;
        changed = true;
        return {
          ...p,
          state: "approval-responded",
          approval: {
            ...p.approval,
            approved: r.approved,
            ...(r.reason ? { reason: r.reason } : {}),
          },
        };
      }
      return raw;
    });

    return changed ? { ...row, parts: nextParts } : row;
  });
}

/** K2: what the caller needs to know about the persist — never thrown, always returned. */
export interface ApprovalPersistResult {
  /** Assistant rows actually flipped to approval-responded. */
  updatedRows: number;
  /** Set when the persist failed — the chip(s) stay approval-requested in the DB. */
  error?: string;
}

/**
 * Persist the responded state onto the thread's assistant row(s) carrying the
 * matching pending chip, so reload and later turns replay the decision. Best
 * effort: a failure here must not block the continuation (the in-memory merge
 * already covers the current turn) — but it is no longer SILENT (K2): the old
 * catch-and-console.error swallowed every DB error, so in production the chip
 * NEVER flipped, the stale card re-rendered forever after reload, and the
 * app-side hasApprovedSendChip send-approval invariant was unreachable. A
 * failed persist now (a) returns the outcome, (b) writes a product_failures
 * row through the kernel's failure seam, and (c) checks updateInteractionRow's
 * error result (a PostgREST rejection does not throw).
 */
export async function persistApprovalResponses(
  admin: SupabaseClient | TurnStore,
  threadId: string,
  responses: ApprovalResponse[],
): Promise<ApprovalPersistResult> {
  if (responses.length === 0) return { updatedRows: 0 };
  const store = toTurnStore(admin);
  let updatedRows = 0;
  try {
    // Turn stores report IN-CHANNEL (never throw): a read failure here used
    // to flatten to {updatedRows: 0} with no error — bypassing all three K2
    // reporting legs and leaving the chips approval-requested with zero
    // telemetry (verify pass, 2026-11-14). Route it into the failure path.
    const { data, error: readErr } = await store.selectRecentAssistantRows(threadId, 5);
    if (readErr) {
      throw new Error(`selectRecentAssistantRows failed: ${readErr.message}`);
    }

    for (const row of (data ?? []) as Array<{ id: number; content: Record<string, unknown> }>) {
      const merged = mergeApprovalResponses([row.content], responses)[0];
      if (merged !== row.content) {
        const { error } = await store.updateInteractionRow(row.id, { content: merged });
        if (error) {
          throw new Error(`updateInteractionRow(${row.id}) failed: ${error.message}`);
        }
        updatedRows++;
      }
    }
    return { updatedRows };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      "persistApprovalResponses failed — chip(s) stay approval-requested in the DB; continuation proceeds on the in-memory merge only",
      err,
    );
    try {
      await writeFailure(store, {
        source: "http",
        kind: "approval_persist_failed",
        severity: "high",
        message,
        threadId,
        details: {
          approval_ids: responses.map((r) => r.approvalId),
          rows_updated_before_error: updatedRows,
        },
      });
    } catch (failErr) {
      console.error("persistApprovalResponses failure-row write error", failErr);
    }
    return { updatedRows, error: message };
  }
}
