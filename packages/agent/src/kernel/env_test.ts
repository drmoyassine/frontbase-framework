// Unit tests for the kernel's one settings accessor (DEC-012), and for the
// engine reading through it. Throwaway ENV_TEST_* names only, each cleaned up
// after; run with --allow-env (-A). No network: the one fetch is stubbed.
// Run: deno task test (from core/)
import {
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { generateText } from "ai";
import { configureEnv, envGet, envSet, type EnvStore } from "./env.ts";
import {
  buildModelFromAccount,
  resolveMaxOutputTokens,
} from "../agent-profile.ts";

const A = "ENV_TEST_A";

type NodeProcess = { env?: Record<string, string | undefined> };
const nodeEnv = () => (globalThis as { process?: NodeProcess }).process?.env;

/** Remove a name from both of the host's idioms. */
function clean(...names: string[]) {
  for (const n of names) {
    try {
      Deno.env.delete(n);
    } catch { /* not set */ }
    delete nodeEnv()?.[n];
  }
}

/** A store a host could hand over: a map with `get` and `set`. */
function mapStore() {
  const values = new Map<string, string>();
  const store: EnvStore & { values: Map<string, string> } = {
    values,
    get: (name) => values.get(name),
    set: (name, value) => {
      values.set(name, value);
    },
  };
  return store;
}

Deno.test("env, no store: a setting kept in the host's environment is read back, by both idioms", () => {
  try {
    configureEnv(null);
    clean(A);
    assertEquals(envGet(A), undefined, "a name the host does not have");
    envSet(A, "kept");
    assertEquals(envGet(A), "kept");
    // Both idioms see it, as before the accessor: a consumer's tools may read
    // Node's directly.
    assertEquals(Deno.env.get(A), "kept");
    assertEquals(nodeEnv()?.[A], "kept");
  } finally {
    clean(A);
  }
});

Deno.test("env, no store: a value set through either idiom is read", () => {
  try {
    configureEnv(null);
    clean(A);
    Deno.env.set(A, "from-deno");
    assertEquals(envGet(A), "from-deno");
    clean(A);
    nodeEnv()![A] = "from-node";
    assertEquals(envGet(A), "from-node");
  } finally {
    clean(A);
  }
});

Deno.test("env, a store: the kernel reads and keeps settings there, and nowhere else", () => {
  const store = mapStore();
  configureEnv(store);
  try {
    clean(A);
    Deno.env.set(A, "the host's value");
    assertEquals(
      envGet(A),
      undefined,
      "a store handed over is the one place the kernel reads",
    );
    store.values.set(A, "the store's value");
    assertEquals(envGet(A), "the store's value");
    envSet(A, "kept");
    assertEquals(store.values.get(A), "kept");
    assertEquals(
      Deno.env.get(A),
      "the host's value",
      "a store handed over is the one place the kernel keeps",
    );
  } finally {
    configureEnv(null);
    clean(A);
  }
});

Deno.test("env: nothing is cached — a value that changes is seen by the next read", () => {
  const store = mapStore();
  try {
    configureEnv(store);
    assertEquals(envGet(A), undefined);
    store.values.set(A, "first");
    assertEquals(envGet(A), "first");
    store.values.set(A, "second");
    assertEquals(envGet(A), "second");
    // …and the same for the host's environment, which secrets-provider writes.
    configureEnv(null);
    clean(A);
    assertEquals(envGet(A), undefined);
    envSet(A, "first");
    assertEquals(envGet(A), "first");
    envSet(A, "second");
    assertEquals(envGet(A), "second");
  } finally {
    configureEnv(null);
    clean(A);
  }
});

Deno.test("env: a store that cannot keep a value refuses the write instead of dropping it", () => {
  configureEnv({ get: (name) => name === A ? "fixed" : undefined });
  try {
    assertThrows(() => envSet(A, "kept"), Error, "cannot keep");
    assertEquals(envGet(A), "fixed");
  } finally {
    configureEnv(null);
  }
});

Deno.test("env: configureEnv(null) returns the kernel to the host's environment", () => {
  try {
    clean(A);
    const store = mapStore();
    store.values.set(A, "the store's value");
    configureEnv(store);
    assertEquals(envGet(A), "the store's value");
    configureEnv(null);
    assertEquals(envGet(A), undefined, "the store's value does not follow");
    Deno.env.set(A, "the host's value");
    assertEquals(envGet(A), "the host's value");
  } finally {
    configureEnv(null);
    clean(A);
  }
});

/** One OpenAI-compatible chat completion, as the wire answers a call. */
function chatReply(): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-kernel-test",
      object: "chat.completion",
      created: 1,
      model: "test-model",
      choices: [{
        index: 0,
        message: { role: "assistant", content: "ok" },
        finish_reason: "stop",
      }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

Deno.test("the engine reads a model account's key and the output budget through the accessor", async () => {
  // The name the account's key is kept under, and the budget's name.
  const KEY = "ENV_TEST_ACCOUNT_KEY", BUDGET = "KERNEL_MAX_OUTPUT_TOKENS";
  const previousBudget = Deno.env.get(BUDGET);
  const store = mapStore();
  store.values.set(KEY, "from-the-store");
  store.values.set(BUDGET, "1234");
  const seen: Array<
    { url: string; authorization: string | null; body: string }
  > = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    seen.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization"),
      body: String(init?.body ?? ""),
    });
    return Promise.resolve(chatReply());
  }) as typeof fetch;
  try {
    // The host's environment holds a different key under the same name: with a
    // store handed over, it is not consulted.
    clean(KEY);
    Deno.env.set(KEY, "from-the-host");
    configureEnv(store);
    assertEquals(
      resolveMaxOutputTokens(null),
      1234,
      "the budget comes from the store",
    );
    const { model } = buildModelFromAccount(
      {
        id: "acc-1",
        name: "custom",
        kind: "openai_compatible",
        endpoint_url: "https://model.test/v1",
        api_key_secret_name: KEY,
        extra_headers: null,
        default_model: null,
        supports_vision: null,
      },
      "test-model",
      "",
    );
    const out = await generateText({ model, prompt: "hi" });
    assertEquals(out.text, "ok");
    assertEquals(seen.length, 1);
    assertEquals(seen[0]?.url, "https://model.test/v1/chat/completions");
    assertEquals(seen[0]?.authorization, "Bearer from-the-store");
    assertEquals(
      JSON.parse(seen[0]!.body).max_tokens,
      1234,
      "the budget reaches the request",
    );

    // Without a store, the host's environment is read, as the engine always did.
    configureEnv(null);
    const built = buildModelFromAccount(
      {
        id: "acc-1",
        name: "custom",
        kind: "openai_compatible",
        endpoint_url: "https://model.test/v1",
        api_key_secret_name: KEY,
        extra_headers: null,
        default_model: null,
        supports_vision: null,
      },
      "test-model",
      "",
    );
    await generateText({ model: built.model, prompt: "hi" });
    assertEquals(seen[1]?.authorization, "Bearer from-the-host");
  } finally {
    globalThis.fetch = originalFetch;
    configureEnv(null);
    clean(KEY);
    if (previousBudget === undefined) clean(BUDGET);
    else Deno.env.set(BUDGET, previousBudget);
  }
});
