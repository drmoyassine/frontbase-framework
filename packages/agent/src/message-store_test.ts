// Unit tests for the pure getHistory token-budget helper (TASK-208 / AC-06).
// Only the extracted helper is tested — getHistory itself needs a Supabase
// client. Pure — no DB, no env.
// Run: npx --yes deno@2.1.6 test --allow-all supabase/functions/_shared/message-store_test.ts
import { assertEquals, assertStrictEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  budgetHistoryRows,
  demoteKeptChipsWithUnknownTools,
  getHistory,
  trimHistoryForReplay,
} from "./message-store.ts";

interface Row {
  id: number;
  token_count: number | null;
}

/** Rows are OLDEST-FIRST, matching getHistory's post-reverse order. */
const row = (id: number, token_count: number | null): Row => ({ id, token_count });

Deno.test("budgetHistoryRows: keeps everything when the rows fit the budget", () => {
  const rows = [row(1, 10), row(2, 20), row(3, 30)];
  assertEquals(budgetHistoryRows(rows, 100), [row(1, 10), row(2, 20), row(3, 30)]);
  // Exactly-at-budget is kept (the break is strictly-greater).
  assertEquals(budgetHistoryRows([row(1, 5), row(2, 5), row(3, 5)], 15).map((r) => r.id), [1, 2, 3]);
});

Deno.test("budgetHistoryRows: drops the OLDEST rows when over budget, newest-first walk", () => {
  // rows oldest→newest: [50, 40, 10], budget 50. Walk from newest:
  //   10 (used 10) ✓, 40 (used 50) ✓, 50 → 50+50 > 50 → break.
  const rows = [row(1, 50), row(2, 40), row(3, 10)];
  const out = budgetHistoryRows(rows, 50);
  assertEquals(out.map((r) => r.id), [2, 3], "oldest dropped, remaining stay oldest-first");
  assertEquals(out.map((r) => r.token_count), [40, 10]);
});

Deno.test("budgetHistoryRows: budget 14 keeps only the newest two of three equal rows", () => {
  // 5+5+5 = 15 > 14: newest two kept (used 10), oldest would push to 15 → break.
  assertEquals(budgetHistoryRows([row(1, 5), row(2, 5), row(3, 5)], 14).map((r) => r.id), [2, 3]);
});

Deno.test("budgetHistoryRows: keeps the newest row even when it alone exceeds the budget", () => {
  // Single row over budget: kept.length === 0 skips the break.
  assertEquals(budgetHistoryRows([row(1, 999)], 1).map((r) => r.id), [1]);
  // Newest huge row + older rows: newest still kept, older ones break out.
  assertEquals(budgetHistoryRows([row(1, 5), row(2, 1000)], 10).map((r) => r.id), [2]);
});

Deno.test("budgetHistoryRows: budget 0 (and negative) is a no-op returning the input array", () => {
  const rows = [row(1, 999), row(2, 999)];
  assertStrictEquals(budgetHistoryRows(rows, 0), rows, "no-op must return the same array");
  assertStrictEquals(budgetHistoryRows(rows, -5), rows);
});

Deno.test("budgetHistoryRows: empty input is a no-op", () => {
  assertEquals(budgetHistoryRows([], 100), []);
});

Deno.test("budgetHistoryRows: null token_count counts as 0", () => {
  // [null, 5], budget 5 → both kept (null contributes 0).
  const rows = [row(1, null), row(2, 5)];
  assertEquals(budgetHistoryRows(rows, 5).map((r) => r.id), [1, 2]);
  // [10, null, 3], budget 5 → newest 3 kept (used 3), null adds 0 (used 3),
  // oldest 10 → 3+10 > 5 → break. Null row survives BECAUSE it counts as 0.
  const rows2 = [row(1, 10), row(2, null), row(3, 3)];
  assertEquals(budgetHistoryRows(rows2, 5).map((r) => r.id), [2, 3]);
});

Deno.test("budgetHistoryRows: does not mutate the input rows", () => {
  const rows = [row(1, 50), row(2, 1)];
  budgetHistoryRows(rows, 1);
  assertEquals(rows, [row(1, 50), row(2, 1)]);
});

