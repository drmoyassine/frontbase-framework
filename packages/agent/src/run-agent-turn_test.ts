// Regression tests for describeStreamError serialization. The 2026-10-19 ZAI
// outage rows (#748/#754/#755) lost statusCode/responseBody because
// `requestBodyValues` (the full system prompt) ate the 600-char cap before
// them — and leaked the prompt into product_failures on the way in.
// Plus the 0.4.5 thread-binding turn-level suite: the thread block under a
// recording TurnStore + a stubbed LLM gateway fetch (the thread block runs
// mid-turn, before the model call, and the gated title call rides onFinish —
// both are observable without any network).
// Run: node run-deno.mjs test --allow-all --no-check . (from core/)
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runAgentTurn, describeStreamError } from "./run-agent-turn.ts";
import type { TouchedThreadRow, TurnStore, TurnStoreResult } from "./backends/turn-store.ts";
import { configureBuiltinTools, configureBranding, getAlwaysOnToolNames, getBuiltinToolMap } from "./kernel/consumer-config.ts";
import type { CrmTool } from "./kernel/tool-context.ts";
import {
  DEFAULT_MAX_TOOL_STEPS,
  MAIN_TURN_DEADLINE_MS,
  asksForTextToolCalling,
  maxToolStepsFor,
  turnBudgetMsFor,
} from "./agent-profile.ts";
import { z } from "zod";

// The turn path reads consumer identity lazily (getBranding at use time) and
// THROWS when no pack has loaded — register a test identity up front.
configureBranding({
  fallbackProfileName: "Kernel Test Agent",
  fallbackPersona: "You are a kernel test agent.",
  fallbackObjectives: "Help the test caller.",
  orgName: "Kernel Test Org",
  personaFallbackSuffix: "Stay grounded.",
  senderName: "Kernel Test",
  approvalReason: "This action needs approval.",
  agentName: "Kernel Test Agent",
  mcpClientName: "kernel-test",
});

Deno.test("describeStreamError: strips requestBodyValues so statusCode/responseBody survive the cap", () => {
  const err = {
    error: {
      name: "AI_RetryError",
      reason: "maxRetriesExceeded",
      errors: [
        {
          name: "AI_APICallError",
          url: "https://api.z.ai/api/coding/paas/v4/chat/completions",
          statusCode: 429,
          responseBody: '{"error":{"code":"1302","message":"rate limit exceeded"}}',
          requestBodyValues: {
            model: "glm-5.3-flash",
            messages: [{ role: "system", content: "PROMPT-PADDING".repeat(5000) }],
          },
        },
      ],
    },
  };
  const out = describeStreamError(err);
  assertStringIncludes(out, "429");
  assertStringIncludes(out, "rate limit exceeded");
  assertStringIncludes(out, "[omitted]");
  assertEquals(out.includes("PROMPT-PADDING"), false);
});

Deno.test("describeStreamError: passthrough behaviors unchanged", () => {
  assertEquals(describeStreamError(new Error("boom")), "boom");
  assertEquals(describeStreamError("plain string"), "plain string");
  assertEquals(describeStreamError({}), "stream error (empty payload)");
  assertStringIncludes(describeStreamError({ a: 1 }), '"a":1');
});

/* ------------------- turn-level thread block (0.4.5 fix, 0.4.6 hardening) ------------------- */

const THREAD_UUID = "b36de72a-6d9f-436a-b4cc-a5e3ff04efcd";
/** A real profile's id: a UUID, so it can be stored in agent_threads.profile_id. */
const PROFILE_UUID = "0e28db3d-9623-4198-ad8e-c960acbf36eb";
const USER_TEXT = "Help me plan my studies";

type ThreadPatchCall = [
  threadId: string,
  fields: Record<string, unknown>,
  whereNullColumn: string | undefined,
  whereEq: Record<string, unknown> | undefined,
];

/** Recording TurnStore: every thread op is recorded; the reads the turn needs
 *  answer with the minimal truth. Without `profileRow` the profile lookup
 *  finds nothing and the turn runs on the FALLBACK profile, whose id is the
 *  literal "fallback" (not a UUID). */
