// Loop guard for the agent toolset (DEC-081, product_failures #114/#115).
//
// A model can settle into calling the SAME tool with the SAME arguments over
// and over — when every such call succeeds (e.g. an argument-less schema
// tool), no error path ever fires and the loop only ends at the step cap.
// createLoopGuard() wraps each tool's execute: after `maxIdenticalCalls`
// (default 3) identical calls in one turn, further identical calls are blocked
// with a corrective, error-guarded message. The onFailure hook fires exactly
// ONCE per tripped (tool, args) pair so the loop is visible in
// product_failures without row spam.
//
// 0.4.7 (loop-guard repeat-blocks, product_failures rows 969..1269): the
// block at n=4 was doing its job, but the engine gave the model ZERO exit
// guidance until then — three identical executions were always burned first
// (repeat-on-empty-result reads, and identical retries after a deterministic
// tool refusal). Two earlier exits were added, both inside this module:
//
// - n==2 nudge: the SECOND identical call still executes, but its successful
//   result carries a `notice` field telling the model to vary the
//   filters/paging or conclude "no data", since identical retries are blocked
//   after the cap. The notice rides the RESULT (not an error) so a healthy
//   second call stays a success.
// - deterministic-error no-retry: when the previous execution of a key
//   RESOLVED to an `{ error: ... }` object (a validation/scope refusal — the
//   row-1256 shape), the identical re-issue is blocked with the corrective
//   message instead of re-executing. Deterministic refusals never succeed on
//   retry. A THROWN execution does not arm this — transient failures surface
//   as throws/tool-errors upstream and keep the full attempt budget.
//
// Extracted verbatim from buildToolset() in agent-profile.ts so it is unit
// testable in isolation (TASK-208). Behavior-identical to the inline block it
// replaced; buildToolset() delegates here.

import { withErrorGuard } from "./toolset-registry.ts";

/**
 * Notice attached (as a `notice` field) to the result of the SECOND identical
 * call of a (tool, args) key. Exported so tests assert the exact text.
 */
export const REPEAT_CALL_NOTICE =
  "system notice: this is the 2nd identical call (same tool + same arguments) this turn. If the result was empty or unhelpful, do NOT repeat it unchanged — vary the filters or paging (offset, after/before, channel, limit) or conclude there is no data.";

/** Options for {@link createLoopGuard}. */
export interface LoopGuardOptions {
  /**
   * How many identical (tool, args) calls are allowed before further ones are
   * blocked. Default 3 (DEC-081).
   */
  maxIdenticalCalls?: number;
  /**
   * Fire-and-forget failure-capture hook (agent-runtime persists these to
   * public.product_failures). Invoked EXACTLY once per tripped (tool, args)
   * key. Must never throw — wrapped defensively anyway, same as buildToolset's
   * other capture paths.
   */
  onFailure?: (info: { toolName: string; args: Record<string, unknown>; error: string }) => void;
}

export interface LoopGuard {
  /**
   * Wrap one tool's execute with repeat detection. The guard keys on
   * `${toolName}:${JSON.stringify(args ?? {})}`; non-identical arguments (or a
   * different tool) get independent counters and are never blocked by each
   * other.
   */
  wrapExecute<A extends Record<string, unknown>, R>(
    toolName: string,
    execute: (args: A) => Promise<R>,
  ): (args: A) => Promise<unknown>;
  /** Snapshot of identical-call counts per (tool, args) key (tests/diagnostics). */
  callCounts(): ReadonlyMap<string, number>;
  /** Keys that have been blocked at least once (tests/diagnostics). */
  trippedKeys(): ReadonlySet<string>;
}

/**
 * Build a per-turn loop guard. Pure: no env reads, no I/O, no clocks — the
 * only state is the call-count map, which is hard-capped (the oldest key is
 * evicted above 200 distinct keys; a turn is step-capped anyway, this only
 * guards pathological maps if the cap is ever raised).
 */
