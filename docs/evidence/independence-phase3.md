# Framework independence, phase 3

The runtime work on `codex/independence-runtime-names` builds on [the framework checks](independence-phase2.md) at `3eb6ca4d`. The [0.5.0 reference](independence-baseline.md) remains fixed. No public release, database migration or hosted rollout is part of this change.

## Consumer migration

Use the public backend entry point. Both the standalone backend and the framework backend subpath stage these exports. Older names resolve to the same implementation. There is one router.

| Existing consumer | Preferred name |
| --- | --- |
| `createCompatApp` | `createApiApp` |
| `CreateCompatAppDeps` | `CreateApiAppDeps` |
| `productSpec`, `productOps` | `communitySpec`, `communityOps` |
| `PRODUCT_RESERVED_SLUGS` | `SIGNUP_RESERVED_SLUGS` |
| `includeProductRoot` | `includeApiRoot` |

The new option takes precedence even when explicitly false. By default the host owns `/` so it can serve published pages. Standalone consumers can still opt into a JSON root. [API registration tests](../../packages/backend/test/api-registration.mjs) check both spellings and the reserved tenant names. Neither route paths nor database identifiers changed. Internal deep imports are outside the package export surface.

The standalone root message and the retired `/api/console` explanation changed. Consumers should use status codes and response fields. OpenAPI title and description now identify Frontbase. Two new-page templates describe the TypeScript stack. Existing stored layouts are untouched.

The optional console debug controls default to the same origin. The [preference adapter](../../packages/console/src/lib/debugBackend.ts) reads saved preferences without rewriting them and retains the previous encoding on save for rollback. Authenticated sync requests use the same-origin helper. [Console settings](../../packages/console/.env.example) and [Compose settings](../../.env.example) are separate.

## Evidence

- [GitHub run 48998113789](https://github.com/drmoyassine/frontbase-framework/actions/runs/48998113789) tested `5145c539` in 15m 49s (102m 54s of summed job time). The eight mutation jobs ran all 42 scripts exactly once with exit code zero. The regular job included browser acceptance, the local-provider cloud journey, backend and tenant checks, generated client checks and the four negative fixture mutations.
- Local `pnpm -r check`, `pnpm -r build`, `pnpm console:check`, Vercel configuration checks and the per-host smoke passed. The staged and built Vercel handler matched on two builds with SHA-256 `8f6e5e3c5015bad70b63a330b2b6852d52e923e4d608409780d0f14a707a9f4a`.
- All 334 community probe records matched Phase 2, including diagnostic evidence. The regression reference also checked 389 full-edition contracts, the two-tenant SQLite upgrade and 15 migrated renders. The extra 55 routes have static coverage only. The probe still classifies 229 business effects as inconclusive.
- All 23 focused console tests and 13 focused Node suites passed. A strict TypeScript consumer compiled against the generated declarations with both naming conventions. The staged JavaScript and declaration exports were inspected locally. No registry publication or fresh public package install was performed.
- Of 319 modified TypeScript and JavaScript files compared against Phase 2, 301 transpiled identically after accounting for identifier changes and removing comments. The remaining 18 were reviewed separately. This comparison excludes new files, generated Vercel output and JSON. All three OpenAPI JSON files matched after excluding only the two metadata fields. Console client regeneration left no diff.
- Follow-up `0446e28b` changes only the console example and a Playwright comment. The browser spec transpiled identically. The example has ten commented settings with matching source references and no active assignments.

## Limits and reversal

The embedded community specification already differed from the source generator in three `default_sort` properties. This phase preserves the existing embedded schema body. Resolve that discrepancy with an explicit schema review before regenerating the embedded file. Preserve frozen fixtures, historical evidence and persisted values. Remove deprecated public aliases only with a documented breaking release and consumer tests.

Revert the phase commits in reverse order to return to `3eb6ca4d`. No stored state needs converting. Rebuild the console and host together when restoring earlier assets.