function fakeTurnStore(opts: {
  touchResult?: TurnStoreResult<TouchedThreadRow[]>;
  /** Answers to successive touchThread calls, each used once; `touchResult` answers once the queue is empty. */
  touchResults?: TurnStoreResult<TouchedThreadRow[]>[];
  insertThreadError?: { message: string; code?: string } | null;
  patchThreadErrorFor?: (whereNullColumn?: string, whereEq?: Record<string, unknown>) => { message: string; code?: string } | null;
  profileRow?: Record<string, unknown>;
  /** The id insertFailure "returns" (the capture the turn path holds). */
  failureRowId?: number;
  /** An llm_accounts row answering agent_fallback_account_id — arms TASK-205. */
  fallbackAccount?: Record<string, unknown>;
} = {}) {
  const calls: Record<string, unknown[][]> = {};
  const record = (op: string, args: unknown[]) => {
    (calls[op] ??= []).push(args);
  };
  const store: TurnStore = {
    insertInteraction: async (...args) => {
      record("insertInteraction", args);
      return { data: [{ id: 101 }], error: null, count: 1 };
    },
    updateInteractionRow: async (...args) => {
      record("updateInteractionRow", args);
      return { data: null, error: null };
    },
    selectHistoryRows: async () => ({ data: [], error: null }),
    selectLastUserRow: async () => ({ data: null, error: null }),
    deleteAssistantRowsAfter: async () => ({ data: null, error: null }),
    selectRecentAssistantRows: async () => ({ data: [], error: null }),
    countUserTurns: async () => ({ data: [], error: null, count: 0 }),
    selectAssistantUsageRows: async () => ({ data: [], error: null }),
    touchThread: async (threadId) => {
      record("touchThread", [threadId]);
      return opts.touchResults?.shift() ??
        opts.touchResult ?? { data: [{ id: threadId, title: null, contact_id: 42 }], error: null, count: 1 };
    },
    insertThread: async (row) => {
      record("insertThread", [row]);
      return { data: null, error: opts.insertThreadError ?? null };
    },
    patchThread: async (threadId, fields, whereNullColumn, whereEq) => {
      record("patchThread", [threadId, fields, whereNullColumn, whereEq]);
      return { data: null, error: opts.patchThreadErrorFor?.(whereNullColumn, whereEq) ?? null };
    },
    insertFailure: async (row) => {
      record("insertFailure", [row]);
      return { data: [{ id: opts.failureRowId ?? 9 }], error: null };
    },
    updateFailureRow: async (...args) => {
      record("updateFailureRow", args);
      return { data: null, error: null };
    },
    selectActiveMemories: async () => ({ data: [], error: null }),
    rpcResolveProfileId: async () => ({ data: opts.profileRow?.id ?? null, error: null }),
    selectProfileRow: async () => (opts.profileRow ? { data: opts.profileRow, error: null } : { data: null, error: null }),
    selectGlobalSkills: async () => ({ data: [], error: null }),
    selectProfileSkills: async () => ({ data: [], error: null }),
    selectProfileSubagents: async () => ({ data: [], error: null }),
    selectProfileExternalTools: async () => ({ data: [], error: null }),
    selectAppSetting: async (key: string) =>
      key === "agent_fallback_account_id" && opts.fallbackAccount
        ? { data: { value: opts.fallbackAccount.id }, error: null }
        : { data: null, error: null },
    selectLlmAccount: async (accountId: string) =>
      opts.fallbackAccount && accountId === opts.fallbackAccount.id
        ? { data: opts.fallbackAccount, error: null }
        : { data: null, error: null },
  };
  return { store, calls };
}

/** One OpenAI-compatible SSE chat-completion stream (the gateway's wire shape). */
function gatewaySseResponse(content = "Sure, happy to help."): Response {
  const chunks = [
    {
      id: "chatcmpl-kernel-test",
      object: "chat.completion.chunk",
      created: 1700000000,
      model: "google/gemini-3.6-flash",
      choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
    },
    {
      id: "chatcmpl-kernel-test",
      object: "chat.completion.chunk",
      created: 1700000000,
      model: "google/gemini-3.6-flash",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 },
    },
  ];
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
      controller.enqueue(enc.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** A provider 429 (the z.ai coding-plan rate-limit shape — the rows 1235-1268 class). */
function rateLimitedResponse(): Response {
  return new Response(
    JSON.stringify({ error: { code: "1302", message: "rate limit exceeded" } }),
    { status: 429, headers: { "content-type": "application/json" } },
  );
}

/** Swap globalThis.fetch for the duration of fn: gateway URLs get the canned
 *  SSE stream (each hit counts), anything else fails loudly — these tests
 *  must never touch the network. `respond` picks the answer per hit: the
 *  first hit is the turn's own call, a second one is the title call. */
async function withGatewayFetch<T>(
  fn: (gateway: { count: () => number }) => Promise<T>,
  respond: (hit: number) => Response = () => gatewaySseResponse(),
): Promise<T> {
  const urls: string[] = [];
  const orig = globalThis.fetch;
  const stub: typeof fetch = (input, init) => {
    const url = String(input);
    if (url.includes("ai.gateway.lovable.dev")) {
      urls.push(url);
      return Promise.resolve(respond(urls.length));
    }
    throw new Error(`unexpected fetch in kernel test: ${url}`);
  };
  globalThis.fetch = stub;
  try {
    return await fn({ count: () => urls.length });
  } finally {
    globalThis.fetch = orig;
  }
}

function turnDeps(store: TurnStore, threadId?: string): Parameters<typeof runAgentTurn>[0] {
  return {
    req: new Request("https://runtime.test/agent-turn", { method: "POST" }),
    turnStore: store,
    token: "test-token",
    authUserId: "auth-user-1",
    contactId: 42,
    contactRow: { auth_user_id: "auth-user-1", full_name: "Test Student", email: null },
    callerAccess: {},
    isInternalAdmin: false,
    agentContactId: null,
    channel: "app_chat",
    ...(threadId !== undefined ? { threadId } : {}),
    profileId: null,
    context: { path: "/lead" },
    messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: USER_TEXT }] }],
    approvalResponses: [],
    isApprovalTurn: false,
    isRegenerateTurn: false,
    dryRun: false,
    lovableApiKey: "test-key",
    corsHeaders: {},
    jsonResp: (status: number, payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { "content-type": "application/json" },
      }),
  };
}

