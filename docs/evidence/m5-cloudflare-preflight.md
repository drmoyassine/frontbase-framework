# M5 Cloudflare preflight and bilingual soak

2026-12-21 · [Roadmap](../history/plans/framework-architecture-performance.md#qualification-checklist) · [Runtime candidate](https://github.com/drmoyassine/frontbase-framework/commit/2f15ad4c641db40aa8ef908b32116de3e4d2dcd6) · [Sanitized observations](m5-cloudflare-preflight.csv)

**The three CPU terminations did not recur. Keep host qualification open.** The same scenarios returned complete, uncached EN/AR pages. A short run on one observed isolate cannot establish the failure rate of the release artifact under sustained traffic. No previous failure has been reclassified.

## Scope and controls

- The integration worktree at `d2980b61` differs from runtime `2f15ad4c` only in documentation and the installed-consumer test. The [P13 report](m4-p13-combined.md) records the selected changes and main rollback point `17a000c8`. The two held M3 experiments stayed excluded.
- Worker version `9f1d4b62-14ae-44f1-bb07-ee2efb39c1eb`, diagnostic module SHA-256 `2a052e6725e20e29e3538e48eeb9a2624f09de57b5a15d713d4257123ddc1455`, compatibility date 2026-12-16 with nodejs_compat. The staging harness built the candidate Worker entry with diagnostic counters, test-only transport, no production bindings and unrelated providers stubbed. An authenticated POST invoked the internal page GET. Both layers required no-store. The staging entry returned 404 without authentication. No form submissions.
- Reused the account and workers.dev subdomain from the [M3 Free tests](m3-exit-review.md). Wrangler reported standard usage with no explicit CPU override. The subscription endpoint returned 403, so the billing tier could not be independently reconfirmed. No plan change. Account-wide Worker analytics showed 4,392 then 4,577 requests since midnight UTC, with 174 errors in both snapshots. Those totals include unrelated traffic. Durable Object analytics returned no rows. Do not infer zero usage. The [published Free limits](https://developers.cloudflare.com/workers/platform/limits/) are 100,000 requests per day and 10 ms CPU per HTTP request. A daily quota and invocation CPU measure different things.
- Live reads used disposable SQLite Durable Objects with M3 synthetic fixtures dated 2026-12-19. The compact list publications reproduce the [dispatch](m3-serving-hosted.csv) and [Saved View](m3-view-hosted.csv) list and one-form shapes. The [larger fixture](m3-staging-checks.md) uses separate source and approval stores, 73-node Institution with a 23-node repeated row and two forms, and 69-node Program with three forms. Each has 32 rules and 128 exceptions. Washington State shows 12 cards, Dominican three, Advertising 12 in the compact stress fixture and zero in the larger detail fixture. The old and new probes differ in instrumentation and storage checks. No attribution of a performance change to P13.
- The Worker and its one fixture namespace were removed after checking the exact deployment version and closing its tails. Settings returned 404 and the namespace count returned to zero. Production deployment version and traffic weights matched before and after. No DNS, billing, production data or site publication changes.

## Investigation

| Historical stopped request | CPU / wall ms then | First replay CPU / wall ms | Observation |
| --- | ---: | ---: | --- |
| Washington State AR, a1 #201, scheduled first Saved View fallback | 22 / 1,574 | 75 / 2,473 | First observed request in the sample module. Next use took 24 ms CPU. |
| Advertising AR, bench1 #105, scheduled baseline fallback | 20 / 1,679 | 37 / 1,869 | Next use took 19 ms CPU. Original inner arm was unavailable. |
| Washington State EN, worker #88, direct after restoration | 38 / 691 | 16 / 685 | Second restore check took 11 ms CPU. Both matched original output and issued no translation read. |

All three historical traces reported HTTP 503, 1102 and `exceededCpu`. That confirms CPU termination. No failed invocation returned the inner counters necessary to name the exact function. Successful requests can exceed the nominal CPU allowance, including a previous 22 ms success on the same Washington State AR path. A single threshold comparison cannot predict which invocation will stop.

For the 12 adjacent first-fallback and reuse pairs with matching route, isolate and publication shape, first fallback used more CPU in 12/12. Median CPU was 24 vs 18.5 ms and state reads were 14 vs 10. Both sides had six source reads and the same translation batch count within each pair. First fallback started the CMS engine in addition to direct dispatch. Reuse served the Saved View through the initialized engine. This isolates additional startup and state work as a plausible contributor to the two fallback failures. It does not explain the third. The direct English case had neither engine boot nor Arabic translation processing. The three historical cases all rendered 12-card scenarios as scheduled. Card count was not independently varied at a fixed route and payload, so this remains a hypothesis.

## Results and reproduction

One sequential client, KWI, 180 ms minimum pause between completed requests. The soak ran eight rounds, alternating order, six direct detail reads and four fresh list fallbacks per round. It completed in 114.5 seconds, about 0.70 page requests per second. One observed isolate per fixture module. A fresh engine entry does not establish a process-cold start.

| Soak group | Pages / traces | CPU p50 ms | p95 ms | Max ms | Above 8 ms | Above 10 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| EN direct | 24 / 24 | 12 | 19 | 21 | 21 | 16 |
| EN first fallback | 16 / 16 | 14.5 | 26 | 26 | 16 | 16 |
| EN combined | 40 / 40 | 14 | 21 | 26 | 37 | 32 |
| AR direct | 24 / 24 | 15 | 23 | 23 | 24 | 24 |
| AR first fallback | 16 / 16 | 17.5 | 29 | 29 | 16 | 16 |
| AR combined | 40 / 40 | 16 | 23 | 29 | 40 | 40 |

Across all runs, 143/143 page attempts and seven state operations returned HTTP 200. All 71 EN pages skipped translation reads. All 72 AR pages used one batch. Withdrawal, replacement, shared fee changes and restoration were visible without republishing. Scope and foreign-tenant sentinels stayed hidden. All 264 tickets validated. All 95 large-detail responses matched archived normalized markup, visible text and publication version for the corresponding data state. The compact layout had no localized metadata assertion. This did not check the live site's SEO inventory.

- Join by run and sequence. Filter `run=soak5` for the table. D is direct, I initialized, F first fallback and R reuse. X seeds, W withdraws approval, Y changes and Z restores. State rows are excluded from page timings. CPU and wall are Cloudflare milliseconds. Client TTFB and total are milliseconds to the diagnostic endpoint. Bytes measure inner HTML. SQL, source and ar count state reads, source reads and translation batches. Tickets and nonce values were discarded. Medians use middle values, p95 uses nearest rank on observed traces only. For pairs match adjacent F and R within run, language, label, shape and isolate and require a reused engine on R.
- The initial trace stream ended before setup and sent no page requests. A new stream completed setup. The `verify5` comparison stopped at #3 because it compared markup between two different publications. Both hashes matched their respective M3 baselines and visible text was identical. Retain the original three observations. The corrected `verify6` pass checked exact normalized markup within a publication and text across versions.
- 142/143 pages had individual CPU traces. The missing trace was `verify6` #45, English Advertising after edits. The body and application checks passed. Cloudflare analytics for this script in the UTC second beginning 10:15:08 showed one success and zero errors. Keep its per-request CPU blank. All 80 soak requests had successful traces. No 429, 503, 1102 or transport failures. Request CPU includes instrumentation, normalization and ticket validation. Neither the mixed soak nor the short route groups meet the 100 warm samples per route and language comparison rule.

## Next gate

The runtime owner should qualify the actual release artifact with a current isolated publication and provider pairing. Confirm the account tier and quotas, refresh the inventory against the historical 2,532 URLs, then check uncached canonical, indexing, metadata, translation and body completeness for both languages. Capture first observations separately from engine boot and reuse across isolates. On another termination preserve its trace, last observed stage and request identity and stop. Recheck any missing telemetry. Require an independent warm comparison before making performance claims. Keep the 8 ms direction separate from correctness. The release owner retains the other host, compatibility ledger and rollback gates. No authorization to promote.
