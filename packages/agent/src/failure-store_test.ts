// Unit tests for the failure-capture redact() helper (TASK-208 / AC-06).
// Pure — no DB, no env. The import itself is safe: failure-store.ts only
// imports Supabase types (erased at compile time).
// Plus the 0.4.7 write/resolve contract: writeFailure returns the inserted
// row id (the capture the turn path holds), and resolveFailure flips exactly
// that row to resolved with the recovery merged into the ORIGINAL details.
// Run: deno task test (from core/) — pure, no network, no env.
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { redact, writeFailure, resolveFailure } from "./failure-store.ts";
import type { TurnStore } from "./backends/turn-store.ts";

const R = "[redacted]";

Deno.test("redact: scrubs sensitive scalar keys", () => {
  assertEquals(
    redact({
      password: "hunter2",
      token: "abc",
      access_token: "at",
      refresh_token: "rt",
      api_key: "sk-123",
      email: "a@b.c",
      phone: "+20100",
      full_name: "Ada Lovelace",
      first_name: "Ada",
      last_name: "Lovelace",
      note: "private",
      description: "d",
      body: "b",
      content: "c",
      message_content: "m",
      whatsapp_link: "wa.me/x",
    }),
    {
      password: R,
      token: R,
      access_token: R,
      refresh_token: R,
      api_key: R,
      email: R,
      phone: R,
      full_name: R,
      first_name: R,
      last_name: R,
      note: R,
      description: R,
      body: R,
      content: R,
      message_content: R,
      whatsapp_link: R,
    },
  );
});

Deno.test("redact: key matching is case-insensitive", () => {
  assertEquals(
    redact({
      Password: "p",
      API_KEY: "k",
      Token: "t",
      ACCESS_TOKEN: "at",
      Message_Content: "m",
      EMAIL: "e",
    }),
    { Password: R, API_KEY: R, Token: R, ACCESS_TOKEN: R, Message_Content: R, EMAIL: R },
  );
});

Deno.test("redact: camelCase / kebab-case variants of sensitive keys are redacted too", () => {
  // Tool args are captured in whatever casing the tool schema uses — an
  // apiKey must not slip past a snake_case SENSITIVE_KEYS set (it did before
  // normalizeSensitiveKey: toLowerCase("apiKey") = "apikey" matched nothing).
  assertEquals(
    redact({
      apiKey: "sk-123",
      accessToken: "at",
      refreshToken: "rt",
      firstName: "Ada",
      lastName: "Lovelace",
      fullName: "Ada Lovelace",
      messageContent: "m",
      whatsappLink: "wa.me/x",
      "message-content": "m2",
    }),
    {
      apiKey: R,
      accessToken: R,
      refreshToken: R,
      firstName: R,
      lastName: R,
      fullName: R,
      messageContent: R,
      whatsappLink: R,
      "message-content": R,
    },
  );
});

Deno.test("redact: non-sensitive keys pass through untouched", () => {
  const input = {
    source: "agent_tool",
    kind: "search_contacts",
    severity: "high",
    id: 7,
    count: 0,
    enabled: false,
    nested_ok: true,
  };
  assertEquals(redact(input), input);
  // Documents the CURRENT key set: "authorization" / bearer headers are NOT in
  // SENSITIVE_KEYS (only token/access_token/refresh_token/api_key are). If this
  // test starts failing, someone changed the redaction policy — update deliberately.
  assertEquals(redact({ authorization: "Bearer xyz" }), { authorization: "Bearer xyz" });
});

Deno.test("redact: walks nested objects", () => {
  assertEquals(
    redact({
      toolName: "log_internal_note",
      args: { applicant_id: 5, note: "secret note" },
      meta: { ok: true, deeper: { token: "t", keep: "v" } },
    }),
    {
      toolName: "log_internal_note",
      args: { applicant_id: 5, note: R },
      meta: { ok: true, deeper: { token: R, keep: "v" } },
    },
  );
});

Deno.test("redact: walks arrays element-wise", () => {
  assertEquals(
    redact([
      { token: "t" },
      { id: 2 },
      "plain string",
      42,
      null,
      [{ api_key: "k" }],
    ]),
    [{ token: R }, { id: 2 }, "plain string", 42, null, [{ api_key: R }]],
  );
});

Deno.test("redact: a sensitive key holding an OBJECT replaces the whole value wholesale", () => {
  // The value is replaced before recursion — inner keys never get a chance.
  // (Typed as Record so the T-preserving generic accepts the narrower result.)
  const input: Record<string, unknown> = { content: { deep: { password: "x", harmless: 1 } } };
  assertEquals(redact(input), { content: R });
});

Deno.test("redact: never mutates the input", () => {
  const input = { password: "hunter2", meta: { token: "t" }, list: [{ email: "e" }] };
  redact(input);
  assertEquals(input, { password: "hunter2", meta: { token: "t" }, list: [{ email: "e" }] });
});

