# Phase 1 · Public serving and discovery evidence

30 December 2026 · [Six-phase plan](../plans/agent-traffic-intelligence.md). This is one consumer deployment. No global performance or AI visibility claim follows from it. Preserve the monitor-only policy and independent release pin.

## Edge and application coverage

The closed Cloudflare interval covers 29 December 19:51 through 30 December 19:51 UTC, excluding the endpoint. Read-only aggregate estimates for the direct apex sum to 43,688 independently by status, client family and split route windows. Split saturated route groups before combining counts. Exclude raw addresses, query strings, user agents, cookies and form contents.

| Reported client family | Requests |
| --- | ---: |
| GPTBot | 11,685 |
| ShapBot | 11,047 |
| Other classified crawlers | 4,119 |
| ClaudeBot | 1,175 |
| Bingbot | 799 |
| Googlebot | 98 |
| Unclassified | 14,765 |

These are self-reported signatures. The remaining 33.8% includes automation and verification traffic. No verified human count, unique visitors, attribution or conversion rate is available from these totals. The 11:00 UTC hour had 9,969 requests, including 7,821 claiming ShapBot. The next two hours fell to 1,813 and 805 total requests. Of 11,047 ShapBot requests, 7,134 redirected (6,752 program paths), 3,905 returned 200 and eight returned 404. Monitor at 0% throttling.

Program paths accounted for 34,619 requests (79.2%), files and assets 3,220 and blog paths 2,256. Across the apex, 33,857 returned 200, 7,909 returned 301, 1,580 returned 404 and none returned 429. Favicon traffic included 961 successes and six redirects. The 404 breakdown was files/assets 376, code/fonts 330, legacy or dot paths 263, other paths 254, images 244, blog 94, home 9, wp-includes 7, static 2 and program 1. Inspect actual broken links and asset references before mapping old URLs. Keep genuine misses as 404.

Five program requests returned 503 (three GPTBot at 00 UTC, two unclassified at 11 and 13). Two program requests returned 500 (Bingbot at 00, unclassified at 04) and one blog request returned 500 (unclassified at 00). All-host Worker aggregates counted 44,462 invocations, 415,460 subrequests, 131 client disconnects and one stream disconnect. No resource exhaustion was reported. The eight HTTP errors remain unattributed. Match future failures to sampled server-side stage and dependency outcomes, excluding request identifiers and payloads from aggregate exports. Avoid drawing conclusions about an earlier quota incident from this interval.

The application dashboard counted 31,369 additional layout requests and 30,843 additional HTTP 200 responses between cumulative seven-day observations at 19:58 and 20:16 UTC on consecutive days. These endpoints differ from Cloudflare by +7 and +25 minutes. Neither view indicated partial results. The delta includes validation traffic, 20,380 classified crawler requests, 10,989 unclassified requests and two 503 responses. There were 17,455 additional same-site referrals. Same-site identifies the referring host. At close 19,410 of 25,497 cumulative same-site requests claimed GPTBot. These counts cannot establish staff usage. Keep application and edge totals separate.

| Family | Additional layouts taking at least one second | Additional layouts |
| --- | ---: | ---: |
| Program | 17,657 | 27,697 |
| Article | 1,462 | 1,903 |
| Institution | 244 | 432 |
| Home | 357 | 553 |
| Missing | 163 | 494 |

Program elapsed time crossed one second on 63.8% of this sample versus 16,236 of 16,511 before observation. Different clients, deployments and operating conditions preclude attributing the difference to one change.

## CPU and elapsed time

| Successful Worker invocations | Count | Subrequests per success | CPU p95 ms | Wall p95 ms |
| --- | ---: | ---: | ---: | ---: |
| 236 · Dec 29 20:24–20:54 UTC | 1,214 | 14.08 | 94.945 | 2,711.945 |
| 237 · Dec 29 21:15–21:45 UTC | 1,571 | 11.66 | 87.120 | 2,802.135 |
| 239 · full observation window | 17,093 | 7.51 | 156.341 | 4,469.699 |
| 240 · full observation window | 1,156 | 6.83 | 175.694 | 3,984.531 |

The two short intervals included 1,078/1,224 and 1,419/1,515 direct program requests, predominantly GPTBot. Neither had HTTP 5xx. Worker 237 had two additional disconnects. Subrequests per success fell while wall p95 rose. Each percentile belongs to its own version and interval. Edge route CPU, first-byte latency and language splits were unavailable from these aggregates.

## Isolated serving experiment

Review commit `463e1ee6` and pin `1fee0061` have matching source and test blobs. Reuse only a bounded plan for which settings keys to read, scoped to an immutable publication and hashed tenant, locale and path. A subsequent anonymous GET can start a fresh settings read during record lookup. Recheck keys against the actual template and projection. Always resolve route, audience, translation, data and form tickets on the current request. No HTML, record or settings values are cached across requests. Unknown paths and private sessions have no speculative reads. Eviction, a new publication or another isolate simply loses the hint.

The initial SQLite fixture with 20 ms metadata waits showed no gain (six measured repeats per build, median 94 to 96 ms). A second experiment alternated the read ordering on the same fixture with 80 ms added to live route lookup and 38 ms to the settings query. Ten measured requests per arm after warmup showed medians of 154.5 and 101.5 ms. The trace confirmed ordering. Timers and scheduling overhead make this diagnostic only. The regression tests use query order and response assertions instead of a timing threshold.

