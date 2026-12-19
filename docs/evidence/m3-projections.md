# M2 exit review and M3 item 6 publication baseline

2026-12-19 · Planning branch `codex/framework-cleanup-plan` · [Roadmap](../history/plans/framework-architecture-performance.md) · [Ranked backlog](p1-architecture-audit.md#prioritized-refactoring-backlog)

**Close M2. Keep the current writer for now.** The largest opportunity to investigate in this fixture is the work repeated for unchanged layouts. A partial release with one changed page regenerated the instructions for five unchanged templates. Their output digests stayed identical. There is no evidence here of a visitor CPU improvement.

## M2 exit

The nine commits from `17faad70..b3bce85c` were pushed to the planning branch. This review measured that revision without changing the engine or release scope.

| Boundary | Evidence and decision |
| --- | --- |
| [Database and Saved Views](m2-query-boundaries.md) | Keep the extraction that removed the six-file cycle. Predicates, ordering, scoped reads and invalid-input tests passed. HTTP authorization stays at the route. |
| [Directory configuration](m2-directory-boundaries.md) | Keep the schema separation. The four-file cycle disappeared. Public exports and migration fingerprints matched. |
| [Localized reads](m2-localized-reads.md) | Keep both storage modes. The 1,536-read study recorded one source statement in EN, one joined statement for shared AR and one source plus one translation batch for separate AR. Source edits, current approvals, replacement, revocation, tenant and project separation, history and RTL have local coverage. |
| [Row ownership](m2-row-ownership.md) | Keep defensive copying at the registered provider boundary. Nested mutation isolation, tenant scope and offline runner parity passed. Raw rows stay borrowed. Measure copying on the hosted serving path in M3. |

At the exit pin, reran query primitives, directory contracts, row ownership, live translation, Saved View query and live layout serving checks, plus the disposable PostgreSQL detail and list proof. All passed. The prior workspace checks, builds and mutation results are linked above. The 334-operation compatibility report retained the same digest and 104 existing differences. Strict ledger reconciliation is a separate open task. The full backend suite and credentialed host checks are outside this evidence.

## Projection owners

| Entry | What runs and where |
| --- | --- |
| [Compiler](../../packages/compiler/src/manifest/build.ts) and [query registrar](../../packages/compiler/src/queries/registrar.ts) | Server manifests retain executable queries and runtime parameter schemas. The browser allowlist retains query ID, parameter presence and permitted metadata. Both derive the version from canonical edge content. Browser generation recreates the edge projection for that identity. Only the browser shape may enter the service worker. |
| [Scaffold](../../packages/compiler/src/cli/scaffold.ts) and [emitter](../../packages/compiler/src/emit/swBundle.ts) | The generated build script calls the emitter for dist and src separately. The generated edge entry builds its own manifest on module evaluation. The paired benchmark models two independent API calls, not a single mandatory publication path. |
| [Backend page publish](../../packages/backend/src/publish/pipeline.ts) | The backend builds one edge manifest and reuses its pages and version with browser-safe queries. It serializes the latter, persists the page and purges keys. The probe stubs draft persistence and invalidation for this path only. |
| [Live layout routes](../../packages/backend/src/api/routes/live-layout-publication.ts) and [store](../../packages/backend/src/api/live-layout-publication.ts) | The route assembles the candidate, checks scope and parses it. The store parses again, projects shared settings, compiles display plans and validates the result by deriving the display plans again. It emits [directory](../../packages/edge-core/src/directory/bindings.ts), [render](../../packages/edge-core/src/ssr/publication-plan.ts) and [translation identity](../../packages/backend/src/api/live-translation-identities.ts) instructions and a route index. These are separate from browser query manifests. Records and approved translations remain live. |
| [Snapshot runtime](../../packages/backend/src/api/site-publication-runtime.ts) and [chunk runtime](../../packages/backend/src/api/site-publication-chunk-runtime.ts) | Each has a server manifest call for the selected projected page. These serving costs are excluded from the publish timings. |

## Reproduce

Use the built six-package workspace at `b3bce85c` with the [offline probe](m3-projection-probe.mjs) alongside this report, Node 22.23.4 and pnpm 10.14.0. Run each command in a fresh process at the repository root. The probe uses in-memory SQLite and two disposable files. It never connects to a project.

```sh
node docs/evidence/m3-projection-probe.mjs --counts
node docs/evidence/m3-projection-probe.mjs
node docs/evidence/m3-projection-probe.mjs --stages
```

The fixture has five reusable roles and one homepage, each with 12 text headings. Compiler operations have 24 synthetic queries with parameter markers. The live API uses EN/AR configuration and a translation project, without production records, forms or remote dependencies. Both publication cases rotate only the home heading. Full preparation selects all six pages. Partial preparation selects only home against the current hash. The two run in that order with separate activations. Only the compiler operation order alternates. Full and partial runs share one runner and tenant. This is a warm, synthetic study.

## Repeated work

The count run instruments built modules in memory in a separate process. A page sort counts a buildPages call, a registry sort counts sortedKeys, and object sorts count recursive object-key sorts in compiler stableStringify. These are scoped counters, not all sorts in the process.

| Operation | Page sorts | Registry sorts | Edge conversions | Browser conversions | Version hashes | Object sorts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Edge | 1 | 1 | 1 | 0 | 1 | 218 |
| Browser | 1 | 2 | 1 | 1 | 1 | 218 |
| Independent pair | 2 | 3 | 2 | 1 | 2 | 436 |
| Two scaffold emissions | 2 | 4 | 2 | 2 | 2 | 436 |
| Backend one-page publish | 1 | 2 | 1 | 1 | 1 | 132 |

Each full and partial prepare ran three publication parses and 18 live binding checks, six shared projections, 12 display compiles, six each of directory, render and translation identity compilation, one route compile and seven immutable save attempts. The store verifies the stored bytes even on conflict. An attempt does not imply a new write. Full preparation used 25 canonical serializations and partial preparation used 27, including comparison of shared configuration. Neither path assembled a browser or edge site manifest.

Each activation called get twice, once for the route checks and once inside guarded publication. The first activation verified seven digests. Subsequent activations verified two, the new index and home artifact. The second get did not perform another six cold reads. The runner and tenant scoped immutable cache matters here.

## Timing

[Raw call counts](m3-projection-counts.csv) and [timing samples](m3-projection-times.csv). Local elapsed milliseconds, five warmup rounds then 40 recorded rounds. Each compiler or stubbed page sample averages 20 calls, file samples average three, and each API sample is a single request through response decoding. p95 is nearest rank across the 40 samples. Independent operation medians cannot be added or subtracted to estimate net savings. File writes include local filesystem overhead. No timing is a Worker CPU or end-user latency measurement.

| Control operation | Median ms | p95 ms |
| --- | ---: | ---: |
| Edge manifest | 0.286 | 0.496 |
| Browser manifest | 0.296 | 0.547 |
| Independent pair | 0.574 | 1.069 |
| Edge registry conversion | 0.006 | 0.013 |
| Browser registry conversion | 0.006 | 0.013 |
| Canonicalize edge body | 0.194 | 0.360 |
| Emit one file | 12.275 | 15.289 |
| Emit two files | 13.701 | 18.554 |
| Backend page with stubbed I/O | 0.214 | 0.381 |
| Validate raw layout set | 0.979 | 1.486 |
| Validate set with display plans | 1.539 | 2.460 |
| Prepare all six | 13.662 | 28.667 |
| Prepare home on active base | 14.599 | 20.134 |
| Activate all-six result | 2.074 | 3.007 |
| Activate partial result | 2.243 | 3.770 |

A separate run measured the aggregate time inside selected calls per API request. The probes include wrapper overhead and asynchronous waits. Parse totals include nested validation. The stage measurements are diagnostic and are excluded from the control timings.

| Stage median in ms | Full | Partial |
| --- | ---: | ---: |
| Two input parses | 1.334 | 1.331 |
| Parse and recheck generated display plans | 1.076 | 1.053 |
| Translation identities for the five unchanged templates | 3.221 | 3.320 |
| Translation identities for home | 0.605 | 0.573 |
| Seven immutable save and read-back calls | 1.201 | 1.221 |
| Two activation get calls | 0.724 | 0.700 |

The partial request showed no clear time advantage. Full and partial preparation had similar medians and different tails. The fixed request order and local variance rule out a claim that partial publication is generally slower. In the stage run the median per-request share spent building translation identities for unchanged templates was 26.4% for partial preparation. This measures only identity construction. It excludes translation database reads on visitor requests. The number is not a guaranteed saving.

In the compiler, canonicalizing the body cost more than either registry conversion. A second scaffold write repeats the entire conversion and hash, but filesystem costs dominate those samples. Preserve both output files and evaluate byte reuse separately if build work becomes a priority.

## Integrity and scope

The probe checked deterministic edge and browser serialization under reversed registry and page order, shared version identity, retention of server executors, browser allowlisted fields, identical emitted file bytes, and page publisher parity. The live fixture verified stable repeated preparation, unchanged template digests, changed home digests, rejection of a bad display plan and stale pointer, successful rollback with an incremented generation and refusal of an altered candidate index without advancing the pointer.

Eleven scripts passed at the pin. Compiler tests covered manifest, queries, sw-no-leak and e2e-parity. Backend tests covered live-layout-routes, live-layout-serving, site-publication, site-publication-manifest, site-publication-controls and both manifest and controls mutation suites. The latter caught 8/8 and 12/12 injected faults respectively and restored the baseline. These mutation checks cover the snapshot path. The live tests separately exercise stale binding fallback, legacy artifacts, tenant isolation, RTL and corrupt artifact refusal. The package diff was empty before timing. The diagnostic only loads built packages and instruments its own process. After adding the probe, both `pnpm -r check` and `pnpm -r build` passed. No package source changes or hosted measurements were made.

## Next decision

1. On an isolated production-shaped release, compare the current writer with a read-only estimate of which references are reusable. Include a no-change prepare, a single page, changed shared settings, locale and translation project changes, changed scope or binding columns, and old or missing plans. Count bytes, reads, CPU and elapsed time separately.
2. Only consider retaining a reference when the tenant, active base, immutable bytes, compiler and schema versions, shared configuration, locale and project scope and all binding inputs are proven equivalent. Recheck permissions, current Saved Views and upload policy, collisions and expected pointer. Rebuild on uncertainty. Preserve current live data reads. Require equivalent outputs, corrupt-input refusal and guarded rollback before adopting any change.
3. Keep the browser allowlist. Generating browser bytes once for two destinations is independent build work. Do not introduce a cross-request query cache or remove display validation based on this fixture. Keep the current writer and reader as the rollback pair.

M3 still owns cold and warm hosted measurements, direct and initialized serving parity, fallback, provider copy costs, live approval changes and real ticket issuance. M5 owns independent qualification. The 8 ms p95 objective remains directional. Production, DNS, billing and published content were untouched.
