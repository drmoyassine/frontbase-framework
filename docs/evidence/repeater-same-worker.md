# Repeater CPU comparison in one Worker

2026-12-19 · [P0/P1](serving-performance-p0-p1.md) · [Earlier two-Worker test](repeater-row-instructions.md) · [All attempts](repeater-same-worker.csv) · [Local profile](repeater-same-worker-samples.csv)

**Hold promotion.** Both paths exceeded the Workers Free CPU allowance on every timed successful Washington State response. The original cloning path reproduced a CPU termination when both paths ran on one isolate. Compiled traversal can save work, but the full page remains expensive. Neither path qualified for the 8 ms objective.

## Why the previous 13 requests failed

1. The [original per-request evidence](repeater-row-instructions.csv) identifies 13 `exceededCpu` outcomes. One response broke during transfer. The other 12 returned HTTP 503 with 1102. Cloudflare distinguishes CPU from memory through the invocation outcome. The [Workers limits documentation](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) describes a 10 ms Free HTTP CPU limit, some per-isolate tolerance and enforcement with consistent overruns. The outcomes identify CPU enforcement. No database or DNS operation was needed in these fixture requests.
2. In that test the candidate ran 231 successful requests on one observed isolate, 218 above 10 ms. Its first failure followed those 231 successes. The 12 resumed failures included two Advertising requests with no Repeater. Eleven of the 13 failed traces ended at 10 ms. Terminated CPU is a partial cost. The baseline also ran above 10 ms on 227 of 242 requests but split its successful traffic across two isolates, with 149 and 93 hits.
3. The new controlled test saw 137 of 158 timed successes above 10 ms. Washington State alone accounted for 97 timed successes, all above 10 ms, with the lowest at 13 ms. The last nine successful requests used 18–35 ms each. On hit 184, Cloudflare reported `exceededCpu`, 24 ms CPU, 27 ms wall, HTTP 503, 1102, on **A, Washington State AR**. The start marker arrived without the end marker. The probe stopped immediately.
4. Sustained over-budget rendering is the best supported explanation. Compiled instructions are unnecessary for the failure to occur, and list rendering is absent from some failing pages. The old baseline having shorter uninterrupted runs per isolate is consistent with the asymmetric results. Cloudflare does not expose a remaining tolerance balance here. The old failures have no instance IDs or stage markers. These data cannot establish a fixed request count, cumulative threshold, exact interrupted function or that the two renderers have equal failure risk. Earlier Worker names returned no retained minute aggregates on recheck. The original Tail outcomes are the direct evidence.

## Same-build control

One authenticated fixture-only workers.dev service, version `c09a16e6-9efb-4e24-b3fb-e4df28cb9d4e`, bundle SHA-256 `3ed112eaf3fec551c8765081201c4aa5904d5776a0e06a75fe2e294097cd4d05`. One observed KWI isolate, sequential hits 1–184. No production bindings, HTML cache, live provider traffic or custom domain. Account analytics showed 4,582 requests before deployment. The single service was removed and a subsequent settings read returned 404. Production, DNS and billing stayed unchanged.

