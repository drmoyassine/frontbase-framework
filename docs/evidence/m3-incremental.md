# M3 item 6 · incremental live publication

2026-12-19 · [Programme](../history/plans/framework-architecture-performance.md) · [Original profile](m3-projections.md) · [Reproduction script](m3-incremental-probe.mjs) · [Samples](m3-incremental.csv)

## Decision and scope

Retain reuse for validated immutable page artifacts on the planning branch. The active release supplies candidate digests. Editing one page in a six-page fixture now compiles one directory plan, one render plan and one set of translation identities. With no changes there are no page artifact inserts in the measured fixtures. The release index is still rebuilt and checked. No approval heads, source data, translated copy, HTML or permission decisions are cached.

The [writer](../../packages/backend/src/api/live-layout-publication.ts) always runs layout validation, shared configuration projection, display plan derivation and verification, current column checks, and route compilation. The [routes](../../packages/backend/src/api/routes/live-layout-publication.ts) still require an administrator and tenant, check the selected pages, resolve current Saved Views and check the active base. Activation checks upload policy and view scope again and uses the expected pointer. A valid compilation receipt grants no access. The [translation helper](../../packages/backend/src/api/live-translation-identities.ts) inventories the same ordered resource inputs before either reusing or hashing them.

The tenant's settings store has one additional optional receipt per prepared index under `live_layout:inputs:v1:<index hash>`. It holds a checksum over the revision, index hash and ordered input hashes. The verified index fixes the corresponding output digests. Each input hash covers tenant, translation project, locales, schema, runtime, configuration, binding columns, page metadata, canonical projected layout, validated display plan and ordered translation resources. In particular, a change in nested translation discovery order cannot be hidden by sorting JSON keys. Bump the writer namespace whenever compiler semantics or schema compatibility changes.

An absent, old, unreadable or invalid receipt forces normal compilation. Receipts are insert-only, so a malformed existing receipt continues to miss until a different index or revision is used. Reduced artifacts and multilingual pages without a translation identity plan fall back to the writer. Every hit reads the actual artifact through the tenant-scoped store, verifies the digest and compares the canonical layout and plan versions. A missing artifact can be rebuilt. Corrupt candidate bytes refuse preparation. Neither failed writes nor stale activations may advance the pointer. Both old and new writers use the original immutable artifact and index formats. To roll back, activate the previous reviewed hash with the current expected pointer or restore the previous writer. No migration or receipt deletion is needed.

## Comparison

On Windows with Node 22.23.4 and pnpm 10.14.0, run these from the workspace root with commit `125d7c11` available.

```sh
pnpm -r build
node docs/evidence/m3-incremental-probe.mjs
node docs/evidence/m3-projection-probe.mjs --counts
pnpm --filter @frontbase/backend test:live-layout
pnpm --filter @frontbase/backend test:live-layout-incremental-mutation
```

The paired probe transpiles the four pinned backend modules (app, publication route, writer and translation identity helper) in memory and alternates which writer runs first each round. Both use the same real HTTP preparation and activation routes on independent disposable SQLite databases. It asserts equal content hashes for every pair, including warmups. The simple fixture follows the original 12-heading design. The starter fixture uses the education landing, Booking institution and program layouts, scoped synthetic list and detail blocks, forms, Liquid and private storage fixtures. EN and AR are enabled in one publication. No production data, network, real scanner or delivery service is used.

Each of two runs has five warmups and 40 timed pairs per scenario and fixture. The table pools both runs, with 80 pairs per row. The first value is the pinned writer, followed by the incremental writer. All 640 timed pairs and 80 warmups matched on the release hash. Full selects all six pages after a home edit. Unchanged selects all six without edits. Partial selects only home against the current active hash. All changed modifies every page. Draft updates and activation are outside the timers. Timings include the preparation route and response decoding. Local process CPU includes runtime and GC and is coarse on Windows, so only report the mean. Elapsed p95 is nearest rank. Database size is UTF-8 settings values, excluding protocol overhead. Writes count attempts including conflicts. The two extra lookups read the active pointer and the tenant's receipt and index. The storage benefit depends on how many pages are reused.

