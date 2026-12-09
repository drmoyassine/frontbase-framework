// Tests for the 0.4.1 refresh-token session renewal (mint-user-token.ts).
// The GoTrue admin mint lane 401s on projects with legacy API keys disabled,
// so createSessionRenewer's PRIMARY lane is now the caller's refresh token
// (anon-key grant) with the mint as fallback. Pure — globalThis.fetch is
// stubbed in-process; no DB, no env, no real network.
// Run: npx --yes deno@2.1.6 test --allow-all --no-check core/mint-user-token_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createSessionRenewer, refreshUserToken } from "./mint-user-token.ts";

interface CapturedRequest {
  url: string;
  method: string;
  apikey?: string | null;
  authorization?: string | null;
  body?: unknown;
}

/** Swap globalThis.fetch for a stub; restores the original even on throw. */
function withFetchStub(
  stub: (url: string, init?: RequestInit) => Promise<Response>,
  fn: () => Promise<void>,
): Promise<void> {
  const orig = globalThis.fetch;
  globalThis.fetch = stub as typeof fetch;
  return fn().finally(() => {
    globalThis.fetch = orig;
  });
}

const JSON_RES = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const okRefresh = (refreshToken: string) =>
  JSON_RES({ access_token: "at-1", refresh_token: refreshToken });

Deno.test("refreshUserToken: posts the anon-key grant and returns both rotated tokens", async () => {
  let captured: CapturedRequest | null = null;
  await withFetchStub(async (url, init) => {
    captured = {
      url: String(url),
      method: init?.method ?? "GET",
      apikey: (init?.headers as Record<string, string>)?.apikey,
      authorization: (init?.headers as Record<string, string>)?.Authorization,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    return okRefresh("rt-rotated");
  }, async () => {
    const out = await refreshUserToken("https://supabase.example", "anon-key", "rt-original");
    assertEquals(out, { access_token: "at-1", refresh_token: "rt-rotated" });
  });
  assertEquals(captured!.url, "https://supabase.example/auth/v1/token?grant_type=refresh_token");
  assertEquals(captured!.method, "POST");
  assertEquals(captured!.apikey, "anon-key");
  assertEquals(captured!.authorization, "Bearer anon-key");
  assertEquals(captured!.body, { refresh_token: "rt-original" });
});

Deno.test("refreshUserToken: non-ok, malformed body, or network error → null (degrade, never throw)", async () => {
  await withFetchStub(async () => JSON_RES({ message: "Invalid Refresh Token" }, 401), async () => {
    assertEquals(await refreshUserToken("https://s.example", "k", "rt"), null);
  });
  await withFetchStub(async () => JSON_RES({ access_token: "at" }), async () => {
    // missing refresh_token in the body — rotation unknown → not a success
    assertEquals(await refreshUserToken("https://s.example", "k", "rt"), null);
  });
  await withFetchStub(async () => {
    throw new Error("network down");
  }, async () => {
    assertEquals(await refreshUserToken("https://s.example", "k", "rt"), null);
  });
});

Deno.test("createSessionRenewer: refresh lane is PRIMARY — mint never called while refresh works", async () => {
  let fetches = 0;
  let mints = 0;
  const renew = createSessionRenewer({
    admin: async () => {
      mints++;
      return "minted-jwt";
    },
    authUserId: "u1",
    supabaseUrl: "https://supabase.example",
    anonKey: "anon-key",
    refreshToken: "rt-0",
  });
  await withFetchStub(async () => {
    fetches++;
    return okRefresh("rt-1");
  }, async () => {
    assertEquals(await renew!(), "at-1");
    assertEquals(await renew!(), "at-1");
  });
  assertEquals(fetches, 2, "both renewals rode the refresh grant");
  assertEquals(mints, 0, "the admin mint fallback stayed untouched");
});

Deno.test("createSessionRenewer: tracks GoTrue's ROTATION — the second grant sends the rotated token", async () => {
  const bodies: unknown[] = [];
  let call = 0;
  const renew = createSessionRenewer({
    admin: async () => "minted-jwt",
    authUserId: "u1",
    supabaseUrl: "https://supabase.example",
    anonKey: "anon-key",
    refreshToken: "rt-0",
  });
  await withFetchStub(async (_url, init) => {
    call++;
    bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
    return okRefresh(call === 1 ? "rt-1" : "rt-2");
  }, async () => {
    assertEquals(await renew!(), "at-1");
    assertEquals(await renew!(), "at-1");
  });
  assertEquals(bodies, [{ refresh_token: "rt-0" }, { refresh_token: "rt-1" }]);
});

Deno.test("createSessionRenewer: refresh failure falls back to the mint; total failure exhausts", async () => {
  let mints = 0;
  const mint = async (_uid: string) => {
    mints++;
    return mints === 1 ? "jwt-1" : null;
  };
  const renew = createSessionRenewer({
    admin: mint,
    authUserId: "u1",
    supabaseUrl: "https://supabase.example",
    anonKey: "anon-key",
    refreshToken: "rt-dead",
  });
  await withFetchStub(async () => JSON_RES({ message: "Invalid Refresh Token" }, 401), async () => {
    assertEquals(await renew!(), "jwt-1", "refresh failed → mint fallback answered");
    assertEquals(await renew!(), null, "second renewal: mint failed → null");
    assertEquals(await renew!(), null, "exhausted — no third mint");
  });
  assertEquals(mints, 2, "fallback semantics identical to the pre-0.4.1 contract");
});

Deno.test("createSessionRenewer: one failed refresh retires the dead token for the turn (no per-call hammering)", async () => {
  let fetches = 0;
  const renew = createSessionRenewer({
    admin: async () => "jwt-from-mint",
    authUserId: "u1",
    supabaseUrl: "https://supabase.example",
    anonKey: "anon-key",
    refreshToken: "rt-dead",
  });
  await withFetchStub(async () => {
    fetches++;
    return JSON_RES({ message: "Invalid Refresh Token" }, 401);
  }, async () => {
    assertEquals(await renew!(), "jwt-from-mint");
    assertEquals(await renew!(), "jwt-from-mint");
    assertEquals(await renew!(), "jwt-from-mint");
  });
  assertEquals(fetches, 1, "the dead refresh token is tried ONCE, then retired for the turn");
});

Deno.test("createSessionRenewer: legacy positional form unchanged (mint-only, no refresh lane)", async () => {
  let fetches = 0;
  let mints = 0;
  const renew = createSessionRenewer(async () => {
    mints++;
    return mints === 1 ? "jwt-legacy" : null;
  }, "u1");
  await withFetchStub(async () => {
    fetches++;
    return okRefresh("rt-1");
  }, async () => {
    assertEquals(await renew!(), "jwt-legacy");
    assertEquals(await renew!(), null);
  });
  assertEquals(fetches, 0, "no supabaseUrl/anonKey → the refresh lane never arms");
  assertEquals(mints, 2, "first renewal minted OK; the second minted again and ITS null exhausted");
});

Deno.test("createSessionRenewer: no authUserId → undefined renewer (both forms)", () => {
  assertEquals(createSessionRenewer(async () => "jwt", ""), undefined);
  assertEquals(
    createSessionRenewer({
      authUserId: "",
      supabaseUrl: "https://supabase.example",
      anonKey: "k",
      refreshToken: "rt",
    }),
    undefined,
  );
});
