# Published layout CPU profile

2026-12-19 · [P0/P1](serving-performance-p0-p1.md) · [Acceptance criteria](../history/plans/framework-architecture-performance.md#p0-measurement-contract)

**Decision for the next experiment.** Preserve policy evaluation and the final document renderer. Prioritize repeated row rendering on large Institution pages, then Form rendering on Program pages. Keep the public page size unchanged when comparing implementations. The 8 ms per-cohort hosted CPU p95 gate is open.

## Isolation and inputs

- Code matches `8c605704` under packages and examples. The instrumented browser-targeted esbuild bundle used the built package tree at `dab20346`. It called [live serving](../../packages/backend/src/api/live-layout-serving.ts) directly. No CMS boot, real database I/O, browser assets or production form tickets. No HTML cache. No production or DNS writes.
- Publication `1dc107103bbb6c889bec7ad2a6c7228c637892d335ad313fe41d6e47a6780e23`. The Institution artifact starts with `48954263` and Program with `0b9dc147`. The fixture includes published menus, shared copy, forms and the active publication index. Both templates use default policy. Explicit exception-heavy policies remain untested.
- The temporary Worker accepted only authenticated read probes. No production bindings. Each probe resolves the route from a fixture, reads a source row, and processes the real layout. Institutions read a Saved View result fixture. Arabic issues one simulated sparse approval batch. EN skips it. Washington State and Dominican use captured public inputs with eight fixture approvals each. Advertising uses its public list row, a related institution, sample supplementary text and synthetic approvals. Nine Arabic values matched. These isolate rendering cost. Live read latency, CMS fallback, ticket signing and field freshness need independent checks.
- Washington State renders 12 of 249 programs in this snapshot. Dominican renders 3 of 3. Institution has two forms and a 23-node row template. Program has three forms and no results list. Compare each URL with itself first. The local row control below changes only the result window.

## Hosted Worker

Cloudflare KWI. Account analytics reported 3,352 requests before the run. One temporary workers.dev service. A 36-request instrumentation smoke passed. Four full-document modes checked language, publication, no-store and a stable per-route body digest. Two diagnostic cuts intentionally returned a marker or fragment. No partial response was served to visitors.

The first series on version `c8d8f50b-4b52-4d13-9347-1587927e6f78` rotated route and stage order, paced at 310 ms minimum between starts. It stopped after 358 attempts including six warm-ups. Of these, 355 succeeded. Only 113 CPU traces arrived. One Arabic Washington State body probe received HTTP 503 with Cloudflare 1102 and `exceededCpu` at 17 ms. This path skips final document generation. The trace cannot distinguish which earlier function consumed the budget. The next two requests hit the diagnostic harness's stale serial lock and returned 409. These are test failures. The follow-up bounded that lock to 20 seconds.

The slower follow-up on version `e163b4fe-57bb-480d-a76a-9a35c8a22bb4` paced starts at least 1,080 ms apart. All 96 returned 200 with CPU traces from one warm sequence, including six initial requests excluded from timing. All six URLs had stable full HTML digests across both builds and the smoke. This is a stage diagnostic, with three ordinary full observations per URL. It cannot establish p95.

CPU ms, in round order per cell. Pre stops immediately before renderPage after building the render context. Body stops after renderPage. Full includes renderDocument. Cuts include the cost of returning a marker, fragment or full response. The last three columns each run a complete render with extra repeated work to check sensitivity. Policy adds 128 extra calls at each of the two sites. Scan adds 48 runtimeFeatures walks. Document adds 20 renderDocument calls. These amplified totals are not per-stage times.

| Route | Pre | Body | Full | +Policy | +Scan | +Document |
| --- | --- | --- | --- | --- | --- | --- |
| Washington State EN | 7, 3, 4 | 29, 23, 22 | 28, 16, 18 | 17, 19 | 53, 14 | 23, 17 |
| Washington State AR | 6, 6, 12 | 18, 39, 15 | 30, 26, 40 | 22, 19 | 19, 20 | 26, 21 |
| Dominican EN | 4, 11, 3 | 10, 12, 10 | 16, 13, 8 | 9, 16 | 13, 21 | 12, 17 |
| Dominican AR | 13, 5, 4 | 17, 13, 9 | 11, 16, 10 | 9, 14 | 12, 30 | 12, 16 |
| Advertising EN | 3, 6, 4 | 6, 12, 10 | 9, 10, 10 | 9, 12 | 9, 13 | 10, 12 |
| Advertising AR | 4, 4, 5 | 24, 9, 8 | 10, 12, 9 | 10, 9 | 10, 17 | 10, 20 |

Use the order full, pre, body, policy, scan, doc in round one. Reverse it for round two. Round three repeats only full, pre and body. Pair by route and round before calculating differences. Across 18 pairs the body cut took more CPU than pre every time, with median difference +6 ms (range +1 to +33). Full minus body was +0.5 ms at the median (−14 to +25). Among 12 matched pairs each, amplified policy, scan and document median differences versus full were −2, +0.5 and +0.5 ms. Noise overwhelms these smaller comparisons. Negative differences do not imply savings. 17 of 18 ordinary full renders exceeded 8 ms.

The temporary service was deleted and a settings read confirmed 404. The initial and follow-up bundle SHA-256 values were `3c2019ebde9a7c97a1580a8c71b2c236c93fa3049d1eef4cae9c46f9c9dcff83` and `4916a8695fa7fe0b92dbf87ffa96a27acab954ee14899844c4f74a5e835d9246`. Private fixture inputs and traces remain outside Git. A new run needs equivalent authorized fixtures. No routing, cache or billing change was made to the site.

## Local workerd attribution

The same first bundle ran with outbound access blocked and V8 sampling set to 200 µs. Each route had eight warm-ups after its sanity check, then 55 full renders. Percentages refer to sampled JavaScript stacks with a leaf in the Worker bundle. They exclude native, idle and GC samples and do not translate to Cloudflare milliseconds. Async stacks can lose callers. Only unambiguous esbuild name mappings were used. Classify each stack once using the column order below. Unclassified work includes orchestration, asynchronous continuations and framework helpers.

| Route | JS samples | Policy | Feature scan | Condition context | Forms | Document | Localization | Binding helpers | Component tree | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Washington State EN | 1,783 | 0.2% | 0.7% | 3.1% | 11.3% | 1.9% | 0% | 15.9% | 30.8% | 36.1% |
| Washington State AR | 2,867 | 0.2% | 0.4% | 2.7% | 8.8% | 1.5% | 14.5% | 12.8% | 28.0% | 31.1% |
| Dominican EN | 812 | 0.1% | 0.5% | 4.4% | 18.2% | 2.6% | 0% | 7.1% | 19.0% | 48.0% |
| Dominican AR | 1,128 | 0.2% | 0.4% | 4.3% | 16.0% | 1.7% | 20.9% | 7.5% | 15.4% | 33.5% |
| Advertising EN | 1,003 | 0.7% | 1.3% | 5.2% | 31.0% | 2.0% | 0% | 4.3% | 9.5% | 46.1% |
| Advertising AR | 2,479 | 0.6% | 0.8% | 4.3% | 24.1% | 1.0% | 24.3% | 3.9% | 10.3% | 30.8% |

The [policy calls](../../packages/backend/src/api/template-policy-runtime.ts) ran twice. The first visited 72 / 73 / 69 nodes on Washington State / Dominican / Advertising. The second already had a projected row and skipped that traversal. [Rendering](../../packages/edge-core/src/ssr/PageRenderer.ts) made 327 / 109 / 71 component visits. The single runtime feature scan skips initial rows. [Public condition context](../../packages/edge-core/src/conditions.ts) separately serializes the layout and resolves referenced paths. Preserve its allowlist. [Form rendering](../../packages/edge-core/src/ssr/components/publicForm.ts) validates drafts and emits markup. On Advertising, validation under the form stack accounted for 121 EN and 194 AR samples, included in the Forms column.

## Same-record row sensitivity

An independent local workerd control served Washington State with the same list total, record, forms and template. It sliced the result to the first three or twelve rows. For each language, warm ten pairs then alternate order over 50 measured pairs. Times include local dispatch and body consumption. All 50 pairs in each language favored the smaller window. This diagnoses scaling. It is not a proposed pagination change.

| Language | Rows | Component visits | Translation keys | HTML bytes | Wall p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| EN | 3 | 120 | 0 | 186,435 | 11.98 / 14.26 |
| EN | 12 | 327 | 0 | 307,053 | 18.35 / 21.38 |
| AR | 3 | 120 | 143 | 189,350 | 13.61 / 15.81 |
| AR | 12 | 327 | 215 | 310,049 | 20.25 / 23.55 |

Nine more rows added exactly 207 component visits and 120,618 bytes in EN or 120,699 bytes in AR. Changes include output size and translation demand. The experiment cannot assign the full difference to tree walking. Next isolate cloning and property resolution with the same 12 rows and identical markup, IDs, conditions, escaping and live binding behavior. Compare form validation separately, keeping dynamic options and submission authority live. Require full-size uncached hosted controls and the existing regression gates before adoption.
