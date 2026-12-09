// Unit tests for the extracted DEC-081 loop guard (TASK-208 / AC-06).
// Pure — no DB, no env, no network behavior.
// Run: npx --yes deno@2.1.6 test --allow-all supabase/functions/_shared/loop-guard_test.ts
import { assert, assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createLoopGuard, REPEAT_CALL_NOTICE } from "./loop-guard.ts";
import { withErrorGuard } from "./toolset-registry.ts";

/** The exact corrective message the guard emits at call-count n. */
const blockedMessage = (n: number) =>
  `loop guard: this exact call (same tool + same arguments) has now been made ${n} times this turn and will not run again. Stop repeating it. Answer from the results you already have, or make a DIFFERENT call — if you meant to fetch actual records, use the data tool for that table (e.g. get_contacts, list_applications); get_table_schema only returns column metadata.`;

function countingExecute() {
  const state = { calls: 0 };
  const execute = async (_args: Record<string, unknown>) => {
    state.calls++;
    return { ok: true, calls: state.calls };
  };
  return { execute, state };
}

Deno.test("loop guard: identical calls allowed n<=3, then blocked (default max)", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("search_contacts", execute);

  const args = { query: "ada" };
  assertEquals(await wrapped(args), { ok: true, calls: 1 }, "1st identical call: executes clean, no notice");
  // 0.4.7 early-exit nudge: the 2nd identical call STILL executes, but its
  // successful result carries the vary-or-conclude notice.
  const second = await wrapped(args) as { ok: boolean; calls: number; notice?: string };
  assertEquals(second.ok, true);
  assertEquals(second.calls, 2, "2nd identical call executes (only the notice is added)");
  assertStringIncludes(second.notice ?? "", REPEAT_CALL_NOTICE);
  assertStringIncludes(second.notice ?? "", "blocked after the 3rd identical call", "notice names the actual cap");
  assertEquals(await wrapped(args), { ok: true, calls: 3 }, "3rd identical call: executes clean, notice was n=2 only");

  // 4th identical call: original NOT invoked, error-guarded block returned.
  const blocked = await wrapped(args) as { error: string };
  assertEquals(state.calls, 3, "original execute must not run after the cap");
  assert(typeof blocked === "object" && blocked !== null && "error" in blocked);
  assertStringIncludes(blocked.error, "loop guard: this exact call");
  assertStringIncludes(blocked.error, "4 times this turn");

  // 5th call keeps counting (n=5) and stays blocked.
  const blocked5 = await wrapped(args) as { error: string };
  assertStringIncludes(blocked5.error, "5 times this turn");
  assertEquals(state.calls, 3);
});

Deno.test("loop guard: blocked message is exactly withErrorGuard(toolName, corrective text)", async () => {
  const { execute } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("get_table_schema", execute);
  for (let i = 0; i < 3; i++) await wrapped({});
  const blocked = await wrapped({}) as { error: string };
  assertEquals(blocked.error, withErrorGuard("get_table_schema", blockedMessage(4)));
});

Deno.test("loop guard: custom maxIdenticalCalls is honored", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard({ maxIdenticalCalls: 1 });
  const wrapped = guard.wrapExecute("whoami", execute);

  assertEquals(await wrapped({}), { ok: true, calls: 1 });
  const blocked = await wrapped({}) as { error: string };
  assert("error" in blocked);
  assertStringIncludes(blocked.error, "2 times this turn");
  assertEquals(state.calls, 1);
});

Deno.test("loop guard: non-identical args are never blocked by another key's trip", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("search_contacts", execute);

  // Trip the (tool, {q:"a"}) key: 4 identical calls.
  for (let i = 0; i < 4; i++) await wrapped({ q: "a" });
  assertEquals(state.calls, 3);

  // A DIFFERENT argument set is a different key — always allowed.
  assertEquals(await wrapped({ q: "b" }), { ok: true, calls: 4 });
  assertEquals(await wrapped({ q: "c" }), { ok: true, calls: 5 });
  // Even another 3 identical {q:"b"} calls (total 4 on that key) only block on the 4th.
  await wrapped({ q: "b" });
  await wrapped({ q: "b" });
  const blocked = await wrapped({ q: "b" }) as { error: string };
  assert("error" in blocked);
  assertEquals(state.calls, 7); // 3 (a) + 4 (b allowed) + ... wait: b allowed 4x? see below
});