export function createLoopGuard(opts: LoopGuardOptions = {}): LoopGuard {
  const maxIdenticalCalls = opts.maxIdenticalCalls ?? 3;
  const onFailure = opts.onFailure;
  const callCounts = new Map<string, number>();
  const trippedKeys = new Set<string>();
  // Keys whose last EXECUTION resolved to an `{ error: ... }` object — the
  // deterministic-refusal arm (0.4.7). Sticky: once an execution of a key
  // errored, further identical calls are blocked without re-executing.
  const erroredKeys = new Set<string>();
  const argKey = (args: unknown): string => {
    try {
      return JSON.stringify(args ?? {}) ?? "{}";
    } catch {
      return "<unserializable>";
    }
  };
  const isErroredResult = (v: unknown): boolean =>
    typeof v === "object" && v !== null && !Array.isArray(v) &&
    "error" in v && Boolean((v as { error: unknown }).error);
  const ordinal = (m: number): string => {
    const suffixes = ["th", "st", "nd", "rd"];
    const v = m % 100;
    return `${m}${suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]}`;
  };
  const repeatNotice =
    `${REPEAT_CALL_NOTICE} Identical retries are blocked after the ${ordinal(maxIdenticalCalls)} identical call.`;
  // Attach the n==2 notice WITHOUT mangling the payload: plain-object results
  // gain one additive `notice` key (a tool's own `notice` field is never
  // clobbered); any other shape (string, array, null, primitive) passes
  // through untouched — wrapping it would change the result's contract.
  const withRepeatNotice = (result: unknown): unknown => {
    if (typeof result !== "object" || result === null || Array.isArray(result)) return result;
    const record = result as Record<string, unknown>;
    if ("notice" in record) return result;
    return { ...record, notice: repeatNotice };
  };
  return {
    wrapExecute(toolName, execute) {
      return async (args) => {
        // Hard bound on tracker size — a turn is step-capped anyway; this only
        // guards pathological maps if the cap is ever raised. Evict ONLY the
        // oldest entry (Map preserves insertion order): a wholesale clear()
        // reset EVERY counter at once, so interleaving ~201 distinct-argument
        // calls could evade the identical-call cap indefinitely.
        if (callCounts.size > 200) {
          const oldest = callCounts.keys().next().value;
          if (oldest !== undefined) callCounts.delete(oldest);
        }
        const key = `${toolName}:${argKey(args)}`;
        const n = (callCounts.get(key) ?? 0) + 1;
        callCounts.set(key, n);
        const captureOnce = (error: string) => {
          if (trippedKeys.has(key)) return;
          trippedKeys.add(key);
          if (onFailure) {
            try {
              onFailure({
                toolName,
                args: (args ?? {}) as Record<string, unknown>,
                error,
              });
            } catch {
              // capture hook must never break the tool response
            }
          }
        };
        if (n > maxIdenticalCalls) {
          captureOnce(`loop_guard: blocked repeated identical call (n=${n})`);
          return {
            error: withErrorGuard(
              toolName,
              `loop guard: this exact call (same tool + same arguments) has now been made ${n} times this turn and will not run again. Stop repeating it. Answer from the results you already have, or make a DIFFERENT call — if you meant to fetch actual records, use the data tool for that table (e.g. get_contacts, list_applications); get_table_schema only returns column metadata.`,
            ),
          };
        }
        // Deterministic-error no-retry (0.4.7): a previous execution of this
        // exact key already returned an error result — re-running it with the
        // SAME arguments cannot fix a validation/scope refusal, so block the
        // re-issue instead of burning the attempt.
        if (erroredKeys.has(key)) {
          captureOnce(`loop_guard: blocked identical retry after an error result (n=${n})`);
          return {
            error: withErrorGuard(
              toolName,
              `loop guard: the previous identical call (same tool + same arguments) already returned an error this turn and will not be retried — this kind of error never succeeds on an identical retry. Address the error in that result (fix the ids or arguments it named), make a DIFFERENT call, or answer from the results you already have.`,
            ),
          };
        }
        const result = await execute(args);
        if (isErroredResult(result)) {
          erroredKeys.add(key);
          return result;
        }
        // n==2 nudge (0.4.7): the second identical call still runs, but its
        // successful result carries the vary-or-conclude notice.
        if (n === 2) return withRepeatNotice(result);
        return result;
      };
    },
    callCounts: () => callCounts,
    trippedKeys: () => trippedKeys,
  };
}
