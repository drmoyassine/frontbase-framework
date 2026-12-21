# Hosted publication comparison

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md#m3-decisions-and-sequence) · [Local evidence](m3-incremental.md) · [Hosted samples](m3-hosted-publication.csv)

## Disposition

**Keep the baseline for rollout. Pause writer optimization.** The candidate reused five of six compiled artifacts for single edits and produced matching release hashes. It missed the [predeclared comparison](https://github.com/drmoyassine/frontbase-framework/blob/2841bf3e/docs/history/plans/framework-architecture-performance.md) of at least 10% lower single-page median with better p95 in both runs. Round one alone rules that out. The timings include storage placement and RPC costs. No visitor CPU, HTML rendering, cache or 8 ms claim follows.

With a single edit, the candidate reduced artifact insert attempts from six to one and median bytes sent by 79%. Preparation nevertheless took 17% longer in run 1 and 36% less time in run 2. On activation the read counts, settings bytes, release hashes and pointer generations matched pairwise. Even then, median storage spans for single-edit activation went from 30 to 51 ms in run 1 and from 86 to 43 ms in run 2. Storage differences are a plausible confounder. Alternating the writer order did not swap the physical databases. The unchanged case was the sole scenario with a lower preparation median and p95 in both runs.

## Scope

- GitHub confirmed `codex/framework-cleanup-plan` at `2841bf3e` after the three-commit push. Main remained `8c605704`. Compared the [baseline](https://github.com/drmoyassine/frontbase-framework/commit/125d7c11) with the [candidate](https://github.com/drmoyassine/frontbase-framework/commit/e3094651) on the same dependencies. The candidate combines reuse and validation consolidation.
- The account refused a new D1 database at its limit. Used fresh [Cloudflare SQLite Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/) on Workers Free. Within each run, a shared writer object called two independently seeded storage objects over RPC, one per arm. Both received the same western Europe location hint. Physical placement is unknown. The ingress location was KWI. Results apply to this arrangement. D1 and production latency remain unknown.
- Only a disposable token-protected Worker, its test-only namespaces and synthetic data were used. The Worker exposed a fixed set of test actions. It had no production bindings, domain routes, third-party provider access or real submissions. No billing, DNS or production deployment changes. After verification the temporary script returned 404 from the management API, its namespace count fell from two to zero and the local temporary key file was removed.
- The [paired probe](m3-incremental-probe.mjs) supplies the starter layout and edit sequence. Each prepared set has an education home page, Booking institution and program layouts, synthetic Explore and article pages, form components, Liquid slots and an EN/AR translation project. This fixture exercises real publication logic with synthetic principals and provider responses. It does not reproduce the exact active Study-in-USA publication, identity provider, live record queries or scanner.

## Results

Each cell compares baseline → incremental in ms unless marked otherwise. Each run used fresh stores. Each row excludes five warmup pairs. Partial selects one edited homepage. Full selects all six after a homepage edit. Unchanged selects all six without edits. AllChanged edits all six. Median and nearest-rank p95 include all completed timed calls. The unit is one publication operation. The activation timer is separate. Unchanged releases were never reactivated. CPU is the mean of paired writer traces only, with the matched count in the final column.

| Run | Scenario | Pairs | Prepare median | Prepare p95 | Storage span median | Activate median | Activate p95 | Prepare CPU | CPU pairs |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | partial | 40 | 227 → 265.5 (+17.0%) | 256 → 288 (+12.5%) | 86 → 150 | 130 → 150 | 140 → 165 | 45.0 → 26.0 | 1 |
| 1 | unchanged | 40 | 229.5 → 201 (-12.4%) | 258 → 242 (-6.2%) | 76 → 73 | — | — | — | 0 |
| 1 | full | 40 | 253 → 283.5 (+12.1%) | 293 → 320 (+9.2%) | 101 → 163 | 132.5 → 151.5 | 142 → 164 | 77.0 → 68.0 | 3 |
| 1 | allChanged | 40 | 292 → 455 (+55.8%) | 319 → 478 (+49.8%) | 152.5 → 332 | 152 → 175 | 171 → 192 | 60.1 → 61.7 | 21 |
| 2 | partial | 40 | 340 → 217.5 (-36.0%) | 385 → 234 (-39.2%) | 236.5 → 119 | 169 → 129 | 175 → 138 | — | 0 |
| 2 | unchanged | 40 | 381 → 190 (-50.1%) | 414 → 201 (-51.4%) | 272 → 84 | — | — | — | 0 |
| 2 | full | 40 | 393.5 → 238.5 (-39.4%) | 405 → 253 (-37.5%) | 289.5 → 136 | 168 → 128.5 | 174 → 136 | 43.0 → 19.5 | 2 |
| 2 | allChanged | 40 | 435.5 → 349.5 (-19.7%) | 462 → 376 (-18.6%) | 335.5 → 243.5 | 228 → 154.5 | 242 → 162 | 40.2 → 37.3 | 28 |

**First publication** used an empty release history. One observation per arm per run is descriptive only. Run 1 took 421 → 491 ms to prepare and 162 → 203 ms to activate. Run 2 took 457 → 447 ms to prepare and 240 → 173 ms to activate.

**Integrity and telemetry.** 320 timed pairs and 40 warmup pairs passed. Both first publications matched as well. Zero client-side request failures in the timed runs. All 240 timed activation pairs produced matching hashes and generations. Both runs reached generation 136 including setup and warmups. Cloudflare returned 305 of 640 timed preparation traces and 75 of 480 activation traces. Only 55 of 320 timed pairs have both preparation CPU readings. No CPU estimate is imputed for an absent trace. Sampling is uneven by scenario. These traces cannot establish overall CPU change, a CPU percentile or a reliable speedup.

### Storage

The probe counts read calls, settings value bytes and insert attempts including conflicts. Payload sizes exclude SQL and transport overhead. The storage span sums the writer’s time across awaited RPC calls, including scheduling, network and serialization. It is an approximation based on the Worker clock at I/O boundaries. The outer timer includes the call to and return from the writer. Neither metric isolates database execution time. No stage percentiles are added or subtracted.

| Run | Scenario | Prepare reads | Insert attempts | Artifact attempts | Settings bytes sent | Activate reads | Activate storage span ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | partial | 11 → 13 | 7 → 3 | 6 → 1 | 162,401 → 34,409 | 5 → 5 | 30 → 51 |
| 1 | unchanged | 16 → 18 | 7 → 2 | 6 → 0 | 162,398 → 3,870 | — | — |
| 1 | full | 16 → 18 | 7 → 3 | 6 → 1 | 162,398 → 34,406 | 5 → 5 | 30 → 51 |
| 1 | allChanged | 16 → 18 | 7 → 8 | 6 → 6 | 162,404 → 162,896 | 10 → 10 | 46.5 → 70 |
| 2 | partial | 11 → 13 | 7 → 3 | 6 → 1 | 162,401 → 34,409 | 5 → 5 | 86 → 43 |
| 2 | unchanged | 16 → 18 | 7 → 2 | 6 → 0 | 162,398 → 3,870 | — | — |
| 2 | full | 16 → 18 | 7 → 3 | 6 → 1 | 162,398 → 34,406 | 5 → 5 | 85.5 → 42 |
| 2 | allChanged | 16 → 18 | 7 → 8 | 6 → 6 | 162,404 → 162,896 | 10 → 10 | 145.5 → 64.5 |

## Safety checks

The separate hosted control ran against both writers on the timed version. Requests with no benchmark credential were refused. The internal [publication routes](../../packages/backend/src/api/routes/live-layout-publication.ts) were exercised with controlled identities and storage policy.

- Anonymous prepare returned 401. Member, viewer and editor received 403 on both prepare and activate. Another tenant could neither prepare against the base nor activate its hash.
- Stale configuration, stale base and stale expected pointer returned 409. Submitted record data and caller-supplied column scope returned 422. A missing Saved View produced a 422 diagnostic naming the affected Repeater. Changing a simulated private bucket to public blocked activation of a reused upload form with 422.
- Every refusal left the pointer intact. A guarded rollback restored the exact original six-page hash at generation 6. Retrying with the stale pre-rollback pointer failed and the restored pointer stayed active.

A separate compatibility run on the same disposable Worker (version `9c0564cf-4693-4b9d-b538-990991311b8a`) ran the [store tests](https://github.com/drmoyassine/frontbase-framework/blob/356e2b4ee2a52e36a0e04be1253a92eddee146e0/packages/backend/test/live-layout-incremental.mjs) against another fresh hosted SQLite object. It exercised shared configuration, locale, translation project, data source and column changes, refused revoked columns, verified template and translation plans, rebuilt missing artifacts, rejected corrupt bytes and handled missing or damaged receipts. In an additional cross-version check, the new writer activated a receipt-free baseline release, rebuilt it once, then reused it. The old writer restored the candidate release at generation 5. Both readers returned the same edited layout and the baseline reader loaded the candidate’s directory, translation and render plans. Original and restored digest `f0b839a7d5baaca9f546fc56876e075993f64b48e4005124e4ad069e4d0cf728`.

## Reproduction and limits

1. Build the workspace at `2841bf3e` with both earlier revisions present. Follow [the local comparison](m3-incremental-probe.mjs). Isolate both revisions of app, publication route, store and translation identities in one Worker bundle. Use the same edge-core, compiler and backend dependencies. Synthetic endpoints replace external services. Only unrelated optional imports and assets are stubbed.
2. For each fresh run create one writer with separate app and runner instances, and two private SQLite stores. Apply backend migrations in each store. Execute runner calls through the store RPC, using SQLite `changes()` to report affected rows. Access the real API via internal requests. Use the same synthetic IDs, tenant, locale set, fixed timestamp, fixtures and edits as the starter scenario in the linked probe. Keep setup, draft edits and the separate control suite outside timed calls.
3. Issue one client request at a time. Use the sequence full selection with one edit, unchanged selection, partial home edit, all pages edited. Alternate arm order after each four-scenario iteration. Start with baseline in run 1 and incremental in run 2. Record setup separately. Run iterations −5 through 39. Measure prepare and activate in separate writer calls, check matching hashes and pointers, stop on a failed assertion. Join Cloudflare traces by run, writer, scenario, iteration and stage. The timed version was `694962b7-2804-408b-8936-e6cba90d00ed`. Earlier emulator and transport smoke checks were excluded.
4. In the CSV, filter out `seed` and negative iterations for timed results. Each arm has 40 observations per scenario and run. Recompute p95 as sorted observation 38 of 40. Blank values are unavailable or inapplicable. Pair CPU only within the same run, scenario and iteration. Verify both hash and generation on every pair. The activation pointer count is derived from confirmed transitions.

### Recompute from the committed CSV

Run from the repository root with Python 3. Time values are milliseconds. CPU coverage is the number of matched observations in the cohort.

```python
import csv, statistics as st
from collections import defaultdict

groups = defaultdict(dict)
with open('docs/evidence/m3-hosted-publication.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        if r['mode'] == 'seed' or int(r['iteration']) < 0:
            continue
        key = (r['run'], r['mode'], r['iteration'])
        assert r['writer'] not in groups[key]
        groups[key][r['writer']] = r
assert len(groups) == 320
cases = defaultdict(list)
for (run, mode, i), pair in groups.items():
    a, b = pair['baseline'], pair['incremental']
    for key in ('hash', 'generation', 'activationReads', 'activationReadBytes'):
        assert a[key] == b[key]
    cases[run, mode].append((a, b))
for scenario, pairs in sorted(cases.items()):
    assert len(pairs) == 40
    matched = [(a,b) for a,b in pairs if a['cpu'] and b['cpu']]
    print(scenario, 'CPU pairs', len(matched))
    for j in (0, 1):
        ms = sorted(int(pair[j]['prepare']) for pair in pairs)
        cpu = [int(pair[j]['cpu']) for pair in matched]
        print(st.median(ms), ms[37], st.mean(cpu) if cpu else None)
```

The local compatibility baseline and its 104 existing ledger differences remain unchanged in scope. No new product code or public release is included. Item 7 can proceed independently. Any further performance test should first counterbalance database assignment by running both writers against each physical store with fresh, equivalent state. Use disposable D1 if capacity becomes available. Do not infer a winner from pooled timing across unequal stores.