| Fixture and selection | Median ms | p95 ms | Mean process CPU ms | Reads | Writes | Artifact writes | Bytes read | Bytes sent |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starter partial | 41.79 → 27.52 | 79.80 → 54.61 | 55.27 → 41.16 | 11 → 13 | 7 → 3 | 6 → 1 | 164,430 → 168,391 | 162,368 → 34,409 |
| Starter unchanged | 45.36 → 27.42 | 75.14 → 44.68 | 60.49 → 35.77 | 16 → 18 | 7 → 2 | 6 → 0 | 164,336 → 168,297 | 162,365 → 3,870 |
| Starter full | 45.76 → 30.36 | 71.54 → 61.29 | 62.11 → 39.84 | 16 → 18 | 7 → 3 | 6 → 1 | 164,336 → 168,297 | 162,365 → 34,406 |
| Starter all changed | 46.92 → 45.63 | 77.08 → 71.01 | 65.69 → 68.80 | 16 → 18 | 7 → 8 | 6 → 6 | 164,342 → 168,303 | 162,371 → 162,863 |
| Simple partial | 14.07 → 9.76 | 19.91 → 13.84 | 18.49 → 9.75 | 11 → 13 | 7 → 3 | 6 → 1 | 32,638 → 36,599 | 30,576 → 7,970 |
| Simple unchanged | 15.27 → 9.80 | 22.40 → 15.09 | 19.98 → 14.24 | 15 → 17 | 7 → 2 | 6 → 0 | 32,544 → 36,505 | 30,573 → 3,870 |
| Simple full | 15.53 → 10.30 | 26.40 → 16.53 | 22.30 → 11.51 | 15 → 17 | 7 → 3 | 6 → 1 | 32,544 → 36,505 | 30,573 → 7,967 |
| Simple all changed | 15.20 → 14.27 | 21.82 → 21.52 | 19.36 → 19.51 | 15 → 17 | 7 → 8 | 6 → 6 | 32,550 → 36,511 | 30,579 → 31,071 |

On the starter, one edited page reduced median preparation time by 34%, p95 by 32% and bytes sent by 79%. Unchanged pages still incur verification reads. When every page changed, mean process CPU rose by 4.7% on the starter and 0.8% on the simple fixture, with an extra receipt write. Pooled elapsed times hide run-to-run variation. For example, simple all-changed p95 rose from 21.82 to 26.30 ms in the first run. Do not extrapolate these local timings to remote SQL or visitor CPU. Compare both selective and all-changed cases on isolated hosted storage before rollout.

The count probe on a six-page edit dropped from three publication parses to two and from 18 binding scans to 12. The writer validates assembled route input once, derives allowed columns from the current view, and validates again after shared projection. Direct callers still validate their own input. The six projections and 12 display plan calls remain. The directory, render and translation identity compilers each ran once for the single changed page. Earlier exploratory timings preceded removal of repeated hashing and duplicate input parsing. Only final code runs are pooled above.

## Regression coverage

- Workspace `pnpm -r check` and `pnpm -r build` passed. The build used `FRONTBASE_SKIP_VERCEL_STAGE=1` to avoid rewriting the Vercel deployment fixture.
- All 14 focused backend scripts passed. These cover the ten scripts in `test:live-layout`, the incremental writer mutation suite, publication binding diagnostics, site publication controls and site publication manifest. Checks include tenant and role isolation, Saved View scope, rejecting supplied binding columns, localization and changed inputs, unavailable or damaged receipt fallback, corrupt artifact rejection, stale activation, upload storage becoming public before activation, and rollback to the previous hash.
- The incremental suite caught all nine injected faults. The separate translation live-list mutation run also caught nine faults. The final compatibility gate with behavior and diagnostic integrity enabled produced the same 334-operation report as the baseline (252 conforming, SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`). The 104 existing behavior ledger differences are tracked separately. Strict ledger reconciliation, the entire backend suite and credentialed host gates were outside this run.

The next M3 backlog item is the publication import cycle. Hosted storage latency, cold starts, serving CPU, live revocation, remote reader compatibility and independent M5 qualification remain open. No production deployment, DNS, billing, release scope or public URL changed.
