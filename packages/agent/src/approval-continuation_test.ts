// Unit tests for TASK-204 approval continuation glue + the K1/K2 corrections
// (2026-11-09, product_failures #925-#928). persistApprovalResponses tests run
// against TurnStore stubs — no DB.
// Run: deno test --allow-all --no-check core/approval-continuation_test.ts
import { assert, assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  approvalMatchKey,
  approvalsFromSideChannel,
  canonicalJsonStringify,
  collectApprovalResponses,
  isApprovalContinuation,
  mergeApprovalResponses,
  persistApprovalResponses,
  type ApprovalResponse,
} from "./approval-continuation.ts";
import { collectCurrentTurnApprovals } from "./run-agent-turn.ts";
import type { TurnStore } from "./backends/turn-store.ts";

const chip = (state: string, approval?: Record<string, unknown>) => ({
  type: "tool-update_activity",
  toolCallId: "call_1",
  toolName: "update_activity",
  input: { id: 7, status: "done" },
  state,
  ...(approval ? { approval } : {}),
});

/** A responded chip with a caller-chosen identity (for side-channel tests). */
const respondedChip = (
  id: string,
  input: Record<string, unknown>,
  approved = true,
  toolName = "update_contact",
) => ({
  type: `tool-${toolName}`,
  toolCallId: id,
  toolName,
  input,
  state: "approval-responded",
  approval: { id, approved },
});

/** Minimal TurnStore stub that passes toTurnStore's identity check. */
const stubTurnStore = (
  over: Partial<{
    selectRecentAssistantRows: TurnStore["selectRecentAssistantRows"];
    updateInteractionRow: TurnStore["updateInteractionRow"];
    insertFailure: TurnStore["insertFailure"];
  }>,
): TurnStore =>
  ({
    insertInteraction: async () => ({ data: [], error: null }),
    ...over,
  }) as unknown as TurnStore;

Deno.test("approval: collect pulls responded chips with id + decision", () => {
  const msgs = [
    { role: "user", parts: [{ type: "text", text: "close my task" }] },
    {
      role: "assistant",
      parts: [
        { type: "text", text: "sure" },
        chip("approval-requested", { id: "appr_1", requestReason: "needs you" }),
      ],
    },
    {
      role: "assistant",
      parts: [chip("approval-responded", { id: "appr_1", approved: true })],
    },
  ];
  assertEquals(collectApprovalResponses(msgs as never), [
    { approvalId: "appr_1", toolCallId: "call_1", approved: true },
  ]);
});

Deno.test("approval: collect keeps a denial reason, skips non-responded chips", () => {
  const msgs = [
    {
      role: "assistant",
      parts: [
        chip("approval-requested", { id: "appr_2" }),
        chip("approval-responded", { id: "appr_3", approved: false, reason: "Declined by user" }),
      ],
    },
    { role: "user", parts: [chip("approval-responded", { id: "appr_4", approved: true })] },
  ];
  assertEquals(collectApprovalResponses(msgs as never), [
    { approvalId: "appr_3", toolCallId: "call_1", approved: false, reason: "Declined by user" },
  ]);
});

Deno.test("approval: continuation = responses exist AND last message is assistant", () => {
  const responses = [{ approvalId: "a", toolCallId: "c", approved: true }];
  assertEquals(isApprovalContinuation([{ role: "assistant", parts: [] } as never], responses), true);
  // Normal send: last message is the user's → not a continuation.
  assertEquals(
    isApprovalContinuation([
      { role: "assistant", parts: [] },
      { role: "user", parts: [] },
    ] as never, responses),
    false,
  );
  // No responses → never a continuation.
  assertEquals(isApprovalContinuation([{ role: "assistant", parts: [] } as never], []), false);
});

Deno.test("approval: merge rewrites the matching pending chip; idempotent on re-merge", () => {
  const history = [
    { role: "user", content: "q", parts: [{ type: "text", text: "q" }] },
    { role: "assistant", content: "", parts: [chip("approval-requested", { id: "appr_1", requestReason: "needs you" })] },
  ];
  const responses = [{ approvalId: "appr_1", toolCallId: "call_1", approved: false, reason: "Declined by user" }];

  const merged = mergeApprovalResponses(history, responses);
  const mergedChip = (merged[1].parts as Array<Record<string, unknown>>)[0];
  assertEquals(mergedChip.state, "approval-responded");
  assertEquals(mergedChip.approval, { id: "appr_1", requestReason: "needs you", approved: false, reason: "Declined by user" });

  // Idempotent: the chip is no longer approval-requested, so a second merge is a no-op.
  assertEquals(mergeApprovalResponses(merged, responses), merged);
});

