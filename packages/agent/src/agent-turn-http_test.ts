// Unit tests for the turn's HTTP entry point (DEC-012): where it reads the
// host's settings from. A local server stands in for the platform's auth
// endpoint and records what reached it; nothing leaves the machine.
// Run: deno task test (from core/)
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleAgentTurnRequest } from "./agent-turn-http.ts";
import { configureEnv, type EnvStore } from "./kernel/env.ts";

/** The names the entry point reads (agent-turn-http.ts), as it spells them. */
const URL_NAME = "SUPABASE_URL", KEY_NAME = "SUPABASE_ANON_KEY";

/**
 * A caller's token in the shape the platform's client decodes: three
 * base64url parts (a symmetric-algorithm header, so the client confirms the
 * token with the auth endpoint) — the signature is never checked for that
 * shape, but every part must be well-formed base64url.
 */
function tokenFor(sub: string): string {
  const b64url = (s: string) =>
    btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      sub,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
  );
  return `${header}.${payload}.test-sig`;
}

/** The auth endpoint of a platform: answers every lookup with a user. */
function authEndpoint() {
  const seen: Array<
    { path: string; apikey: string | null; authorization: string | null }
  > = [];
  const server = Deno.serve({
    hostname: "127.0.0.1",
    port: 0,
    onListen: () => {},
  }, (req) => {
    seen.push({
      path: new URL(req.url).pathname,
      apikey: req.headers.get("apikey"),
      authorization: req.headers.get("authorization"),
    });
    return Response.json({ id: "user-1", aud: "authenticated" });
  });
  return {
    seen,
    url: `http://127.0.0.1:${(server.addr as Deno.NetAddr).port}`,
    close: () => server.shutdown(),
  };
}

/** A turn request that carries a caller and no valid body. */
function turnRequest(token: string): Request {
  return new Request("https://turn.test/agent-turn", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: "not a JSON body",
  });
}

/** What proves the entry point reached the auth endpoint with given values. */
function assertReachedAuth(
  auth: Awaited<ReturnType<typeof authEndpoint>>,
  token: string,
  anonKey: string,
) {
  // It passed the caller's check against the platform's auth endpoint (the
  // address it was given) and stopped at the body.
  assertEquals(auth.seen.length, 1);
  assertEquals(auth.seen[0]?.path, "/auth/v1/user");
  assertEquals(auth.seen[0]?.apikey, anonKey);
  assertEquals(auth.seen[0]?.authorization, `Bearer ${token}`);
}

Deno.test("the turn's HTTP entry reads the host's settings through a store handed over", async () => {
  const auth = await authEndpoint();
  const token = tokenFor("user-1");
  const reads: string[] = [];
  const store: EnvStore = {
    get: (name) => {
      reads.push(name);
      return name === URL_NAME
        ? auth.url
        : name === KEY_NAME
        ? "anon-from-the-store"
        : undefined;
    },
  };
  try {
    configureEnv(store);
    const res = await handleAgentTurnRequest(turnRequest(token));
    assertEquals(res.status, 400);
    assertEquals(await res.json(), { error: "Invalid JSON body" });
    assertReachedAuth(auth, token, "anon-from-the-store");
    assertEquals(reads.includes(URL_NAME), true);
  } finally {
    configureEnv(null);
    await auth.close();
  }
});

Deno.test("the turn's HTTP entry reads the host's own environment when no store is handed over", async () => {
  const auth = await authEndpoint();
  const token = tokenFor("user-2");
  const previousUrl = Deno.env.get(URL_NAME),
    previousKey = Deno.env.get(KEY_NAME);
  try {
    configureEnv(null);
    Deno.env.set(URL_NAME, auth.url);
    Deno.env.set(KEY_NAME, "anon-from-the-environment");
    const res = await handleAgentTurnRequest(turnRequest(token));
    assertEquals(res.status, 400);
    assertReachedAuth(auth, token, "anon-from-the-environment");
  } finally {
    configureEnv(null);
    if (previousUrl === undefined) Deno.env.delete(URL_NAME);
    else Deno.env.set(URL_NAME, previousUrl);
    if (previousKey === undefined) Deno.env.delete(KEY_NAME);
    else Deno.env.set(KEY_NAME, previousKey);
    await auth.close();
  }
});

Deno.test("the turn's HTTP entry still takes its settings as an argument, ahead of both", async () => {
  const auth = await authEndpoint();
  const token = tokenFor("user-3");
  const reads: string[] = [];
  try {
    configureEnv({
      get: (name) => {
        reads.push(name);
        return undefined;
      },
    });
    const res = await handleAgentTurnRequest(turnRequest(token), {
      env: {
        supabaseUrl: auth.url,
        anonKey: "anon-as-an-argument",
        serviceKey: "service",
        lovableApiKey: "",
        agentContactId: "77",
      },
    });
    assertEquals(res.status, 400);
    assertReachedAuth(auth, token, "anon-as-an-argument");
    assertEquals(reads, [], "nothing was read from a store or an environment");
  } finally {
    configureEnv(null);
    await auth.close();
  }
});
