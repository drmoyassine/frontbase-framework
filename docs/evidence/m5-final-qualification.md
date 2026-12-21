# M5 qualification decision for the publication compiler

**Owner decision after the run, 2026-12-21.** Accept the Study-in-USA crawl as a pass with the two documented CPU failures. Stop here and leave the remaining 18,823 paths untested. The technical assessment below records the original result. The proposed repeat checks are deferred. Hosted Vercel and Deno remain separate.

2026-12-21 · **Hold release** · [candidate 68c1d890](https://github.com/drmoyassine/frontbase-framework/commit/68c1d89009627b07d80033178a67802400ff8869) · [14 passing jobs](https://github.com/drmoyassine/frontbase-framework/actions/runs/50810138840) · [previous qualification and baseline](m5-qualification-followup.md)

Two of 2,122 uncached requests hit Cloudflare CPU enforcement. Both failed while running the new code against the **existing** publication. Freshly compiled pages passed the separate fixture tests. The two tests answer different questions. Neither justifies approving the release or attributing the terminations to the compiler. The 8 ms CPU p95 goal guides engineering. Repeated request failures block release independently of the target.

## What moved to publication

1. Validate template defaults, exceptions and rules. Compile condition structure and deduplicate Liquid interpolation programs. Reuse the policy across page preparation and localized SEO.
2. Collect list aliases and total dependencies from bound controls, inline parts and authored text. Resolve values on each request using live, authorized Saved Views.
3. Index static language defaults for the sitemap and page together. Rules that can affect indexing and record exceptions still run for the requested record and language.

The optional, versioned instructions travel with the layout. The loader verifies the content digest and freezes the artifact before registration. Reuse is tied to the loaded layout, database runner and owner. Drafts and older publications keep their validation path. An oversized optional plan can be omitted to preserve the existing artifact limit. Live records, translation approvals, permissions, dynamic branches and output escaping remain request work. No HTML cache or data snapshot was introduced.

## Real publication on the gated candidate

Study-in-USA publication `1dc107103bbb6c889bec7ad2a6c7228c637892d335ad313fe41d6e47a6780e23` used the older artifact format. No republish. Only gated requests selected version `87e18788-6823-4a6a-ad31-9badfdc9e82f` at 0%. Version `1c224cb4-24fb-43c1-bfe3-63e49bc54580` retained 100% of ordinary traffic. Denied paths and writes were rejected. The gated version was removed from the allocation after each attempt. The last cleanup hit a connection reset. A guarded retry succeeded and separate readback found one live version at 100% and zero remaining test tails. Temporary deployment metadata changed. DNS, billing, published data and ordinary traffic allocation stayed intact.

- The first panel had 76 passes and one client connection reset on Arabic Explore, then a monitoring authorization interruption. Its observations are excluded from the repeat.
- The second panel alternated forward and reverse order across home, Explore, article list, article, institution and program, both languages. Eight rounds, concurrency two, minimum start gap 400 ms. **96/96 passed**. 73 matched traces, 23 unavailable.
- All 84 child sitemaps were readable with 20,944 distinct locations. All 2,532 historical paths are represented after normalizing the Arabic root. There are 18,412 additional locations. Testing both Arabic root spellings gives 20,945 distinct literal paths. Inventory coverage alone does not prove successful serving.
- From 13:36 to 13:44 UTC, concurrency six and at least 185 ms between starts, historical paths first. **2,120 passed, two failed and 18,823 literal paths were untested** after the second CPU failure triggered the stop rule. 410 historical paths remain unattempted. No retry masking. The successful responses had the correct publication and version marker, no-store, complete HTML, locale and direction, canonical, indexability, title, description, Open Graph title, parseable JSON-LD and expected EN/AR alternate links. This validates field presence and syntax, without grading copy or search ranking.
- The account's aggregate Workers counter read 27,081 before the run and 29,054 during it. No observed 429 in the crawl. The account role could not confirm the subscription tier. No assumption about the exact allowance or remaining quota is required to classify the two traced terminations.

| Failed request in completion order | Ray ID | CPU / Worker wall time | Other language |
| --- | --- | --- | --- |
| 2,103 · AR · /ar/washington-state-university/biology-bsc/ | a6d751aa587977ef-KWI | 20 / 2,135 ms | EN passed |
| 2,117 · EN · /washington-state-university/biomedical-sciences-immunology-and-infectious-diseases-phd/ | a6d751ffcaa577ef-KWI | 10 / 1,035 ms | AR passed |

Both HTTP 503/1102 responses matched the gated version by Ray ID with outcome `exceededCpu`. That identifies the termination mechanism. It does not identify the expensive function. The [sanitized panel and crawl samples](m5-active-qualification.csv) include a crawl with 648 matched traces with 646 successful and two terminated. The other 1,474 requests have no CPU observation. Missing traces and failed responses are excluded from success timings.

| Existing publication | Successful HTML | Matched success traces | CPU p50 / p95 ms | Client elapsed p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Panel EN | 48 | 37 | 11 / 25 | 1,050 / 1,735 |
| Panel AR | 48 | 36 | 19 / 35 | 1,533 / 2,262 |
| Crawl EN | 1,060 | 323 | 10 / 25 | 944 / 1,375 |
| Crawl AR | 1,060 | 323 | 15 / 29 | 1,300 / 1,858 |

## Freshly compiled fixtures

The isolated service used test data, 32 template rules, 128 exceptions and newly prepared layouts. Version `05172e63-004e-4d9f-8029-63b9353fd89b` passed 50 page reads plus three fixture transitions including source changes and translation withdrawal, replacement and restoration. 51 of 53 traces matched. Eight rounds passed 80/80 with 79 matched traces. The service was removed and its namespace count returned to zero.

[Request samples](m5-final-samples.csv) use the same encoding as the [prior samples](m5-qualification-samples.csv). Route IDs 0–2 identify Washington State, Dominican and Advertising in English, 3–5 in Arabic. D direct, I initialized, F first fallback, R reused, W/Y/Z fixture changes. Blank CPU is missing. Nearest-rank p95 with seven or eight points is the maximum. These are separate runs with small samples, so the differences are directional.

| Hosted fixture CPU p95 ms | English previous → current | Arabic previous → current |
| --- | ---: | ---: |
| Washington State direct, 12 cards | 25 → 10 | 23 → 17 |
| Dominican direct, 3 cards | 16 → 9 | 29 → 13 |
| Advertising direct | 17 → 7 | 22 → 10 |
| Washington State first fallback | 29 → 29 | 37 → 25 |
| Advertising first fallback | 55 → 26 | 37 → 31 |
| Pooled per language | 29 → 26 | 31 → 25 |

Pooled medians moved from 16 to 9 ms EN and 18 to 13 ms AR. The first Washington State English direct trace is missing. Run `node docs/evidence/m5-compiled-policy-cost.mjs` from the built candidate. Nine alternating batches of 250 resolutions with 250 parity comparisons per language and fixture gave 10,628 → 188 µs EN and 10,376 → 124 µs AR for the heavy policy alone. The smaller case reached timer granularity. These are local synthetic component costs. The study site may use much smaller policies.

## Verification and rollback

- The six framework packages retained their boundaries. `pnpm -r build`, `pnpm -r check`, `pnpm quality:packages` and both Vercel and Deno artifact checks passed without changing limits. Nine targeted suites passed, including live layout, Liquid, policy, directory binding, chunking, Saved View, translation and backup tests. Twelve further checks passed including all 17 directory binding mutation controls.
- The compatibility report matches the main control byte-for-byte, SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`. Of 334 operations, 252 conform, 31 are external disabled, 50 are expected refusals and one has a blocked fixture. Zero new violations. All 175 identifier operations passed isolation across 39 tables. Historical uncertainties remain, including 229 inconclusive observations and the unchanged [older discrepancy ledger](m5-ledger-review.csv).
- [Independent effect checks](m5-effects-and-rollback.mjs) covered the three shape-only changes. The owner could write and read agent settings without affecting another tenant. The Redis GET contract intentionally continued to return defaults and a null token after a PUT. That does not prove remote Redis connectivity. The project upload persisted the tenant-owned metadata and exact chunk, denied another file extension and left the other tenant empty. The historical baseline was preserved.
- Local backup restoration preserved the HTML and refused unsafe destinations. Two SQLite migration orders, including reopening on the previous binary, preserved the migration ledger, schema fingerprint and Arabic sentinel. To reproduce the independent checks, build this candidate and the previous integration at `f76d916a` in separate directories and run `node docs/evidence/m5-effects-and-rollback.mjs <previous-checkout>` from the candidate root.
- Clean consumer checks covered 11 packages in strict NodeNext and Bundler modes. The 0.6.0 full tarball measured 28,569,223 bytes packed and 113,384,220 unpacked with 102 imports. Node and Docker Compose passed health, initial administrator setup, setup closure, console assets and public page checks.
- Deno 2.9.7 with loopback HTTP libSQL passed secured setup, login, closed setup, assets, publish and public read. The Vercel function with local HTTP libSQL and Workers with local D1 passed installed-package checks. Hosted Vercel and Deno remain unqualified. The prior preview used an expired database endpoint. Automatic approval review rejected the public tunnel and transfer of generated credentials for that temporary setup. The prior preview was removed. No approved durable staging pairing or Deno Deploy credentials were available for this pass.

### Rollback order is mandatory

Deploy the backward-compatible runtime before publishing new artifacts. Record the original runtime version and publication pointer and retain the referenced artifacts. To revert, **restore the prior publication using the current pointer as the concurrency guard, verify its contents, then restore the previous runtime**. Abort if the pointer no longer matches. The previous reader rejected the new envelope in the isolated local test. It read the prior layout correctly once the pointer was restored.

An independent, disposable Cloudflare Worker exercised the actual publication store with a single synthetic Arabic heading in Durable Object SQLite. The previous reader created the initial publication. The new reader opened it, published a freshly compiled version, rejected a stale write, reopened the new layout, restored the old pointer and verified it. Cloudflare then restored the original Worker version. The old reader returned the original Arabic text, the other tenant stayed empty and unauthenticated access was denied. The test service returned 404 after cleanup and its namespace count returned to zero. This proves the tested store and code rollback order only. The full site and external databases were never rolled back.

## Decision and remaining work

| Owner | Next check | Exit evidence |
| --- | --- | --- |
| Serving | Build an isolated copy of the same publication with the new compiler. Compare both failed paths and their bilingual counterparts on old and new artifacts with matched live reads, request rate and per-stage traces. | Confirm account tier, distinguish cold and reused invocations, show matching content and zero CPU terminations. Pause if gains flatten. |
| Release engineering | Once stable, repeat all historical and current paths, the extra Arabic root spelling and the bilingual panel. | Zero failures, complete HTML and metadata, no cache hits, explicit trace coverage and restoration evidence. |
| Host maintainers | Provision approved, durable staging stores through each host’s own secret manager. Qualify Vercel and Deno Deploy. | Sign-in, edit, publish, read, permission denial, rollback and teardown per supported pairing. |
| Compatibility | Review the older discrepancies separately from current regression checks. | Record the provider exclusions and fixture limits without weakening the frozen baseline. |

Keep the candidate separate from the planning branch. The original P0–P14 work and the M6 prototype remain distinct. No merge, public release, live publication change or DNS switch is authorized by this result.
