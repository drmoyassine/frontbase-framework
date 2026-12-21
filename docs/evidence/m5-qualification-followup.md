# M5 qualification follow-up and M6 start

2026-12-21 · **Hold** · [candidate f947f3cd](https://github.com/drmoyassine/frontbase-framework/commit/f947f3cdb75aa58e7b892dc497bbae0486ad1ebf) over [combined P13](m4-p13-combined.md) · [14 successful CI jobs](https://github.com/drmoyassine/frontbase-framework/actions/runs/50801306237). Changes remain on codex/m5-host-qualification. Main, DNS, production traffic, databases, billing, published layouts and package releases were left alone. The versioned artifact to compare or revert to in staging is the previous P13 build at 2f15ad4c. Use each deployment's actual prior artifact and database backup for a rollout rollback.

## 3 · Search metadata

The earlier [crawl](https://github.com/drmoyassine/frontbase-framework/blob/f9aa2b3e/docs/evidence/m5-live-crawl.md) found 1,904 missing descriptions on the historical set and no detected HTML language links or JSON-LD on successful pages. The new live renderer uses explicit Builder settings first, then authorized projected summary, tagline, excerpt, page description and finally a title-based fallback. It never generates descriptions from arbitrary columns. A title fallback keeps the field populated. It does not guarantee good editorial copy.

The default entity follows the collection (Article, CollegeOrUniversity, EducationalOccupationalProgram or WebPage). Explicit type and opt-out survive. HTML alternates use the configured origin and source path, require two eligible published languages and omit query/noindex pages. Omit uncertain siblings when localized rules can change indexing. Sitemap generation can evaluate these rules. No sibling recursion, translation snapshot or change to slug selection.

The live-layout-serving, site-publication-seo, route and publication chunk suites passed, including localized descriptions, canonical URLs, JSON-LD parsing, escaping, exact EN/AR links, opt-out and exclusion checks. Run the same metadata assertions against the actual publication before claiming the inventory repaired. The small hosted fixture checks general metadata and language only.

## 4 · P13 and hosts

Full pnpm -r check, pnpm -r build, pnpm quality:packages and Deno/Vercel artifact checks passed. The installed release-consumer harness passed strict NodeNext and Bundler imports on eleven packages. Full 0.6.0 tarball 28,564,453 bytes packed and 113,359,554 unpacked. Builder 93,591 and 517,926. Vercel generated entry SHA-256 654d712b1c481d50a1514102be1d1ab925a02450437b159b2da62d0e4918d6c4. No limits changed.

| Host and store | Observed | Decision |
| --- | --- | --- |
| Node and Docker Compose, local state | Both installed targets passed health, first admin, setup closure, Console assets, publish and public read. | Pass for this install path. |
| Cloudflare Workers with D1 locally | Same package checks passed. | Local pass. Hosted release on hold. |
| Hosted Worker, isolated synthetic stores | See below. | Short diagnostic passed. Live sustained reliability unqualified. |
| Vercel function with HTTP libSQL on loopback | Same package checks passed with disposable sqld. | Local pass. |
| Vercel protected preview with previously configured remote libSQL | Deployment ready. Console 200. Health, setup status and pages each returned 500. Logs showed fetch failure at the temporary database endpoint. Removed the preview. | Hold. Supply a durable, isolated staging database, repeat setup, sign-in, edit, publish, read, denial and rollback. Automatic approval review declined the proposed temporary public tunnel and generated credential transfer. No tunnel opened. |
| Deno 2.9.7 with HTTP libSQL on loopback | Built handler passed secured setup, login, setup closure, assets, publish and anonymous read. | Runtime pass. Deno Deploy credentials and a hosted database pairing were unavailable. |

## 5 · Reliability, security, compatibility and rollback

Cloudflare diagnostic version db5f85ef-39cc-4e4c-a0bc-5867ae0d82f3 ran on a separate service with disposable data. No HTML caching. Anonymous probe denied. Verification from 12:35:03 UTC included 50 page reads and three fixture transitions. All 53 checks passed. Only 47 trace joins, including 44 page reads. The six missing traces remain unknown. Checked direct, initialized, cold and reused fallback paths, source edits, approval withdrawal, replacement and restoration. Checks included scoped data, language, live reads, content fingerprints and last card where applicable. The three earlier failure cases completed. Eight alternating rounds, one request at a time from 12:36:42 through 12:38:56 UTC, passed 80/80 with 80 successful invocation traces. The fixture was removed. Service readback returned 404, zero namespaces remained and the production version and allocation matched the initial read.

| Eight reads per row | CPU EN p50/p95 ms | CPU AR p50/p95 ms | Elapsed EN p50/p95 ms | Elapsed AR p50/p95 ms |
| --- | --- | --- | --- | --- |
| Washington State direct, 12 cards | 17/25 | 17/23 | 733/880 | 920/1010 |
| Dominican direct, 3 cards | 11/16 | 17/29 | 726/1100 | 893/1058 |
| Advertising direct | 11/17 | 15/22 | 644/7430 | 833/3817 |
| Washington State first fallback, small fixture | 21/29 | 19/37 | 1775/2042 | 1959/2373 |
| Advertising first fallback, small fixture | 19/55 | 19/37 | 1831/4090 | 1945/7598 |

[Per-request observations](m5-qualification-samples.csv) use route IDs 0–2 for Washington State, Dominican and Advertising in English and 3–5 in Arabic. D direct, I initialized, F first fallback, R reused, W/Y/Z fixture transitions. Blank CPU means no joined trace. Nearest rank. Eight observations make each row's p95 its maximum. Pooled p95 across 40 reads per language was 29 ms EN and 31 ms AR. Earlier short preflight 21/23 ms. No performance gain established. Keep 8 ms directional. The soak used different stores and traffic duration from the earlier 20,944-URL crawl. That run passed 8,469 current paths, had 12,474 HTTP 1102s and one truncated response. All 2,532 historical URLs passed first, including paths that later failed. These counts overlap. No new production crawl or evidence of a sustained fix. Exact account tier was not independently established.

- The local comparison against the same tree as main 17a000c8 covered 334 operations. Both reports SHA-256 92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4. 252 conform, zero violations, 31 external disabled, 50 expected refusals and one blocked fixture. The independent diagnostic still has 229 inconclusive observations.
- [104 historical discrepancies](m5-ledger-review.csv) split into 56 evidence-only changes, 21 upgrades to functional, 24 changes to external disabled and three functional to shape-only. Check agent settings, project asset upload and Redis settings with explicit effect fixtures. The project isolation suite and seven wave-one checks passed. Keep the older reference intact until independently adjudicated.
- 175/175 identifier operations passed isolation across 39 tenant tables. Session, form protection, provider resource ownership, deployment refusals, setup handoff, activation, administrator, auth, Saved View, translation, offline recovery and migration/concurrency checks passed. Docker test now checks confidential Supabase OAuth Basic transport and absence of both credentials from the body. No auth implementation changed. All six Docker host mutants detected.
- Local backup restoration reproduced HTML byte-for-byte and rejected unsafe targets. Native upgrade and reopen checks in both directions preserved the schema fingerprint, migration ledger and Arabic sentinel across the two pending migrations and repeated starts. Remote host rollback remains a separate check.

**Exit order.** Runtime owner to repeat fixed routes early and late on the exact active data and approved translations in isolation with recorded tier, quota and request rate. Stop at the first repeating CPU failures. Only after stable results run the full uncached census including metadata and a bilingual soak. Deployment owner to qualify remote pairings and demonstrate rollback. Compatibility owner to adjudicate the three effect gaps and retained exclusions. Repeat on host, schema, authentication or renderer changes. No public release or production cutover.

## 6 · Cleanup phases 9–11

- CI. Counted full 14-job runs from first job start to last completion and summed individual job durations, excluding queue time before first start. [PR 83](https://github.com/drmoyassine/frontbase-framework/pull/83) 787/3490 seconds, [P13](https://github.com/drmoyassine/frontbase-framework/actions/runs/50761483337) 760/3110, candidate 850/3802. Current critical job checks 701 seconds, including isolated PostgreSQL sync 204 and offline recovery 199. Investigate sequencing independent fixtures before more caching work. Keep every mutation group. Reused main jobs are a separate population.
- Dependencies. In 14 packages/* manifests, unioning dependencies, dev, peer and optional per manifest counted 219 declarations and 152 names. Lockfile contains three AI SDK provider versions, four provider-utils, three PostgREST and four Undici. Four Console files import Builder. Measure the emitted bytes per host before any consolidation. Preserve provider contracts, typed imports, offline assets and HTTP protections. No forced overrides.
- Integration. Nine local programs passed covering invitations, OAuth strategy, resources, receiver, relay, target and three mutation suites (16, 12 and 26 detections). Simulated providers and invitation checks do not certify live provider refresh or email delivery. No integration defaults changed.

## 7 · M6 P15

[Reference model and tests](https://github.com/drmoyassine/frontbase-framework/tree/codex/framework-cleanup-plan/docs/evidence) live on the planning branch. Eight EN/AR tests passed. Run node --test docs/evidence/m6-resource-policy.test.mjs there. This is a nonshipping policy prototype. It models allowed modes, scope, fields, expiry, deletion and acknowledgment. Cloud, impersonation, denied access and cross-scope input stay locked. Replay always stays off. Online business actions stay server-owned. Next connect an inspector to trusted grants, translate state labels and verify expiry and deletion in a prepared read-only Saved View. No general replication, browser persistence change or Cloud enablement.

## 2 · Final runtime review

Run node docs/evidence/m5-policy-cost.mjs in the built candidate. Local synthetic CPU only. Each cell is the median of nine 250-call batches in microseconds per resolution in alternating order, with 250 equality checks per language and fixture. Includes evaluation in both arms. Prevalidated input is reused only in the second arm.

| Template input | English parse each / reuse | Arabic parse each / reuse |
| --- | --- | --- |
| Defaults only | 188 / 60 | 124 / 60 |
| 32 rules, 128 exceptions | 11688 / 184 | 11436 / 188 |

1. First reuse a validated immutable policy between initial projection and localized SEO in live-layout-runtime and live-layout-serving. Validate policy once at publication, bind to the artifact revision and validate integrity on load. Compile condition structure and static interpolation paths. Keep actual rule evaluation, locale, identity, URLs and assignments live. Untrusted drafts and older artifacts still require validation. The heavy example measures scaling, without evidence that Study-in-USA uses that many rules.
2. Emit list count dependency IDs and static variable references alongside the published directory plan. The runtime countPlan currently scans inline parts and text. Frozen objects already have a WeakMap fast path. Measure cold restores and generated layouts separately before changing this path.
3. Precompute language eligibility only where indexing is statically determined and reuse the same instructions in the sitemap and page. Keep record exceptions, scope checks, conditional indexing, data reads, approval status and escaping live. Recheck dynamic versions and translations before any rollout.

None of these measurements identifies the cause of sustained 1102s. Compare the exact page distribution before promoting a change. Stop if repeat runs flatten or regress.
