// Unit tests for TASK-202 per-user turn budgets — pure decision matrix only
// (fetchTurnUsage / enforceTurnBudget need a DB client and are exercised by the
// friendly-429 acceptance test against the deployed function).
// Run: node scripts/run-deno.mjs test --allow-all --no-check supabase/functions/_shared/turn-budget_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { attachStreamWatchdog, evaluateTurnBudget, TURN_WINDOW_HOURS } from "./turn-budget.ts";

Deno.test("budget: both limits null → always allowed", () => {
  assertEquals(evaluateTurnBudget({ dailyTurnLimit: null, dailyTokenLimit: null }, { turns: 999, totalTokens: 10_000_000 }), { allowed: true });
});

Deno.test("budget: under both limits → allowed", () => {
  assertEquals(
    evaluateTurnBudget({ dailyTurnLimit: 10, dailyTokenLimit: 5_000 }, { turns: 9, totalTokens: 4_999 }),
    { allowed: true },
  );
});

Deno.test("budget: turns >= limit → blocked (kind turns, friendly message)", () => {
  const v = evaluateTurnBudget({ dailyTurnLimit: 10, dailyTokenLimit: null }, { turns: 10, totalTokens: 0 });
  assert(!v.allowed);
  assertEquals(v.kind, "turns");
  assertEquals(v.limit, 10);
  assertStringIncludes(v.error, "maximum of 10 messages");
  assertStringIncludes(v.error, "24 hours");
});

Deno.test("budget: singular message when limit is 1", () => {
  const v = evaluateTurnBudget({ dailyTurnLimit: 1, dailyTokenLimit: null }, { turns: 1, totalTokens: 0 });
  assert(!v.allowed);
  assertStringIncludes(v.error, "maximum of 1 message to this assistant");
});

Deno.test("budget: totalTokens >= limit → blocked (kind tokens)", () => {
  const v = evaluateTurnBudget({ dailyTurnLimit: null, dailyTokenLimit: 5_000 }, { turns: 1, totalTokens: 5_000 });
  assert(!v.allowed);
  assertEquals(v.kind, "tokens");
  assertEquals(v.limit, 5_000);
  assertStringIncludes(v.error, "token budget");
});

Deno.test("budget: turn check wins when both limits are hit", () => {
  const v = evaluateTurnBudget({ dailyTurnLimit: 3, dailyTokenLimit: 5_000 }, { turns: 3, totalTokens: 9_999 });
  assert(!v.allowed);
  assertEquals(v.kind, "turns", "turn cap is the cheaper, clearer message");
});

Deno.test("budget: usage exactly one below limit → allowed (next turn consumes it)", () => {
  assertEquals(
    evaluateTurnBudget({ dailyTurnLimit: 5, dailyTokenLimit: 1_000 }, { turns: 4, totalTokens: 999 }),
    { allowed: true },
  );
});

Deno.test("budget: window constant is the rolling 24h the messages advertise", () => {
  assertEquals(TURN_WINDOW_HOURS, 24);
});

// ── Stream watchdog (TASK-231 phase 1): heartbeat + TTFT ───────────────────

const enc = new TextEncoder();
const dec = new TextDecoder();

function watchdogSource(chunks: string[], delayMs: (i: number) => number = () => 0): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      await new Promise((r) => setTimeout(r, delayMs(i)));
      controller.enqueue(enc.encode(chunks[i]));
      i++;
    },
  });
}

async function collectWatched(stream: ReadableStream<Uint8Array>): Promise<string> {
  const out: string[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.push(dec.decode(value));
  }
  return out.join("");
}

Deno.test("watchdog: chunks pass through unchanged", async () => {
  const out = await collectWatched(
    attachStreamWatchdog(watchdogSource(['data: {"a":1}\n\n', 'data: {"b":2}\n\n'])),
  );
  assertEquals(out, 'data: {"a":1}\n\ndata: {"b":2}\n\n');
});

Deno.test("watchdog: emits : ping during idle gaps, not during active flow", async () => {
  // 3 chunks 60ms apart with a 20ms idle threshold → pings land in the gaps;
  // no ping after the final chunk (the stream closes inside the window).
  const out = await collectWatched(
    attachStreamWatchdog(watchdogSource(["a\n\n", "b\n\n", "c\n\n"], () => 60), { idleMs: 20 }),
  );
  assertEquals(out.startsWith("a\n\n"), true);
  assertEquals(out.includes(": ping\n\n"), true);
  assertEquals(out.includes("c\n\n: ping"), false);
});

Deno.test("watchdog: onFirstData fires on the first DATA chunk and ignores comment chunks", async () => {
  let firstDataCalls = 0;
  const out = await collectWatched(
    attachStreamWatchdog(watchdogSource([": ping\n\n", 'data: {"type":"start"}\n\n', "data: x\n\n"], () => 30), {
      idleMs: 10,
      onFirstData: () => firstDataCalls++,
    }),
  );
  assertEquals(firstDataCalls, 1);
  assertEquals(out.startsWith(": ping\n\n"), true);
  assertEquals(out.includes('data: {"type":"start"}\n\n'), true);
});

Deno.test("watchdog: isDataChunk skips early framing frames — TTFT opens on real content", async () => {
  let firstDataCalls = 0;
  await collectWatched(
    attachStreamWatchdog(
      watchdogSource(['data: {"type":"start"}\n\n', 'data: {"type":"text-delta","delta":"Hi"}\n\n'], () => 30),
      {
        idleMs: 10,
        isDataChunk: (c) => new TextDecoder().decode(c).includes("delta"),
        onFirstData: () => firstDataCalls++,
      },
    ),
  );
  // The start frame flows first but does NOT open the TTFT clock; only the
  // delta frame does.
  assertEquals(firstDataCalls, 1);
});
