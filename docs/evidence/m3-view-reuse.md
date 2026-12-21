# M3 item 8 · Request-scoped Saved View reads

2026-12-19 · Pinned parent `bd418622` · Local implementation `c09017b0` · [Previous experiment](m3-serving.md) · [Plan](../history/plans/framework-architecture-performance.md#3-measure-visitor-serving-before-selecting-a-renderer)

**Keep the optimization isolated pending review.** It reduced metadata work in both languages and reduced elapsed time in 27 of 32 matched pairs. Worker CPU was lower in 16 pairs, equal in four and higher in 12. Arabic with a running CMS was the weakest result. The sample cannot establish a p95 improvement or a reliability fix. Production, DNS and billing stayed unchanged.

## What changed

For anonymous live layout GETs using the Saved View fallback, the [renderer](../../packages/backend/src/api/live-layout-serving.ts) registers its private request in a [WeakMap](https://github.com/drmoyassine/frontbase-framework/blob/356e2b4ee2a52e36a0e04be1253a92eddee146e0/packages/backend/src/api/saved-view-read-scope.ts). The [nested query](../../packages/backend/src/api/published-live-query.ts) shares only matching in-flight results within that scope. Each caller owns a clone. Completion and rejection evict the promise. Existing unscoped callers retain their old behavior.

The [store](../../packages/backend/src/api/sync-store.ts) keeps a request-local copy of the identified source and up to three detail filter sets. The [execution route](../../packages/backend/src/api/routes/data-execute.ts) still resolves the principal and tenant. For a matching runner, tenant and datasource, one tenant-constrained join reads the current source and view together. Reuse requires the same ciphertext and kind for the configuration, and the same raw filters for the parsed predicates. Changes are decoded again. The live row supplies the table, schema, column grants and sort. A missing source or view fails closed. No permission decision or completed row set is cached.

Keep current policy, publication, binding, schema inspection, parameterization and projection checks. Cookie and authorization requests, previews, ordinary API requests and directory projection retain their separate paths. No artifact, data or permission migration is needed. Omit the implementation commit to keep the prior behavior.

## Hosted comparison

[Hosted observations](m3-view-hosted.csv) · Worker version `c73397df-5e4a-49d7-8aab-6bb8454c7c42` · KWI · HTTP HTML caching off. The same diagnostic build ran the original fallback with scope creation suppressed (A) and enabled (B). The harness alone controlled that switch. Both used the same seeded SQLite Durable Object, publication hash `b447bdb14b92443442220b26447f350ae5f5857871365427c863aaa538fce35e`, forms, live source and translation fixtures. See the [fixture description](m3-serving.md) for the synthetic layouts and transport. No customer data, submissions or external providers.

F starts a fresh entry and boots the CMS. R reuses that entry. Neither measures process creation. Each round rotated the six route/language combinations, alternating A/F,R then B/F,R or the reverse. The 12-card Washington State and Advertising stress fixtures and three-card Dominican page used the same inputs across arms. Match complete pairs by round, route, language, path and isolate after excluding first observed hits. All numbers below are ms. The last two columns are medians of individual B minus A differences.

| Group | Pairs | A CPU median | B CPU median | CPU change | Elapsed change |
| --- | ---: | ---: | ---: | ---: | ---: |
| EN first | 8 | 24 | 24 | −1 | −60 |
| EN reused | 7 | 17 | 17 | −1 | −147 |
| AR first | 9 | 26 | 26 | −2 | −87 |
| AR reused | 8 | 23.5 | 24 | +2 | −150 |

Cloudflare CPU includes diagnostic hashing. Elapsed time includes storage waits through HTML body consumption. The fixtures avoided one state query per warmed request. EN state reads for F/R fell from 13/9 to 12/8, AR from 14/10 to 13/9. Each made six source reads. Datasource decryptions fell from three to one in English and four to two in Arabic. Every completed candidate comparison used the joined lookup and reused the filter. Arabic made one translation batch and English made none.

**Stop condition.** The 81st measured request (bench1 sequence 105, round 3, Arabic Advertising, first fallback) returned HTTP 503/1102. The trace recorded `exceededCpu`, 20 ms CPU and 1,679 ms wall. The client scheduled A first for this route and round. The missing inner response leaves the arm and counters blank in the CSV. The trace cannot attribute the failure to any specific operation. Scheduled results were A 40/41 and B 40/40. No retries or replacement samples. The completed 80 all have CPU traces. Two hit new isolates and another 14 lacked an eligible partner. With 7–9 pairs per group, the 8 ms p95 reference remains unverified.

The harness made 139 calls including three fixture operations, 15 smoke pages, eight changed and eight restored pages, 24 warm-ups and 81 measured attempts. Trace gaps covered one mutation and six warm-ups. All 135 completed pages passed status, no-store, title, language, card count, hidden-row exclusion and ticket issuer checks. Editing a fee and an approved Arabic title changed the expected pages without a publish. After restoration the full normalized text hashes matched. Hashes exclude markup, styles and scripts. Ticket redemption, production-sized content, remote data adapters and cross-host performance remain unverified. Preflight account telemetry showed 9,731 Worker and 864 Durable Object requests for the UTC day. No 429 occurred. The temporary Worker returned 404 on settings lookup after removal, its fixture namespace count fell to zero and the temporary secret file was removed.

## Local controls

[Local cohort summaries](m3-view-local.csv) report elapsed ms by route, language and run. Node 22.23.4 ran the actual pinned backend and candidate in separate processes against equivalent local SQLite fixtures in A/B/B/A order. Two sets of 50 per route, language, path and arm gave 4,800 measured pages plus 384 warm-ups. Even the unchanged direct and initialized paths ran much faster in the B processes. Discard this between-process timing comparison for attribution. Status, visible text, scope, translation and read counts agreed with the hosted checks.

A separate interleaved local control ran 480 measurements and 48 warm-ups. Timers span metadata resolution, policy and account configuration, execution through row retrieval, and the related-field projection branch before serialization. Each cell below is the median across 60 observations per arm in ms. These are elapsed times. Projection was below 0.001 ms here because the fixture requested no extra related paths. This timer excludes subsequent card rendering.

| Group | Metadata A → B | Policy and config | Execution | Whole page |
| --- | ---: | ---: | ---: | ---: |
| EN first | 1.55 → 0.62 | 0.60 → 0.74 | 1.24 → 1.38 | 35.86 → 34.76 |
| EN reused | 1.50 → 0.60 | 0.65 → 0.71 | 1.40 → 1.39 | 24.05 → 24.48 |
| AR first | 1.48 → 0.63 | 0.75 → 0.71 | 1.40 → 1.41 | 41.93 → 41.30 |
| AR reused | 1.49 → 0.63 | 0.71 → 0.72 | 1.40 → 1.55 | 30.89 → 31.55 |

## Verification and decision

- [Scoped query tests](../../packages/backend/test/published-live-query.mjs) and [API tests](../../packages/backend/test/pilot-live-lists.mjs) exercised concurrent request identity, mutation isolation, private columns, tenant and runner mismatch, unchanged timestamps during secret rotation, session exclusion, permission revocation, filter edits and view removal.
- 31 backend scripts passed including the live layout suite, Saved View query, localization, related fields and three mutation suites (2 + 3 + 9 faults). The first related-fields mutation control exited with Windows status 3221225477 after its assertions. The same gate passed on retry. Seven additional in-memory fault checks caught missing owner, runner, rotation, filter, session, publication authorization and in-flight isolation guards.
- Compatibility report SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4` matched the prior report. 252 of 334 operations conform. Existing ledger differences remain open.
- `pnpm -r check` and `pnpm -r build` passed on Node 22.23.4 with `FRONTBASE_SKIP_VERCEL_STAGE=1`. The first package build stopped on missing installed SDK files. Restored absent Supabase SDK, auth and SheetJS license files from integrity-checked local pnpm storage. No manifest or lockfile changes. The packaging retry and full rebuild passed. No credentialed production, Vercel deployment or DNS checks.

Pause further hosted tuning. Decide separately whether the lower metadata and storage cost justifies retaining this change despite uncertain CPU. Keep the dispatcher and renderer as they are. A rollout would still need independent qualification and a separate decision on the incremental writer.