async function until(cond: () => boolean, what: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const SETTLE_MS = 400; // a wrongly-open title gate would fire its fetch within this window

const patches = (calls: Record<string, unknown[][]>) => (calls.patchThread ?? []) as unknown as ThreadPatchCall[];
const REAL_PROFILE = { id: PROFILE_UUID, name: "Kareem", slug: "kareem", is_active: true };

// ── the fallback profile (id "fallback": not a UUID, can never be stored) ──

Deno.test("turn thread block: existing titled thread, fallback profile → touch + ONE title-guard patch, no profile_id, NO insert, NO title LLM call", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text(); // drain — the body flush gate awaits the persist chain
    await until(() => patches(calls).length >= 1, "guarded patch");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(gw.count(), 1, "exactly the turn's own LLM call — a titled thread is never re-titled");
    assertEquals((calls.touchThread ?? []).length, 1);
    assertEquals(calls.insertThread, undefined, "existing thread → never re-inserted (the 409 class)");
    assertEquals(patches(calls).length, 1, "only the title-guard patch: the fallback profile has no storable id");
    assertEquals(patches(calls)[0]![1], { title: USER_TEXT });
    assertEquals(patches(calls)[0]![2], "title", "the patch only lands when title IS NULL");
    assertEquals(calls.insertFailure, undefined, "no bind is attempted, so no bind failure is recorded");
  });
});

Deno.test("turn thread block: existing thread with NULL title, fallback profile → title patch + ONE LLM title call that may only replace the fallback", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: null, contact_id: 42 }], error: null, count: 1 },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length >= 2, "title-guard patch + the title patch");
    assertEquals(patches(calls)[0]![2], "title");
    const [tid, fields, whereNull, whereEq] = patches(calls)[1]!;
    assertEquals(tid, THREAD_UUID);
    assertEquals(Object.keys(fields!), ["title"], "the LLM title patches ONLY the title");
    assertEquals(whereNull, undefined, "not guarded by null — guarded by value instead");
    assertEquals(whereEq, { title: USER_TEXT }, "it lands only while the row still carries the fallback this turn planted");
    assertEquals(calls.insertThread, undefined);
    assertEquals(gw.count(), 2, "one title call, not one per turn");
  });
});

Deno.test("turn thread block: existing thread with NULL title but the fallback title patch FAILS → ONE LLM title call guarded only by title IS NULL", async () => {
  // Nothing was planted on the row, so there is no value to compare with. A
  // guard of "title = <fallback>" would never match the still-untitled row:
  // the thread would stay untitled and every later turn would pay a doomed
  // title call again. The patch keeps the null guard instead: it lands on a
  // thread that still has no title, and never over a title set meanwhile.
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: null, contact_id: 42 }], error: null, count: 1 },
    patchThreadErrorFor: (whereNullColumn) =>
      whereNullColumn === "title" ? { message: "connection reset by peer", code: "08006" } : null,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length >= 2, "the failed fallback patch, then the title patch");
    const [tid, fields, whereNull, whereEq] = patches(calls)[1]!;
    assertEquals([tid, Object.keys(fields!), whereNull, whereEq], [THREAD_UUID, ["title"], "title", undefined], "the null guard, and no value guard");
    assertEquals(gw.count(), 2, "one title call");
    assertEquals(calls.insertFailure, undefined, "a failed title patch is logged; it is not a bind failure");
  });
});

Deno.test("turn thread block: a real profile, existing thread with NULL title → the title patch AND the bind patch carry the profile id; the model title may only replace the fallback", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: null, contact_id: 42 }], error: null, count: 1 },
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length >= 3, "fallback patch, bind patch, model title patch");
    assertEquals(patches(calls)[0]![1], { title: USER_TEXT, profile_id: PROFILE_UUID }, "the fallback title and the binding ride one guarded patch");
    assertEquals(patches(calls)[0]![2], "title");
    assertEquals(patches(calls)[1]![2], "profile_id", "the bind lands only while the binding is empty");
    const [tid, fields, whereNull, whereEq] = patches(calls)[2]!;
    assertEquals([tid, Object.keys(fields!), whereNull, whereEq], [THREAD_UUID, ["title"], undefined, { title: USER_TEXT }]);
    assertEquals(calls.insertThread, undefined);
    assertEquals(gw.count(), 2, "one title call, not one per turn");
  });
});

Deno.test("turn thread block: a model title made only of characters a row cannot hold patches NOTHING — the thread keeps its fallback", async () => {
  // The title reply is cut first and tested after. Tested before the cut, a
  // reply of only NUL / a lone surrogate half would be patched as an EMPTY
  // title — and a thread whose title is "" is never titled again.
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: null, contact_id: 42 }], error: null, count: 1 },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => gw.count() >= 2, "LLM title call");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(gw.count(), 2, "the title call was made");
    assertEquals(patches(calls).length, 1, "only the fallback patch — nothing empty reaches the row");
  }, (hit) => gatewaySseResponse(hit === 1 ? "Sure, happy to help." : "\u0000\uD83D"));
});