/* ------------------------- TASK-207 trimHistoryForReplay ------------------------- */

const toolChip = (state: string, extra: Record<string, unknown> = {}) => ({
  type: "tool-search_contacts",
  toolCallId: "call_9",
  toolName: "search_contacts",
  input: { query: "ada" },
  state,
  ...extra,
});

Deno.test("trimHistoryForReplay: dangling tool parts become output-denied with a reason", () => {
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [toolChip("input-available"), toolChip("input-streaming")],
    },
  ];
  const out = trimHistoryForReplay(history);
  for (const p of out[0].parts as Array<Record<string, unknown>>) {
    assertEquals(p.state, "output-denied");
    assertEquals(
      (p.approval as Record<string, unknown>).reason,
      "This call was never completed or approved in that turn.",
    );
  }
});

Deno.test("trimHistoryForReplay: terminal output states survive untouched", () => {
  const parts = [
    toolChip("output-available", { output: { total: 2 } }),
    toolChip("output-error", { errorText: "boom" }),
    toolChip("output-denied", { approval: { reason: "no" } }),
  ];
  const history = [{ role: "assistant", content: "", parts }];
  const out = trimHistoryForReplay(history);
  assertEquals(out[0].parts, parts, "all-terminal rows pass through verbatim");
  assertStrictEquals(out[0], history[0], "unchanged rows return the SAME objects (no copy churn)");
});

Deno.test("trimHistoryForReplay: stale approved-no-output chips close out (default, no opts)", () => {
  // The 2026-11-10 e3f02327 poison: an approved chip whose execution never
  // landed replays on EVERY later turn — ai@7 executes approved calls from
  // the converted feed, so leftovers re-fired sends or bricked the thread.
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [toolChip("approval-responded", { approval: { id: "aitxt-stale", approved: true } })],
    },
  ];
  const out = trimHistoryForReplay(history);
  const p = (out[0].parts as Array<Record<string, unknown>>)[0];
  assertEquals(p.state, "output-denied", "stale approved chip must close");
  assertEquals(
    (p.approval as Record<string, unknown>).reason,
    "This approved call was never executed — the turn it belonged to failed before it could run. Ask the user before re-issuing it.",
  );
});

Deno.test("trimHistoryForReplay: approved chip consumed by a later execution reports that", () => {
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [toolChip("approval-responded", { approval: { id: "a1", approved: true } })],
    },
    {
      role: "assistant",
      content: "",
      parts: [toolChip("output-available", { output: { ok: true } })],
    },
  ];
  const out = trimHistoryForReplay(history);
  const p = (out[0].parts as Array<Record<string, unknown>>)[0];
  assertEquals(p.state, "output-denied");
  assertEquals(
    (p.approval as Record<string, unknown>).reason,
    "This approved call was already executed in a later turn.",
  );
});

Deno.test("trimHistoryForReplay: kept approval ids survive with FULL (uncapped) input", () => {
  const bigMessage = "x".repeat(5_000);
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [
        toolChip("approval-responded", {
          toolCallId: "call_keep",
          approval: { id: "aitxt-keep", approved: true },
          // The 1500-char replay stub failed send_email's zod schema
          // (contact_id/message "Required") and killed the continuation.
          input: { message: bigMessage, contact_id: 1 },
        }),
      ],
    },
  ];
  const out = trimHistoryForReplay(history, { keepApprovedIds: new Set(["aitxt-keep"]) });
  const p = (out[0].parts as Array<Record<string, unknown>>)[0];
  assertEquals(p.state, "approval-responded", "the executing chip must survive");
  assertEquals(
    (p.input as { message: string }).message.length,
    5_000,
    "kept chip's input must NOT be replay-capped",
  );
});

