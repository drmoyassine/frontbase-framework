# Frontbase architecture, engineering quality and performance

Reconciled 2026-12-19 against main `8c605704` · [Audit](../PUBLIC-RELEASE-AUDIT.md) · [Milestones](../MILESTONES.md) · [Engineering decision](../DECISIONS.md) · [P0/P1 evidence](../../evidence/serving-performance-p0-p1.md)

## Resume here

**M1 is at a decision point.** The [six-package P1 architectural audit](../../evidence/p1-architecture-audit.md) is complete. [P0 measurement coverage](../../evidence/serving-performance-p0-p1.md#next-actions) is partial. Further micro-optimizations are paused. Review the measurement gaps and agree what to measure or explicitly defer before starting another engineering change. Keep the isolated rendering work separate from main.

The latest paired experiment improved average English CPU with 12 visible cards. The Arabic result is uncertain and the three-card Arabic control was slower in a small sample. The candidate stays isolated pending a decision on the mixed evidence. See the [measurements and limitations](../../evidence/p1-architecture-audit.md#experiment-record-and-decision).

## Five milestones

These group the existing P0–P14 work. The phase numbers remain stable for earlier evidence. Each milestone ends with a recorded decision, including a decision to keep the present design where the evidence does not justify more work.

| Milestone and status | Scope and deliverable | Exit criteria |
| --- | --- | --- |
| **M1 · Complete the audit** · review pending | P0–P1. Dependency map, lifecycle owners, ranked risks, baseline and gaps. | P1 inventory, backlog and rollback tests documented. Compare representative direct, initialized and fallback paths with cold and warm states separated, or explicitly record which missing measurements the owner accepts deferring and what claims remain unavailable. Agree on the first bounded item or stop. |
| **M2 · Optimize foundations** · queued | P2–P6. Primitives, validation, component boundaries, data and translation. | For each selected boundary provide before/after evidence or a keep decision. Pass scope, mutation, stale-input, ownership, query-count and current-approval checks. Verify translated and source edits, revocation, RTL and separate-store behavior. Record rejected changes and unresolved blockers. |
| **M3 · Complete the serving architecture** · experimental evidence only | P7–P10. Compilation, publication, server rendering and host entry. | Account for each remaining per-request operation. Measure build, publication, startup and serving costs separately. Prove artifact integrity, old-reader strategy, failed activation rollback, live slots, real ticket issuance in staging and direct/initialized parity. Record candidate disposition by cohort and host, including any unsupported paths. |
| **M4 · Optimize user experience** · queued | P11–P13. Browser, Builder, packaging and deployment. | Compare transfer, hydration, LCP, INP and CLS separately from CPU on desktop/mobile EN/AR. Verify large edits, save, undo, preview and offline behavior. Record install, build, package size and startup deltas with clean import and browser exclusion checks. Resolve each regression or retain the prior path. |
| **M5 · Qualify and enforce** · queued | P14. Repeatable reports, regression checks and release decision. | Pin a release candidate and current URL inventory. Reproduce uncached bilingual crawl and soak on isolated staging with live-shaped access, edits and current approvals. Account for all failures and missing traces. Require correct complete responses, zero CPU terminations or functional mismatches, security and compatibility checks, rollback proof and a named owner for each recurring check. Record scope and release decision separately. |

[Prioritized refactoring backlog](../../evidence/p1-architecture-audit.md#prioritized-refactoring-backlog) · First resolve P0 measurement scope. The first M2 proposal is to characterize shared query helpers and admin routes before any extraction. Next consider directory schemas, localized reads and adapter row ownership. Keep browser and build work in M4. Cleanup A/B.3 remains complete. Cleanup phases 9–12, C–G, existing-user cross-tenant membership and secondary publication routing remain on hold.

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
| P0 active | Performance observability and baselines | Reproducible local fixture and independent hosted baselines by route, locale, execution state and version. Identify missing telemetry. | Active. Pin 8c605704. 2,400 local responses passed. Keep prior hosted samples separate. Repeat on full-size isolates with complete CPU coverage. |
| P1 reviewed | Architecture and engineering quality audit | Map dependencies, owners, repeated work, change boundaries and failure modes. Rank by evidence, impact and regression risk. | Complete. [Findings and ranked backlog](../../evidence/p1-architecture-audit.md). Follow-up changes are separate. |
| P2 | Core primitives | Benchmark normalization, hashing, escaping, cloning, parsing and lookup helpers on observed input sizes. Prove identity and escaping parity. | Partial experiment. Escaping parity was checked on the isolated branch. Replay observed ID and string workloads. Compare allocations at 133 and 215 translation keys. |
| P3 | Schemas and representations | Separate ingress checks from trusted internal operations. Measure allocation and serialization. Reject invalid, stale and cross-tenant inputs. | Partial experiment. Immutable display drafts reused validation in the isolated renderer. Keep ingress validation independent. Measure decode cost and keep rejection tests. |
| P4 | Component engine | Index dependencies for visibility, variants, expressions and bindings. Verify hidden content, client variants and nested repeaters. | Partial. Existing indexes and policy reuse need divergent-record and condition tests. Two evaluations alone prove no duplicate parse. |
| P5 | Data and queries | Compare scoped projections, route lookup, query fan-out, batches and request reuse. Verify Saved Views, filters, sort, pagination, relationships and deleted records. | Partial. Scoped detail and list operations verified in #78. Measure page fan-out and totals. Restrict joined experiments to co-located stores. |
| P6 | Localization and copy | Compare approved-head lookups, identity reuse and source projection. Prove per-field freshness, fallback, RTL, SEO, edits and revocation. | Partial. #77–79 preserve approved heads and history. SQL p95 improved in fixtures. Verify live revocation and measure Arabic preparation separately. |
| P7 | Compiler | Emit deterministic, typed execution instructions. Compare legacy and compiled paths and record compilation cost. | Partial. Row and shell work is isolated on the experiment branch. Compare individual slot changes with the compatible renderer and cold compile cost. |
| P8 | Publication | Measure prepare, validate, store and activate separately. Prove version integrity, invalidation, old-layout fallback and atomic rollback. | Partial. Test activation, older publications and rollback separately. Combined shell experiments were reverted after mixed results. |
| P9 | SSR and HTML | Measure tree passes, dynamic slots, form work, allocations and bytes. Compare escaped HTML, hydration, metadata and interaction behavior. | Partial. Full templates and form validation profiled on fixtures. Review small-list uncertainty before any further changes. Live ticket checks remain open. |
| P10 | Worker and runtime | Profile dispatch, startup, bindings, middleware and response assembly. Compare hosted CPU against the baseline and verify correctness and host reliability. Check Node/Docker and Vercel for regressions. | Open. Local means of 18.64 and 18.70 ms give no universal winner. Measure hosted entry, lazy boot and established engine separately. Full qualification across hosts remains open. |
| P11 | Published browser experience | Measure transfer, hydration, LCP, INP and CLS separately from Worker CPU. Compare desktop/mobile and translated pages. | Open. Measure assets and hydration independently. Browser load and Worker CPU have separate causes. |
| P12 | Builder and console | Measure startup, large layout interactions, editing, save and preview. Verify undo, permissions and offline recovery. | Open. Retain Builder controls, shared drafts and live edits. Time interactive use on large projects. |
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
