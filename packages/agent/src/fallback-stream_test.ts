// Unit tests for TASK-205 composeWithFallback — synthetic UI part streams, no
// provider involved. Exercises every swap/no-swap branch of the composer.
// Run: node scripts/run-deno.mjs test --allow-all --no-check supabase/functions/_shared/fallback-stream_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  composeWithFallback,
  FALLBACK_REPEAT_CAUTION,
  withFallbackRepeatCaution,
  type UiStreamPart,
} from "./fallback-stream.ts";

function streamOf(parts: UiStreamPart[]): ReadableStream<UiStreamPart> {
  return new ReadableStream<UiStreamPart>({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });
}

function erroringStream(err: unknown): ReadableStream<UiStreamPart> {
  return new ReadableStream<UiStreamPart>({
    start(c) {
      c.error(err);
    },
  });
}

async function collect(s: ReadableStream<UiStreamPart>): Promise<UiStreamPart[]> {
  const out: UiStreamPart[] = [];
  for await (const p of s) out.push(p);
  return out;
}

Deno.test("fallback: healthy primary passes through untouched (fallback never started)", async () => {
  let fallbackStarted = false;
  const parts = await collect(composeWithFallback(
    streamOf([{ type: "start", messageId: "m1" }, { type: "text-delta", delta: "hi" }, { type: "finish" }]),
    () => {
      fallbackStarted = true;
      return streamOf([{ type: "start", messageId: "fb" }]);
    },
  ));
  assertEquals(parts, [
    { type: "start", messageId: "m1" },
    { type: "text-delta", delta: "hi" },
    { type: "finish" },
  ]);
  assert(!fallbackStarted, "fallback must not start when the primary is healthy");
});

Deno.test("fallback: pre-content error swaps to the fallback; duplicate start dropped", async () => {
  const parts = await collect(composeWithFallback(
    streamOf([{ type: "start", messageId: "m1" }, { type: "error", errorText: "provider 503" }]),
    () =>
      streamOf([
        { type: "start", messageId: "fb" }, // must be dropped: primary already sent start
        { type: "text-delta", delta: "from fallback" },
        { type: "finish" },
      ]),
  ));
  assertEquals(parts, [
    { type: "start", messageId: "m1" },
    { type: "text-delta", delta: "from fallback" },
    { type: "finish" },
  ]);
  assertEquals(parts.filter((p) => p.type === "start").length, 1, "exactly one start part");
});

Deno.test("fallback: pre-content error when primary never sent start keeps fallback's start", async () => {
  const parts = await collect(composeWithFallback(
    streamOf([{ type: "error", errorText: "connect refused" }]),
    () => streamOf([{ type: "start", messageId: "fb" }, { type: "finish" }]),
  ));
  assertEquals(parts, [{ type: "start", messageId: "fb" }, { type: "finish" }]);
});

Deno.test("fallback: post-content error is forwarded honestly (no Frankenstein swap)", async () => {
  let fallbackStarted = false;
  const parts = await collect(composeWithFallback(
    streamOf([
      { type: "start", messageId: "m1" },
      { type: "text-delta", delta: "half an ans" },
      { type: "error", errorText: "mid-stream 500" },
    ]),
    () => {
      fallbackStarted = true;
      return streamOf([]);
    },
  ));
  assertEquals(parts, [
    { type: "start", messageId: "m1" },
    { type: "text-delta", delta: "half an ans" },
    { type: "error", errorText: "mid-stream 500" },
  ]);
  assert(!fallbackStarted, "never swap after content was forwarded");
});

Deno.test("fallback: primary stream crash pre-content swaps; post-content surfaces error", async () => {
  // Pre-content crash → swap.
  const swapped = await collect(composeWithFallback(
    erroringStream(new Error("socket hang up")),
    () => streamOf([{ type: "text-delta", delta: "fb" }]),
  ));
  assertEquals(swapped, [{ type: "text-delta", delta: "fb" }]);

  // Crash after content already FORWARDED → error part. NB: the source must be
  // pull-based — controller.error() RESETS the queue per the streams spec, so an
  // enqueue-then-error stream delivers nothing and models a pre-content failure.
  // Content only counts once the composer has actually forwarded it.
  let fallbackStarted = false;
  let pull = 0;
  const crashedLate = await collect(composeWithFallback(
    new ReadableStream<UiStreamPart>({
      pull(c) {
        pull++;
        if (pull === 1) c.enqueue({ type: "start", messageId: "m1" });
        else if (pull === 2) c.enqueue({ type: "text-delta", delta: "partial" });
        else c.error(new Error("late crash"));
      },
    }),
    () => {
      fallbackStarted = true;
      return streamOf([]);
    },
  ));
  assertEquals(crashedLate, [
    { type: "start", messageId: "m1" },
    { type: "text-delta", delta: "partial" },
    { type: "error", errorText: "late crash" },
  ]);
  assert(!fallbackStarted);
});