Deno.test("trimHistoryForReplay: on a continuation only the answered chips stay approved", () => {
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [
        toolChip("approval-responded", { toolCallId: "call_old", approval: { id: "aitxt-old", approved: true } }),
        toolChip("approval-responded", { toolCallId: "call_now", approval: { id: "aitxt-now", approved: true } }),
      ],
    },
  ];
  const out = trimHistoryForReplay(history, { keepApprovedIds: new Set(["aitxt-now"]) });
  const [oldPart, nowPart] = out[0].parts as Array<Record<string, unknown>>;
  assertEquals(oldPart.state, "output-denied", "stale sibling chip closes even on a continuation");
  assertEquals(nowPart.state, "approval-responded");
});

Deno.test("trimHistoryForReplay: a kept chip NOT on the last row closes out (2026-11-14 second MissingToolResults shape)", () => {
  // Rows landed between the card turn and the decision — the answered chip
  // sits mid-history, where the converter throws at the next user/system
  // boundary. It must close out honestly instead of staying unresulted.
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [toolChip("approval-responded", { toolCallId: "call_mid", approval: { id: "aitxt-mid", approved: true } })],
    },
    { role: "user", content: "actually wait", parts: [{ type: "text", text: "actually wait" }] },
  ];
  const out = trimHistoryForReplay(history, { keepApprovedIds: new Set(["aitxt-mid"]) });
  const p = (out[0].parts as Array<Record<string, unknown>>)[0];
  assertEquals(p.state, "output-denied", "mid-history kept chip must close out");
  assertEquals(
    (p.approval as Record<string, unknown>).reason,
    "This approved call was never executed — the turn it belonged to failed before it could run. Ask the user before re-issuing it.",
  );
});

Deno.test("demoteKeptChipsWithUnknownTools: kept chip whose tool left the toolset closes out; known tool survives", () => {
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [
        // toolChip pins type tool-search_contacts; override one chip to a
        // tool the current toolset no longer carries.
        toolChip("approval-responded", {
          type: "tool-removed_tool",
          toolCallId: "call_gone",
          approval: { id: "a-gone", approved: true },
        }),
        toolChip("approval-responded", { toolCallId: "call_kept", approval: { id: "a-kept", approved: true } }),
      ],
    },
  ];
  const trimmed = trimHistoryForReplay(history, {
    keepApprovedIds: new Set(["a-gone", "a-kept"]),
  });
  const demoted = demoteKeptChipsWithUnknownTools(trimmed, new Set(["search_contacts"]));
  const parts = demoted[0].parts as Array<Record<string, unknown>>;
  assertEquals(parts[0].state, "output-denied", "chip for an absent tool must demote");
  assertEquals(
    (parts[0].approval as Record<string, unknown>).reason,
    "This approved call cannot run — its tool is not available on this turn. Ask the user before re-issuing it.",
  );
  assertEquals(parts[1].state, "approval-responded", "chip for a present tool must survive");
});

Deno.test("demoteKeptChipsWithUnknownTools: dynamic-tool chip for an absent tool demotes with the honest reason", () => {
  const history = [
    {
      role: "assistant",
      content: "",
      parts: [
        {
          type: "dynamic-tool",
          toolCallId: "call_dyn",
          toolName: "removed_tool",
          input: { x: 1 },
          state: "approval-responded",
          approval: { id: "a-dyn", approved: true },
        },
      ],
    },
  ];
  const demoted = demoteKeptChipsWithUnknownTools(history, new Set(["other_tool"]));
  const p = (demoted[0].parts as Array<Record<string, unknown>>)[0];
  assertEquals(p.state, "output-denied");
  assertEquals(
    (p.approval as Record<string, unknown>).reason,
    "This approved call cannot run — its tool is not available on this turn. Ask the user before re-issuing it.",
  );
});

Deno.test("demoteKeptChipsWithUnknownTools: terminal chips and absent parts untouched; returns same array when nothing changes", () => {
  const history = [
    { role: "user", content: "hi", parts: [{ type: "text", text: "hi" }] },
    {
      role: "assistant",
      content: "",
      parts: [toolChip("output-available", { output: { ok: true } })],
    },
  ];
  const out = demoteKeptChipsWithUnknownTools(history, new Set<string>());
  assertEquals(out, history, "nothing to demote → the input array returned untouched");
});

