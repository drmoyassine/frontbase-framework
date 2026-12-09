/**
 * DEC-115 (kernel 0.3.0): the approval-gate DECISION core, extracted pure so
 * the seam is unit-testable and there is ONE definition (the K1 lesson — the
 * gate and its tests must share code, not parallel implementations).
 *
 * Resolution order per call:
 *   1. A consumer-registered predicate (configureApprovalGate in
 *      kernel/consumer-config.ts) armed this turn and its prepared per-turn
 *      predicate returns a verdict — that verdict is the SOLE signal:
 *      `false` executes even write-classified tools (mode "off"), `true`
 *      cards even read-only tools (mode "always").
 *   2. The predicate threw, or the per-turn prepare failed → static
 *      write-classification (write-classified cards, everything else
 *      passes). Fail-closed: a broken config read can only make the gate
 *      MORE restrictive, never less — and a read tool is never carded by
 *      fallback (carding reads was never the static semantic).
 *   3. No predicate registered at all → exactly the 0.2.x behavior (static
 *      write-classification).
 *
 * The kernel stays domain-free: it asks "does this call need a card?" and
 * records WHICH signal decided (the [approval-gate] verdict log). What an
 * institution is, which tools have Smart policies — all consumer-side.
 */

/** Turn-scoped context handed to the consumer's prepare + per-call predicate. */
export interface ApprovalGateTurnCtx {
  profileId: string | null;
  threadId: string;
  contactId: number;
  authUserId: string;
  channel: string;
}

/** One tool call presented to the gate, pre-execution. */
export interface ApprovalGateCall {
  toolName: string;
  /** Raw (zod-parsed) tool input, pre-execution. */
  input: unknown;
  ctx: ApprovalGateTurnCtx;
}

/**
 * Per-call predicate produced by the consumer's per-turn prepare. MUST be
 * synchronous and cheap — anything async (DB reads for profile approval
 * modes) belongs in the prepare, which runs once per turn.
 */
export type NeedsCard = (call: ApprovalGateCall) => boolean;

/**
 * Called ONCE per armed turn, before streamText — async allowed. Returning
 * null (or throwing) degrades the turn to static write-classification; the
 * gate itself stays armed (a broken config read must not ungate writes).
 */
export type PrepareNeedsCard = (
  ctx: ApprovalGateTurnCtx,
) => Promise<NeedsCard | null> | NeedsCard | null;

/** Which signal decided the gate. Carries into the [approval-gate] log. */
export type ApprovalGateSignal =
  | "predicate"
  | "predicate-error"
  | "write-classified";

export type ApprovalGateDecision =
  | { kind: "card"; signal: ApprovalGateSignal; error?: string }
  | { kind: "not-applicable"; signal: ApprovalGateSignal; error?: string };

export interface DecideApprovalGateInput {
  /** Per-turn predicate; null when unprepared (prepare threw or returned null). */
  needsCard: NeedsCard | null;
  /** Whether the consumer registered a predicate at all (configureApprovalGate). */
  predicateArmed: boolean;
  /** Static tool-meta write classification for this tool (the 0.2.x signal). */
  writeClassified: boolean;
  call: ApprovalGateCall;
}

export function decideApprovalGate(
  input: DecideApprovalGateInput,
): ApprovalGateDecision {
  const staticDecision = (): ApprovalGateDecision =>
    input.writeClassified
      ? { kind: "card", signal: "write-classified" }
      : { kind: "not-applicable", signal: "write-classified" };

  const errorDecision = (error: string): ApprovalGateDecision =>
    input.writeClassified
      ? { kind: "card", signal: "predicate-error", error }
      : { kind: "not-applicable", signal: "predicate-error", error };

  if (!input.predicateArmed) return staticDecision();
  if (!input.needsCard) return staticDecision();

  let verdict: unknown;
  try {
    verdict = input.needsCard(input.call);
  } catch (e) {
    return errorDecision(e instanceof Error ? e.message : String(e));
  }
  // STRICT boolean discrimination (review hardening, 2026-11-10): a deliberate
  // mode-off is exactly `false`; anything else — undefined from a missed
  // return, a mis-typed async predicate's Promise, 0, NaN — is a consumer bug
  // the gate must NOT honor as "execute". Fail-closed to the static signal.
  if (verdict === true) return { kind: "card", signal: "predicate" };
  if (verdict === false) return { kind: "not-applicable", signal: "predicate" };
  return errorDecision(
    `non-boolean predicate verdict: ${verdict === null ? "null" : typeof verdict}`,
  );
}
