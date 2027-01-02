# PERF-7 through PERF-11 · Serving experiments

2 January 2027 · Framework baseline `4cb8e151`. Initial experiments used an isolated branch. See PERF-12 below for production qualification.

## PERF-7 · Where time goes

A prior production probe sent 50 anonymous GETs from one location over a persistent connection. Five rounds rotated language and page order for two programs, their institutions and the homepage. All returned 200. Excluding round one leaves eight program samples per language. Median response headers arrived in 707 ms for English and 1,040 ms for Arabic. Median paired extra time was 345 ms. Source setup took 170/250 ms, record resolution 210/210 ms, remaining settings 80/90 ms and localization 0/250 ms. Medians need not add up. The measured locale span included menu work, storage, current translations and projection. It cannot be assigned to translation SQL alone.

There were 90 database query calls in the same window. That fits one per homepage and two per detail page, but the requests had no correlated trace. Equal-size RPCs in a wider sample took a median 12 ms through Frankfurt and 92 ms through Kuwait, including a median 4 ms upstream at both. Equal bytes do not prove equal statements. Network distance and sequential dependencies merit separate tests.

The optional `observeServing` callback now separates source, account, saved views, locale policy, directory, route, settings, translation storage, menu fields, pending identity computations and current translation reads. It counts physical directory statements separately from logical queries and tracks translation units fetched versus reused. These are elapsed waits, with nesting and overlap. Some very short spans can register zero. The observer does not enable public timing headers. Anonymous samples contain no path, raw SQL, credentials, record or visitor IDs. See [Workers timing semantics](https://developers.cloudflare.com/workers/runtime-apis/performance/).

## PERF-8 · Placement

Four disposable Cloudflare Workers. One private service returned a constant row in `aws:eu-central-1`. Three gated callers each awaited three sequential service-binding reads and checked the result. Calls used default placement, Smart Placement or a Frankfurt region hint. The client reused its session and reversed caller order on alternating rounds. All four Workers were removed. No production data or routes were used.

| Caller | Median client to headers | Median internal loop | Measured rounds |
| --- | ---: | ---: | ---: |
| Default | 355.5 ms | 295.5 ms | 10 |
| Smart | 358.5 ms | 277.5 ms | 10 |
| Regional | 156 ms | 9 ms | 10 |

Raw pairs below give client and internal milliseconds in request order per configuration. The first two pairs are warmups.

```text
Default   581/319 372/303 | 396/309 353/296 356/295 434/385 380/316 312/270 323/272 362/282 355/303 328/286
Smart     809/311 318/273 | 626/286 319/265 382/328 627/281 788/274 356/286 360/267 357/283 318/269 320/274
Regional  197/15  193/43  | 186/9   172/23  152/9   181/13  139/6   160/15  151/11  147/9   162/9   138/9
```

This measures one ingress and a synthetic dependency. A short run cannot establish where Smart placed the caller or characterize its steady state. The service binding excludes database planning, HTTP authentication, translation and rendering. See [Cloudflare placement](https://developers.cloudflare.com/workers/configuration/placement/). Confirm where state and translation services run before choosing a rendering location.

## PERF-9 and PERF-10 · Live record dependencies

The optional data section in the publication request plan indexes directory reads by binding, collection and mode. It records list presence and the parent detail dependency. Existing artifacts without this section and drafts derive the same information from bindings. Instructions are validated against the actual layout. Immutable layouts can reuse the resolved graph. Current accounts, view filters, projections, permissions, record IDs and row values stay outside this cache.

A verified frozen publication can retain one hint that a program needs an institution. Its first program request resolves the route normally. Subsequent PostgreSQL requests can include the existing scoped institution SELECT as a correlated subquery over the program CTE. Both branches keep their own parameters, source predicates, saved views, localization joins, bounded projections and duplicate checks. Parent rows stay within that request. The compiler still validates the parent lookup and projects only selected columns. No migration or additional database function is required. SQLite, editor previews and unrelated templates retain their ordinary path.

The disposable PGlite proof compares separate and combined SELECTs with and without route batching. It also routes the Supabase adapter through a local fetch fixture backed by PostgreSQL in WASM. Cold and subsequent program requests used **two and one physical statements**, respectively. The next request observed an updated title. A revoked view reached no content SQL. Missing, out-of-scope and duplicate records were exercised. This is a round-trip reduction on one dependency. Institution-to-program lists and independent counts retain their existing execution paths.

### Indexed fixture

Run `node packages/backend/test/live-directory-parent.mjs --benchmark` after the workspace build. The fixture adds 10,000 competing programs and 1,000 institutions and indexes the lookup columns. The order alternates, with five warmup pairs and 40 measured pairs. All 45 pairs produced identical projected results.

| PostgreSQL path | Statements | Median local query time | p95 | SQL and parameter bytes | Result bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Separate | 2 | 7.56 ms | 12.04 ms | 1,414 | 198 |
| Combined | 1 | 6.69 ms | 11.13 ms | 1,576 | 213 |

Times sum PGlite query calls only, excluding network, rendering and HTTP envelopes. Bytes count the SQL string, serialized parameters and serialized rows. One local run during other checks cannot establish a CPU or latency advantage. The repeatable gain is one fewer statement at the cost of a slightly larger payload.

## PERF-11 · Localization

Locale policy can start once the owned source configuration is resolved, while saved views are still pending. A gated test requires this overlap and refuses the content read on revoked access. Anonymous localized pages can overlap storage resolution with loading the selected template. For repeated paths, valid predicted menu and palette keys can share the current policy snapshot. The layout and projected keys are rechecked. An unpredicted revision falls back to a fresh read. A settings fixture measures **two reads down to one** for a predicted menu, then checks changed revision and deletion. No cache of translated text, personalized HTML, grants or submission tickets was added.

## Pre-merge verification record

- Windows, pnpm 10.15.1 and Node 26.7.0. The example declares Node 22. A serial workspace build passed. Rebuilt the backend, package staging and example after tuning. Serial workspace type checks, direct dependency checks, the live-layout suite and cf-full smoke passed.
- The first package check exceeded the backend limit by 60 bytes. Condensed redundant commentary and reran the checks. All 11 packages fit unchanged budgets. The final packed backend was 2,481,806 of 2,482,624 bytes.
- Core scope mutations 2/2, directory bindings 17/17, compiler 3/3, compatibility fixtures 4/4 and both saved-view mutations passed. The full recursive mutation wrapper was stopped to limit unrelated rebuilds. The running directory harness finished and restored its files. Focused compiler, conformance, saved-view and PostgreSQL checks passed. No claim of a complete CI run.
- No production content, routing, Google tracking or crawler changes. The placement fixture used no database credentials. Production database timings for this branch, a managed PostgreSQL run and hosted deployment verification remain open.

## PERF-12 · Production qualification

2 January 2027. Reconciled through `cba439dd` and rebuilt the neutral function. [PR #119](https://github.com/drmoyassine/frontbase-framework/pull/119) passed [14 checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/53320598114). Merge `818ce7ee` matched the tested tree. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/53322869197) passed via verified merge. The separate consumer pin took the serving changes only.

### Matched anonymous reads

A single Kuwait ingress requested the homepage, an institution and two programs in English and Arabic. Alternated builds and page order. Compared the live baseline with a zero-traffic candidate selected by version override. A temporary response marker distinguished the builds. Removed the marker before staging the release and repeated public checks on the marker-free build. Each series excludes its first round from latency. Times are elapsed milliseconds to response headers. P95 uses nearest rank.

| Comparison | Measured pairs | Median before → after | P95 before → after |
| --- | ---: | ---: | ---: |
| Default placement, old → optimized | 40 | 1,115 → 951.5 | 1,860 → 1,686 |
| Arabic repeat, old → optimized | 28 | 1,432.5 → 1,230 | 1,700 → 1,888 |
| Optimized, default caller → Frankfurt caller | 32 | 1,059.5 → 449 | 1,709 → 1,327 |

Program medians improved from 745.5 to 617 ms in English and 1,271.5 to 994 ms in Arabic. Median record resolution fell from 220 to 115 ms. Arabic home and institution medians initially rose. In the repeat, the candidate was faster in 22 of 28 pairs, with a worse p95. Samples are small and the first round is no guarantee of a cold start.

The third comparison used two temporary access-controlled callers with identical allowlisted paths and a service binding to the same candidate. Confirmed the Frankfurt caller placement and removed both callers. This measures a change in the caller path from one ingress. It cannot establish global placement gains. Production remains on default placement.

All 240 reads including warmups passed status, no-store, canonical, language, headings, paragraph and metadata comparisons within each series. Detail forms had fresh tickets. Anonymous editor and Google tag scripts were absent. No submissions or production record edits. Timings do not isolate CPU or establish steady-state cache hit rates.

### Rollout

- Frontbase Cloud v100 passed admin shell, bundle and anonymous denial checks before and after promotion. All 23 bindings matched.
- Study in USA v258 passed 14 bilingual page checks and 20 controls before and after promotion. All 25 bindings matched. The only changed module was `worker.mjs`. Verified both live Workers against staged hashes. ShapBot throttling stayed at 0%. Tracking and mail were unchanged.
- The VPS finished the PR #119 Compose deployment. Its public admin shell returned 200 and the served bundle matched the build. Both private API probes returned 401.

A short provider sample from 16:15–16:18 UTC showed 25 successful Study in USA invocations and zero errors. This was mixed live traffic. It cannot establish a stable failure rate. One VPS dashboard download was slow. A separate probe returned its headers in 1.09 s with a 4,658,993-byte body advertised without content encoding.

### Follow-up

Repeat from additional fixed origins and measure Arabic tail latency by route, with the same application and data. Test a bounded regional path only for dynamic renders. Keep assets and redirects at the edge. Require matched response parity, improved tail latency and rollback coverage before a placement change. Production writes, authenticated journeys and a global cold-start distribution were outside this read-only benchmark.
