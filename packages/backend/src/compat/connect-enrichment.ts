/**
 * Connect-time enrichment — per-provider
 * connect handlers.
 *
 * Called from the POST/PUT /api/edge-providers/ handlers after the base config is
 * built: fetches the *extra* credentials the API stores beyond the bare token
 * (Supabase api-keys + jwt_secret, Cloudflare account_id, …) and returns the
 * merged config to encrypt + persist. Best-effort: enrichers swallow fetch
 * failures and return the input unchanged, so connect still succeeds with the
 * bare token when enrichment is unavailable.
 */
import { ENRICHERS } from './providers/index.js';
import type { ApiFetch } from './external-http.js';

/** Enrich a provider config at connect time. Returns merged config to persist. */
export async function enrichProviderConfig(
    provider: string,
    config: Record<string, unknown>,
    externalFetch: ApiFetch,
): Promise<Record<string, unknown>> {
    const enrich = ENRICHERS[provider];
    return enrich ? enrich(config, externalFetch) : config;
}
