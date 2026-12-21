# @frontbase/console

This package owns the Frontbase admin console. Run `pnpm console:build` at the framework root to build and stage it.

## Layout notes

- **`packages/*` (nested) are NOT workspace packages.** They are source dirs
  resolved by aliases (`vite.config.ts`, `tsconfig(.app).json` paths,
  `vitest.config.ts` — four places that must stay in sync). The pnpm workspace glob `packages/*` is
  single-segment and deliberately does not match `packages/console/packages/*`;
  don't "fix" that. Their bare imports (`recharts`, `liquidjs`, …) resolve by
  walking up to this package's `node_modules`.
- **Deliberately no `@frontbase/builder` alias.** The framework workspace ships
  a real `@frontbase/builder`. The property panel imports only its browser-safe
  `/descriptor` and generated `/descriptor/builtins` exports. Build Builder after
  edge-core before running Console separately. Run `pnpm -r build` for both.
- **`src/client/`** is a committed generated API client (hey-api) from the
  framework-owned spec (`packages/backend/contracts/openapi.full.json`,
  `openapi-ts.config.ts`). It must regenerate **byte-identically**
  (`pnpm --filter @frontbase/console client:generate` → clean `git diff`; CI
  enforces this, and `scripts/check-client-sync.mjs` asserts the zod schemas
  stay byte-equal to the worker's compat copy). Never hand-edit generated
  files; the runtime base URL is overridden in `src/lib/api-client.ts`.
- **`src/sw/builder-sw.ts`** imports `@frontbase/edge-core` — a real workspace
  dependency of this package (`"workspace:*"`), resolved at build time to the
  compiled dist. Build edge-core first (`pnpm -r build` does this for you).

## Commands

| Command (from framework root) | What it does |
|---|---|
| `pnpm console:build` | Build this package (`vite build --mode community` → base `/frontbase-admin/`) and stage dist → `examples/cf-full/console-dist/frontbase-admin` |
| `pnpm console:check` | Validate the staged artifact (shell ↔ bundles, builder-sw.js, `.assetsignore`; `--require-hydrate` adds the staged hydration bundle) |
| `pnpm --filter @frontbase/console client:generate` | Regenerate `src/client` from `packages/backend/contracts/openapi.full.json` (must commit byte-identical) |
| `pnpm --filter @frontbase/console dev` | Vite dev server (proxies `/api`, `/static`, `/builder` → wrangler dev :8787) |

The staged `console-dist/` output is untracked — nothing under it gets
committed. `build` is pinned to `--mode community` so the self-host base path
holds even if a local `.env` says otherwise.

## Reproducible builds

Use the workspace lockfile and `pnpm install --frozen-lockfile`. Keep the console's dependency pins and root overrides aligned. Changes to bundlers and minifiers can alter the console and service worker even when the app's behavior stays the same.

- Build the service worker from `src/sw/builder-sw.ts` and compare its SHA-256 across clean builds of the same source. A bundle change requires review.
- Keep the nested datatable on the console's React instance to avoid hook failures.
- Run `pnpm --filter @frontbase/console check` for the configured TypeScript projects. Browser acceptance covers runtime integration and the published admin routes.