Deno.test("redact: cycles are guarded, not blown", () => {
  const obj: Record<string, unknown> = { id: 1 };
  obj.self = obj;
  const out = redact(obj) as Record<string, unknown>;
  assertEquals(out.id, 1);
  assertEquals(out.self, R);
});

Deno.test("redact: primitives and null pass through as-is", () => {
  assertEquals(redact("a string"), "a string");
  assertEquals(redact(42), 42);
  assertEquals(redact(true), true);
  assertEquals(redact(null), null);
  assertEquals(redact(undefined), undefined);
});

/* ---------------- 0.4.7: write/resolve failure-row contract ---------------- */

/** Minimal recording TurnStore: insertFailure mints sequential ids,
 *  updateFailureRow records (id, fields) pairs. `updateFailureRow: null` in
 *  `over` models a backend WITHOUT the optional slice. */
function recordingFailureStore(
  over: {
    insertFailure?: TurnStore["insertFailure"];
    updateFailureRow?: TurnStore["updateFailureRow"] | null;
  } = {},
) {
  const inserts: Record<string, unknown>[] = [];
  const updates: Array<[number, Record<string, unknown>]> = [];
  let nextId = 4242;
  const store: Record<string, unknown> = {
    insertInteraction: async () => ({ data: [], error: null }),
    insertFailure: over.insertFailure ?? (async (row: Record<string, unknown>) => {
      inserts.push(row);
      return { data: [{ id: nextId++ }], error: null };
    }),
  };
  if (over.updateFailureRow !== null) {
    store.updateFailureRow = over.updateFailureRow ??
      (async (id: number, fields: Record<string, unknown>) => {
        updates.push([id, fields]);
        return { data: null, error: null };
      });
  }
  return { store: store as unknown as TurnStore, inserts, updates };
}

Deno.test("writeFailure: returns the inserted row id (the capture the turn path holds)", async () => {
  const { store, inserts } = recordingFailureStore();
  const row = await writeFailure(store, {
    source: "agent_model",
    kind: "streamText",
    message: "AI_RetryError: 429",
    details: { profile_id: "p1", model: "glm-5.3" },
  });
  assertEquals(row, { id: 4242 }, "the id is what resolveFailure will be pointed at");
  assertEquals(inserts.length, 1);
  assertEquals(inserts[0]!.status, "open");
  assertEquals(inserts[0]!.source, "agent_model");
});

Deno.test("writeFailure: insert error THROWS (the caller's catch logs it)", async () => {
  const { store } = recordingFailureStore({
    insertFailure: async () => ({ data: null, error: { message: "connection refused" } }),
  });
  await assertRejects(
    () => writeFailure(store, { source: "agent_model", message: "x" }),
    Error,
    "writeFailure insert failed",
  );
});

Deno.test("resolveFailure: marks the captured row resolved, recovery merged ON TOP of the original details", async () => {
  const { store, updates } = recordingFailureStore();
  const captured = await writeFailure(store, {
    source: "agent_model",
    kind: "streamText",
    message: "AI_RetryError: 429",
    details: { profile_id: "p1", model: "glm-5.3", run_id: "r-9" },
  });
  const ok = await resolveFailure(store, { id: captured!.id, details: { profile_id: "p1", model: "glm-5.3", run_id: "r-9" }, recoveredVia: "fallback" });
  assertEquals(ok, true);
  assertEquals(updates.length, 1, "exactly one row touched — the captured id, never a bulk update");
  const [id, fields] = updates[0]!;
  assertEquals(id, 4242);
  assertEquals(fields.status, "resolved");
  assertEquals(typeof fields.resolved_at, "string");
  const details = fields.details as Record<string, unknown>;
  assertEquals(details.profile_id, "p1", "the original details survive the merge");
  assertEquals(details.model, "glm-5.3");
  assertEquals(details.run_id, "r-9");
  assertEquals(details.recovered_via, "fallback");
  assertEquals(details.resolved_by, "kernel-auto");
  assertEquals(details.resolved_at, fields.resolved_at, "details stamp mirrors the column stamp");
  assertEquals("resolved_by" in fields, false, "the uuid resolved_by COLUMN is untouched — kernel-auto rides in details");
});

Deno.test("resolveFailure: a store without the optional slice returns false (rows stay open, never a throw)", async () => {
  const { store, updates } = recordingFailureStore({ updateFailureRow: null });
  const ok = await resolveFailure(store, { id: 4242, details: {}, recoveredVia: "fallback" });
  assertEquals(ok, false);
  assertEquals(updates, []);
});

Deno.test("resolveFailure: update error THROWS (the turn path logs it and moves on)", async () => {
  const { store } = recordingFailureStore({
    updateFailureRow: async () => ({ data: null, error: { message: "row-level security" } }),
  });
  await assertRejects(
    () => resolveFailure(store, { id: 4242, recoveredVia: "fallback" }),
    Error,
    "resolveFailure update failed",
  );
});