- Used runtime `5f6141df` and the same pinned [B publication](repeater-row-instructions.md#experiment) for both paths, hash `fe864c921f95a7abf06b794127c373912e238c7f65815ec4a7a69a21aeb382ea`. This is a rendering-path control, not two different historical binaries. An isolated build switch in [PageRenderer](../../packages/edge-core/src/ssr/PageRenderer.ts) allows the published row lookup only for B. A takes the existing clone fallback. All other code, the manifest and fixture inputs are identical. Separate requests prevent combining the CPU of two renders. A lock prevents overlapping use of the instrumentation state.
- Each request runs the complete live-layout path with pinned provider fixtures, one source read and a list read for Institution. AR adds one simulated approval batch through the translation adapter. EN skips it. No production queries or form submissions. These results apply to rendering with deterministic inputs, not end-to-end production latency.
- Washington State used 12 of 249 programs on every successful response. A cloned 11 instances and B used 11 compiled instances after the original row. Dominican used 3 of 3. Advertising had zero list rows. All 183 successful responses matched the six pinned SHA-256 digests and verified publication, row counts, language reads and no-store. Washington State had 56 complete EN and 54 complete AR responses of 307,053 and 310,053 bytes respectively.
- Plan per series was two warm-up rounds, then 100 pairs per primary language, with smaller controls every tenth round. First arm alternated by round and language. The first series spaced pair starts at 1.14 s. The second and third spaced individual requests at 0.82 and 1.14 s respectively. The first two hit the telemetry stop of more than 12 unpaired traces. The third hit the first-failure stop. No retry followed the termination.

| Series | HTTP 200 | HTTP 503 | CPU traces | Missing CPU |
| --- | ---: | ---: | ---: | ---: |
| same | 35 | 0 | 23 | 12 |
| paced | 78 | 0 | 65 | 13 |
| spaced | 70 | 1 | 71 | 0 |
| Total | 183 | 1 | 159 | 25 |

A had 91 complete responses in 92 attempts, B had 92 in 92. The termination ended the test before its paired request. Relative reliability cannot be inferred from which arm went first. CPU time, Cloudflare wall time, client time through body consumption, bytes, order and markers are in the [CSV](repeater-same-worker.csv). No independent TTFB or provider subrequest telemetry was captured. These were warm-path measurements. Hit 1 is a first observation only.

## Matched successful Washington State pairs

Group by series, language and round. Require nonnegative round, verified bodies, two ok CPU traces, one isolate and adjacent hits. A and B are equally weighted within each pair. Median uses the midpoint of the two middle samples for an even count. The pooled rows are descriptive because pacing changed and traces went missing. The complete-telemetry series is shown separately. No p95 claim is possible with fewer than 100 measured pairs per language.

| Series | Language | Pairs | Median A → B ms | Mean A → B ms | Max A → B ms | B faster | Both above 8 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | EN | 16 | 21 → 20 | 24.06 → 20.31 | 38 → 31 | 10 | 16 |
| All | AR | 18 | 27.5 → 24 | 32.00 → 23.72 | 58 → 37 | 14 | 18 |
| spaced only | EN | 10 | 20 → 19.5 | 23.50 → 20.00 | 35 → 31 | 6 | 10 |
| spaced only | AR | 9 | 27 → 22 | 30.44 → 22.22 | 58 → 32 | 7 | 9 |

## Where the work remains

A separate local workerd replay of this same bundle blocked egress and verified all 984 response digests. For each of six inputs, 20 alternating warm-ups preceded four 36-render samples, ABBA in English and BAAB in Arabic. V8 sampling used 200 µs. [Sample counts](repeater-same-worker-samples.csv) include only JavaScript leaves in the bundle. Assign each stack once, first matching ancestor group in column order. Async boundaries, JIT and unattributed helpers limit precision. These are shares of local samples, not per-function hosted milliseconds.

- Washington State A spent about 5.6% EN and 4.8% AR of classified and unclassified bundle samples under cloning. In B, cloning disappeared, row linking took about 1%, and component rendering plus binding resolution still accounted for about 42% EN and 39% AR. These include other components on the page. Arabic localization accounted for another 18% of B's AR samples.
- Advertising showed no clone or row-link samples. Forms accounted for roughly 26–29% of B's bundle samples, and Arabic localization for 22% on AR. Attribution to a particular terminated invocation is unavailable.
- Next, isolate the cost of component dispatch and prop interpolation on all 12 cards using local workerd, keeping escaping, live values, visibility and stable IDs. Measure form validation separately on Advertising. Require a large enough local reduction before another hosted qualification.

This pass changed evidence only in the repository. Local workerd parity checks, trace joins and CSV sanity checks ran. No application build, workspace suite, live database qualification, crawl or deployment to Study-in-USA was repeated.
