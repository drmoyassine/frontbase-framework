/**
 * SecretsProvider (DEC-094) — Vault-backed secret hydration for the
 * dual-target kernel (DEC-093).
 *
 * Design: HYDRATION, not call-site rewiring. A long-lived host (the Docker
 * agent-runtime service) fetches the secret inventory from Supabase Vault at
 * startup and on a TTL, and sets any name it doesn't already own into the
 * process env. Env always wins for values the host set explicitly, and names
 * hydrated by a previous round ARE re-fetched (owned) — so rotation in Vault
 * propagates within one TTL without redeploys.
 *
 * Reads go through the SECURITY DEFINER RPC `read_service_secrets`
 * (service_role JWT only) because `vault.decrypted_secrets` is not — and must
 * never be — exposed via PostgREST.
 *
 * Supabase Edge never calls this: its functions read edge env natively
 * (EnvSecretsProvider is simply "do nothing"). Converging edge onto Vault is
 * stage-1 work.
 *
 * Logging discipline: NAMES only. Values are never logged.
 */
import { envGet, envSet } from "./kernel/env.ts";

/**
 * Minimal structural client (supabase-js admin) so tests can stub it.
 * PromiseLike, not Promise: supabase-js rpc() returns a PostgrestFilterBuilder,
 * which is a thenable without .catch/.finally — structural Promise fails.
 */
export interface SecretsDbClient {
  rpc(
    fn: "read_service_secrets",
    args: { _names: string[] },
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/**
 * Secrets the agent-runtime turn pipeline + its tools resolve by name.
 * Bootstrap vars are deliberately absent (chicken-and-egg / trust anchors):
 * SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
 * INTERNAL_INVOKE_SECRET — plus tuning: PORT, MAX_TURN_MS, JOB_RUNNER_URL.
 * Channel-inbound env (CHATWOOT_*, MINIO_*, AGENT_CHANNEL_*) is not read by
 * this service; add names here when a host that needs them opts in.
 */
export const VAULT_SECRET_NAMES: readonly string[] = [
  "AGENT_TEXT_MODEL_API_KEY", // happy-path text model key — vendor-neutral canonical name (agent-profile buildModel fallback)
  "LOVABLE_API_KEY", // legacy alias of the above (Lovable-era name; kept so existing Vault rows and envs still hydrate)
  "ZAI_API_KEY", // llm_accounts.api_key_secret_name (zai-glm-5-turbo + ZAI_VISION)
  "OPENAI_KEY", // llm_accounts.api_key_secret_name (OpenAI fallback)
  "AGENT_CONTACT_ID", // the consumer agent's own contact id (sender attribution)
  "AGENT_API_KEY", // send_email → agent-create-communication edge fn
  "N8N_SEND_WEBHOOK_URL", // send_whatsapp → n8n wrapper workflow
  "N8N_OUTBOUND_API_KEY",
  "PARSE_RUNNER_URL", // parse_document / parse-batch → liteparse runner
  "PARSE_RUNNER_API_KEY",
  "SITE_URL", // get_url tool origin fallback
];

export interface HydrationResult {
  /** Names fetched from Vault and (re)set into env this round. */
  hydrated: string[];
  /** Names skipped because the host env already had a value (env wins). */
  alreadyInEnv: string[];
  /** Names wanted but absent from Vault. */
  missing: string[];
}

/**
 * Reads and writes go through the kernel's one settings accessor
 * (kernel/env.ts). With no store handed over by the host, a kept value lands
 * in both of the host's idioms — what this module did itself before — because
 * the kernel reads either and a consumer's tools may read Node's directly.
 */
function envHas(name: string): boolean {
  const v = envGet(name);
  return typeof v === "string" && v.length > 0;
}

export function createSecretsHydrator(
  db: SecretsDbClient,
  names: readonly string[] = VAULT_SECRET_NAMES,
): {
  hydrate: () => Promise<HydrationResult>;
  /** Starts the TTL refresh loop (process lifetime — the id is deliberately not returned: Deno and Node libs type it differently). */
  startRefresh: (ttlMs?: number) => void;
} {
  /** Names a previous round hydrated — re-fetch these so rotation lands. */
  const owned = new Set<string>();

  async function hydrate(): Promise<HydrationResult> {
    const alreadyInEnv = names.filter((n) => !owned.has(n) && envHas(n));
    const wanted = [...new Set(names.filter((n) => owned.has(n) || !envHas(n)))];
    if (wanted.length === 0) {
      return { hydrated: [], alreadyInEnv, missing: [] };
    }
    const { data, error } = await db.rpc("read_service_secrets", { _names: wanted });
    if (error) throw new Error(`read_service_secrets failed: ${error.message}`);
    const rows = (Array.isArray(data) ? data : []) as Array<{ name?: unknown; value?: unknown }>;
    const hydrated: string[] = [];
    for (const row of rows) {
      if (typeof row?.name === "string" && typeof row.value === "string" && row.value.length > 0) {
        envSet(row.name, row.value);
        owned.add(row.name);
        hydrated.push(row.name);
      }
    }
    const hydratedSet = new Set(hydrated);
    return {
      hydrated,
      alreadyInEnv,
      missing: wanted.filter((n) => !hydratedSet.has(n)),
    };
  }

  function startRefresh(ttlMs = 300_000): void {
    setInterval(() => {
      hydrate()
        .then((r) => {
          if (r.hydrated.length > 0 || r.missing.length > 0) {
            console.info(
              `[secrets] vault refresh: updated [${r.hydrated.join(", ")}] missing [${r.missing.join(", ")}]`,
            );
          }
        })
        .catch((err: unknown) => {
          console.error(
            `[secrets] vault refresh failed (serving current env): ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }, ttlMs);
  }

  return { hydrate, startRefresh };
}
