# M5 · Study-in-USA uncached live crawl

21 December 2026 · [Qualification plan](../history/plans/framework-architecture-performance.md#qualification-checklist) · [Counts and percentiles](m5-live-crawl.csv) · [Earlier synthetic run](m5-cloudflare-preflight.md)

**Hold.** All 2,532 historical paths passed their first checks. The full current inventory had 8469 complete passes out of 20,944. There were 12474 Cloudflare 1102 responses and one socket interruption after HTTP 200. The candidate does not meet the reliability gate. The 8 ms CPU p95 goal remains directional.

## Inventory and comparison

- The current site returned an index and 84 child sitemaps. All 20,944 unique canonical paths pair exactly across English and Arabic. The original 2,532 are covered after normalizing only /ar to /ar/. Both spellings were requested. The historical plus current union therefore has 20,945 requests. The 18,412 additions exclude the slash variant. The current and historical totals overlap.
- Compared the first response for each path from study-in-usa-legacy-url-baseline-20261207.csv against the same path in the 17 December isolated-full-crawl.csv. Previously 2,268 passed, 230 hit 1102, 32 had transport failures and two were partial. This run recovered those 264 on first observation. Different runtime, request order, client and load prevent attributing that result to a code change.
- Inventory SHA-256 values use sorted UTF-8 paths separated and terminated by LF. Historical f4b8c5541fa8dca834d5afc0b72a1eb527cb232ab78e70d67983398803f1c618. Current c8af802b7d7efec80c99db18bd5ca9fa9bfc8b945b1ac7dd31afd44a3e1bf346. The local sanitized first-response ledger with a separate recheck column has SHA-256 716ddce0b4037de31bc9c9893e4d582606ca61cdbf45cf7794a0e00763d39a60.

## Observations

Pass requires complete HTML, the gated candidate marker and publication, no-store without CDN reuse, matching Content-Language and HTML language, RTL for Arabic, one expected study-in-usa.com canonical, title, no detected noindex and parseable detected JSON-LD. Missing metadata is reported separately. Timings in ms use nearest ranks for passes only. Elapsed includes the network. CPU comes from matching individual traces only. The smallest samples cannot establish reliable tails.

| Set and layout | Locale | Tried | Passed | 1102 | Other | Elapsed p50 / p95 | CPU samples | CPU p50 / p95 | Missing description |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| historical · all | both | 2532 | 2532 | 0 | 0 | 1177 / 1632 | 538 | 14 / 28 | 1904 |
| current · static | en | 4 | 4 | 0 | 0 | 989 / 1499 | 1 | 15 / 15 | 3 |
| current · article | en | 957 | 956 | 1 | 0 | 892 / 1196 | 185 | 9 / 15 | 952 |
| current · institution | en | 173 | 71 | 102 | 0 | 1074 / 1516 | 26 | 30 / 55 | 2 |
| current · program | en | 9338 | 3220 | 6117 | 1 | 1023 / 1331 | 1123 | 16 / 29 | 2833 |
| current · all | en | 10472 | 4251 | 6220 | 1 | 1010 / 1319 | 1335 | 15 / 29 | 3790 |
| current · static | ar | 4 | 2 | 2 | 0 | 1364 / 1524 | 1 | 27 / 27 | 2 |
| current · article | ar | 957 | 955 | 2 | 0 | 1266 / 1710 | 203 | 14 / 23 | 951 |
| current · institution | ar | 173 | 71 | 102 | 0 | 1642 / 2389 | 26 | 45 / 69 | 2 |
| current · program | ar | 9338 | 3190 | 6148 | 0 | 1494 / 1894 | 1097 | 23 / 38 | 2794 |
| current · all | ar | 10472 | 4218 | 6254 | 0 | 1469 / 1875 | 1327 | 22 / 39 | 3749 |
| current · all | both | 20944 | 8469 | 12474 | 1 | 1228 / 1736 | 2662 | 19 / 35 | 7539 |
| added · all | both | 18412 | 5937 | 12474 | 1 | 1333 / 1764 | 2124 | 20 / 36 | 5635 |
| union · all | both | 20945 | 8470 | 12474 | 1 | 1228 / 1737 | 2662 | 19 / 35 | 7540 |

The HTML check found an Open Graph title on each pass. No alternate hreflang link or JSON-LD block matched the HTML checks on passes. Audit the output and the sitemap alternates separately. Tags and direction do not prove that every field has an approved translation. No edits were made to prove freshness.

## Order and recheck

Ordered historical paths first and additions second, pairing languages by route. The first 1102 was /ar/arizona-state-university/bachelor-of-science-speech-and-hearing-science/ at 2026-12-21T10:42:18.813Z. The crawl paused to check allocation and resource outcomes. After 5,740 observations the cap dropped from eight in flight with 155 ms minimum scheduled spacing to six with 260 ms. The monitoring session was renewed at 10,287. Checkpoints preserved every first response. The last row overlaps the previous one.

| Observation numbers | Tried | Passed | 1102 | Other |
|---|---:|---:|---:|---:|
| 1-3896 | 3896 | 3894 | 2 | 0 |
| 3897-5740 | 1844 | 1120 | 723 | 1 |
| 5741-10287 | 4547 | 2549 | 1998 | 0 |
| 10288-20945 | 10658 | 907 | 9751 | 0 |
| 19946-20945 | 1000 | 0 | 1000 | 0 |

The short post-crawl recheck interleaved five historical program passes and five additional program failures per language, spaced across each group, plus the interrupted response. At most two requests were in flight with 650 ms scheduled spacing. These observations never replace first results.

| First result | Retested | Passed | 1102 | Other |
|---|---:|---:|---:|---:|
| pass | 10 | 0 | 10 | 0 |
| cpu1102 | 10 | 0 | 10 | 0 |
| partial | 1 | 0 | 1 | 0 |

All 21 hit 1102. This includes ten historical URLs that passed earlier. The last 1,000 first attempts also all hit 1102. Failures span both languages and previously working routes. Run order confounds route mix with elapsed load. The interrupted 200 matched an exceededCpu trace too. This establishes CPU termination as the immediate failure mode. It does not identify which rendering stage consumed the budget or why enforcement changed over time. A separate post-run metadata spot check returned 503 for eight pages and two sitemaps. The institution and program XML samples that responded did include hreflang and retained the original paths.

## Cloudflare evidence and restoration

- Candidate [2f15ad4c](https://github.com/drmoyassine/frontbase-framework/commit/2f15ad4c641db40aa8ef908b32116de3e4d2dcd6) from the P13 integration checkout. Worker module SHA-256 292869bda6e59bca1e9d47145a0dc05706a6ead8a3521556d498cec48bbeaa6d. Publication 1dc107103bbb6c889bec7ad2a6c7228c637892d335ad313fe41d6e47a6780e23. Same 23 bindings with live Saved Views and translation reads. No fixture or HTML cache. The gate limited anonymous page reads to authenticated probes pinned to version 69e69876-b7ff-432f-bfee-72b69db92043 at 0%. An uncredentialed pinned GET and a gated POST returned 404.
- Ordinary traffic stayed assigned to 1c224cb4-24fb-43c1-bfe3-63e49bc54580 at 100%. The allocation was checked before, during and after the run. Restoration created a deployment record with the original version as its sole entry. No code, publication, DNS, billing, content or form changes on the public version.
- Client window 2026-12-21T10:31:24.107Z to 2026-12-21T11:56:53.619Z UTC by request start. KWI was the observed location. Individual Ray joins matched 5318 exceededCpu failures and 2662 successful outcomes. 7156 HTTP 1102s lack an individual CPU trace. Other missing traces are in the CSV. The aggregate query below uses only the gated version during the first-pass window. Adaptive counts can differ from client counts. CPU quantiles are converted from microseconds to milliseconds.

| Outcome | Requests | Errors | CPU p50 | CPU p95 | CPU p99 |
|---|---:|---:|---:|---:|---:|
| exceededResources | 12511 | 12511 | 10.00 | 10.00 | 10.00 |
| success | 8447 | 0 | 17.70 | 33.09 | 46.55 |

The account reported 4,618 then 26,134 Worker requests since midnight UTC, including unrelated traffic. This is below the [Free daily request allowance](https://developers.cloudflare.com/workers/platform/limits/). No HTTP 429. The subscription endpoint was unavailable during preflight, so the exact account tier is unconfirmed. Cloudflare reported 10 ms p95 CPU for resource stops and 33.09 ms for successful invocations. Public EN/AR homepages returned 200 with the same publication and no-store after restoration.

## Next decision

The release owner should keep the cutover on hold. The runtime owner should use a small fixed interleaved EN/AR panel early and late under controlled request rates. Capture stage CPU and provider outcomes before testing another change. Stop at recurrence. The SEO owner should verify missing descriptions, structured data and alternate-language coverage on successful output. Rerun the inventory after a focused fix passes. Keep the other M5 security, mutation, rollback, supported-host and compatibility gates open.