Deno.test("loop guard: separate tools are tracked independently for the same args", async () => {
  const a = countingExecute();
  const b = countingExecute();
  const guard = createLoopGuard();
  const wrappedA = guard.wrapExecute("tool_a", a.execute);
  const wrappedB = guard.wrapExecute("tool_b", b.execute);

  const args = { x: 1 };
  for (let i = 0; i < 4; i++) await wrappedA(args); // a trips at 4
  assertEquals(a.state.calls, 3);

  // Same args on a DIFFERENT tool: fresh key, still allowed.
  assertEquals(await wrappedB(args), { ok: true, calls: 1 });
  assertEquals(b.state.calls, 1);
});

Deno.test("loop guard: onFailure fires exactly once per tripped key with n at first trip", async () => {
  const failures: { toolName: string; args: Record<string, unknown>; error: string }[] = [];
  const { execute } = countingExecute();
  const guard = createLoopGuard({
    onFailure: (info) => {
      failures.push(info);
    },
  });
  const wrapped = guard.wrapExecute("parse_document", execute);

  const args = { document_id: 5 };
  for (let i = 0; i < 3; i++) await wrapped(args); // allowed, no onFailure
  assertEquals(failures.length, 0);
  for (let i = 0; i < 5; i++) await wrapped(args); // 5 more blocked calls
  assertEquals(failures.length, 1, "onFailure must fire EXACTLY once per tripped key");
  assertEquals(failures[0].toolName, "parse_document");
  assertEquals(failures[0].args, { document_id: 5 });
  assertEquals(failures[0].error, "loop_guard: blocked repeated identical call (n=4)");

  // A second tripped key fires once more (per-key, not per-guard).
  for (let i = 0; i < 4; i++) await wrapped({ document_id: 6 });
  assertEquals(failures.length, 2);
  assertEquals(failures[1].error, "loop_guard: blocked repeated identical call (n=4)");
});

Deno.test("loop guard: a throwing onFailure hook never breaks the blocked response", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard({
    onFailure: () => {
      throw new Error("capture pipeline down");
    },
  });
  const wrapped = guard.wrapExecute("whoami", execute);
  for (let i = 0; i < 3; i++) await wrapped({});
  const blocked = await wrapped({}) as { error: string };
  assert("error" in blocked, "blocked call must still return the guard error object");
  assertStringIncludes(blocked.error, "loop guard: this exact call");
  assertEquals(state.calls, 3);
});

Deno.test("loop guard: above 200 keys only the OLDEST entry is evicted (no wholesale reset)", async () => {
  const anchor = countingExecute();
  const keeper = countingExecute();
  const guard = createLoopGuard();
  const anchorWrapped = guard.wrapExecute("anchor", anchor.execute);
  const keeperWrapped = guard.wrapExecute("keeper", keeper.execute);

  const args = { pinned: true };
  for (let i = 0; i < 3; i++) await anchorWrapped(args); // anchor key at n=3 — the OLDEST entry
  for (let i = 0; i < 3; i++) await keeperWrapped(args); // keeper key at n=3 — newest

  // Flood with distinct keys until the tracker overflows (201 entries) and
  // then overflows once more, forcing exactly ONE eviction.
  for (let i = 0; i < 200; i++) {
    const { execute } = countingExecute();
    const w = guard.wrapExecute(`flood_${i}`, execute);
    assertEquals((await w({ i })), { ok: true, calls: 1 });
  }

  // The anchor (oldest) was evicted; the keeper's count SURVIVED — the old
  // clear() reset wiped every counter, letting interleaved distinct-arg calls
  // evade the cap; eviction keeps the rest armed.
  assertEquals(guard.callCounts().get('keeper:{"pinned":true}'), 3);
  assert(!guard.callCounts().has('anchor:{"pinned":true}'), "oldest key must be evicted");
  assertEquals(guard.callCounts().size, 201);

  // The anchor's counter restarted: this 4th identical anchor call is ALLOWED
  // (n=1 post-evict). This call itself overflows again, evicting the keeper
  // (now the oldest) — one entry per call, insertion order.
  const result = await anchorWrapped(args);
  assertEquals(result, { ok: true, calls: 4 }, "4th anchor call must pass after oldest-key eviction");
  assertEquals(anchor.state.calls, 4);
  assertEquals(guard.callCounts().get('anchor:{"pinned":true}'), 1);
  assertEquals(guard.callCounts().get('keeper:{"pinned":true}'), undefined);
  assertEquals(guard.trippedKeys().size, 0, "nothing tripped: flood keys called once each, anchor evicted pre-trip");
});