Deno.test("turn thread block: touch misses (count 0), fallback profile → insertThread mints the row WITHOUT profile_id, no patches, gated title fires", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [], error: null, count: 0 },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertThread ?? []).length === 1, "thread mint");
    const row = calls.insertThread![0]![0] as Record<string, unknown>;
    assertEquals(row.id, THREAD_UUID);
    assertEquals(row.contact_id, 42);
    assertEquals("profile_id" in row, false, "the fallback profile's id cannot be stored in a uuid column");
    assertEquals(row.title, USER_TEXT, "code-point-safe fallback title (<=80 code points)");
    assertEquals(row.status, "active");
    assertEquals(calls.patchThread, undefined, "a successful mint needs no patches");
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length === 1, "title patch");
    const [, fields, , whereEq] = patches(calls)[0]!;
    assertEquals(Object.keys(fields!), ["title"]);
    assertEquals(whereEq, { title: USER_TEXT });
    assertEquals(calls.insertFailure, undefined);
  });
});

// A lost mint race, step by step: the first touch finds no row, the insert
// loses to another writer, and the read-back shows the winner's row.
const RACE_TOUCH_MISS: TurnStoreResult<TouchedThreadRow[]> = { data: [], error: null, count: 0 };
const raceRow = (row: TouchedThreadRow): TurnStoreResult<TouchedThreadRow[]> => ({ data: [row], error: null, count: 1 });
const LOST_RACE_INSERT = {
  message: 'duplicate key value violates unique constraint "agent_threads_pkey"',
  code: "23505",
};

Deno.test("turn thread block: insert loses a race (23505) → ONE guarded title patch, no title call, no bind failure", async () => {
  // The winner minted the row with its own fallback title and owns the title.
  const { store, calls } = fakeTurnStore({
    touchResults: [RACE_TOUCH_MISS, raceRow({ id: THREAD_UUID, title: "Other turn's text", contact_id: 42 })],
    insertThreadError: LOST_RACE_INSERT,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => patches(calls).length >= 1, "race fall-through patch");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals((calls.touchThread ?? []).length, 2, "the first touch found nothing; the row is read back once after the lost race");
    assertEquals(patches(calls).length, 1);
    assertEquals(patches(calls)[0]![2], "title");
    assertEquals(gw.count(), 1, "the winner of the race owns the title — the loser pays no title call");
    assertEquals(calls.insertFailure, undefined, "the race is not a bind failure");
  });
});

Deno.test("turn thread block: insert loses a race (23505) against an UNTITLED row → this turn plants its fallback and gives the thread its model title", async () => {
  // The browser creates its thread row untitled, just before the first
  // message. When that row wins the race nobody else will ever title it, so
  // the turn that lost the mint is the one that does — under the same guards
  // as any first turn.
  const { store, calls } = fakeTurnStore({
    touchResults: [RACE_TOUCH_MISS, raceRow({ id: THREAD_UUID, title: null, contact_id: 42 })],
    insertThreadError: LOST_RACE_INSERT,
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length >= 3, "fallback patch, bind patch, model title patch");
    assertEquals(patches(calls)[0]![1], { title: USER_TEXT, profile_id: PROFILE_UUID }, "the fallback title and the binding ride one guarded patch");
    assertEquals(patches(calls)[1]![2], "profile_id");
    const [tid, fields, whereNull, whereEq] = patches(calls)[2]!;
    assertEquals([tid, Object.keys(fields!), whereNull, whereEq], [THREAD_UUID, ["title"], undefined, { title: USER_TEXT }], "the model title may only replace the fallback this turn planted");
    assertEquals(gw.count(), 2, "one title call");
  });
});

Deno.test("turn thread block: insert loses a race (23505) and the row cannot be read back → nothing patched, no title call", async () => {
  // The row's owner and title are unknown: nothing is written to it.
  const { store, calls } = fakeTurnStore({
    touchResults: [RACE_TOUCH_MISS, RACE_TOUCH_MISS],
    insertThreadError: LOST_RACE_INSERT,
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertThread ?? []).length === 1, "the insert was attempted");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls), [], "nothing is written to a row that cannot be read");
    assertEquals(gw.count(), 1, "no title call");
  });
});

Deno.test("turn thread block: insert loses a race (23505) against ANOTHER contact's thread → no patch, no title call", async () => {
  // The lost-race path obeys the same ownership rule as any existing thread.
  const { store, calls } = fakeTurnStore({
    touchResults: [RACE_TOUCH_MISS, raceRow({ id: THREAD_UUID, title: null, contact_id: 99 })],
    insertThreadError: LOST_RACE_INSERT,
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertThread ?? []).length === 1, "the insert was attempted");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls), [], "nothing is written to a thread the caller does not own");
    assertEquals(gw.count(), 1, "and no title is generated for it");
  });
});

Deno.test("turn thread block: insert fails for another reason → nothing patched, no title call, nothing buried", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [], error: null, count: 0 },
    insertThreadError: { message: "value too long", code: "22001" },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertThread ?? []).length === 1, "the insert was attempted");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls), [], "no row exists to patch");
    assertEquals(gw.count(), 1, "nothing to title");
  });
});

// ── a real profile (UUID id) ──

Deno.test("turn thread block, real profile: existing thread → both guarded patches carry the profile's UUID", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => patches(calls).length >= 2, "guarded patches");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls)[0]![1], { title: USER_TEXT, profile_id: PROFILE_UUID });
    assertEquals(patches(calls)[0]![2], "title");
    assertEquals(patches(calls)[1]![1], { profile_id: PROFILE_UUID });
    assertEquals(patches(calls)[1]![2], "profile_id", "the bind lands only while the binding is empty");
    assertEquals(calls.insertThread, undefined);
    assertEquals(gw.count(), 1, "a titled thread is never re-titled");
  });
});