## Production qualification

Serial workspace checks and builds passed on the isolated pin with pnpm 10.15.1 and Node 26 (the example recommends Node 22). The visitor traffic suite, backend live-layout suite including access, translation, form replay and tenant checks, and full Worker build passed. Checked identical source/test Git blobs on the review branch. This run excludes a separate upstream build, hosted provider integrations and sitewide crawling.

Worker 241 was staged at zero traffic and promoted at 20:43:33 UTC after comparing the active deployment, route, 23 bindings, modules, static dashboard and control checks. Only worker.mjs changed. Before and after, 14 bilingual documents and 20 additional controls passed. Verified the deployed module digests, both dashboard shells, anonymous access denials, no-store tickets and redirects. No forms submitted or policy changes. Roll back the isolated consumer to Worker 240 if a regression is confirmed, verify the 23 bindings and route against the previous receipt and repeat the bilingual, access, freshness and delivery configuration checks. Keep the framework review branch separate from main.

Four alternating serial passes over five English and five Arabic pages with one icon control per pass. Each sample contained 40 HTTP 200 documents plus four successful controls. All matched on language, canonical, alternate languages, one H1, form counts, social image presence, robots and parseable JSON-LD. Times below are client milliseconds to headers, including network. First pass is an observation without proof of a cold isolate.

| Metric | 240 London | 241 Paris | 241 London |
| --- | ---: | ---: | ---: |
| First pass median | 627 | 528 | 557 |
| Repeat median | 540 | 496 | 466.5 |
| Overall median | 583 | 510.5 | 500 |
| Overall p95, nearest rank | 752 | 754 | 876 |
| English median | 415 | 408.5 | 393.5 |
| Arabic median | 632 | 605 | 537 |
| Program English median | 425 | 391.5 | 390 |
| Program Arabic median | 656.5 | 629.5 | 505 |
| Icon median | 197 | 164 | 336.5 |
| Record phase median | 100 | 110 | 90 |
| Settings phase median | 25 | 20 | 20 |
| Arabic localization median | 105 | 80 | 80 |

The server reports coarse elapsed phases. Form and final render medians rounded to zero. For the 30 London repeats, the settings phase improved in 13 comparisons and tied in 17. The median difference was zero. A single-session London follow-up checked four program paths with one warmup and eight alternating requests each. An inert cookie excluded the control requests from speculation and public timing. Anonymous requests won 8 of 16 pairs with a median paired change of −1.5 ms. This is a proxy comparison since cookies also change other handling. Each document carried three tickets and consecutive requests for each path had disjoint tickets. Only counts and timings were retained.

Cloudflare reported 141 successes, 1,069 successful subrequests and four disconnects during 20:44–20:49 UTC. No HTTP 5xx, 429 or resource exhaustion observed. Success CPU p95 was 169.528 ms and wall p95 was 2,083.16 ms. Verification traffic weighs heavily in this short interval.

**Disposition.** Keep the limited overlap on the evaluated pin under observation. Measured medians fell but tail latency remains high and variable. No general production speedup established. Stop speculative tuning here. Before further serving work, collect comparable tail and failure samples by broad phase, distinguish dependencies from CPU and measure warm hint coverage without collecting URLs or identities. Avoid whole-page caches for live or ticketed pages.

## SEO and AI discovery recommendations

The public checks found robots.txt pointing to a sitemap index with 84 entries. The first, middle and last sitemap files contained 386 entries total (193 Arabic). Each file had zero duplicate entries, off-host URLs or slashless paths. Seven sampled documents used reciprocal English and Arabic alternate URLs and descriptions. No sampled internal page links needed trailing-slash repair. Two slashless program URLs redirected to their canonical targets in one hop. A nonexistent program returned 404. The panel checked JSON-LD parsing, not correctness of every claim, indexing or AI citations.

1. Review old inbound destinations and sitemap leaf entries first. Redirects account for 64.6% of ShapBot requests. Preserve the canonical paths and avoid a blanket redirect of missing pages. Prioritize actual high-volume internal broken assets over bot probes.
2. Confirm localized headings, dates, numerical claims and structured data agree with the visible sources. Resolve conflicting counts editorially. Keep substantive, useful facts accessible in HTML. Follow [Google's AI search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) and [localized page guidance](https://developers.google.com/search/docs/specialty/international/localized-versions).
3. Track crawling separately from impressions, referred sessions and consented outcomes. Only compare by landing page, locale, complete time window and data coverage. A self-reported bot visit does not establish visibility or value.

### Approval boundaries

Automation may repeat bounded read-only diagnostics and prepare drafts of recommendations. A future automatic change needs an explicit owner policy naming tenant, action, allowed targets, baseline, change budget, expiry, stop condition and rollback. Log the evidence and before/after outcome. Suspend on missing or stale data, permission changes, worse errors or broken SEO invariants. Keep new content, indexing directives, canonical targets, redirects, traffic rules, access, billing and DNS under explicit review. No auto-approval policy is enabled by this work.
