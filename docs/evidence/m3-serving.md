# M3 item 8 · Uncached Worker dispatch

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md#3-measure-visitor-serving-before-selecting-a-renderer) · [Hosted samples](m3-serving-hosted.csv) · [Local samples](m3-serving-local.csv) · [Earlier Node control](worker-dispatch-control.md)

**Keep both current entry paths. Investigate the Saved View read first.** Direct and initialized directory requests performed similarly once warm. Across 34 matched pairs the initialized Saved View path always consumed more CPU than direct directory projection. The median paired difference was **10 ms**. Booting the engine during a Saved View read added a further cost in a separate comparison. These differences must not be added together. This result applies to the fixture.

**Hosted qualification stopped.** On measured request 177 the Arabic Washington State first-fallback probe returned HTTP 503 with Cloudflare error 1102. The matching KWI trace recorded `exceededCpu`, 22 ms CPU and 1,574 ms wall time. The trace identifies the platform failure, but contains no function breakdown or completed path counters. It cannot tell us which operation exhausted CPU or prove Arabic caused it. The 8 ms p95 reference remains unverified. Keep this measurement separate from release qualification.

## What ran

One Worker build from planning head `57706d41` used [the Worker entry](../../examples/cf-full/src/worker.ts), [startup checks](../../examples/cf-full/src/live-serving-startup.ts), [live layout reader](../../packages/backend/src/api/live-layout-reader.ts), [projection](../../packages/backend/src/api/live-layout-runtime.ts) and [Saved View handoff](../../packages/backend/src/api/published-live-query.ts). Code counters identified calls to the direct entry, CMS boot, initialized rendering, fallback, nested query and inquiry ticket issuer. The diagnostic wrapper returned measurements only. All successful inner HTML responses reported no-store. The wrapper set no-store on its own responses. No HTML cache was configured. Normal runtime initialization and request-local read sharing remained enabled.

| Code | Request path |
| --- | --- |
| D | Anonymous direct entry. The configured directory query projects the Saved View. |
| I | Same query and page, with the CMS engine already initialized. |
| F | Direct entry reaches a Saved View, starts the CMS and invokes the permission-checked data path under the visitor's existing authority. The harness creates fresh entry state for each intended F. The isolate can already be warm. |
| R | The same Saved View with the engine already available. This is the expected next request after F. |
| B, V | First full-engine requests for directory and Saved View respectively. A harmless test cookie forces the initialized route for the first request. No administrator identity was supplied. |

Two independently seeded SQLite Durable Objects held identical synthetic records, views and translations. The same Worker used two publication hashes because the directory projection setting is part of the artifact. Layouts, visible fields, row counts and URL paths were matched. No request validation or view permission gate was relaxed.

- D/I/B with `directoryViewProjection: {logoReplacements: []}` used `cdf88f9c7e5c3749f96840a20b1fbb8f147d6c95b3437897e433ef9556ac459d`.
- F/R/V with that setting absent used `b447bdb14b92443442220b26447f350ae5f5857871365427c863aaa538fce35e`.
- The test routes were `/washington-state-university/`, `/dominican-university-of-california/` and `/washington-state-university/advertising/`, plus their `/ar/` variants. Fixture pages showed a bound heading, 12/3/12 program rows and an inquiry form. The Program fixture deliberately included a related list. These controlled layouts are smaller than the production pages.
- Source reads, scope checks, SQL and current Arabic title reads were live against the fixtures. A local transport supplied the translation RPC response from SQLite. Empty client assets and disabled optional providers bounded the build. The fixture used only synthetic records, disposable credentials and isolated bindings. No third-party provider or submission was involved.
- The wrapper generated metrics and hashed whitespace-normalized text after removing scripts, styles and tags. Cloudflare CPU includes that wrapper. Full HTML can differ because of hydration data and tickets. The digest verifies equivalent text only. In the initial local setup, omitting detail view mappings left an Arabic list item in English. Both measured variants explicitly mapped institution and program views. Unmapped views remain outside the parity claim.

## Hosted CPU

Each cell shows median CPU ms and the number of traces for successful, correctly classified requests on previously observed isolates. No cell reached the planned 100 samples. F has fresh entry state. All other columns require reused entry state. A first observation, a different dispatch than requested or a failure is accounted for separately.

