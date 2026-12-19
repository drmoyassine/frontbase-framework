# M3 exit review · Compilation through serving

2026-12-19 · [Exit criteria](../history/plans/framework-architecture-performance.md#five-milestones) · [Pushed branch tip at review](https://github.com/drmoyassine/frontbase-framework/commit/1c930cbc5e746725f141ebd470ddebeea41af9b2)

**M3 closed on the planning branch. Keep tuning paused.** The owner retained [Saved View reuse](m3-view-reuse.md) for review. Keep the current writer, dispatcher and renderer as the rollout baseline. The planning branch includes both held candidates. A deployment of this branch would enable them. Build a separate review candidate with explicit commit selection before any qualification.

The 8 ms p95 reference guides comparisons. The [staging follow-up](m3-staging-checks.md) completed ticket and startup checks. The [separate restoration run](m3-staging-checks.md#final-hosted-restoration) passed all 28 pages after the initial CPU stop. A host release decision belongs to M5.

## Exit criteria

| Criterion | Verdict and evidence | Remaining proof |
| --- | --- | --- |
| Account for work left on requests | **Measured for the fixtures.** [Lifecycle owners](p1-architecture-audit.md) and [stage timings](m3-staging-checks.md#independent-database-and-stage-timings) separate source reads, row clones, projection, translation lookup, approval handling and rendering. | Remote traces give aggregate wall and CPU. Extra relationship projection and registered adapter copies were outside the measured path. |
| Measure build, publication, startup and serving separately | **Measured within telemetry limits.** [Build controls](m3-projections.md), [hosted publication](m3-hosted-publication.md), [dispatch](m3-serving.md) and [startup](m3-staging-checks.md#3-startup-and-reuse) distinguish fresh workerd, first observed isolate, CMS boot and reuse. | Hosted process-cold CPU remains unavailable. Keep it separate from first observations. |
| Artifact integrity, old readers, failed activation and rollback | **Met for tested stores.** All 320 [hosted preparation pairs](m3-hosted-publication.md#safety-checks) agreed on release identity, including 240 timed activations. Damaged artifacts, revoked columns, stale pointers and invalid upload policy were rejected. Failed activation preserved the pointer. The old reader opened candidate plans and guarded rollback restored the original hash. | No D1 or remote adapter parity claim. The evidence used SQLite Durable Objects. Requalify the selected release on its actual target in M5. |
| Live data and translation slots | **Met for tested providers.** [Provider checks](m3-staging-checks.md) passed on all 112 local PostgreSQL reads and 84 hosted baseline, revocation and replacement pages. [Restoration](m3-staging-checks.md#final-hosted-restoration) matched 28/28 pinned pages with 60 valid tickets. | Keep the first 503/1102 in M5 reliability evidence. Hosted fixtures used separate SQLite objects. |
| Real staging form tickets | **Met.** [14 hosted tickets](m3-staging-checks.md#1-public-tickets-and-private-previews) opened with the expected context and hash. All 42 denial cases and six preview exclusions passed. | No submissions. Workflow delivery is outside this test. |
| Direct and initialized parity | **Met for completed pairs.** The earlier 39 text pairs are supplemented by [18 direct and initialized markup pairs](m3-staging-checks.md) with localized metadata, visible counts and tickets. Equivalent Saved View arms matched within their publication. | The separate restoration run added six matched direct and initialized pairs. Browser interaction belongs to M4. |
| Record disposition and unsupported paths | **Met for this review.** See below. | Keep unsupported cohorts visible until verified or explicitly deferred by the owner. |

## Decisions by candidate and host

- **P7 and P8, items 6–7.** Retain separate browser and server projections. Hold [incremental publication](m3-incremental.md) at `e3094651`. The single-edit payload fell 79%, but hosted preparation moved from 17% slower to 36% faster across runs. Only 55/320 pairs had both CPU readings. Keep the [cycle removal](m3-publication-errors.md) independently reviewable. Its compatible error identity and legacy and chunked response checks passed.
- **P9, item 8.** Keep the existing renderer. Leave [row traversal, HTML shells, display validation and Liquid experiments](p1-architecture-audit.md#experiment-record-and-decision) isolated. The combined Washington State EN mean improved. AR was inconclusive and Dominican AR slowed in a ten-pair sample. There is no independent basis for promoting the individual changes.
- **P10, item 8.** Retain `c09017b0` for review only. [32 paired observations](m3-view-reuse.md) saved one state read and two decryptions each. Elapsed time improved in 27 pairs. CPU improved in 16, tied in four and increased in 12. Median paired changes for first/reused CMS entry were −1/−1 ms EN and −2/+2 ms AR. Keep the shared authorization path. Do not infer an 8 ms p95 result or a CPU-limit fix from 40 candidate successes.
- **Cloudflare Free.** The original dispatch and reuse runs stopped on 503/1102 during an intended first Saved View fallback, initially Washington State AR and then Advertising AR on the scheduled baseline arm. Cloudflare confirmed CPU exhaustion. No completed inner counters identify a single causal operation on either failure. These were separate trials, with different controls. Keep their denominators separate.
- **Other environments.** Node/SQLite and local workerd supplied controls. Remote D1, production-sized connected stores, Node/Docker deployment and Vercel were outside the hosted measurements. No portability or release claim follows.

## Handoff to M4

The [final comparison](m3-staging-checks.md#final-hosted-restoration) closes the last M3 verification item. Keep rollout paused. Next is M4 item 9, comparing Builder registry descriptors, host rendering and offline preview. M5 owns the refreshed URL inventory, cross-host qualification, complete uncached crawl, bilingual soak, trace coverage and rollback. Carry forward all three earlier CPU stops.

## Review verification

Rechecked the committed CSVs without contacting a running site. Group publication rows by run, mode and nonnegative iteration after excluding seed. Compare the writer hashes and generations. For dispatch, group eligible rows by run, round, route, language and isolate. Compare D and I text hashes and card counts independently of trace availability. For reuse, select successful measured samples with CPU, excluding transitions and first observed hits. Pair A and B on round, route, language, path and isolate. Compute median B minus A within each group. Keep the failed request in the attempt count.
