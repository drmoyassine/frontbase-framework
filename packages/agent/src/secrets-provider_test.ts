// DEC-094 — unit tests for the Vault secrets hydrator. Uses throwaway
// SECRETS_TEST_* env names and cleans them up; run with --allow-env (-A).
// Run: node scripts/run-deno.mjs test --allow-all supabase/functions/_shared/secrets-provider_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { configureEnv } from "./kernel/env.ts";
import { createSecretsHydrator, type SecretsDbClient } from "./secrets-provider.ts";

/** Stub DB: returns `value` for every requested name, recording requests. */
function stubDb(value: string | null) {
  const requested: string[][] = [];
  const db: SecretsDbClient = {
    rpc: (_fn, args) => {
      requested.push(args._names);
      return Promise.resolve({
        data: value === null ? [] : args._names.map((n) => ({ name: n, value })),
        error: null,
      });
    },
  };
  return { db, requested };
}

function clean(...names: string[]) {
  for (const n of names) {
    try {
      Deno.env.delete(n);
    } catch { /* not set */ }
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env) delete env[n];
  }
}

Deno.test("hydration fills missing names, reports absent ones", async () => {
  const A = "SECRETS_TEST_A", B = "SECRETS_TEST_B";
  try {
    clean(A, B);
    const { db } = stubDb("v1");
    const r = await createSecretsHydrator(db, [A, B]).hydrate();
    assertEquals(r.hydrated, [A, B]);
    assertEquals(r.missing, []);
    assertEquals(Deno.env.get(A), "v1");
    assertEquals(Deno.env.get(B), "v1");
  } finally {
    clean(A, B);
  }
});

Deno.test("env wins: a host-set value is never fetched or overwritten", async () => {
  const A = "SECRETS_TEST_HOSTSET";
  try {
    clean(A);
    Deno.env.set(A, "host");
    const { db, requested } = stubDb("vault");
    const r = await createSecretsHydrator(db, [A]).hydrate();
    assertEquals(r.alreadyInEnv, [A]);
    assertEquals(r.hydrated, []);
    assertEquals(requested.length, 0); // not even asked for
    assertEquals(Deno.env.get(A), "host");
  } finally {
    clean(A);
  }
});

Deno.test("rotation propagates: owned names are re-fetched on later rounds", async () => {
  const A = "SECRETS_TEST_ROTATE";
  try {
    clean(A);
    let v = "v1";
    const requested: string[][] = [];
    const db: SecretsDbClient = {
      rpc: (_fn, args) => {
        requested.push(args._names);
        return Promise.resolve({ data: args._names.map((n) => ({ name: n, value: v })), error: null });
      },
    };
    const h = createSecretsHydrator(db, [A]);
    await h.hydrate();
    assertEquals(Deno.env.get(A), "v1");
    v = "v2"; // owner rotates in Vault
    const r2 = await h.hydrate();
    assertEquals(Deno.env.get(A), "v2"); // picked up WITHOUT a restart
    assertEquals(r2.hydrated, [A]);
    assertEquals(r2.alreadyInEnv, []); // owned ≠ host-set: it refreshes
    assertEquals(r2.missing, []);
    assertEquals(requested.length, 2);
  } finally {
    clean(A);
  }
});

Deno.test("a store handed over by the host (DEC-012): hydrated values are kept there, not in the environment", async () => {
  const A = "SECRETS_TEST_STORE";
  const values = new Map<string, string>();
  configureEnv({
    get: (n) => values.get(n),
    set: (n, v) => {
      values.set(n, v);
    },
  });
  try {
    clean(A);
    const { db } = stubDb("v1");
    const r = await createSecretsHydrator(db, [A]).hydrate();
    assertEquals(r.hydrated, [A]);
    assertEquals(values.get(A), "v1");
    assertEquals(Deno.env.get(A), undefined, "the environment was not written through a store");
  } finally {
    configureEnv(null);
    clean(A);
  }
});

Deno.test("missing names are reported and do not fail the round", async () => {
  const A = "SECRETS_TEST_PRESENT", B = "SECRETS_TEST_ABSENT";
  try {
    clean(A, B);
    const { db } = stubDb(null); // vault returns nothing
    const r = await createSecretsHydrator(db, [A, B]).hydrate();
    assertEquals(r.hydrated, []);
    assertEquals(r.missing, [A, B]);
  } finally {
    clean(A, B);
  }
});
