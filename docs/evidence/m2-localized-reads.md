# M2 item 4 · Localized reads

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md) · [Per-run stage measurements](m2-localized-reads.csv) · [Earlier hosted evidence](serving-performance-p0-p1.md)

**Keep the current reader and the selected storage topology.** The separate-store path batched all requested records. In the local Arabic list fixture the translation SQL call took the largest share of elapsed time. In a separate CPU replay the validator accounted for substantial work. Changing approval or caching behavior would require evidence of a gain with all isolation and freshness checks intact. No production code changed.

## Read costs

Values are mean elapsed milliseconds for a single directory operation. The list includes its total. The last column gives the minimum and maximum of three independently measured p95 values. The results describe a local fixture only.

| Storage | Locale and operation | Source SQL including any join | Translation SQL | Total | Per-run p95 range |
| --- | --- | ---: | ---: | ---: | ---: |
| Shared | EN detail | 1.59 | — | 1.76 | 2.06–4.67 |
| Shared | EN list | 2.29 | — | 2.58 | 3.42–7.77 |
| Shared | AR detail | 3.29 | — | 3.51 | 3.99–8.67 |
| Shared | AR list | 4.71 | — | 5.07 | 6.88–11.11 |
| Separate | EN detail | 1.54 | — | 1.74 | 2.45–4.57 |
| Separate | EN list | 2.37 | — | 2.85 | 3.24–7.65 |
| Separate | AR detail | 1.81 | 2.56 | 6.16 | 7.25–15.13 |
| Separate | AR list | 2.41 | 9.88 | 17.31 | 18.94–41.64 |

Shared storage resolves current localized fields inside the single SQL statement. Its approval work cannot be timed independently at the client. Separate storage adds the live localization pass over displayed fields, including the two shared labels. The two pipelines have different boundaries. These numbers cannot establish a benefit from moving databases.

### Separate stores, Arabic

| Elapsed stage | Detail (ms) | 12 records (ms) |
| --- | ---: | ---: |
| Directory processing outside SQL | 0.16 | 0.27 |
| Source database call | 1.81 | 2.41 |
| Identify fields and group lookup IDs | 0.29 | 1.48 |
| Translation database call | 2.56 | 9.88 |
| RPC transport and serialization in the fixture | 1.03 | 1.53 |
| Validate keys, approval response and scope | 0.25 | 1.24 |
| Check and apply approved values to display fields | 0.07 | 0.49 |

Database calls took 70.8% and 71.0% respectively. Validation plus application took 5.1% and 10.0%. These percentages use unrounded stage means. Database calls include the PGlite bridge and result decoding. The sparse SQL function itself checks approval pointers. Its cost is included in translation SQL. The fixture transport exercises the HTTP adapter with local Request and Response objects and no network.

### CPU without database or transport

Replayed the decoded sparse response in memory through the PostgREST adapter and display path. Each run warmed up 128 times then measured 4,096 calls per case using aggregate Node process CPU. The validation-only trial and complete localization trial overlap in coverage. Do not add them together.

| Arabic operation | Key and response validation alone | Complete localization including validation | Complete CPU range across runs |
| --- | ---: | ---: | ---: |
| Detail | 0.20 ms | 0.34 ms | 0.28–0.41 ms |
| 12 records | 1.61 ms | 2.45 ms | 1.46–3.04 ms |

The CPU counter includes process-wide activity such as garbage collection. Timing individual calls with that counter produced coarse ticks, so the CPU trial uses long blocks and reports averages only. Identity lookups were warm. The replay is a diagnostic control and was never used for freshness checks. Whole-page CPU, hosted database latency, network behavior and the 8 ms p95 reference remain unmeasured here.

## Correctness checks

- Every measured EN operation issued one source statement and zero translation requests. Shared AR issued one joined statement. Separate AR issued one source statement and one scoped sparse batch. These counts apply to one unfiltered detail or list operation. Search, related lists and broader page surfaces can require more.
- The list contained 12 visible records and excluded a thirteenth. Two localized fields and one repeated title per record yielded 24 record-field IDs plus exactly two shared label IDs in one request. Detail requested two record-field IDs plus the same labels. The shared labels were missing translations. Both occurrences of each title matched and original paths remained stable.
- With unchanged query registries, a source edit appeared immediately in EN. AR retained the existing approved title until replacement. Removing the scoped current head restored source fallback for that field alone. The approved summary stayed live and both title revisions remained in history. These checks used the disposable databases and exercised both detail and list reads.
- A mismatched tenant principal failed before SQL. Identical record keys in another tenant and another project returned their own approval and fell back on a missing summary. The separate adapter rejected injected foreign approval scopes. The migration fixture independently checks legacy aliases, backfill replay, stale pointers, private rows, typed fields, search, atomic rollback and denied public access.

## Reproduce

Use a built workspace with Node 22.23.4. Run `node scripts/record-localization-staging.mjs --profile` in three fresh processes. The [staging script](../../scripts/record-localization-staging.mjs) runs its original checks first. The [optional profiler](https://github.com/drmoyassine/frontbase-framework/blob/356e2b4ee2a52e36a0e04be1253a92eddee146e0/scripts/profile-localized-reads.mjs) then uses disposable PostgreSQL instances, the directory query compiler, live layout localization and the sparse PostgREST translation reader. No external endpoints or credentials are needed.

Each process rotates and reverses eight cases across eight warm-up rounds and 64 measured rounds. That gives 192 measured operations per case and 1,536 overall. Wall times use contiguous intervals, excluding synthetic layout construction and post-read assertions. Each CSV row contains one run's mean and nearest-rank p95 for that stage, or one replay block's mean elapsed and CPU time. Never sum stage percentiles. The third run had higher tails across both languages. Keep the variability visible.

Verification at `a7c43ecc` against the reader from `75ddc26f` used the unchanged runtime packages. The default staging run also passed without the optional profile.

- Translation suites — `revisions`, `postgrest`, `localization` and their mutation tests passed. They detected 10, 5 and 8 faults respectively.
- Backend suites — `live-translation`, `translation-live-list`, `translation-live-list-mutation` (nine faults), `translation-homepage-directory`, `translation-homepage-explore`, `translation-homepage-records`, `translation-record-keys`, `site-publication-seo` and `live-layout-serving` passed. Coverage includes localized rendering, RTL, original URLs, publication and SEO.
- Workspace — `pnpm -r check` and `pnpm -r build` passed. The full backend suite and credentialed provider tests were outside this local characterization.

## Next decision

Proceed to M2 item 5, adapter row ownership. Preserve defensive copies while checking nested-value mutation and runner parity. In M3 measure actual page query counts and provider costs on the pinned publication. Include approved and missing translations and live revocation on isolated records. If validation still stands out, measure duplicated key and scope construction before considering any change. Keep current approval reads live. M5 retains independent release qualification. Production and DNS were unchanged.