Deno.test("loop guard: unserializable (circular) args collapse to one shared key", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("create_contact", execute);

  // Two DIFFERENT circular objects — JSON.stringify throws on both, so both
  // map to "<unserializable>" and share a single counter.
  const circularA: Record<string, unknown> = { name: "a" };
  circularA.self = circularA;
  const circularB: Record<string, unknown> = { name: "b" };
  circularB.self = circularB;

  await wrapped(circularA);
  await wrapped(circularB);
  await wrapped(circularA);
  const blocked = await wrapped(circularB) as { error: string };
  assert("error" in blocked, "4th unserializable-args call must be blocked");
  assertEquals(state.calls, 3);
  assertEquals(guard.callCounts().size, 1, "all unserializable args share one key");
});

Deno.test("loop guard: null/undefined args normalize to {} and share a key", async () => {
  const { execute, state } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("whoami", execute);

  await wrapped({});
  await wrapped(undefined as unknown as Record<string, unknown>);
  await wrapped({});
  const blocked = await wrapped(undefined as unknown as Record<string, unknown>) as { error: string };
  assert("error" in blocked);
  assertEquals(state.calls, 3, "args ?? {} normalization: nullish and {} collide on one key");
});

Deno.test("loop guard: accessors expose counts and trips for diagnostics", async () => {
  const { execute } = countingExecute();
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("whoami", execute);
  await wrapped({});
  await wrapped({});
  assertEquals(guard.callCounts().get('whoami:{}'), 2);
  assertEquals(guard.trippedKeys().size, 0);
  await wrapped({});
  await wrapped({});
  assertEquals(guard.callCounts().get('whoami:{}'), 4);
  assertEquals([...guard.trippedKeys()], ['whoami:{}']);
});

// ── 0.4.7: early-exit nudge + deterministic-error no-retry ──────────────────
// (loop-guard repeat-blocks, product_failures rows 969..1269: the n=4 block
// was correct but late — three identical executions were always burned first.)

Deno.test("loop guard: nudge never clobbers a tool's own notice field", async () => {
  let calls = 0;
  const execute = async () => ({ notice: "tool's own notice", rows: [] as unknown[], calls: ++calls });
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("search_knowledge", execute);
  await wrapped({ q: "visa" });
  // n=2: the tool result ALREADY has a notice key — returned byte-identical.
  assertEquals(await wrapped({ q: "visa" }), { notice: "tool's own notice", rows: [], calls: 2 });
});

Deno.test("loop guard: nudge never wraps a non-object result (string passes through untouched)", async () => {
  let calls = 0;
  const execute = async () => `plain text result ${++calls}`;
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("whoami", execute);
  assertEquals(await wrapped({}), "plain text result 1");
  assertEquals(await wrapped({}), "plain text result 2", "n=2 string result: no wrap, no notice");
});

