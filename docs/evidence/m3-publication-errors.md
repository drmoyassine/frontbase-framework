# M3 item 7 · Publication error ownership

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md#2-remove-the-publication-import-cycle-independently) · [Original audit](p1-architecture-audit.md#scope-and-method) · Baseline `9cb29515` · Refactor `8e7151b8`

## What changed

The [dispatcher](../../packages/backend/src/api/site-publication-runtime.ts) calls the [chunk reader](../../packages/backend/src/api/site-publication-chunk-runtime.ts) for v2 publications. The reader used to import the dispatcher just to throw a visitor input error. Both now import [one dependency-free error class](../../packages/backend/src/api/publication-request-error.ts). The dispatcher still exports that same constructor. This keeps existing `instanceof` checks working across both paths, including callers that turn invalid parameters into a 400 response.

The change leaves publication formats, review, activation, rollback, permissions, routing and cache policy intact. It has no dependency on the [incremental writer proposal](m3-hosted-publication.md). Review or revert the item 7 code and tests together, independently of that writer. No CPU or latency improvement is claimed.

## Structural checks

| Backend value imports | Source modules | Circular groups |
| --- | ---: | ---: |
| Before | 302 | 1, dispatcher and chunk reader |
| After | 303 | 0 |

The scan used the TypeScript parser on backend sources at the baseline, then substituted only the three files linked above. It followed relative value imports, re-exports and literal dynamic imports, excluded type-only edges and declarations, and checked strongly connected components including self-imports. The new class has no outgoing dependencies.

The [dependency test](../../packages/backend/test/publication-chunk-boundary.mjs) runs in its own Node process before the integration suite. It rejects loading the dispatcher while importing the chunk reader, even indirectly. Restoring the original reverse import in memory made the test fail as intended.

## Public behavior

The [shared assertions](../../packages/backend/test/publication-error-contract.mjs) exercise the [legacy fixture](../../packages/backend/test/site-publication.mjs) and [chunk fixture](../../packages/backend/test/site-publication-chunk-integration.mjs). Both passed the response checks before extraction. The new test also checks that the original export and shared class are identical. A separate in-memory test substituted a different class with the same name and message in the chunk reader. The constructor assertion caught it.

| Request or publication state | Expected GET | Expected HEAD |
| --- | --- | --- |
| Duplicate search parameter on a valid Explore route | 400 · Invalid request | 400 · empty |
| Missing route with an invalid page parameter | 404 · Not found | 404 · empty |
| Unreviewed v1 or corrupt v2 content | 503 · Site unavailable | 503 · empty |

All three responses require `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and no `X-Site-Version`. The resolver throws `PublicationRequestError` with message `publication_params_invalid` for the duplicate parameter. A missing route still takes precedence over input validation.

For an independent check, a temporary Node loader supplied the earlier writer modules from `125d7c11` alongside the three changed sources. The legacy and v2 integration fixtures passed with capacity testing excluded for that check. This was a targeted compatibility check, with no deployment or storage migration.

## Local verification

Run from the repository root with Node 22.23.4 and pnpm 10.14.0. Backend script names below refer to `node test/<name>.mjs` from `packages/backend`.

- `pnpm -r check` and `pnpm -r build` passed. The build emitted bundle size warnings. Local checks used `FRONTBASE_SKIP_VERCEL_STAGE=1`.
- The boundary test passed. All 18 additional scripts passed. Eight covered publication and its consumers (`site-publication`, `site-publication-chunks`, `site-publication-chunk-integration`, `site-publication-manifest`, `site-publication-controls`, `publication-binding-diagnostics`, `menus-publication`, `translation-homepage`). The remaining ten were the full [test:live-layout group](../../packages/backend/package.json). The integration run included 10,049 captured programs, late paging at offset 10,032, Arabic ordering, permission checks, activation and v1 rollback.
- With `FRONTBASE_CI_INCREMENTAL=1`, the `site-publication-manifest-mutation`, `site-publication-chunks-mutation` and `site-publication-chunk-integration-mutation` suites detected 8/8, 4/4 and 12/12 injected faults. The restored gates passed. The integration mutation harness excludes the capacity timer.
- `node test/compat-conformance.mjs --gate --behavior --diagnostic-integrity --report=<path>` passed. The 334-operation report (252 conforming) matched the [prior report](m3-incremental.md) byte for byte. SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`. The 104 previously recorded behavior ledger differences remain open.
- The local fixtures skipped Supabase auto-migration without management credentials. Strict ledger reconciliation, the entire backend suite, credentialed provider checks and hosted benchmarks were outside this local run. Production and DNS stayed unchanged.