| Route | D · direct | I · initialized | F · first Saved View | R · reused Saved View |
| --- | ---: | ---: | ---: | ---: |
| Washington State EN | 10 (7) | 6 (7) | 22 (7) | 17 (7) |
| Dominican EN | 6.5 (8) | 8 (7) | 22 (8) | 15.5 (8) |
| Program EN | 7.5 (8) | 7.5 (8) | 35 (8) | 17 (7) |
| Washington State AR | 14 (5) | 12 (7) | 31 (7) | 23.5 (6) |
| Dominican AR | 11 (7) | 12.5 (6) | 32 (7) | 22 (7) |
| Program AR | 12 (7) | 12 (7) | 27 (7) | 20 (6) |

Descriptive language totals below pool each language's three routes. The incomplete sample makes tails unstable. CPU uses traced successes only. Fetch elapsed uses all eligible successes and includes waiting for remote test storage. These are synthetic timings, unsuitable for production latency forecasts.

| Language and path | CPU mean / median / observed p95 / max, ms | CPU above 8 ms | Median inner fetch, ms |
| --- | ---: | ---: | ---: |
| EN direct | 7.83 / 8 / 10 / 11 | 9/23 | 662 |
| EN initialized | 7.86 / 8 / 11 / 12 | 7/22 | 672 |
| EN first Saved View | 29.65 / 27 / 42 / 44 | 23/23 | 1,633 |
| EN reused Saved View | 16.59 / 17 / 22 / 26 | 21/22 | 1,203 |
| AR direct | 11.89 / 11 / 18 / 18 | 19/19 | 872 |
| AR initialized | 12.05 / 12 / 15 / 15 | 20/20 | 858 |
| AR first Saved View | 30.38 / 30 / 39 / 41 | 21/21 | 1,800 |
| AR reused Saved View | 22.74 / 22 / 33 / 33 | 19/19 | 1,372 |

### Where the work occurs

For pairs with both CPU traces, match the same round, route, language and isolate. Median differences are computed per pair.

| Compared with | EN median difference | AR median difference | Across both languages |
| --- | ---: | ---: | --- |
| Direct minus initialized | −0.5 ms (20) | −1 ms (18) | Direct lower 21 times, higher 16, tied once. No consistent advantage across routes. |
| Reused Saved View minus direct | +10 ms (19) | +10 ms (15) | Higher in 34/34 pairs. |
| First minus reused Saved View | +11 ms (18) | +7 ms (15) | Higher in 31/33 pairs, one tie, one lower. First always preceded reuse, so ordering and initialization are coupled. |

Counters showed 9 storage operations for D/I, 15 for R and 20 for F in English. Arabic added two operations in each path, one translation datasource lookup and one approved-head batch. English made zero translation batches. A local SQL diagnostic confirmed that R revisits the datasource, view, [publication access policy](../../packages/backend/src/api/published-live-access.ts), active layout and schema inspection through [data execution](../../packages/backend/src/api/routes/data-execute.ts). F also touched migration state and setup tables. The counts explain additional work but cannot assign CPU to individual functions. The data path uses separate test storage objects, so storage placement is another possible source of elapsed differences.

### Accounting

- Cloudflare version `29a60d3c-47ed-4d80-92e4-b3b3f87fe7d1`, ingress KWI. One request in flight. Target two opposite-order runs of 50 rounds, six route/language combinations and four paths. Rotate routes and alternate D/I/F/R with F/R/I/D. Use a separate warm-up round. Stop on a resource or correctness failure.
- 251 hosted calls comprised 3 fixture operations, 15 smoke renders, 16 edited and 16 restored renders, 24 warm-ups and 177 measured attempts. All 247 completed pages passed status, language, title, row count, last-row, excluded-row, version, source, translation, ticket-call and no-store checks. Synthetic edits changed one fee and approved Arabic text without republishing. The fee changed only on lists containing the edited row. Restoring the fixture restored every baseline text digest. No form was posted.
- Of the 177 attempts, 176 returned correct pages. Six entered fresh state outside their intended warm cohort, including three intended R calls that actually fell back. The initial harness flagged those three as failed path assertions despite valid HTTP 200 responses. They remain in the CSV as transitions. One resource failure ended the run before the second series. The diagnostic recorded 176/177 traces, including the failure. Only `a1/141` (Arabic Washington State direct) lacked a CPU trace. This leaves 169 CPU readings from 170 eligible responses.
- A first page hit in a hosted isolate does not prove process creation. The three first observed page hits during measurement were 61 ms (B) and 140 and 96 ms (unexpected F). Actual hosted cold CPU remains unknown. A fresh Worker entry in a reused isolate counts separately from a fresh process.
- Account telemetry before the test showed 9,039 Worker requests and 2,484 Durable Object requests for the UTC day. No HTTP 429 occurred. The temporary script and its namespace were removed, the script settings returned 404, and the temporary local secret was removed. No production deployment, DNS or billing changes.