Deno.test("loop guard: deterministic no-retry — an error result on call 1 blocks call 2", async () => {
  // The row-1256 shape: the tool returned a corrective refusal, the model
  // re-issued the IDENTICAL args. The re-issue must be blocked without
  // re-executing.
  let calls = 0;
  const execute = async () => {
    calls++;
    return { error: "application_id #100 is not an application of contact #13413" };
  };
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("log_internal_note", execute);

  const first = await wrapped({ application_id: 100 }) as { error: string };
  assertStringIncludes(first.error, "application_id #100");

  const second = await wrapped({ application_id: 100 }) as { error: string };
  assertEquals(calls, 1, "the identical re-issue must NOT re-execute after an error result");
  assertEquals(
    second.error,
    withErrorGuard(
      "log_internal_note",
      "loop guard: the previous identical call (same tool + same arguments) already returned an error this turn and will not be retried — this kind of error never succeeds on an identical retry. Address the error in that result (fix the ids or arguments it named), make a DIFFERENT call, or answer from the results you already have.",
    ),
  );

  // Still blocked on the 3rd+ attempt; the original never runs again.
  const third = await wrapped({ application_id: 100 }) as { error: string };
  assertStringIncludes(third.error, "already returned an error this turn");
  assertEquals(calls, 1);
});

Deno.test("loop guard: success then error — the 3rd identical call is blocked, not re-executed", async () => {
  let calls = 0;
  const execute = async () => {
    calls++;
    return calls === 1 ? { rows: [1] } : { error: "write refused: cooldown window" };
  };
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("send_whatsapp", execute);

  assertEquals(await wrapped({ to: "x" }), { rows: [1] });
  const errored = await wrapped({ to: "x" }) as { error: string };
  assert("error" in errored);
  // The n=2 result was an ERROR → no notice attached, and the key is armed:
  const third = await wrapped({ to: "x" }) as { error: string };
  assertStringIncludes(third.error, "already returned an error this turn");
  assertEquals(calls, 2, "only the first two calls executed");
});

Deno.test("loop guard: a THROWN execution does not arm the deterministic no-retry", async () => {
  // Throws are the transient path (network/timeout) — they surface as
  // tool-errors upstream, not resolved {error} objects, and keep the full
  // attempt budget.
  let calls = 0;
  const execute = async (): Promise<unknown> => {
    calls++;
    if (calls === 1) throw new Error("gateway timeout");
    return { ok: true, calls };
  };
  const guard = createLoopGuard();
  const wrapped = guard.wrapExecute("parse_document", execute);

  await assertRejects(() => wrapped({ id: 7 }), Error, "gateway timeout");
  // The retry executes AND is the 2nd identical call — it carries the nudge
  // (a throw did not error-arm the key, so the retry was allowed through).
  const retried = await wrapped({ id: 7 }) as { ok: boolean; calls: number; notice?: string };
  assertEquals(retried.ok, true);
  assertEquals(retried.calls, 2, "retry after a THROW still executes");
  assertStringIncludes(retried.notice ?? "", REPEAT_CALL_NOTICE);
});

Deno.test("loop guard: deterministic block fires onFailure EXACTLY once, with its own kind", async () => {
  const failures: { toolName: string; error: string }[] = [];
  let calls = 0;
  const execute = async () => {
    calls++;
    return { error: "not allowed" };
  };
  const guard = createLoopGuard({
    onFailure: (info) => {
      failures.push({ toolName: info.toolName, error: info.error });
    },
  });
  const wrapped = guard.wrapExecute("update_contact", execute);

  await wrapped({ id: 1 }); // executes + errors (no capture — not a trip yet)
  assertEquals(failures.length, 0);
  await wrapped({ id: 1 }); // n=2: deterministic block → capture fires
  assertEquals(failures.length, 1);
  assertEquals(failures[0].toolName, "update_contact");
  assertEquals(failures[0].error, "loop_guard: blocked identical retry after an error result (n=2)");
  await wrapped({ id: 1 }); // n=3: still blocked, still exactly one row
  await wrapped({ id: 1 }); // n=4: past the cap now — same key, no second row
  assertEquals(failures.length, 1, "once per tripped key, shared between both block kinds");
  assertEquals(calls, 1);
});