Deno.test("turn thread block, real profile: touch misses → the mint binds the profile; the title call may only replace the fallback", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [], error: null, count: 0 },
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertThread ?? []).length === 1, "thread mint");
    const row = calls.insertThread![0]![0] as Record<string, unknown>;
    assertEquals(row.profile_id, PROFILE_UUID, "the mint binds profile_id — the browser client cannot");
    await until(() => gw.count() >= 2, "LLM title call");
    await until(() => patches(calls).length === 1, "title patch");
    const [tid, fields, , whereEq] = patches(calls)[0]!;
    assertEquals([tid, Object.keys(fields!), whereEq], [THREAD_UUID, ["title"], { title: USER_TEXT }]);
  });
});

Deno.test("turn thread block, real profile: insert loses a race (23505) → bind + title patches run, no title call, error never buried", async () => {
  const { store, calls } = fakeTurnStore({
    touchResults: [RACE_TOUCH_MISS, raceRow({ id: THREAD_UUID, title: "Other turn's text", contact_id: 42 })],
    insertThreadError: { message: "duplicate key", code: "23505" },
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => patches(calls).length >= 2, "race fall-through patches");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls)[0]![2], "title");
    assertEquals(patches(calls)[1]![2], "profile_id");
    assertEquals(patches(calls).length, 2, "the loser of the race writes no title");
    assertEquals(calls.insertFailure, undefined, "the race is not a bind failure");
    assertEquals(gw.count(), 1);
  });
});

Deno.test("turn thread block, real profile: failed profile_id patch → failure row kind=thread_bind_failed on an existing kernel source", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
    profileRow: REAL_PROFILE,
    patchThreadErrorFor: (whereNullColumn) =>
      whereNullColumn === "profile_id"
        ? { message: "new row violates row-level security policy", code: "42501" }
        : null,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertFailure ?? []).length >= 1, "thread_bind_failed failure row");
    const row = calls.insertFailure![0]![0] as Record<string, unknown>;
    assertEquals(row.source, "agent_model", "an existing kernel failure source — /studygram-check-failures sees it");
    assertEquals(row.kind, "thread_bind_failed");
    assertEquals(row.thread_id, THREAD_UUID);
    assertEquals(row.contact_id, 42);
    assertEquals(row.channel, "app_chat");
    assertEquals((row.details as Record<string, unknown>).profile_id, PROFILE_UUID);
    assertEquals(calls.updateFailureRow, undefined, "a NON-streamText failure row is never auto-resolved — only rows the model lane captured");
    assertEquals(gw.count(), 1, "titled thread → no title call even though the bind failed");
  });
});

// ── a thread that is not the caller's ──

Deno.test("turn thread block: the thread belongs to ANOTHER contact → no patch, no title call; the turn itself still answers", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: null, contact_id: 99 }], error: null, count: 1 },
    profileRow: REAL_PROFILE,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertInteraction ?? []).length >= 2, "user + assistant rows persisted");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(patches(calls), [], "nothing is written to a thread the caller does not own");
    assertEquals(calls.insertThread, undefined);
    assertEquals(gw.count(), 1, "and no title is generated for it");
  });
});

Deno.test("turn thread block: a thread whose owner is unknown (contact_id NULL or not returned) is bound and titled as before", async () => {
  // Only a thread KNOWN to belong to someone else is left alone. A store that
  // cannot tell (NULL, or no contact_id at all) must not freeze the thread.
  for (const row of [{ id: THREAD_UUID, title: null, contact_id: null }, { id: THREAD_UUID, title: null }]) {
    const { store, calls } = fakeTurnStore({
      touchResult: { data: [row], error: null, count: 1 },
      profileRow: REAL_PROFILE,
    });
    await withGatewayFetch(async (gw) => {
      const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
      await res.text();
      await until(() => patches(calls).length >= 3, "fallback patch, bind patch, model title patch");
      assertEquals(patches(calls).map((p) => p[2]), ["title", "profile_id", undefined], JSON.stringify(row));
      assertEquals(patches(calls)[2]![3], { title: USER_TEXT });
      assertEquals(gw.count(), 2, "one title call");
    });
  }
});

// ── keys the store cannot hold, and a failed touch ──

Deno.test("turn thread block: non-uuid thread key (task-243935) → ZERO agent_threads ops, no doomed title call", async () => {
  const { store, calls } = fakeTurnStore();
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, "task-243935"));
    await res.text();
    await until(() => (calls.insertInteraction ?? []).length >= 2, "user + assistant rows persisted");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(calls.touchThread, undefined, "agent_threads.id is uuid — skip the block entirely");
    assertEquals(calls.insertThread, undefined);
    assertEquals(calls.patchThread, undefined);
    assertEquals(gw.count(), 1, "the turn's own call only — headless stops paying the title call");
  });
});

/* ------------------- typed lane identity (0.4.8, systemic fix #7) ------------------- */

