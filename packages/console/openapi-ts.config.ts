import { defineConfig } from '@hey-api/openapi-ts';

/**
 * Generated API client (CF-22 P0 / W2 — framework-owned since consolidation
 * phase 2, A-23).
 *
 * Source of truth: packages/backend/contracts/openapi.full.json — the vendored
 * full surface (389 ops; the 55 cloud-only ops are client-only until phase 4
 * implements them server-side). Regenerate with `pnpm --filter
 * @frontbase/console client:generate` after any contract change, and commit
 * the output: the committed src/client/ must reproduce byte-for-byte from
 * this config (the zod-sync gate pairs src/client/zod.gen.ts with the
 * worker-embedded copy in packages/backend/src/compat/zod.gen.ts).
 *
 * Output is fully generated — NEVER edit src/client/ by hand.
 */
export default defineConfig({
    input: '../backend/contracts/openapi.full.json',
    output: 'src/client',
    plugins: [
        // Keep the contract path relative. The console initializes the base URL
        // and auth interceptors in src/lib/api-client.ts before any SDK call.
        // The CI staleness gate requires committed output to match this config.
        '@hey-api/client-axios',
        '@tanstack/react-query',
        'zod',
    ],
});