Deno.test("approval: merge with no matching chip returns the input rows unchanged", () => {
  const history = [{ role: "assistant", content: "", parts: [chip("approval-requested", { id: "other" })] }];
  const responses = [{ approvalId: "appr_x", toolCallId: "c", approved: true }];
  assertEquals(mergeApprovalResponses(history, responses), history);
});

// ── K1 (2026-11-09): the side-channel ────────────────────────────────────────

Deno.test("K1 regression: the raw-chip side channel matches what ai@7's converted feed cannot", () => {
  // The exact #925 shape: a send_email approval whose body exceeds the 1500-char
  // replay cap. The request payload chip carries the FULL input; the gate key
  // built from the side channel matches the model's re-issued call.
  const BIG_BODY = "x".repeat(1800); // > MAX_REPLAY_TOOL_PAYLOAD_CHARS
  const input = { to: "a@b.c", subject: "Offer", body: BIG_BODY };
  const uiMessages = [
    { role: "user", parts: [{ type: "text", text: "send the offer" }] },
    {
      role: "assistant",
      parts: [respondedChip("call_1", input, true, "send_email")],
    },
  ];
  const responses = collectApprovalResponses(uiMessages as never);
  assertEquals(responses, [{ approvalId: "call_1", toolCallId: "call_1", approved: true }]);
  const approvals = approvalsFromSideChannel(uiMessages as never, responses);
  assertEquals(approvals.get(approvalMatchKey("send_email", input)), true);
  assertEquals(approvals.size, 1);
});