Deno.test("typed lane: derived once from the thread key, carried into the prompt context and the compiled prompt (dry-run)", async () => {
  // Dry-run compiles the system prompt and echoes promptContext WITHOUT a
  // model call — the lane is observable end to end with zero gateway traffic.
  await withGatewayFetch(async (gw) => {
    // Headless: the tasks-runner's pseudo thread key.
    const headless = fakeTurnStore();
    const headlessRes = await runAgentTurn({ ...turnDeps(headless.store, "task-243006"), dryRun: true });
    const headlessBody = JSON.parse(await headlessRes.text()) as {
      systemPrompt: string;
      promptContext: { lane?: string };
    };
    assertEquals(headlessBody.promptContext.lane, "headless", "'task-N' pseudo keys derive the headless lane");
    assertEquals(headlessBody.systemPrompt.includes("approval card"), false, "no approval-cards sentence on a headless turn");
    // Interactive: a uuid agent_threads key.
    const interactive = fakeTurnStore({
      touchResult: { data: [{ id: THREAD_UUID, title: "Planning", contact_id: 42 }], error: null, count: 1 },
    });
    const interactiveRes = await runAgentTurn({ ...turnDeps(interactive.store, THREAD_UUID), dryRun: true });
    const interactiveBody = JSON.parse(await interactiveRes.text()) as {
      systemPrompt: string;
      promptContext: { lane?: string };
    };
    assertEquals(interactiveBody.promptContext.lane, "interactive", "uuid thread keys derive the interactive lane");
    assertStringIncludes(interactiveBody.systemPrompt, "## Approvals", "the approval-cards line renders on the interactive lane");
    assertEquals(gw.count(), 0, "dry-run never calls the model");
    assertEquals((headless.calls.touchThread ?? []).length, 0, "the headless key also skipped the agent_threads block");
  });
});

Deno.test("turn thread block: touch error → log and skip; NEVER insert, never patch", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: null, error: { message: "touch exploded" }, count: null },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => (calls.insertInteraction ?? []).length >= 2, "turn proceeds despite the touch failure");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(calls.insertThread, undefined, "a failed touch never mints a thread");
    assertEquals(calls.patchThread, undefined);
    assertEquals(gw.count(), 1, "and never pays a title call — threadWasCreated/threadNeedsTitle stay false");
  });
});

/* ------------- 0.4.7: self-resolving primary-model failure rows ------------- */
/* The z.ai 429 class (product_failures rows 1235-1268): streamText's onError
 * writes an agent_model/streamText row, the TASK-205 fallback then serves the
 * turn — and the row used to stay open forever, reading like an outage. The
 * insert's id is now captured, and a turn that persists a COMPLETED reply
 * resolves exactly those rows. A dead turn leaves them open; other failure
 * kinds are never captured and never resolved. */

/** An armed TASK-205 fallback account (lovable-gateway route, like the primary). */
const FALLBACK_ACCOUNT = {
  id: "fb-acc-1",
  name: "Kernel Test Fallback",
  kind: "lovable",
  endpoint_url: null,
  api_key_secret_name: null,
  extra_headers: null,
  default_model: "google/gemini-3.6-flash",
  supports_vision: null,
  is_active: true,
};

const insertedFailureRows = (calls: Record<string, unknown[][]>) =>
  (calls.insertFailure ?? []) as unknown as Array<[row: Record<string, unknown>]>;
const failureUpdates = (calls: Record<string, unknown[][]>) =>
  (calls.updateFailureRow ?? []) as unknown as Array<[id: number, fields: Record<string, unknown>]>;

Deno.test("model failure rows: 429 primary, fallback serves the turn → the captured streamText row resolves recovered_via=fallback", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
    fallbackAccount: FALLBACK_ACCOUNT,
    failureRowId: 777,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    // Gateway hits: the primary's attempt, its SDK retry (maxRetries: 1), then
    // the swapped-in fallback turn. Titled thread → no title call after that.
    await until(() => gw.count() >= 3, "primary attempt + retry + fallback turn");
    await until(() => failureUpdates(calls).length >= 1, "failure row resolution");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(gw.count(), 3, "exactly attempt, retry, and the fallback — the turn was SERVED by the fallback");

    const rows = insertedFailureRows(calls);
    assertEquals(rows.length, 1, "only the primary's row — the fallback succeeded, so no streamText-fallback row");
    const row = rows[0]![0];
    assertEquals(row.source, "agent_model");
    assertEquals(row.kind, "streamText");
    assertEquals(row.thread_id, THREAD_UUID);
    assertEquals(row.status, "open", "the INSERT still lands open — resolution is a later UPDATE");
    assertStringIncludes(String(row.message), "429", "the 429 class is what got captured");

    const updates = failureUpdates(calls);
    assertEquals(updates.length, 1, "one update for one captured row — never a bulk resolve");
    const [id, fields] = updates[0]!;
    assertEquals(id, 777, "the id the insert returned THIS turn");
    assertEquals(fields.status, "resolved");
    assertEquals(typeof fields.resolved_at, "string");
    const details = fields.details as Record<string, unknown>;
    assertEquals(details.recovered_via, "fallback");
    assertEquals(details.resolved_by, "kernel-auto");
    assertEquals(details.model, "google/gemini-3.6-flash", "the ORIGINAL details survive the recovery merge");
    assertEquals(details.path, "/lead");
    assertEquals("resolved_by" in fields, false, "the uuid resolved_by COLUMN stays untouched — kernel-auto rides in details");
  }, (hit) => (hit <= 2 ? rateLimitedResponse() : gatewaySseResponse()));
});

