import { assertEquals } from "jsr:@std/assert";

import {
  decideApprovalGate,
  type ApprovalGateCall,
  type NeedsCard,
} from "./approval-gate.ts";

const ctx = {
  profileId: "prof-1",
  threadId: "prof-1:42:active",
  contactId: 42,
  authUserId: "auth-1",
  channel: "app",
};

const call = (toolName: string, input: unknown = { a: 1 }): ApprovalGateCall => ({
  toolName,
  input,
  ctx,
});

Deno.test("no predicate registered → 0.2.x static semantics (write cards, read passes)", () => {
  assertEquals(
    decideApprovalGate({
      needsCard: null,
      predicateArmed: false,
      writeClassified: true,
      call: call("send_email"),
    }),
    { kind: "card", signal: "write-classified" },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: null,
      predicateArmed: false,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    { kind: "not-applicable", signal: "write-classified" },
  );
});

Deno.test("registered but prepare failed (needsCard null) → static semantics, still fail-closed", () => {
  assertEquals(
    decideApprovalGate({
      needsCard: null,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email"),
    }),
    { kind: "card", signal: "write-classified" },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: null,
      predicateArmed: true,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    { kind: "not-applicable", signal: "write-classified" },
  );
});

Deno.test("predicate verdict is the SOLE signal — mode 'off' passes a write-classified tool", () => {
  const off: NeedsCard = () => false;
  assertEquals(
    decideApprovalGate({
      needsCard: off,
      predicateArmed: true,
      writeClassified: true,
      call: call("update_contact"),
    }),
    { kind: "not-applicable", signal: "predicate" },
  );
});

Deno.test("predicate verdict is the SOLE signal — mode 'always' cards a read-only tool", () => {
  const always: NeedsCard = () => true;
  assertEquals(
    decideApprovalGate({
      needsCard: always,
      predicateArmed: true,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    { kind: "card", signal: "predicate" },
  );
});

Deno.test("predicate true on a write tool cards with the predicate signal", () => {
  // Input-aware "smart" policy: cards only the call that targets contact 7.
  const smart: NeedsCard = (c) => {
    const ids = (c.input as { to_contact_ids?: unknown })?.to_contact_ids;
    return Array.isArray(ids) && (ids as unknown[]).includes(7);
  };
  assertEquals(
    decideApprovalGate({
      needsCard: smart,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email", { to_contact_ids: [7] }),
    }),
    { kind: "card", signal: "predicate" },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: smart,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email", { to_contact_ids: [3] }),
    }),
    { kind: "not-applicable", signal: "predicate" },
  );
});

Deno.test("predicate throw → fail-closed: write-classified cards with predicate-error, read passes", () => {
  const throwing: NeedsCard = () => {
    throw new Error("approval_mode read failed");
  };
  assertEquals(
    decideApprovalGate({
      needsCard: throwing,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email"),
    }),
    {
      kind: "card",
      signal: "predicate-error",
      error: "approval_mode read failed",
    },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: throwing,
      predicateArmed: true,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    {
      kind: "not-applicable",
      signal: "predicate-error",
      error: "approval_mode read failed",
    },
  );
});

Deno.test("non-boolean verdicts fail closed — a missed return (undefined) never executes a write tool", () => {
  const missedReturn: NeedsCard = (() => undefined) as unknown as NeedsCard;
  assertEquals(
    decideApprovalGate({
      needsCard: missedReturn,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email"),
    }),
    {
      kind: "card",
      signal: "predicate-error",
      error: "non-boolean predicate verdict: undefined",
    },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: missedReturn,
      predicateArmed: true,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    {
      kind: "not-applicable",
      signal: "predicate-error",
      error: "non-boolean predicate verdict: undefined",
    },
  );
});

Deno.test("mis-typed async predicate (Promise verdict) fails closed on both sides", () => {
  const asyncTyped: NeedsCard = (async () => true) as unknown as NeedsCard;
  assertEquals(
    decideApprovalGate({
      needsCard: asyncTyped,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email"),
    }),
    {
      kind: "card",
      signal: "predicate-error",
      error: "non-boolean predicate verdict: object",
    },
  );
  assertEquals(
    decideApprovalGate({
      needsCard: asyncTyped,
      predicateArmed: true,
      writeClassified: false,
      call: call("search_contacts"),
    }),
    {
      kind: "not-applicable",
      signal: "predicate-error",
      error: "non-boolean predicate verdict: object",
    },
  );
});

Deno.test("strict discrimination: only exact true/false honor the predicate verdict", () => {
  const cases: Array<{ verdict: unknown; expected: "card" | "not-applicable" }> = [
    { verdict: true, expected: "card" },
    { verdict: false, expected: "not-applicable" },
    { verdict: 0, expected: "card" },
    { verdict: "", expected: "card" },
    { verdict: NaN, expected: "card" },
    { verdict: null, expected: "card" },
  ];
  for (const { verdict, expected } of cases) {
    const decision = decideApprovalGate({
      needsCard: (() => verdict) as unknown as NeedsCard,
      predicateArmed: true,
      writeClassified: true,
      call: call("send_email"),
    });
    assertEquals(decision.kind, expected, `verdict ${String(verdict)}`);
  }
});
