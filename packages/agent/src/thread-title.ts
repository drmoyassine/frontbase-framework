import { streamText, stepCountIs } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fireAndForget } from "./fire-and-forget.ts";
// DEC-101 stage 1: the thread patch rides the TurnStore port (raw clients
// normalize to an admin-only wrap — same authority, same chain).
import { toTurnStore, type TurnStore } from "./backends/supabase/turn-store.ts";

/**
 * Cut a string by CODE POINT, not UTF-16 unit: slice(0, 80)/substring(0, 80)
 * can split a surrogate pair in half, and a lone half-surrogate makes the
 * PostgREST row write fail (invalid UTF-8 on the wire) — the title patch dies
 * with a 400 and the thread keeps its fallback forever.
 *
 * The two characters a row cannot hold at all are dropped on the way: NUL and
 * a lone half of a surrogate pair that was already in the text.
 */
export function truncateByCodePoints(text: string, maxCodePoints: number): string {
  const points = Array.from(text);
  const kept: string[] = [];
  for (const point of points) {
    if (kept.length >= maxCodePoints) break;
    const code = point.codePointAt(0) ?? 0;
    if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) continue;
    kept.push(point);
  }
  // Untouched text comes back as the same string (no re-encoding).
  return kept.length === points.length && kept.every((p, i) => p === points[i]) ? text : kept.join("");
}

/**
 * TASK-214 (AC-12): LLM title on the thread's first completed exchange. The
 * insert path already set a first-80-chars fallback title; this rewrites it
 * with a tiny same-model call. Any failure keeps the fallback. Fire-and-forget
 * (host-agnostic per DEC-093).
 *
 * The CALLER gates this on "this turn gave the thread its title" — the turn
 * created the thread, or the touched row still has none. Later turns and
 * user renames are left alone (a thread gets exactly ONE LLM title).
 *
 * `replaces` makes that hold inside the first turn too. The model call takes
 * seconds; a user who renames the thread meanwhile used to be overwritten by
 * an unconditional patch. With `replaces` (the fallback title this turn
 * planted) the patch lands only while the row still carries that fallback: a
 * rename in the meantime survives, and a second title call changes nothing.
 *
 * `onlyIfUntitled` is for the one case that has no value to compare with: the
 * turn found the thread untitled, but its own fallback write failed. The patch
 * then lands only while the row still has no title at all — never over a
 * rename. `replaces` wins when both are given.
 */
export function generateThreadTitle(
  admin: SupabaseClient | TurnStore,
  deps: {
    model: Parameters<typeof streamText>[0]["model"];
    threadId: string;
    lastUserText: string;
    assistantText: string;
    /** The title the patch may overwrite. Omit for an unconditional patch. */
    replaces?: string;
    /** Patch only while the thread has no title at all. */
    onlyIfUntitled?: boolean;
  },
): void {
  const store = toTurnStore(admin);
  fireAndForget(
    (async () => {
      try {
        const titleResult = streamText({
          model: deps.model,
          system:
            "You write short chat-thread titles. Reply with ONLY a concise 3-6 word title (max 60 characters) summarizing the user's request. No quotes, no trailing punctuation, no explanation.",
          prompt: `User message: ${deps.lastUserText.slice(0, 1200)}\n\nAssistant reply: ${deps.assistantText.slice(0, 1200)}`,
          maxOutputTokens: 32,
          stopWhen: stepCountIs(1),
          maxRetries: 0,
        });
        // Cut first, then test: a reply made only of characters a row cannot
        // hold would otherwise patch the title to the empty string.
        const title = truncateByCodePoints(
          ((await titleResult.text) || "").trim()
            .replace(/^["'`]+/, "").replace(/["'`]+$/, ""),
          80,
        );
        if (title) {
          const patch = await store.patchThread(
            deps.threadId,
            { title },
            deps.replaces === undefined && deps.onlyIfUntitled ? "title" : undefined,
            deps.replaces !== undefined ? { title: deps.replaces } : undefined,
          );
          // A guarded patch that matched nothing is the normal outcome of a
          // rename racing it; an error is worth a line in the log.
          if (patch.error) console.error("thread title patch error (keeping the current title)", patch.error);
        }
      } catch (err) {
        console.error("title generation error (keeping fallback title)", err);
      }
    })(),
    "thread title generation",
  );
}