Deno.test("model failure rows: 429 primary with NO fallback armed → the turn dies, the row stays OPEN", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => insertedFailureRows(calls).length >= 1, "the streamText failure row");
    await until(() => gw.count() >= 2, "primary attempt + retry");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(insertedFailureRows(calls).length, 1);
    assertEquals(insertedFailureRows(calls)[0]![0].kind, "streamText");
    assertEquals(failureUpdates(calls), [], "nothing served the turn — the row stays open for /studygram-check-failures");
  }, () => rateLimitedResponse());
});

Deno.test("model failure rows: fallback ALSO 429s → both rows stay OPEN (an honest dead turn)", async () => {
  const { store, calls } = fakeTurnStore({
    touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
    fallbackAccount: FALLBACK_ACCOUNT,
  });
  await withGatewayFetch(async (gw) => {
    const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
    await res.text();
    await until(() => insertedFailureRows(calls).length >= 2, "the primary's row AND the fallback's row");
    await until(() => gw.count() >= 4, "primary attempt+retry, fallback attempt+retry");
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    assertEquals(
      insertedFailureRows(calls).map((r) => r[0].kind),
      ["streamText", "streamText-fallback"],
      "the fallback's own failure row lands too",
    );
    assertEquals(failureUpdates(calls), [], "a turn that never served anyone resolves nothing");
  }, () => rateLimitedResponse());
});

/* --------------------------- title truncation (code points) --------------------------- */

/** True when s carries an unpaired UTF-16 unit — the half-emoji that makes a
 *  PostgREST row write fail (invalid character encoding on the wire). */
function hasLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++; // the pair is valid — skip its low unit
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

Deno.test("truncateByCodePoints: cuts by code point — a surrogate pair never splits", async () => {
  const { truncateByCodePoints } = await import("./thread-title.ts");
  // 39 ASCII + 45 emoji = 84 code points (129 UTF-16 units). A UTF-16 cut at
  // unit 80 lands INSIDE emoji #21: a half-emoji on the wire kills the row
  // write. The code-point cut keeps emoji #21 whole.
  const text = "x".repeat(39) + "👋".repeat(45);
  assertEquals(text.length, 129, "UTF-16 units");
  assertEquals([...text].length, 84, "code points");
  const cut = truncateByCodePoints(text, 80);
  assertEquals([...cut].length, 80, "capped at 80 code points, not 80 units");
  assertEquals(cut, "x".repeat(39) + "👋".repeat(41), "39 ASCII + 41 whole emoji = exactly 80 code points");
  assertEquals(hasLoneSurrogate(cut), false, "no half-surrogate ever reaches the row write");
  assertEquals(hasLoneSurrogate(text.slice(0, 80)), true, "the UTF-16 cut really would split one — the pin can fail");
  // ≤80 code points → untouched; BMP-only text still caps.
  assertEquals(truncateByCodePoints("ab👋cd", 80), "ab👋cd");
  assertEquals(truncateByCodePoints("a".repeat(100), 80).length, 80);
});

Deno.test("truncateByCodePoints: drops NUL and a lone surrogate half that were already in the text; counts what it keeps", async () => {
  const { truncateByCodePoints } = await import("./thread-title.ts");
  assertEquals(truncateByCodePoints("bad\0nul", 80), "badnul");
  assertEquals(truncateByCodePoints("lone \uD83D half", 80), "lone  half", "an unpaired high half cannot be encoded — dropped, the rest kept");
  assertEquals(hasLoneSurrogate(truncateByCodePoints("x\uD83Dy", 80)), false);
  // A whole pair survives; only unpaired halves go.
  assertEquals(truncateByCodePoints("a👋b", 80), "a👋b");
  // The cap counts kept characters, and the cut still never splits a pair.
  const text = "\0\0" + "x".repeat(79) + "👋".repeat(3);
  const cut = truncateByCodePoints(text, 80);
  assertEquals(cut, "x".repeat(79) + "👋");
  assertEquals(hasLoneSurrogate(cut), false);
  // Text with nothing to drop and nothing to cut comes back as the same string.
  assertEquals(truncateByCodePoints("plain", 80), "plain");
});

/* ------------------- loop settings (DEC-010): the step cap and the turn budget come from the agent ------------------- */