Deno.test("K1 regression: ai@7's converted approval-response yields no usable gate key — the side channel is required", () => {
  // What convertToModelMessages emits (verified ai@7.0.139): for local
  // (non-provider-executed) tools the tool-approval-response part is FILTERED
  // OUT; survivors carry {approvalId, approved, reason} with NO toolName/input.
  // The legacy converted-feed scan produces nothing matchable for either shape.
  const survivorFeed = [
    { role: "user", content: [{ type: "text", text: "send" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_1", toolName: "send_email", input: { to: "a@b.c" } }] },
    { role: "tool", content: [{ type: "tool-approval-response", approvalId: "call_1", approved: true }] },
  ];
  // The legacy scan over the ai@7 shape produces NO key for the real call
  // identity — at best a junk key from the part's missing toolName/input (":{}"
  // for a survivor, nothing for the filtered-out variant). That is exactly why
  // every continuation re-blocked pre-K1.
  const legacy = collectCurrentTurnApprovals(survivorFeed);
  assertEquals(
    legacy.get(approvalMatchKey("send_email", { to: "a@b.c" })),
    undefined,
    "the ai@7 shape cannot produce a usable gate key",
  );
  for (const key of legacy.keys()) {
    assertEquals(key.startsWith("send_email:"), false, `junk key cannot carry the real toolName: ${key}`);
  }
  // Same feed but with the raw chips present: the side channel resolves it.
  const rawPayload = [
    { role: "user", parts: [{ type: "text", text: "send" }] },
    { role: "assistant", parts: [respondedChip("call_1", { to: "a@b.c" }, true, "send_email")] },
  ];
  assertEquals(
    approvalsFromSideChannel(rawPayload as never, collectApprovalResponses(rawPayload as never)).get(
      approvalMatchKey("send_email", { to: "a@b.c" }),
    ),
    true,
  );
});

Deno.test("K1: the side channel honors the current-turn boundary — prior-turn approvals never auto-approve", () => {
  const msgs = [
    { role: "assistant", parts: [respondedChip("call_old", { contact_id: 1 })] },
    { role: "user", parts: [{ type: "text", text: "now the other contact" }] },
    { role: "assistant", parts: [respondedChip("call_new", { contact_id: 2 })] },
  ];
  const responses = collectApprovalResponses(msgs as never); // BOTH responded chips
  assertEquals(responses.length, 2);
  const approvals = approvalsFromSideChannel(msgs as never, responses);
  assertEquals(approvals.get(approvalMatchKey("update_contact", { contact_id: 2 })), true);
  assertEquals(approvals.get(approvalMatchKey("update_contact", { contact_id: 1 })), undefined);
  assertEquals(approvals.size, 1);
});

Deno.test("K1: a normal send (decision chips then a trailing user message) yields no keys", () => {
  const msgs = [
    { role: "assistant", parts: [respondedChip("call_1", { contact_id: 1 })] },
    { role: "user", parts: [{ type: "text", text: "do it again" }] },
  ];
  assertEquals(
    approvalsFromSideChannel(msgs as never, collectApprovalResponses(msgs as never)).size,
    0,
  );
});

Deno.test("K1: a decision chip without a resolvable toolName is skipped (safe re-block direction)", () => {
  const msgs = [
    { role: "assistant", parts: [{ state: "approval-responded", approval: { id: "call_1", approved: true } }] },
  ];
  const responses: ApprovalResponse[] = [{ approvalId: "call_1", toolCallId: "call_1", approved: true }];
  assertEquals(approvalsFromSideChannel(msgs as never, responses).size, 0);
});

Deno.test("K1: the match key is key-order insensitive — canonical JSON", () => {
  assertEquals(
    approvalMatchKey("send_email", { to: "a@b.c", meta: { thread: "t1", flags: [1, 2] } }),
    approvalMatchKey("send_email", { meta: { flags: [1, 2], thread: "t1" }, to: "a@b.c" }),
  );
  // Array order is semantic; reordered arrays are different calls.
  assertNotEquals(
    canonicalJsonStringify({ l: [1, 2] }),
    canonicalJsonStringify({ l: [2, 1] }),
  );
  // Values still matter; tools never collide; undefined input normalizes to {}.
  assertNotEquals(approvalMatchKey("a", { x: 1 }), approvalMatchKey("a", { x: 2 }));
  assertNotEquals(approvalMatchKey("a", {}), approvalMatchKey("b", {}));
  assertEquals(approvalMatchKey("t", undefined), approvalMatchKey("t", {}));
});

// ── K2 (2026-11-09): the persist failure signal ──────────────────────────────

Deno.test("K2: persist success reports the updated row and writes no failure", async () => {
  const updates: number[] = [];
  const failures: unknown[] = [];
  const store = stubTurnStore({
    selectRecentAssistantRows: async () => ({
      data: [{ id: 11, content: { role: "assistant", parts: [chip("approval-requested", { id: "appr_1", requestReason: "confirm" })] } }],
      error: null,
    }),
    updateInteractionRow: async (id: number) => {
      updates.push(id);
      return { data: [], error: null };
    },
    insertFailure: async () => {
      throw new Error("no failure row expected on success");
    },
  });
  const result = await persistApprovalResponses(store, "t", [
    { approvalId: "appr_1", toolCallId: "call_1", approved: true },
  ]);
  assertEquals(result, { updatedRows: 1 });
  assertEquals(updates, [11]);
  assertEquals(failures.length, 0);
});

Deno.test("K2: a persist whose UPDATE errors is returned as a failure AND surfaced as a product_failures row", async () => {
  const failures: Array<Record<string, unknown>> = [];
  const store = stubTurnStore({
    selectRecentAssistantRows: async () => ({
      data: [{ id: 12, content: { role: "assistant", parts: [chip("approval-requested", { id: "appr_1" })] } }],
      error: null,
    }),
    updateInteractionRow: async () => ({ data: [], error: { message: "PG boom" } }),
    insertFailure: async (row: Record<string, unknown>) => {
      failures.push(row);
      return { data: [{ id: 99 }], error: null };
    },
  });
  const result = await persistApprovalResponses(store, "t", [
    { approvalId: "appr_1", toolCallId: "call_1", approved: true },
  ]);
  assertEquals(result.updatedRows, 0);
  assertEquals(typeof result.error, "string");
  assertEquals(failures.length, 1);
  assertEquals(failures[0].source, "http");
  assertEquals(failures[0].kind, "approval_persist_failed");
  assertEquals(failures[0].severity, "high");
  assertEquals(failures[0].thread_id, "t");
});

Deno.test("K2: a persist whose READ throws (network) is surfaced, not swallowed", async () => {
  const failures: Array<Record<string, unknown>> = [];
  const store = stubTurnStore({
    selectRecentAssistantRows: async () => {
      throw new Error("network down");
    },
    insertFailure: async (row: Record<string, unknown>) => {
      failures.push(row);
      return { data: [{ id: 100 }], error: null };
    },
  });
  const result = await persistApprovalResponses(store, "t", [
    { approvalId: "a", toolCallId: "c", approved: true },
  ]);
  assertEquals(result.updatedRows, 0);
  assertEquals(typeof result.error, "string");
  assertEquals(failures.length, 1);
});

Deno.test("K2: a mid-loop update throw keeps the updated-row count honest in the failure row", async () => {
  const failures: Array<Record<string, unknown>> = [];
  const store = stubTurnStore({
    selectRecentAssistantRows: async () => ({
      data: [
        { id: 1, content: { role: "assistant", parts: [chip("approval-requested", { id: "appr_1" })] } },
        { id: 2, content: { role: "assistant", parts: [chip("approval-requested", { id: "appr_1" })] } },
      ],
      error: null,
    }),
    updateInteractionRow: async (id: number) => {
      if (id === 2) throw new Error("fetch failed");
      return { data: [], error: null };
    },
    insertFailure: async (row: Record<string, unknown>) => {
      failures.push(row);
      return { data: [{ id: 101 }], error: null };
    },
  });
  const result = await persistApprovalResponses(store, "t", [
    { approvalId: "appr_1", toolCallId: "call_1", approved: true },
  ]);
  assertEquals(result.updatedRows, 1); // row 1 landed before row 2 threw
  assertEquals(typeof result.error, "string");
  assertEquals(failures.length, 1);
  assertEquals((failures[0].details as { rows_updated_before_error: number }).rows_updated_before_error, 1);
});

// ── K1 integration: the REAL ai@7 converter in the loop ──────────────────────
// Pins the exact defect (product_failures #925-#928) against the actual
// convertToModelMessages behavior — not a hand-drawn approximation of it.

Deno.test("K1 integration (ai@7): continuation against the real converter — legacy scan cannot match, the side channel does", async () => {
  const { convertToModelMessages } = await import("ai");
  const input = { to: "a@b.c", subject: "Offer", body: "x".repeat(1800) };
  // The client continuation payload AFTER addToolApprovalResponse: assistant-last,
  // chip approval-responded, FULL input (bigger than the 1500-char replay cap).
  const continuationPayload = [
    { id: "1", role: "user", parts: [{ type: "text", text: "send the offer" }] },
    {
      id: "2",
      role: "assistant",
      parts: [respondedChip("call_1", input, true, "send_email")],
    },
  ];
  const converted = await convertToModelMessages(continuationPayload as never, {
    ignoreIncompleteToolCalls: true,
  });
  // DEFECT (pre-K1): scanning the real converted feed never yields the call's
  // identity — the tool-approval-response part carries {approvalId, approved}
  // only. This assertion documents why every approve re-blocked.
  const legacy = collectCurrentTurnApprovals(converted as never);
  assertEquals(legacy.get(approvalMatchKey("send_email", input)), undefined);
  // FIX: the side channel over the SAME raw payload resolves the decision.
  const approvals = approvalsFromSideChannel(
    continuationPayload as never,
    collectApprovalResponses(continuationPayload as never),
  );
  assertEquals(approvals.get(approvalMatchKey("send_email", input)), true);
});

Deno.test("K1 integration (ai@7): a filtered-out non-provider-executed response yields nothing from conversion — side channel still resolves", async () => {
  const { convertToModelMessages } = await import("ai");
  // The PENDING variant replays (post-trim) with the response stripped entirely;
  // whatever conversion does with it, NO gate key may come out of the converted
  // feed, and a pending chip must never resolve a decision.
  const pendingPayload = [
    { id: "1", role: "user", parts: [{ type: "text", text: "send the offer" }] },
    {
      id: "2",
      role: "assistant",
      parts: [{
        type: "tool-send_email",
        toolCallId: "call_1",
        toolName: "send_email",
        state: "approval-requested",
        input: { to: "a@b.c" },
        approval: { id: "call_1", requestReason: "confirm the send" },
      }],
    },
  ];
  const converted = await convertToModelMessages(pendingPayload as never, {
    ignoreIncompleteToolCalls: true,
  });
  assertEquals(
    collectCurrentTurnApprovals(converted as never).get(approvalMatchKey("send_email", { to: "a@b.c" })),
    undefined,
  );
  // No responded chip in the payload → no decision → empty side-channel result.
  assertEquals(
    approvalsFromSideChannel(
      pendingPayload as never,
      collectApprovalResponses(pendingPayload as never),
    ).size,
    0,
  );
});
