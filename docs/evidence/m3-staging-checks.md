# M3 staging verification

2026-12-19 · [Plan](../history/plans/framework-architecture-performance.md#m3-exit-review) · [Pinned branch](https://github.com/drmoyassine/frontbase-framework/commit/fe03c875c4deec89180805e4e0be727c59ea244f) · [Sanitized observations](m3-staging-checks.csv)

**Initial run stopped on hosted restoration.** Ticket and startup checks passed within the limits below. A [separate restoration run](#final-hosted-restoration) subsequently passed and closed M3. The original CPU failure remains in the evidence.

## 1. Public tickets and private previews

On a disposable Worker, six public responses returned 14 distinct, readable inquiry tickets. All 14 matched the expected owner, page, route, locale, active publication revision, record, form and recomputed form hash. Every ticket was current. Opening each for another tenant, at expiry and after altering the sealed value failed in all 42 attempts. All six private prepared previews showed the form with no hidden ticket or issuer invocation. The separate local control covered 20 public/preview pairs and 44 tickets. No submission, file upload, notification or CRM action ran. Only counts and check results are retained for ticket validation.

## 2. Live reads, approval changes and output

The temporary diagnostic build used the [full Worker entry](../../examples/cf-full/src/worker.ts), the existing publication and renderer, a test-only authenticated entry point and isolated storage. No production data, bindings or domains were attached. Synthetic layouts matched [the earlier profile](worker-layout-profile.md) in node counts. Institution used 73 nodes, a 23-node repeated row and two inquiry forms. Program used 69 nodes and three forms. Each detail template contained 32 rules and 128 exceptions. We checked the exact localized description for each exception, the HTML language and the expected title in visible text. No claim of complete SEO or browser parity follows.

The two publication hashes cover direct directory projection and Saved View fallback respectively. Within each publication the layout stayed fixed. The source, translation heads and publication stores used separate SQLite Durable Objects. The translation client used a fixture transport that checked project, tenant and Arabic locale and read current heads from the separate object. This exercised live storage, with separate PostgreSQL coverage below. The hosted run did not traverse an external PostgREST network. All completed public responses set `no-store`. No HTML cache was used.

| Hosted phase | Completed pages | Evidence |
| --- | ---: | --- |
| Approved baseline | 28/28 | All 12 Washington State cards, three Dominican cards and zero on Advertising. No out-of-scope row or other tenant's text appeared. |
| Withdraw Arabic approvals | 28/28 | Arabic used source titles. The foreign tenant still had matching keys. |
| Replace approvals and edit one fee | 28/28 | New Arabic text appeared only in AR. The changed fee appeared in the 12-card list in both languages. No republish. |
| Restore data and read again | 0/1 attempted | Restore operation succeeded. The first direct Washington State EN request returned HTTP 503 with 1102. The remaining 27 reads were skipped under the stop rule. |

Cloudflare reported `exceededCpu` at 38 ms CPU and 691 ms wall for request 88. It returned no internal counters. The scheduled path was direct. The trace cannot attribute the failure to a renderer, a SQL operation, a cold start or the restore itself. Do not combine this test with the two earlier [stopped controls](m3-exit-review.md#decisions-by-candidate-and-host). The matrix has 85 page attempts and three successful state changes. All 88 had traces. Six separate ticket probes had six successful traces. Initial provisioning had no trace and is excluded.

All 84 completed matrix pages matched the separate PostgreSQL control on normalized markup for the equivalent path and state. Strip ticket values and script nonces before hashing. All 18 direct/initialized pairs agreed. All 12 institutional groups matched across both Saved View arms and both entry states. The two publication configurations had different hydration markup and identical normalized visible text. English issued zero translation batches, Arabic one per page. Scope was country 22 with a country 88 sentinel and a separate tenant holding the same three translation keys. These fixtures cover title localization and shared tuition. Arbitrary column policies and other providers need their own qualification.

### Independent database and stage timings

A temporary loopback PostgreSQL 17.6 instance ran the repository's [batch reader](../../packages/translation/sql/postgrest-read-batch-v1.sql) under the service role with the [record projection](../../packages/translation/sql/postgrest-record-localizations-v1.sql) installed. A test bridge called the SQL function directly. Source records remained in a separate SQLite store. We removed approved heads, added replacement revisions, then restored the original values with new revisions. All 112 local reads passed, including 28 restored outputs matching the baseline hashes. A second 112-read run with additional timing probes reproduced the same hashes. The CSV uses the second run only. The database was stopped.

Median elapsed milliseconds over 56 pages per language, mixing layouts and entry states. Timers overlap. Resolution includes source access and list work. Localization includes the round trip and approval processing. These figures describe local timings and cannot explain an individual hosted CPU termination.

| Stage | EN | AR |
| --- | ---: | ---: |
| Source SQLite calls | 2.49 | 2.45 |
| Explicit row clones | 0.031 | 0.034 |
| Compiled directory projection | 0.118 | 0.118 |
| List projection including reads | 16.96 | 16.11 |
| Page resolution | 24.09 | 22.06 |
| PostgreSQL translation call | skipped | 3.80 |
| Matching and applying returned heads | skipped | 0.30 |
| Localization overall | skipped | 6.66 |
| HTML generation | 8.56 | 7.88 |
| Entry through body read | 41.26 | 52.32 |

The raw runner did not invoke the registered adapter's `copyRows` or an extra relationship projection. Row timings cover explicit `structuredClone(row)` sites only. [Adapter ownership](m2-row-ownership.md) remains a separate control. Remote trace wall time covers all waits and computation in the probe. No remote per-query attribution was available.

## 3. Startup and reuse

Local workerd was relaunched for 16 first/next pairs, eight per language. Each first hit had a new isolate ID. Each next hit reused that isolate with no CMS boot, identical text and normalized markup, and fresh tickets. One additional successful first Program response interrupted the original test because the harness incorrectly expected a last course card. We corrected the assertion to require zero Program cards and resumed with Program. That unpaired observation stays in the CSV, excluded from medians.

| Local elapsed median in ms | Harness startup | First response | Next response |
| --- | ---: | ---: | ---: |
| EN | 2,839 | 2,702 | 99 |
| AR | 2,414 | 2,473 | 120 |

Wrangler reported 151 ms startup at upload. Hosted first observations identify module instances, with no process-start telemetry. First CMS use can happen on a warm isolate. The following groups partition the 84 completed hosted pages. The diagnostic timings include body inspection and ticket opening. They do not establish an uncached production p95.

| Worker state | Pages | Median CPU ms | Median wall ms |
| --- | ---: | ---: | ---: |
| First observation in isolate | 4 | 103 | 2,879 |
| Later hit, CMS boot | 26 | 45.5 | 2,055 |
| Later hit, new direct entry | 1 | 20 | 864 |
| Later hit, reused entry | 53 | 27 | 896 |

Two scheduled reused requests landed on new isolates and booted the CMS. Count them as first observations. On matching isolates and startup states, scoped reuse reduced median paired elapsed time but increased median paired CPU. First fallback had eight pairs at −427.5 ms wall and +2 ms CPU. Reused entry had seven at −74 ms wall and +5 ms CPU. These small mixed samples support keeping the change under review only.

## Recheck and handoff

- Routes 0–2 are Washington State, Dominican and Advertising in EN. Routes 3–5 repeat in AR. D uses direct dispatch, I the initialized path, F a fresh entry requiring fallback and R the intended reused entry. W, Y and Z change fixture state. A disables request-scoped reuse. B keeps it. Only F and R have an A/B comparison.
- For each phase run D and I per route plus F and R with each arm for both institutions in each language. For paired timing, match phase, route and mode, require identical isolate and fresh state and exclude first hits. Take the median of per-pair B minus A. Compare hashes within publication, route and phase. Compare restore with base. Missing counters on failures are unknown.
- The temporary Worker version `0dc68c9c-57eb-4d1d-b7e8-0d34b0cba739` was removed after the stop. Its settings returned 404 and zero fixture namespaces remained. Production, billing and DNS were unchanged.
- The owner authorized a separate restore check against pinned outputs. Require 28/28 restored pages, fresh tickets, unchanged scope, approvals and publication hashes, and no resource failures.

## Final hosted restoration

**M3 closed on the planning branch on 2026-12-19.** All 28 restored pages matched the pinned baseline. The [37 observations](m3-hosted-restoration.csv) cover a separate run on a fresh isolated Worker. The previous 503/1102 above remains a reliability finding. No code change or retry was needed in this run.

We reused the diagnostic bundle (SHA-256 `86f9710e69f9117645b14ec3e7216dfad449b36cd0ffa62fe463bd3ca0bbc868`) with a new secret and dedicated SQLite objects. Worker version `eb8e9189-d08d-4654-ad67-eda25fd76840` used synthetic data only. All 37 responses returned HTTP 200 and all 37 Cloudflare traces reported `ok`. All 34 rendered pages returned `no-store` and used live reads.

| Requests | Purpose | Result |
| --- | --- | --- |
| 1–2 | Seed both pinned publications, scoped data and three translation keys shared with a second tenant, then change a fee and approved Arabic titles | Both publication hashes matched and the edit succeeded |
| 3–8 | Read each edited route in EN and AR | 6/6 matched the saved changed-state markup and visible text |
| 9 | Restore the original fee and approvals without republishing | Write acknowledged |
| 10–37 | Read the restored routes and both Saved View arms | 28/28 matched their original publication, normalized markup and text hashes. All 60 tickets validated |

To reproduce the comparison, join by route, scheduled mode and arm to the [pinned Worker observations](https://github.com/drmoyassine/frontbase-framework/blob/2e566d46baa3064010fc9fcdc3442a4128fccca6/docs/evidence/m3-staging-checks.csv). Select `changed` for edited controls and `base` for restored pages. Compare publication version, markup, digest, localized metadata, visible titles, edit flags, cards and scope sentinels. Each language contributed 14 restored responses. English made zero translation batches and Arabic one per page. All per-response ticket sets were distinct across controls and restored pages. No ticket contents or credentials are included.

Six direct and six initialized pages agreed in pairs. Eight first fallbacks ran as scheduled. Seven of eight intended reuse requests reached an initialized entry. Washington State EN on arm B took another fallback when routed to a different isolate. Only four F/R pairs shared the same isolate. The check establishes restored output across the scheduled cases. It cannot establish a paired speedup.

The 28 restored probes had a median 37 ms CPU and 1,379 ms wall time including diagnostics. None met 8 ms CPU. Retain the current rollout baseline and the earlier CPU stops for M5 qualification. The temporary service returned 404 on its settings endpoint after removal and had no remaining fixture namespace. Production, billing and DNS stayed unchanged. No forms were submitted.