Deno.test("fallback: fallback stream ALSO failing surfaces an honest error part", async () => {
  const parts = await collect(composeWithFallback(
    streamOf([{ type: "error", errorText: "primary down" }]),
    () => erroringStream(new Error("fallback down too")),
  ));
  const err = parts.filter((p) => p.type === "error");
  assertEquals(err.length, 1);
  assertEquals((err[0] as { errorText?: string }).errorText, "fallback down too");
});

// Regression (2026-08-31 live incident): cancel() used to call
// primary.cancel() on the LOCKED stream — "Cannot cancel a locked
// ReadableStream" — wedging the request teardown until the runtime killed the
// worker (WORKER_RESOURCE_LIMIT). Cancel must tear down via the readers,
// resolve cleanly, and suppress the swap + late enqueues.
Deno.test("fallback: cancel resolves cleanly, cancels the primary, and never throws", async () => {
  let primaryCancelled = false;
  let fallbackStarted = false;
  // Primary that emits `start` then stalls forever (a pending provider).
  const stalledPrimary = new ReadableStream<UiStreamPart>({
    start(c) {
      c.enqueue({ type: "start", messageId: "m1" });
    },
    cancel() {
      primaryCancelled = true;
    },
  });

  const composed = composeWithFallback(stalledPrimary, () => {
    fallbackStarted = true;
    return streamOf([{ type: "text-delta", delta: "fb" }]);
  });

  const reader = composed.getReader();
  const first = await reader.read(); // the forwarded start
  assertEquals((first.value as UiStreamPart).type, "start");

  // Tearing down mid-turn must resolve — previously our internal cancel()
  // called primary.cancel() on the locked stream and threw, wedging the
  // request. (The consumer-side cancel goes through the reader, as the
  // framework does.)
  await reader.cancel("client gone");
  assert(primaryCancelled, "primary source must be cancelled through its reader");
  assert(!fallbackStarted, "cancel must not spin up a fallback");

  // Enqueues after cancel are suppressed: the stalled source can never leak a
  // part into a dead controller.
  const after = await reader.read();
  assertEquals(after.done, true);
});

Deno.test("fallback: cancel mid-FALLBACK also cancels the fallback source", async () => {
  let fallbackCancelled = false;
  const primary = streamOf([{ type: "error", errorText: "primary down" }]);
  // Fallback emits one part then stalls — reader still held when cancel fires.
  const stalledFallback = new ReadableStream<UiStreamPart>({
    start(c) {
      c.enqueue({ type: "text-delta", delta: "partial" });
      // never closes
    },
    cancel() {
      fallbackCancelled = true;
    },
  });

  const composed = composeWithFallback(primary, () => stalledFallback);
  const reader = composed.getReader();
  const first = await reader.read(); // the swapped-in fallback delta
  assertEquals((first.value as UiStreamPart).type, "text-delta");
  await reader.cancel("deadline");
  assert(fallbackCancelled, "fallback source must be cancelled through its reader");
  const after = await reader.read();
  assertEquals(after.done, true);
});

// ── 0.4.7: fallback system-prompt repeat caution ─────────────────────────────
// (loop-guard repeat-blocks, rows 969..1269: six of seven trips followed a
// streamText 429 in the same thread — the fallback re-plans with the same
// history and the same per-turn guard, so it must be told not to re-issue a
// (tool, args) pair the history already carries.)

Deno.test("fallback caution: appended verbatim after the prompt, names the repeat rule", () => {
  const prompt = "You are the assistant. Answer helpfully.";
  const out = withFallbackRepeatCaution(prompt);
  assert(out.startsWith(prompt), "the resolved prompt passes through unchanged as the prefix");
  assertEquals(out.slice(prompt.length), FALLBACK_REPEAT_CAUTION, "exactly the caution is appended, nothing else");
  assertStringIncludes(out, "do NOT repeat any (tool, arguments) pair");
  assertStringIncludes(out, "already present in the message history");
  assertStringIncludes(out, "loop guard");
});

// Regression (2026-08-31, live): the composed part stream was handed to
// `new Response(...)` directly — part OBJECTS, not bytes — so the client got
// an empty 200 with no content-type. The composed stream must go through the
// SDK's SSE serializer (createUIMessageStreamResponse), which also stamps the
// v1 protocol header the client transport requires.
Deno.test("fallback: the composed stream survives the WIRE (SSE bytes, v1 header)", async () => {
  const { createUIMessageStreamResponse } = await import("ai");
  const composed = composeWithFallback(
    streamOf([{ type: "error", errorText: "primary down" }]),
    () =>
      streamOf([
        { type: "start", messageId: "fb" },
        { type: "text-delta", id: "fb", delta: "from the fallback" },
        { type: "finish" },
      ]),
  );
  const res = createUIMessageStreamResponse({
    stream: composed as unknown as Parameters<typeof createUIMessageStreamResponse>[0]["stream"],
  });
  assertEquals(res.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  const text = await res.text();
  assertStringIncludes(text, "from the fallback");
  // Exactly one start on the wire (the primary never sent one; the fallback's is kept).
  assertEquals((text.match(/"type":"start"/g) ?? []).length, 1);
});