Deno.test("trimHistoryForReplay: oversized tool payloads are capped with a marker", () => {
  const big = "x".repeat(5_000);
  const history = [
    { role: "assistant", content: "", parts: [toolChip("output-available", { output: { rows: big } })] },
  ];
  const out = trimHistoryForReplay(history);
  const p = (out[0].parts as Array<Record<string, unknown>>)[0];
  const output = p.output as Record<string, unknown>;
  assertEquals(output.replay_truncated, true);
  assertEquals(typeof output.original_length, "number");
  assertEquals((output.preview as string).length <= 1_500, true);
  // Input (small) untouched.
  assertEquals(p.input, { query: "ada" });
});

Deno.test("trimHistoryForReplay: rows without parts and text-only rows pass through", () => {
  const history = [
    { role: "user", content: "hi", parts: [{ type: "text", text: "hi" }] },
    { role: "user", content: "legacy row without parts" },
  ];
  assertStrictEquals(trimHistoryForReplay(history)[0], history[0]);
  assertStrictEquals(trimHistoryForReplay(history)[1], history[1]);
});

Deno.test("trimHistoryForReplay: mixed row only rewrites the dangling chip", () => {
  const history = [
    {
      role: "assistant",
      content: "working on it",
      parts: [
        { type: "text", text: "working on it" },
        toolChip("output-available", { output: { ok: true } }),
        toolChip("approval-requested", { approval: { id: "z" } }),
      ],
    },
  ];
  const out = trimHistoryForReplay(history);
  const parts = out[0].parts as Array<Record<string, unknown>>;
  assertEquals(parts[0], { type: "text", text: "working on it" });
  assertEquals(parts[1].state, "output-available");
  assertEquals(parts[2].state, "output-denied");
});

/* ------------------- TASK-200 (DEC-085) excludeIds replay seam ------------------- */

import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: getHistory's raw-client param wraps admin-only, and history
// reads are caller-authority — so the executor-shaped test rides the store the
// way production does (run-agent-turn): the read client arrives as the store's
// historyReadClient slice.
import { supabaseTurnStore } from "./backends/supabase/turn-store.ts";

/** Minimal thenable query-builder stub capturing the .neq() filter chain. */
function fakeHistoryClient(captured: { neqs: number[] }) {
  const builder = {
    from: () => builder,
    select: () => builder,
    eq: () => builder,
    neq: (_col: string, id: number) => {
      captured.neqs.push(id);
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    then: (res?: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({
        data: [{ content: { id: "m1", role: "user", content: "hi", parts: [{ type: "text", text: "hi" }] }, token_count: 1 }],
        error: null,
      }).then(res, rej),
  };
  return builder as unknown as SupabaseClient;
}

/** History store shaped like the channel executor's: the stub client is BOTH
 *  the (untouched) admin and the dedicated history-read client. */
function fakeHistoryStore(captured: { neqs: number[] }) {
  const client = fakeHistoryClient(captured);
  return supabaseTurnStore({ admin: client, historyReadClient: client });
}

Deno.test("getHistory excludeIds: applies one .neq per excluded row (executor's pre-persisted anchor)", async () => {
  const captured: { neqs: number[] } = { neqs: [] };
  const out = await getHistory(fakeHistoryStore(captured), "thread-1", { excludeIds: [42, 43] });
  assertEquals(captured.neqs, [42, 43], "each excluded id becomes a neq filter BEFORE order/limit");
  assertEquals((out[0] as { id: string }).id, "m1", "rows map to content directly");
});

Deno.test("getHistory excludeIds: absent/empty option adds no filters (app-chat behavior unchanged)", async () => {
  const captured: { neqs: number[] } = { neqs: [] };
  await getHistory(fakeHistoryStore(captured), "thread-1", {});
  assertEquals(captured.neqs, [], "no neq filters when excludeIds is unset");
  await getHistory(fakeHistoryStore(captured), "thread-1", { excludeIds: [] });
  assertEquals(captured.neqs, [], "no neq filters when excludeIds is empty");
});
