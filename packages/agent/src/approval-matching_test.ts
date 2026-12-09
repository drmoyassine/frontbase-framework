// Unit tests for the TASK-204 sticky-approval hardening in run-agent-turn:
// only approval responses that belong to the CURRENT continuation turn (the
// converted messages after the last genuine user message) may auto-approve a
// re-issued call. Pure — no DB, no env.
import { assertEquals, assertNotEquals, assertStrictEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { approvalMatchKey, collectCurrentTurnApprovals } from "./run-agent-turn.ts";

/** A converted tool-approval-response part (the shape convertToModelMessages emits). */
const approvalResponse = (
  input: Record<string, unknown>,
  approved = true,
  toolName = "update_case",
) => ({ type: "tool-approval-response", toolName, input, approved });

Deno.test("approval matching: current-turn approval is honored", () => {
  // Continuation shape: [.., user(ask), assistant(call), tool(decision)].
  const messages = [
    { role: "system", content: "sys" },
    { role: "user", content: [{ type: "text", text: "update the case" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_1", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 })] },
  ];
  const approvals = collectCurrentTurnApprovals(messages);
  assertEquals(approvals.get(approvalMatchKey("update_case", { id: 7 })), true);
});

Deno.test("approval matching: identical PRIOR-turn approval is NOT honored", () => {
  // The chip sits BEFORE a later genuine user message — a new turn's input.
  const messages = [
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_old", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 })] },
    { role: "user", content: [{ type: "text", text: "actually, also update it again" }] },
  ];
  const approvals = collectCurrentTurnApprovals(messages);
  assertStrictEquals(approvals.size, 0, "nothing after the last user message — nothing may auto-approve");
  assertEquals(approvals.get(approvalMatchKey("update_case", { id: 7 })), undefined);
});

Deno.test("approval matching: different-input approval is NOT honored", () => {
  const messages = [
    { role: "user", content: [{ type: "text", text: "update the case" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_1", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 })] },
  ];
  const approvals = collectCurrentTurnApprovals(messages);
  assertEquals(approvals.get(approvalMatchKey("update_case", { id: 8 })), undefined);
  // Same input but a different tool never matches either.
  assertEquals(approvals.get(approvalMatchKey("delete_case", { id: 7 })), undefined);
});

Deno.test("approval matching: a denial is carried as false, not as approval", () => {
  const messages = [
    { role: "user", content: [{ type: "text", text: "update the case" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_1", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 }, false)] },
  ];
  const approvals = collectCurrentTurnApprovals(messages);
  assertEquals(approvals.get(approvalMatchKey("update_case", { id: 7 })), false);
});

Deno.test("approval matching: normal send (last message is the current user) is empty", () => {
  // Old approval-responded chips may sit anywhere in the replayed history —
  // the current user message is LAST, so none of them may auto-approve.
  const messages = [
    { role: "user", content: [{ type: "text", text: "update the case" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_old", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 })] },
    { role: "user", content: [{ type: "text", text: "do it again" }] },
  ];
  assertStrictEquals(collectCurrentTurnApprovals(messages).size, 0);
});

Deno.test("approval matching: multiple chips and non-array content are handled", () => {
  const messages = [
    { role: "user", content: [{ type: "text", text: "update the case" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "call_1", toolName: "update_case" }] },
    { role: "tool", content: [approvalResponse({ id: 7 }), approvalResponse({ id: 9 }, false, "delete_case")] },
    { role: "assistant", content: "plain string content between the chips and the end" },
  ];
  const approvals = collectCurrentTurnApprovals(messages);
  assertEquals(approvals.get(approvalMatchKey("update_case", { id: 7 })), true);
  assertEquals(approvals.get(approvalMatchKey("delete_case", { id: 9 })), false);
  assertStrictEquals(approvals.size, 2);
});

Deno.test("approval matching: empty input yields an empty map", () => {
  assertStrictEquals(collectCurrentTurnApprovals([]).size, 0);
});

Deno.test("approval matching: the match key is key-order insensitive (K1 canonical JSON)", () => {
  // The model re-issues the approved call with freshly generated JSON — object
  // key order is free to differ from the approved chip's. approvalMatchKey now
  // canonicalizes (lives in approval-continuation.ts; re-exported here, which
  // this import exercises).
  assertEquals(
    approvalMatchKey("send_email", { to: "a@b.c", meta: { thread: "t1", flags: [1, 2] } }),
    approvalMatchKey("send_email", { meta: { flags: [1, 2], thread: "t1" }, to: "a@b.c" }),
  );
  // Array ORDER stays semantic; values matter; tools never collide.
  assertNotEquals(approvalMatchKey("t", { l: [1, 2] }), approvalMatchKey("t", { l: [2, 1] }));
  assertNotEquals(approvalMatchKey("a", { x: 1 }), approvalMatchKey("a", { x: 2 }));
  assertNotEquals(approvalMatchKey("a", {}), approvalMatchKey("b", {}));
  // undefined input normalizes to {} (the old `input ?? {}` behavior).
  assertEquals(approvalMatchKey("t", undefined), approvalMatchKey("t", {}));
});
