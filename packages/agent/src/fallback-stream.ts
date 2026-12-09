/**
 * TASK-205 (AC-04): transparent model-fallback composition for the main turn.
 *
 * streamText starts returning parts the moment the provider responds, so a
 * provider that 5xx'd at connection time surfaces as an `error` part BEFORE
 * any content part exists. composeWithFallback pipes the primary UI stream and,
 * exactly in that pre-content window, swaps in a fallback stream instead of the
 * error — the user sees a normal answer from the fallback model. Once ANY
 * content part (text delta, tool part, …) has been forwarded, a later error is
 * passed through untouched: swapping mid-answer would stitch two models'
 * half-replies into one Frankenstein message, so the honest banner wins.
 *
 * The UIMessage stream protocol starts with a single `start` part (message id)
 * and ends with `finish`. The fallback emits its own `start`; when the primary
 * already forwarded one, the fallback's is dropped so the client keeps a single
 * message frame.
 */

export type UiStreamPart = { type: string; [key: string]: unknown };

/**
 * 0.4.7 (loop-guard repeat-blocks, product_failures rows 969..1269): six of
 * seven loop_guard trips followed a streamText AI_RetryError (a z.ai 429
 * storm) 21-62s earlier in the same thread — the pre-content fallback swap
 * re-plans the turn with the SAME replayed message history and the SAME
 * per-turn loop guard, and the model then re-issued reads whose results were
 * already in that history. The fallback turn therefore runs with one extra
 * system-prompt paragraph: a prior attempt may already have issued tool
 * calls, so no (tool, args) pair already in the message history may be
 * re-issued.
 */
export const FALLBACK_REPEAT_CAUTION =
  `\n\n[System note: a prior model attempt for this turn failed and this reply comes from the fallback model. A prior attempt may already have issued tool calls — do NOT repeat any (tool, arguments) pair already present in the message history; its result is already available above. Re-issuing an identical call is counted and blocked by the loop guard.]`;

/** Append {@link FALLBACK_REPEAT_CAUTION} to a resolved system prompt. */
export function withFallbackRepeatCaution(systemPrompt: string): string {
  return systemPrompt + FALLBACK_REPEAT_CAUTION;
}

export function composeWithFallback(
  primary: ReadableStream<UiStreamPart>,
  startFallback: () => ReadableStream<UiStreamPart>,
): ReadableStream<UiStreamPart> {
  // Lock both streams via readers held OUTSIDE start() so cancel() can tear
  // them down — cancelling the locked stream itself throws
  // "Cannot cancel a locked ReadableStream" and wedges the request teardown
  // (observed live 2026-08-31: an errored turn hung until the runtime killed
  // the worker → WORKER_RESOURCE_LIMIT instead of the honest error).
  const reader = primary.getReader();
  let fallbackReader: ReadableStreamDefaultReader<UiStreamPart> | null = null;
  let cancelled = false;

  return new ReadableStream<UiStreamPart>({
    async start(controller) {
      const errorPart = (err: unknown): UiStreamPart => ({
        type: "error",
        errorText: err instanceof Error ? err.message : String(err),
      });
      // Late enqueues after cancel() must be no-ops, never throws.
      const safeEnqueue = (part: UiStreamPart) => {
        if (cancelled) return;
        try {
          controller.enqueue(part);
        } catch {
          // Controller already closed via cancel(); nothing to do.
        }
      };

      let forwardedStart = false;
      let sawContent = false;
      let swapped = false;

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          if (!value || typeof value.type !== "string") continue;

          if (value.type === "start") {
            if (!forwardedStart) {
              forwardedStart = true;
              safeEnqueue(value);
            }
            continue;
          }

          if (value.type === "error") {
            if (!sawContent && !swapped) {
              // Pre-content failure: replace the error with the fallback turn.
              swapped = true;
              break;
            }
            sawContent = true;
            safeEnqueue(value);
            continue;
          }

          sawContent = true;
          safeEnqueue(value);
        }
      } catch (err) {
        // The primary stream itself crashed. Pre-content → fall back;
        // mid-content → surface an honest error (the reply is already partial).
        if (cancelled) {
          // Torn down — do not spin up a fallback for a dead request.
        } else if (!sawContent && !swapped) {
          swapped = true;
        } else {
          safeEnqueue(errorPart(err));
        }
      }

      if (swapped && !cancelled) {
        try {
          fallbackReader = startFallback().getReader();
          for (;;) {
            const { done, value } = await fallbackReader.read();
            if (done || cancelled) break;
            if (!value || typeof value.type !== "string") continue;
            if (value.type === "start" && forwardedStart) continue;
            safeEnqueue(value);
          }
        } catch (err) {
          // The fallback failed too — now the user gets the honest error.
          safeEnqueue(errorPart(err));
        }
      }

      try {
        controller.close();
      } catch {
        // Controller already closed via cancel(); nothing to do.
      }
    },
    cancel(reason) {
      cancelled = true;
      const ops: Promise<unknown>[] = [reader.cancel(reason).catch(() => {})];
      if (fallbackReader) ops.push(fallbackReader.cancel(reason).catch(() => {}));
      return Promise.all(ops).then(() => undefined);
    },
  });
}