/** One gateway answer that asks for `tool` — the same every time, so only the step cap can end the turn. */
function gatewayToolCallResponse(tool: string, callId: string): Response {
  const base = { id: "chatcmpl-kernel-loop", object: "chat.completion.chunk", created: 1700000000, model: "google/gemini-3.6-flash" };
  const chunks = [
    {
      ...base,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: null, tool_calls: [{ index: 0, id: callId, type: "function", function: { name: tool, arguments: "" } }] },
        finish_reason: null,
      }],
    },
    { ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "{}" } }] }, finish_reason: null }] },
    {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 },
    },
  ];
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
      controller.enqueue(enc.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/**
 * Run a real turn whose model asks for `loop_probe` on every step: `steps` is
 * how many times the model was called, `runs` how many times the tool ran.
 * The thread is already titled, so no title call adds a model request.
 */
async function turnWithEndlessToolCalls(profileRow: Record<string, unknown>): Promise<{ steps: number; runs: number }> {
  const previousMap = getBuiltinToolMap();
  const previousAlwaysOn = getAlwaysOnToolNames();
  let runs = 0;
  const probe: CrmTool = {
    name: "loop_probe",
    title: "loop_probe",
    description: "Counts its own runs.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
    run: async () => {
      runs++;
      return { structuredContent: { runs } };
    },
  };
  // global: true — the tool composes for the profile row whatever scope it holds.
  configureBuiltinTools({ loop_probe: probe }, [], { toolMeta: { loop_probe: { resource: "kernel-test", action: "read", global: true } } });
  try {
    const { store } = fakeTurnStore({
      touchResult: { data: [{ id: THREAD_UUID, title: "User renamed this", contact_id: 42 }], error: null, count: 1 },
      profileRow,
    });
    return await withGatewayFetch(async (gw) => {
      const res = await runAgentTurn(turnDeps(store, THREAD_UUID));
      await res.text();
      return { steps: gw.count(), runs };
    }, (hit) => gatewayToolCallResponse("loop_probe", `call_${hit}`));
  } finally {
    configureBuiltinTools(previousMap, previousAlwaysOn);
  }
}

const LOOP_PROFILE = (loopConfig: Record<string, unknown>) => ({
  id: PROFILE_UUID,
  name: "Loop",
  slug: "loop",
  is_active: true,
  tools: [{ tool_name: "loop_probe", enabled: true, scope: "self", active_when: null }],
  loop_config: loopConfig,
});

Deno.test("loop settings: an agent can only tighten — its step cap and turn budget are cut to the runtime's", () => {
  assertEquals(DEFAULT_MAX_TOOL_STEPS, 50);
  assertEquals(maxToolStepsFor({}), 50);
  assertEquals(maxToolStepsFor({ loop_config: null }), 50);
  assertEquals(maxToolStepsFor({ loop_config: {} }), 50);
  assertEquals(maxToolStepsFor({ loop_config: { maxToolSteps: 3 } }), 3);
  assertEquals(maxToolStepsFor({ loop_config: { maxToolSteps: 500 } }), 50, "a cap above the runtime's is cut to it");
  for (const bad of [0, -1, 1.5, NaN, Infinity]) {
    assertEquals(maxToolStepsFor({ loop_config: { maxToolSteps: bad } }), 50, String(bad));
    assertEquals(turnBudgetMsFor({ loop_config: { turnBudgetMs: bad } }), MAIN_TURN_DEADLINE_MS, String(bad));
  }
  // values a JSON column can hold that are not numbers at all
  for (const bad of ["9", true, [], {}]) {
    assertEquals(maxToolStepsFor({ loop_config: { maxToolSteps: bad } as unknown as { maxToolSteps: number } }), 50, JSON.stringify(bad));
  }
  assertEquals(turnBudgetMsFor({}), MAIN_TURN_DEADLINE_MS);
  assertEquals(turnBudgetMsFor({ loop_config: { turnBudgetMs: 20_000 } }), 20_000);
  // On Supabase Edge the platform kills the function at about 150 s: a budget
  // above the runtime's would end the turn without the checkpoint written
  // just before its own deadline.
  assertEquals(turnBudgetMsFor({ loop_config: { turnBudgetMs: MAIN_TURN_DEADLINE_MS * 10 } }), MAIN_TURN_DEADLINE_MS);
  assertEquals(asksForTextToolCalling({ loop_config: { toolCalling: "text" } }), true);
  assertEquals(asksForTextToolCalling({ loop_config: { toolCalling: "native" } }), false);
  assertEquals(asksForTextToolCalling({ loop_config: { toolCalling: "auto" } }), false);
  assertEquals(asksForTextToolCalling({}), false);
});

Deno.test("loop settings: a turn ends at the agent's own step cap", async () => {
  // The model asks for the tool on every step, so nothing but the cap ends these turns.
  assertEquals(await turnWithEndlessToolCalls(LOOP_PROFILE({ maxToolSteps: 1 })), { steps: 1, runs: 1 });
  assertEquals(await turnWithEndlessToolCalls(LOOP_PROFILE({ maxToolSteps: 2 })), { steps: 2, runs: 2 });
});

Deno.test("loop settings: an agent that asks for text tool calling still gets a turn, on native calling", async () => {
  // This runtime has one tool-calling mode. The request is not refused; a
  // warning names the substitution, and the compile report (control-plane)
  // states it before any turn runs.
  assertEquals(await turnWithEndlessToolCalls(LOOP_PROFILE({ maxToolSteps: 1, toolCalling: "text" })), { steps: 1, runs: 1 });
});

Deno.test("loop settings: nothing in the turn goes back to the old constants", () => {
  const src = Deno.readTextFileSync(new URL("./run-agent-turn.ts", import.meta.url));
  assertEquals(src.includes("MAIN_TURN_DEADLINE_MS"), false, "the deadline timer must read the agent's budget");
  assertEquals(src.includes("stepCountIs(50)"), false, "the step cap must come from the agent");
  assertEquals((src.match(/stopWhen: stepCountIs\(maxToolSteps\)/g) ?? []).length, 2, "both model calls, the main one and the fallback");
  assertStringIncludes(src, "turnBudgetMs,\n  );");
  assertStringIncludes(src, "Math.max(1_000, turnBudgetMs - 5_000)");
  assertStringIncludes(src, "const remainingMs = turnBudgetMs - (Date.now() - turnStartedAt) - 5_000;");
});
