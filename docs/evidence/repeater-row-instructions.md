# Repeater row instructions · hosted CPU comparison

2026-12-19 · [P0/P1](serving-performance-p0-p1.md) · [Input profile](worker-layout-profile.md) · [Per-request measurements](repeater-row-instructions.csv)

**Hold the candidate.** All 12 Washington State cards stayed visible in the complete responses. Successful pairs showed lower typical CPU. Neither language met the 8 ms p95 objective. The candidate incurred 13 CPU terminations. This experiment cannot establish a reliable p95 improvement or clear a rollout.

## What changed

- Baseline A matches main `8c605704` under packages and examples. Candidate B is the runtime in `5f6141df`, based on `17faad70`. No change to pagination, Builder bindings, policy, record scope or translation storage.
- [Publication](../../packages/edge-core/src/ssr/publication-plan.ts) emits [bounded subtree ends and property resolution flags](../../packages/edge-core/src/ssr/row-instructions.ts) for eligible scalar Repeater templates. Each request links those instructions against current localized nodes and parses eligible visibility conditions once. The original first row retains its IDs. [The renderer](../../packages/edge-core/src/ssr/PageRenderer.ts) instantiates only visited repeat nodes, reserves ordinal IDs for hidden children, and uses the existing component renderers, navigation, escaping, visibility context and render budget. Every subsequent row reads its own record.
- Older plans, mismatched structure, observers, internal references, nested objects, client-side conditions, versions on row nodes and unsupported types fall back to cloning. The backend validates optional instructions up to 512 nodes. Older strict readers may reject new artifacts. Stage reader compatibility before enabling publication on a mixed-version fleet. No runtime rollout or publication took place on Study-in-USA.
- Remaining work includes prop interpolation, component dispatch and generating HTML per visible node. These timings cannot separate each of those costs.

## Experiment

Same [production-sized fixture](worker-layout-profile.md#isolation-and-inputs) as the earlier profile. A used publication `1dc107103bbb6c889bec7ad2a6c7228c637892d335ad313fe41d6e47a6780e23`. For B, only the compiler-produced row array was inserted into the pinned Institution artifact, 23 instructions adding 242 bytes. The benchmark recalculated its artifact and index hashes and active pointer to `fe864c921f95a7abf06b794127c373912e238c7f65815ec4a7a69a21aeb382ea`. Removing the array restored the original artifact. This isolates the row delta and excludes unrelated compiler output drift. Full republishing was outside this comparison.

Each arm ran on a separate temporary authenticated Free Worker with no production bindings, no HTML cache, and the same bundle options. Both used the real live-layout serving path with deterministic source, list and translation fixtures and simulated form tickets. The candidate counted compiled row instances. Every complete 200 passed the no-store, publication, record-read, language, row-count, instance and whole-body digest checks. Washington returned 307,053 bytes EN and 310,053 AR, 12 of 249 records, one source read, one list read, zero EN translation batches or one AR batch with eight values. All 11 repeated instances used instructions in B. Dominican had three cards, Advertising had none. These are rendering measurements with fixture reads. They do not measure live provider I/O or production throughput.

A version `051c0299-7bb3-420a-9dad-62dfaa438fff`, B version `7a344ee6-39c1-4c7a-be05-13970f015c9a`. All complete responses came through KWI. Cloudflare Tail supplied integer CPU milliseconds, outcome and version for each probe. Sequential pairs alternated first arm by round and language with a target of 1.14 seconds between pair starts. Two warmup rounds preceded a planned 100 pairs per Washington language. Controls ran every tenth round. Separate Worker placement, isolate turnover, pacing and enforcement can affect the comparison.

## CPU in ms for successful warm pairs

| Washington State | Pairs | Median A → B | Mean A → B | p95 A → B | B faster / tied | Approx. 95% interval for p95 change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| EN | 91 | 19 → 17 | 20.86 → 17.89 | 32 → 29 | 61 / 5 | −12 to +5 |
| AR | 90 | 21 → 18 | 22.51 → 19.71 | 35 → 30 | 63 / 4 | −11 to +2 |

For the paired table, group the CSV by series, round, page and language. Keep complete pairs with nonnegative round, HTTP 200, outcome ok and isolate hit greater than one on both arms. One Arabic baseline response was the first in a new isolate. Use nearest rank for percentiles. For each language separately resample entire pairs with replacement 5,000 times using Python `random.Random(261219).choices(pairs, k=len(pairs))` in round order. Report the 2.5th and 97.5th percentiles of B p95 minus A p95. This descriptive interval assumes independent pairs and excludes unsuccessful responses. Time clustering and the interrupted run limit inference. No successful warm Washington probe hit 8 ms. Dominican medians in the initial 10 EN and 9 AR pairs rose by 1 ms each. The small controls do not qualify a smaller-list improvement.

## Reliability and disposition

- A completed 242/242 attempts. B completed 231/244. Totals include warmup, the interrupted request and resumption. Every completed response was byte-identical to the expected body for that route and language.
- After 231 successful pairs the connection closed during B's Arabic Dominican response. The unmatched tail event recorded `exceededCpu` at 14 ms. Its route is inferred from the single outstanding request and loop order. No complete HTTP status was recorded for it.
- The bounded resumption on the same versions produced 12 more B terminations, HTTP 503 with Cloudflare 1102, including both Advertising languages without a Repeater. The run stopped at the error limit. A completed all 11 resumed attempts. The final planned pairs were skipped. Terminated CPU samples are censored and remain in the failure totals.
- The control failures prevent attribution solely to row traversal. A separate Worker per build leaves instance effects confounded with the code. Next test both render paths in one build on the same Worker, balance order within an isolate, keep the zero-row control, and stop if CPU terminations recur. Retain the 12-card page. No further hosted traffic is running. Both temporary Workers were deleted and settings returned 404. Production, DNS and billing were unchanged.

## Local checks

Passed with Node 22.23.4 and the frozen offline install. Ran `pnpm -r check`, `pnpm -r build`, `pnpm --filter @frontbase/edge-core test`, `node packages/backend/test/live-layout-serving.mjs` and a local workerd comparison of all six response digests. Reran `node packages/edge-core/test/repeater-instructions.mjs` after adding bounded-plan, duplicate-ID, navigation and changed-record escaping cases. No full backend suite, credentialed live provider test, production republish, crawl or release qualification.