## Cold and warm controls

Fifty-four separate local workerd launches each made two requests against persistent fixture storage. Three repetitions per route, language and starting condition. First and second requests shared an isolate ID, and each launch had a distinct ID. Median **elapsed** ms below span the Worker fetch through body consumption, excluding process launch. Each cell has nine pairs. No per-request workerd CPU was available.

| Language | Direct cold → next | Full engine boot → initialized | First Saved View → reused |
| --- | ---: | ---: | ---: |
| EN | 359 → 65 | 530 → 69 | 629 → 141 |
| AR | 408 → 84 | 567 → 87 | 659 → 157 |

A separate Node 22.23.4 control used 36 fresh-process observations, 192 warm-ups and 2,400 measured calls. The same compiled source ran against two local SQLite files. Windows process CPU readings were coarse and varied across runs. Use elapsed time here. Per route and path, two opposite-order runs of 50 measurements produced these local median / nearest-rank p95 values in ms. F still creates new entry state in a warm process. All 2,628 Node responses and 108 workerd responses passed.

| Route | D | I | F | R |
| --- | ---: | ---: | ---: | ---: |
| Washington State EN | 8.4 / 11.0 | 8.6 / 12.6 | 38.1 / 49.8 | 25.7 / 33.4 |
| Dominican EN | 7.4 / 11.5 | 8.0 / 11.8 | 37.3 / 47.6 | 25.1 / 32.8 |
| Program EN | 8.2 / 11.5 | 8.8 / 12.6 | 37.3 / 47.1 | 25.6 / 33.2 |
| Washington State AR | 13.8 / 18.7 | 13.5 / 20.0 | 43.1 / 55.2 | 30.8 / 39.6 |
| Dominican AR | 12.1 / 16.2 | 12.3 / 16.8 | 40.6 / 52.2 | 29.2 / 37.6 |
| Program AR | 13.1 / 21.0 | 13.7 / 21.2 | 43.8 / 62.0 | 31.3 / 43.4 |

## Rechecking the results

Use the two linked CSVs. Isolate numbers are anonymized. In the hosted data, X seeds, Y edits and Z restores disposable records. Blank cells mean unavailable or inapplicable. The failed response has no observed inner path. Use the intended path only to identify the failed probe. `probe_ttfb_ms` is client time to the diagnostic response headers, `probe_ms` includes receiving that response and `fetch_ms` is the inner HTML fetch. `wall_ms` and `cpu_ms` are Cloudflare invocation readings in the hosted file. Local Node CPU is process CPU. Neither the caller timer nor storage wait is Worker CPU. Bytes are the rendered UTF-8 document. Counts record storage adapter operations.

Filter hosted rows to `group=eligible` for the CPU table. Exclude blank CPU only from CPU statistics. Use the arithmetic midpoint of two central values for even-sample medians and nearest rank for p95. For pairs, join on run, round, route, lang and isolate. Match `text_sha12` across paths for each route and language outside the edit window. The original comparison used full hashes. Inspect `transition` and `failure` separately. For local timings, use `runtime=workerd` with phase cold then next, or `runtime=node` with phase warm and group by intended path.

## Decision and next check

Keep the current dispatcher and renderer. Preserve the scoped Saved View API and every permission check. The next proposal is to compare the current nested HTTP path against one request-scoped read using the same authorization, tenant, schema and filter implementation. Measure permission lookup, data execution and projection separately. Require equivalent membership, live edits, denied and revoked access, no cross-tenant sharing, unchanged translations and valid form tickets before considering adoption. Re-run the hosted comparison only after a separate decision. No change to the paused writer.

Remaining gaps include production-sized layouts and remote sources, translation revocation, policy exceptions, ticket validation, browser behavior, actual hosted cold starts, a complete paired CPU sample and independent M5 qualification. The current data does not decide the row, form or Liquid experiments.
