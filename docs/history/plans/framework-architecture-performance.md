# Frontbase architecture, engineering quality and performance

Reconciled 2026-12-19 against main `8c605704` · [Audit](../PUBLIC-RELEASE-AUDIT.md) · [Milestones](../MILESTONES.md) · [Engineering decision](../DECISIONS.md) · [P0/P1 evidence](../../evidence/serving-performance-p0-p1.md)

## Resume here

**M1–M3 closed on the planning branch. M4 item 9 is active.** The [exit review](../../evidence/m3-exit-review.md) records the evidence and limits of each comparison. Retain Saved View reuse for review only. Keep the current renderer and both entry paths. The [incremental writer](#1-hosted-publication-review) remains on hold. [Item 7](#2-remove-the-publication-import-cycle-independently) is complete. Pause further tuning. The [final hosted check](../../evidence/m3-staging-checks.md#final-hosted-restoration) passed all 28 restored outputs. The [M4 baseline](../../evidence/m4-builder-parity.md) found matching rendered output and gaps in fallback editing controls. [Restored gates and shared controls](../../evidence/m4-shared-descriptor.md) passed locally at `2cf6a8e3`. Next measure the actual Console and iframe.

GitHub confirmed Saved View code `c09017b0` and evidence `1c930cbc` above the item 8 baseline `bd418622` and item 7 commits `8e7151b8` and `57706d41` on `codex/framework-cleanup-plan` on 2026-12-19. Keep the [baseline](../../evidence/m3-projections.md) at `125d7c11` and [candidate](../../evidence/m3-incremental.md) at `e3094651` separate for review. This branch includes both held changes. Exclude them from unrelated rollouts.

[Audit](../../evidence/p1-architecture-audit.md) · [Query cycle removed](../../evidence/m2-query-boundaries.md) · [Directory cycle removed](../../evidence/m2-directory-boundaries.md) · [Localized reader retained](../../evidence/m2-localized-reads.md) · [Nested provider rows isolated](../../evidence/m2-row-ownership.md). The 334-operation compatibility report stayed unchanged. Track the 104 existing ledger differences separately.

## M3 decisions and sequence

### 1. Hosted publication review

**What changed for an editor.** Imagine editing the homepage of a six-page site and clicking Publish. The existing writer recompiles all six pages. The candidate checks whether it can safely reuse the other five. On this fixture it rebuilt one page, reduced insert attempts from seven to three and sent 34,409 bytes instead of 162,401. That 79% saving measures data sent to storage. Checking for reusable work also increased reads from 11 to 13.

**What the clock showed.** These are median preparation times for the same edit, with 40 comparisons per run. Activation is measured separately. Neither timer measures visitor page loads.

| Hosted run | Existing writer | Incremental writer | Change in preparation time | Time spent waiting on storage calls during activation, existing → incremental |
| --- | ---: | ---: | ---: | ---: |
| 1 | 227 ms | 265.5 ms | 17% slower | 30 → 51 ms |
| 2 | 340 ms | 217.5 ms | 36% faster | 86 → 43 ms |

Even activation, where the two writers read the same amounts of data and made the same number of reads, changed direction. We alternated which writer went first, but each writer kept its own database within a run. Switching to fresh databases for run 2 changed the comparison. We cannot tell how much of the difference came from the writer, the stores or the network. Only one of the 80 single-page comparisons had CPU readings for both writers.

**Decision.** [All 320 timed pairs](../../evidence/m3-hosted-publication.md) produced matching releases. Permissions, bindings, older readers and rollback passed. The only scenario that consistently improved both median and p95 was publishing without edits. The single-page target below was missed. Stop here and keep the candidate out of unrelated releases. Item 7 was verified separately.

**If the owner reopens this question**, use fresh equivalent data on two isolated stores. Run the existing writer on A and the candidate on B, then swap them. Compare both writers on A and both on B, keeping the same workload and timing rules. Check that CPU traces cover both sides before drawing CPU conclusions. Prefer disposable D1 for a D1 rollout. The account had no available D1 slot, so the completed tests used Cloudflare SQLite Durable Objects with synthetic layouts. Production performance remains unverified.

#### Earlier local results

The [paired sample file](../../evidence/m3-incremental.csv) contains two independent runs of 40 timed pairs per fixture and scenario. Across both fixtures all 640 measured pairs produced equal release hashes. The starter results below compare local preparation only. Activation and visitor requests were outside the timer.

| Six-page starter | Pooled median, baseline → candidate | Pooled p95 | Mean process CPU change, runs 1 and 2 |
| --- | ---: | ---: | ---: |
| Select one edited page | 41.79 → 27.52 ms | 79.80 → 54.61 ms | −28.3%, −23.1% |
| Select all, no edits | 45.36 → 27.42 ms | 75.14 → 44.68 ms | −35.2%, −45.8% |
| Select all, one edit | 45.76 → 30.36 ms | 71.54 → 61.29 ms | −39.7%, −31.7% |
| Edit all six | 46.92 → 45.63 ms | 77.08 → 71.01 ms | +18.5%, −5.9% |

A single edit saved five compiles and 79% of bytes sent. Reuse adds two reads and a receipt write. When all pages changed, pooled mean CPU rose 4.7% and the direction reversed between runs. Treat full rebuild performance as unresolved. The candidate also consolidated input validation, so this comparison measures both changes together.

#### Comparison criteria and outcome

The [original proposal](https://github.com/drmoyassine/frontbase-framework/blob/2841bf3e/docs/history/plans/framework-architecture-performance.md) required at least 10% lower single-edit median preparation and better p95 in both rounds, without repeated regressions above 10% in other scenarios. Round one missed both single-edit criteria. Incomplete CPU coverage also prevents a verdict on the CPU guardrail. Keep the 8 ms visitor reference separate.

### 2. Remove the publication import cycle independently

**Item 7 complete and pushed.** [Runtime](../../../packages/backend/src/api/site-publication-runtime.ts) still dispatches to [chunk resolution](../../../packages/backend/src/api/site-publication-chunk-runtime.ts). Both readers now import [one error class](../../../packages/backend/src/api/publication-request-error.ts). The original runtime export still works. The backend scan found zero cycles, down from one. A fresh-process test prevents chunk resolution from loading the dispatcher again.

[Verification and rollback](../../evidence/m3-publication-errors.md) cover legacy and chunked responses, error identity, review, activation, rollback and compatibility. The structural result is independent of the paused writer. Keep these commits separately reviewable. Serving performance remains an item 8 question.

### 3. Measure visitor serving before selecting a renderer

**Initial item 8 comparison.** [Uncached EN/AR comparison and samples](../../evidence/m3-serving.md) extend the [earlier dispatch control](../../evidence/worker-dispatch-control.md). Direct and initialized directory serving were close. The first Saved View lookup had to boot the CMS. Even after boot, the Saved View path consumed more CPU in all 34 matched direct comparisons, with a median difference of 10 ms. Synthetic layouts and SQLite storage limit generalization.

The hosted run ended at 176 correct pages in 177 measured attempts. Cloudflare returned 503/1102 on the Arabic Washington State first-fallback probe and recorded `exceededCpu`. Six completed requests changed entry state and one CPU trace was missing. Separate local checks covered 54 fresh workerd launches and 2,400 warm-process Node measurements. Cold hosted CPU and a reliable per-route p95 remain unknown. Keep 8 ms as a direction for improvement.

**Scoped read follow-up pushed and retained for review.** [Implementation and measurements](../../evidence/m3-view-reuse.md) compare `c09017b0` against `bd418622`. One fresh tenant-scoped lookup replaces datasource enumeration and a separate view lookup. Retain every permission, publication, schema, filter and projection check. Saved View reads avoided one state operation and two decryptions in these fixtures. Of 32 matched hosted pairs, 27 improved elapsed time and 16 improved CPU. Reused Arabic CPU rose by a median 2 ms. The scheduled baseline hit 503/1102 on an Arabic Advertising request that booted the CMS, stopping the run at 81 measured requests. The 40 successful candidate requests cannot qualify the change.

**Owner decision.** Retain the scoped read on the planning branch. Production adoption remains undecided. The existing permission and active-publication checks stay on the request path. No further tuning or rollout is authorized.

The [isolated renderer experiment](../../evidence/p1-architecture-audit.md#experiment-record-and-decision) improved average English CPU with 12 cards. Arabic remained uncertain and the three-card Arabic sample slowed. Keep the row, form and Liquid proposals isolated. Retain the existing renderer for the next verification. Do not start another tuning loop on inconclusive results.

### M3 exit review

[Criterion-by-criterion review and sample accounting](../../evidence/m3-exit-review.md). Publication integrity, old readers, refused activation and rollback passed on isolated SQLite storage. All 39 same-isolate direct and initialized EN/AR pairs matched on visible text and card counts. Only 38 had CPU on both sides. The two 1102 stops remain in the record.

**Staging review on [fe03c875](https://github.com/drmoyassine/frontbase-framework/commit/fe03c875c4deec89180805e4e0be727c59ea244f), pushed to the planning branch.** [Results and trace accounting](../../evidence/m3-staging-checks.md) cover uncached synthetic EN/AR layouts and independent PostgreSQL checks. The temporary Worker and fixture namespace were retired. Production is unchanged.

1. **Tickets passed.** All 14 hosted tickets opened, all 42 negative checks passed and six private previews issued none. No submission.
2. **Restoration passed.** All 112 local PostgreSQL and 84 hosted baseline, revocation and replacement reads passed. Cloudflare stopped the first restored Washington State EN request with 503/1102. The [separate hosted run](../../evidence/m3-staging-checks.md#final-hosted-restoration) matched 6/6 edited controls and 28/28 restored pages with 60 valid tickets and no resource failure. Preserve both results.
3. **Startup measured.** Sixteen confirmed cold/next workerd pairs passed. Separate hosted first observations, later CMS boots and reused entries. Hosted process-cold CPU is unavailable. Matched Saved View samples saved wall time but used more median CPU. Keep item 8 for review only.

**M3 closed on 2026-12-19.** GitHub confirmed `2e566d46` before the isolated run. Keep the three earlier CPU stops in M5 reliability testing. The 8 ms p95 goal remains a design reference. No production or candidate promotion follows from this verification.

M5 owns the refreshed URL inventory, independent crawl, bilingual soak, cross-host qualification and rollback. The historical 2,532 URLs are a comparison point. Hosting changes, DNS and release remain separate decisions.

## M4 item 9

GitHub confirmed [2a4618b3](https://github.com/drmoyassine/frontbase-framework/commit/2a4618b397814e4031c4efe9adc45f43e76a4218) before the review. [Local evidence](../../evidence/m4-builder-parity.md) covers the registry, real Chrome service worker, preview HTML, published DOM and desktop/mobile EN/AR tab interactions. The baseline was documentation only. GitHub confirmed `8fb0e34f` before implementation. [Follow-up results](../../evidence/m4-shared-descriptor.md) include a clean install, two same-process timing comparisons and the remaining limits.

1. **Verification restored.** Panel, canvas performance and browser no-leak run in the Builder test script. Registry, draft, undo, permission and compiler canary checks passed locally.
2. **Stock editing controls aligned.** The host and Console share a validated projection. The build generates offline controls for all 44 types in the [inventory](../../evidence/m4-descriptor-baseline.csv). Preserve custom controls, legacy drafts and the flat agent API. A custom host definition still requires a successful read. No rollout.
3. **Repeat parity and measure real interactions.** Require matching host and offline HTML on equivalent input, visible edit and restore, current locale and direction, keyboard and touch, and no offline draft transmission. Test actual iframe and console startup, forms and data widgets, shared saves, disconnected recovery, representative media and field metrics before changing hydration. Keep P13 and release work separate.

## Five milestones

These group the existing P0–P14 work. The phase numbers remain stable for earlier evidence. Each milestone ends with a recorded decision, including a decision to keep the present design where the evidence does not justify more work.

| Milestone and status | Scope and deliverable | Exit criteria |
| --- | --- | --- |
| **M1 · Complete the audit** · closed | P0–P1. Dependency map, lifecycle owners, ranked risks, baseline and gaps. | P1 inventory, backlog and rollback tests documented. Compare representative direct, initialized and fallback paths with cold and warm states separated, or explicitly record which missing measurements the owner accepts deferring and what claims remain unavailable. Agree on the first bounded item or stop. |
| **M2 · Optimize foundations** · closed on the planning branch | P2–P6. Primitives, validation, component boundaries, data and translation. | For each selected boundary provide before/after evidence or a keep decision. Pass scope, mutation, stale-input, ownership, query-count and current-approval checks. Verify translated and source edits, revocation, RTL and separate-store behavior. Record rejected changes and unresolved blockers. |
| **M3 · Complete the serving architecture** · closed on the planning branch, item 6 held, item 7 complete, item 8 retained for review | P7–P10. Compilation, publication, server rendering and host entry. | Account for each remaining per-request operation. Measure build, publication, startup and serving costs separately. Prove artifact integrity, old-reader strategy, failed activation rollback, live slots, real ticket issuance in staging and direct/initialized parity. Record candidate disposition by cohort and host, including any unsupported paths. |
| **M4 · Optimize user experience** · item 9 controls aligned, interaction review active | P11–P13. Browser, Builder, packaging and deployment. | Compare transfer, hydration, LCP, INP and CLS separately from CPU on desktop/mobile EN/AR. Verify large edits, save, undo, preview and offline behavior. Record install, build, package size and startup deltas with clean import and browser exclusion checks. Resolve each regression or retain the prior path. |
| **M5 · Qualify and enforce** · queued | P14. Repeatable reports, regression checks and release decision. | Pin a release candidate and current URL inventory. Reproduce uncached bilingual crawl and soak on isolated staging with live-shaped access, edits and current approvals. Account for all failures and missing traces. Require correct complete responses, zero CPU terminations or functional mismatches, security and compatibility checks, rollback proof and a named owner for each recurring check. Record scope and release decision separately. |

[Prioritized refactoring backlog](../../evidence/p1-architecture-audit.md#prioritized-refactoring-backlog) · [M3 decisions and sequence](#m3-decisions-and-sequence). Cleanup A/B.3 remains complete. Cleanup phases 9–12, C–G, existing-user cross-tenant membership and secondary publication routing remain on hold.

## When to continue or pause

**8 ms p95 per route and language is an engineering reference.** A result above it may justify keeping a gain. A result below it cannot excuse lost functionality. This decision supersedes older roadmap wording that made 8 ms a pass condition. Preserve the original observations and decisions in dated reports.

1. **Before a change**, record one hypothesis, the smallest reversible change, cohort and control, primary metric, smallest useful effect, expected noise, guardrails and a finite test budget. For architectural work, define a structural outcome such as removal of a dependency cycle, and check for runtime regressions.
2. **Continue** while comparable, reproducible results show meaningful progress on the declared metric with no material regression elsewhere. Report means, tails, failures and sample sizes separately. A gain in one language cannot hide deterioration in another. Reaching 8 ms does not itself require stopping.
3. **Pause and decide** when gains flatten, the available evidence cannot distinguish a gain from noise, a cohort deteriorates, or the agreed test budget ends without a clear result. Stop on correctness, isolation, freshness, incomplete-body or resource failures. Preserve the control and record the uncertainty. No automatic sequence of new experiments.
4. **At the pause**, present the last defensible baseline, candidate delta, risk, cost and remaining opportunity. Decide with the owner whether to retain the improvement, revert, authorize one bounded investigation, move to another layer or stop. Qualification for a particular host still depends on actual limits and reliability. Record no-change decisions as valid outcomes.

For every handoff update the current milestone, completed evidence, unresolved risks, next decision and owner in this roadmap and the [project records](../MILESTONES.md). Keep proposals separate from accepted engineering decisions.

**Move every computation that can safely happen before the request to the earliest point where its inputs are known.** Require a reason for each operation left on the request path. For each proposed move, name the inputs, trust boundary, artifact owner and version, invalidation event, fallback and equivalence test. Count work added to builds, edits and publication. Never trade correctness or freshness for a lower CPU number.

- At build time, generate invariant tables and isolate optional features. At authoring and compilation, validate layouts and lower known expressions, dependency lists, static structure, form schemas and translation identities to typed instructions.
- At publication, prepare route indexes, static fragments, escaped slots and per-template execution plans. Bind them to the exact layout, configuration and compatible renderer. Preserve the existing renderer for older or incompatible artifacts. Check artifact integrity at its trust boundary.
- At data or translation updates, maintain indexes and approved heads when the writer can guarantee correctness. External writes can bypass the application. Verify current membership, permissions, source fingerprints and revisions before using derived state.
- Per request, resolve tenant, audience, URL, search, pagination, live records and current translations. Evaluate dynamic visibility and issue form tickets under current authority. Share repeatable reads within the correct request and scope. Preserve live edits without republication, private previews, no-store responses and fail-closed behavior. Never freeze live values in a public layout or reuse authorization decisions across users.

## Execution order and exit evidence

Diagnose from the failing route down to its dependencies. Refactor from measured primitives up through the compiler and runtime. Run a representative end-to-end comparison after every change. A phase can end with a documented decision to keep the current implementation.

| Phase | Work | Required result | Evidence and next check |
| --- | --- | --- | --- |
| P0 baseline | Performance observability and baselines | Establish repeatable controls and disclose coverage gaps. | M1 scope complete. Pinned controls and coverage in the evidence. Hosted comparison deferred to M3 and qualification to M5. |
| P1 reviewed | Architecture and engineering quality audit | Map dependencies, owners, repeated work, change boundaries and failure modes. Rank by evidence, impact and regression risk. | Complete. [Findings and ranked backlog](../../evidence/p1-architecture-audit.md). Follow-up changes are separate. |
| P2 | Core primitives | Benchmark normalization, hashing, escaping, cloning, parsing and lookup helpers on observed input sizes. Prove identity and escaping parity. | Partial experiment. Escaping parity was checked on the isolated branch. Replay observed ID and string workloads. Compare allocations at 133 and 215 translation keys. |
| P3 | Schemas and representations | Separate ingress checks from trusted internal operations. Measure allocation and serialization. Reject invalid, stale and cross-tenant inputs. | Partial experiment. Immutable display drafts reused validation in the isolated renderer. Keep ingress validation independent. Measure decode cost and keep rejection tests. |
| P4 | Component engine | Index dependencies for visibility, variants, expressions and bindings. Verify hidden content, client variants and nested repeaters. | Partial. Existing indexes and policy reuse need divergent-record and condition tests. Two evaluations alone prove no duplicate parse. |
| P5 | Data and queries | Compare scoped projections, route lookup, query fan-out, batches and request reuse. Verify Saved Views, filters, sort, pagination, relationships and deleted records. | Partial. Scoped detail and list operations verified in #78. Shared query extraction verified locally in 61dcdbb0. Item 4 confirmed single-statement totals and one separate-store AR batch in local fixtures. [Item 5](../../evidence/m2-row-ownership.md) isolated nested provider rows and verified offline binding/REST parity. M3 measures page fan-out, provider latency and copy costs. Restrict joins to shared stores. |
| P6 | Localization and copy | Compare approved-head lookups, identity reuse and source projection. Prove per-field freshness, fallback, RTL, SEO, edits and revocation. | Partial. #77–79 preserve approved heads and history. [Item 4](../../evidence/m2-localized-reads.md) separated SQL calls, preparation, validation and application. Local edits, revocation and isolation passed in both storage modes. Keep the current reader. [Staging](../../evidence/m3-staging-checks.md) verified withdrawal and replacement. The separate [hosted restore](../../evidence/m3-staging-checks.md#final-hosted-restoration) passed. |
| P7 | Compiler | Emit deterministic, typed execution instructions. Compare legacy and compiled paths and record compilation cost. | Partial. Measured separate edge and browser builds, duplicate scaffold emission and the backend page publisher. Retain the browser boundary. Row and shell work is isolated on the experiment branch. Keep the compatible renderer. Record cold compilation separately if a slot change is reconsidered. |
| P8 | Publication | Measure prepare, validate, store and activate separately. Prove version integrity, invalidation, old-layout fallback and atomic rollback. | Partial. [Hosted checks](../../evidence/m3-hosted-publication.md) passed for output, permissions, invalidation, older readers and rollback on the test stores. Performance was mixed. Hold rollout. [Item 7](../../evidence/m3-publication-errors.md) closed the error ownership issue on the planning branch. |
| P9 | SSR and HTML | Measure tree passes, dynamic slots, form work, allocations and bytes. Compare escaped HTML, hydration, metadata and interaction behavior. | Partial. Full templates and form validation profiled on fixtures. Review small-list uncertainty before any further changes. The [dispatch fixture](../../evidence/m3-serving.md) counted ticket issuer calls. [Staging](../../evidence/m3-staging-checks.md) verified usable tickets, private previews and equivalent markup on completed pairs. Hosted restoration matched all pinned outputs. Browser interaction remains in M4. |
| P10 | Worker and runtime | Profile dispatch, startup, bindings, middleware and response assembly. Compare hosted CPU against the baseline and verify correctness and host reliability. Check Node/Docker and Vercel for regressions. | Partial. [Dispatch comparison](../../evidence/m3-serving.md) separates local cold starts, warm entry and lazy boot. The [scoped comparison](../../evidence/m3-view-reuse.md) reduced repeated storage work. Retain it for review only. [Staging](../../evidence/m3-staging-checks.md) separated startup states and measured policy-heavy provider fixtures. The separate restore run passed after an earlier CPU stop. Host reliability and cross-host qualification stay in M5. |
| P11 | Published browser experience | Measure transfer, hydration, LCP, INP and CLS separately from Worker CPU. Compare desktop/mobile and translated pages. | Local [browser baseline](../../evidence/m4-builder-parity.md#local-measurements) covers 20 navigations and 19 LCP observations. Measure real media, hydration completion, INP and longer sessions separately. |
| P12 | Builder and console | Measure startup, large layout interactions, editing, save and preview. Verify undo, permissions and offline recovery. | Active. [Item 9](#m4-item-9) restored the gates and aligned stock controls. Follow up on the higher 100-node p95 with actual iframe, form, data widget and reconnect timings. |
| P13 | Build and distribution | Measure frozen install, checks, compilation, archive bytes, Docker layers, startup and deployment. Reuse the existing size policy and record platform differences. | Partial. Reuse cleanup 0–8 evidence. Refresh install, package and build metrics when the parked CI work resumes. |
| P14 | Continuous verification | Establish repeatable benchmarks, noise limits, alert ownership and reproducible reports. Keep all regression and security gates. | Partial. Keep existing mutation and routing gates. Repeat matched controls, count failures and missing traces, qualify with the refreshed crawl and soak. |

[Evidence through #79](../../evidence/serving-performance-p0-p1.md#reconciled-evidence-through-8c605704) · [Worker dispatch control](../../evidence/worker-dispatch-control.md). Partial means existing work contributes evidence while the exit criteria remain open.

## P0 measurement contract

Use [the live publication requirements](../../deployment/workers-free-publication.md). Track the [actual host limits](https://developers.cloudflare.com/workers/platform/limits/) separately from the 8 ms p95 reference. Follow the [continue or pause policy](#when-to-continue-or-pause). CPU terminations, truncated responses and functional mismatches block qualification. Short smoke runs cannot establish reliability.

- Pin code, Worker version, artifact hash, dataset revision, configuration, route, locale, execution mode, request mix, region if available, concurrency and sample count. Use anonymized data and exclude secrets, personal information and raw provider payloads.
- Start with English and Arabic Institution and Program pages. Keep Washington State and Dominican separate. Include a minimal static control, directory, search, pagination, forms, articles and a large representative page. Exercise fresh edits with an unchanged layout version.
- Pair the same requests across control and candidate, alternate their order, warm up separately and repeat independent runs. Predeclare sample counts, use at least 100 measured warm requests per primary route and locale for a p95 comparison, and disclose telemetry coverage. Report p50, p95, max and over-budget counts. Treat p99 as exploratory for small samples. Identify real cold isolates separately from cache misses and first observations. Mark unavailable data unknown.
- Keep HTTP status, body completeness, semantic parity and invocation outcome for **all** attempts. Count failures and missing traces separately. Do not discard terminated invocations or mix sampled success percentiles with complete traffic. Record CPU, wall time, TTFB, subrequests and response bytes separately. Use local profiles for attribution and Cloudflare invocation data for acceptance. Never add stage percentiles or subtract unrelated medians to infer a function's cost.
- Confirm finalists on isolated production-sized staging with the bilingual soak and complete current crawl inventory. Record route count and changes from the historical 2,532-URL crawl. Preserve canonical URL, robots, language, no-store, fresh data and editing. Hold promotion while coverage or reliability is incomplete.

Provisional per-request planning allowances in milliseconds are 0.4 entry and routing, 0.6 publication, 1.5 data processing, 1.5 localization and copy, 0.5 conditions and permissions, 2.5 SSR, 0.5 response assembly and 0.5 reserve. The total is 8.0. These are profiling hypotheses only. They are neither acceptance thresholds nor an invitation to add stage percentiles.

## P1 review method

For every layer, review single responsibility, dependency direction, interface size, substitutability, cohesion, coupling and ownership of shared rules. Distinguish duplicated source from duplicated computation. Check DRY, simplicity and speculative abstractions against real callers. Audit complexity, repeated scans, data layout, allocations, lazy loading, deterministic output, testability, error handling and trust boundaries. Prefer small measured changes. No abstract pattern or file-length threshold alone justifies a rewrite.

Record each finding with a source location, trigger, frequency, candidate lifecycle, evidence strength, counterexample, expected benefit, acceptance test and rollback. Preserve active FrontAgent work, existing UI, public contracts, archived fixtures, auth, isolation, SSRF and no-leak controls. Do not remove features as cleanup.

## Session handoff

Read [AGENTS.md](../../../AGENTS.md), project records and the latest evidence before editing. Check status and current main, claim the precise slice and use an isolated worktree. Treat other sessions' unpublished results as provisional. Never reuse their running Worker, routing split, databases or test processes. Start from a fresh baseline when source or fixture changes.

For each authorized experiment, freeze a control, change one variable, run the affected correctness and mutation tests, then compare the subsystem and complete request. Run workspace checks and builds for code changes. Retain a reversible commit only with supporting evidence. Record negative results. Update this page, the audit, milestones and evidence with the tested SHA, timings, errors, unverified checks, rollback and next task. Merge, release, provider changes and production rollout remain separate decisions.
