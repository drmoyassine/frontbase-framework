# PERF-7 through PERF-11 · Serving experiments

2 January 2027 · Framework baseline `4cb8e151`. Isolated branch. No production change or claim of live page speedup.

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

## Verification record

- Windows, pnpm 10.15.1 and Node 26.7.0. The example declares Node 22. A serial workspace build passed. Rebuilt the backend, package staging and example after tuning. Serial workspace type checks, direct dependency checks, the live-layout suite and cf-full smoke passed.
- The first package check exceeded the backend limit by 60 bytes. Condensed redundant commentary and reran the checks. All 11 packages fit unchanged budgets. The final packed backend was 2,481,806 of 2,482,624 bytes.
- Core scope mutations 2/2, directory bindings 17/17, compiler 3/3, compatibility fixtures 4/4 and both saved-view mutations passed. The full recursive mutation wrapper was stopped to limit unrelated rebuilds. The running directory harness finished and restored its files. Focused compiler, conformance, saved-view and PostgreSQL checks passed. No claim of a complete CI run.
- No production content, routing, Google tracking or crawler changes. The placement fixture used no database credentials. Production database timings for this branch, a managed PostgreSQL run and hosted deployment verification remain open.

## Next verification

Use an isolated publication with representative data and identical bindings. Compare old and new code at default placement before comparing deployment locations. Alternate English and Arabic program, institution and home requests from fixed origins. Separate cold, warm and changed-source runs. Check current and revoked views, response equivalence, translation updates, private exclusions, query count, bytes, CPU, p50/p95 and failure rates. Keep assets and redirects at the edge. Only consider moving dynamic rendering if the whole page improves without regressions. Do not add the synthetic placement savings to the query savings.
