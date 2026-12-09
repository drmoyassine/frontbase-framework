// Unit tests for the DEC-088 per-account request-param injection helpers.
// Pure — no provider, no network: the base fetch is a stub capturing the body.
// Run: node scripts/run-deno.mjs test --allow-all --no-check supabase/functions/_shared/agent-model_test.ts
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  createBodyParamFetch,
  patchReasoningEffortChat,
  patchReasoningEffortResponses,
  patchMaxTokensChat,
  patchMaxTokensResponses,
  combineBodyPatches,
} from "./agent-model.ts";

/** Stub fetch capturing the (patched) body it was called with. */
function stubFetch() {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls.push(typeof init?.body === "string" ? init.body : "");
    return new Response("{}");
  };
  return { fetchImpl, calls };
}

Deno.test("createBodyParamFetch: patches a JSON body and re-serializes", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(fetchImpl, patchReasoningEffortChat("low"));
  await f("https://x/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "gpt-5.6-luna", stream: true }),
  });
  assertEquals(calls.length, 1);
  const body = JSON.parse(calls[0]) as Record<string, unknown>;
  assertEquals(body.reasoning_effort, "low");
  assertEquals(body.model, "gpt-5.6-luna");
  assertEquals(body.stream, true);
});

Deno.test("createBodyParamFetch: responses shape nests reasoning.effort", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(fetchImpl, patchReasoningEffortResponses("high"));
  await f("https://x/responses", {
    method: "POST",
    body: JSON.stringify({ model: "gpt-5.6-luna", input: [] }),
  });
  const body = JSON.parse(calls[0]) as { reasoning: { effort: string } };
  assertEquals(body.reasoning.effort, "high");
});

Deno.test("createBodyParamFetch: non-JSON body passes through untouched", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(fetchImpl, patchReasoningEffortChat("low"));
  await f("https://x", { method: "POST", body: "raw-bytes-not-json" });
  assertEquals(calls[0], "raw-bytes-not-json");
});

Deno.test("createBodyParamFetch: missing body passes through", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(fetchImpl, patchReasoningEffortChat("low"));
  await f("https://x", { method: "GET" });
  assertEquals(calls[0], "");
});

Deno.test("createBodyParamFetch: non-object JSON (array) passes through untouched", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(fetchImpl, patchReasoningEffortChat("low"));
  const arr = JSON.stringify([1, 2]);
  await f("https://x", { method: "POST", body: arr });
  assertEquals(calls[0], arr);
});

Deno.test("patch shapes: the chat knob targets the top-level field, responses the nested one", () => {
  const chat: Record<string, unknown> = {};
  patchReasoningEffortChat("medium")(chat);
  assertEquals(chat, { reasoning_effort: "medium" });

  const responses: Record<string, unknown> = {};
  patchReasoningEffortResponses("minimal")(responses);
  assertEquals((responses.reasoning as { effort: string }).effort, "minimal");
  assertEquals(Object.keys(responses), ["reasoning"], "no stray top-level reasoning_effort");
});

Deno.test("max-tokens patches: chat targets max_tokens, responses targets max_output_tokens", () => {
  const chat: Record<string, unknown> = {};
  patchMaxTokensChat(8192)(chat);
  assertEquals(chat, { max_tokens: 8192 });

  const responses: Record<string, unknown> = {};
  patchMaxTokensResponses(4096)(responses);
  assertEquals(responses, { max_output_tokens: 4096 });
});

Deno.test("combineBodyPatches: effort + max_tokens ride the same request (truncation fix)", async () => {
  const { fetchImpl, calls } = stubFetch();
  const f = createBodyParamFetch(
    fetchImpl,
    combineBodyPatches(patchReasoningEffortChat("low"), patchMaxTokensChat(8192)),
  );
  await f("https://x/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "glm-5.3-flash", stream: true }),
  });
  const body = JSON.parse(calls[0]) as Record<string, unknown>;
  assertEquals(body.reasoning_effort, "low");
  assertEquals(body.max_tokens, 8192);
  assertEquals(body.stream, true);
});

// Smoke: the module graph builds the responses provider without crashing at
// import time (the heavy npm: resolution happens under the Deno test runner).
Deno.test("agent-model module exposes the DEC-088 helpers", async () => {
  const mod = await import("./agent-model.ts");
  assertEquals(typeof mod.createResponsesProvider, "function");
  assertEquals(typeof mod.createBodyParamFetch, "function");
  assertStringIncludes(mod.createResponsesProvider.name, "createResponsesProvider");
});
