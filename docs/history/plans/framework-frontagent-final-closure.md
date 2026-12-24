# Frontbase and FrontAgent final consolidation

Owner-approved execution scope for the next agent. This is a plan, not a completion claim. Work autonomously through C0–C7. Finish scoped implementation and QA, then recommend a merge. Keep the feature freeze. Do not launch a new research or optimization cycle.

## Start and authority

Repository https://github.com/drmoyassine/frontbase-framework

Inspect git status first. Preserve all worktrees, unknown changes and concurrent sessions. Fetch latest main and compare actual remote refs with these historical anchors.

- Planning base b1a37650a00b288a53321ceef78aa8e6d50a72c7. Review PRs #86–89 for integration, rollout and corrections, closed #90 for the candidate, #91 for engineering repairs and #92 for publication and rollout evidence.
- Framework branch codex/m6-resource-inspector at 28a04db4786258c3137a7a0b1a44af1a9630b715. Last tested revision f910d29c, rollback evidence ca0abb6f. Later handoff documentation alone does not establish readiness.
- Plan branch codex/framework-frontagent-handoff. Read this file from that branch even if absent on main.

From the original clone, use the following on first setup only. If an integration branch already exists, inspect its latest pushed checkpoint and resume in an isolated worktree without recreating or overwriting it.

~~~sh
git status -sb
git fetch origin
git log --left-right --cherry-pick --oneline origin/main...origin/codex/m6-resource-inspector
git worktree add -b codex/framework-frontagent-final-consolidation ../frontbase-closure origin/main
cd ../frontbase-closure
git restore --source=origin/codex/framework-frontagent-handoff -- docs/history/plans/framework-frontagent-final-closure.md
git show 28a04db4:docs/history/plans/framework-team-handoff.md
~~~

Restore the plan only if absent. Commit it with C0. Explicitly push only the integration branch to its same name on origin. Never push to main, reset, clean, rebase or force-push. Use isolated disposable accounts, synthetic data and local infrastructure. You may investigate, implement scoped fixes, test, document, commit, push and open PRs. No merge to main, production mutations, live credential changes, DNS, billing, paid capacity, new hosted deployments, destructive infrastructure operations, npm publication or tag changes without separate authorization. No messages to third parties. Batch outstanding owner questions. Continue unrelated work while blocked.

## Required reading

Read AGENTS.md first and satisfy its session requirements. Read these paths in order. For missing files use git show 28a04db4:<path> for framework evidence or git show origin/main:<path> for release evidence. Compare both versions when they differ.

1. docs/history/plans/framework-team-handoff.md
2. docs/history/plans/framework-cleanup-and-optimization.md
3. docs/history/plans/framework-architecture-performance.md
4. docs/history/plans/framework-local-first-sync.md
5. docs/history/PUBLIC-RELEASE-AUDIT.md
6. docs/history/MILESTONES.md
7. docs/history/DECISIONS.md
8. docs/evidence/m6-p21-http-rollback.md
9. docs/history/PUBLIC-RELEASE-STRATEGY.md
10. README.md
11. docs/evidence/frontagent-release-progress.md
12. docs/guides/frontagent-handoff.md
13. docs/evidence/npm-0.7.0-published.json

Locate the FrontAgent release handoff, Studio acceptance reference, Modules 0A–8 and F1–F7 plans, memory and experiential learning design, benchmarks and manifests, offline application and permissions evidence, deployment, rollback and package procedures. Reconcile conflicting records through Git, code and reproducible tests. Re-read shared documents immediately before editing. Record the claim in the applicable audit or milestone before substantial implementation.

## C0 — Reconcile before changes

Present a concise roadmap and persist a matrix here or in a linked companion before implementation. Then proceed without waiting for routine approval. Cover original P0–P14, cleanup phases 1–12, M1–M6, P15–P21, all three archives and deviations, Modules 0A–8, F1–F7, offline integration and PRs #91–92.

For each row record objective, implementation and branch/commit, evidence, merge and deployment state separately, dependencies, remaining defect, explicit acceptance test and disposition. Distinguish independently verified, prior evidence only, insufficiently verified, partial, unmerged, experimental, superseded, owner-deferred, externally blocked, authorization required and genuine gaps. Identify what to retire and the shortest responsible closure path. Check merge bases, patch equivalence and overlapping changes before integrating. Prefer minimal coherent changes that preserve verified behavior.

Maintain the six-package architectural foundation and eleven npm distributions as separate concepts. Preserve one reusable engine, unified agent harness, self-hosting without mandatory hosted control, optional capability loading, portable adapters and compatible migrations. Keep framework behavior business-neutral. Studygram and Study in USA are consumers. Avoid new dependencies and infrastructure.

## C1 — Framework and P21

- Reconcile M1–M4 architecture, coupling, publication, rendering, Builder, offline compatibility, build and distribution improvements. Revisit cleanup phases 9–11 and 12 explicitly. Preserve owner-accepted M5 exceptions. No full-site recrawl.
- Inspect codex/archive/repeater-c210bad6, codex/archive/translation-389ad326 and codex/archive/p13-d2fcf171. Record goal, measurements, equivalent current code, remaining benefit and retain/retire/defer rationale for each. Never merge archives wholesale or delete their refs.
- Retain deterministic compilation at publication, fresh live records and requested-language translations, Builder bindings, authorization and portability. Reconcile M6 PGlite and P15–P20 evidence. Finish actionable P21 items against the handoff checklist.
- Reproduce the intermittent closed-channel warning during deployment replacement. Trace client, service/shared worker, message port, pending request, database, cancellation, cleanup and activation timing. Distinguish expected cancellation from rejection, leakage, lost writes, interrupted sync and replacement races. Fix confirmed causes and add regression coverage. No blanket warning suppression.
- Verify forward replacement, rollback, interrupted updates, reconnect and recovery. Preserve the prior clean Docker and isolated hosted Cloudflare 36/36 EN/AR HTTP evidence with its limitations. Repeat affected paths locally. Record any unavailable hosted checks separately.

## C2 — Local-first and offline

Audit duplicate PGlite startup, worker ownership, IndexedDB/OPFS persistence, queues, retry, conflict handling, auth recovery, manifests, invalidation, migrations, quotas and network recovery. Share infrastructure only where lifecycle and security match. Retain viewed public records by default, explicitly bounded aggressive coverage by approval, unified ten-minute React Query freshness and invalidation after writes/sync. Preserve eligible offline operations, installed browser inference and existing authorized personal conversation/memory sync. Keep unqualified general private sync and multi-tenant application replication disabled. Exercise sensitive paths only in isolation.

Test and document each journey, including expected denial and unsupported operations.

1. Builder disconnected edits, new private drafts, modification, restart, interrupted persistence, concurrent conflicts, reconnect and permission changes while offline.
2. Published dynamic layouts, native forms, queued submissions, permissioned data sources, authenticated and anonymous use, language switching and fresh reconnect reads.
3. Independent signed-in browser profiles, disposable PostgreSQL persistence, simultaneous edits, duplicate/out-of-order delivery, account switch, logout, revocation, cross-user, workspace, entity and case isolation. Label logical peers, separate machines and physical devices accurately.
4. Interrupted installation and schema upgrades, restart, simulated eviction, quota exhaustion, interrupted downloads and sync, service-worker replacement, database recovery and failed-update fallback. Only disposable storage profiles.
5. Nano, Mini, Vision and Qwen visitor installs from the dedicated local model directory with external traffic blocked. Verify assets, notices, restart and missing-asset handling. Distinguish warm offline, fresh local installation, fully air-gapped execution and online-only features.

## C3 — FrontAgent functional and corrective qualification

Audit each row against real production entry points. Separate active runtime behavior, experimental code, fixture-only behavior, inert controls, inaccessible runtime configuration, missing commitments and deliberate exclusions. Complete genuine gaps within approved scope. Verify published revisions and runtime capability validation across Browser, Docker and remote adapters.

| Module | Acceptance coverage |
| --- | --- |
| 0A | Shared harness, profiles, adapter capabilities, visitor/workspace parity, tool policy |
| 0B | Editable draggable static/dynamic blocks, tools, skills, formatting, preview, revision fidelity and model-specific templates |
| 0C | Direct, tool loop, smart modes, limits, deadlines, selection, calling, failures, retries, parallelism, approvals and handoff |
| 0D | Model, context, sampling, generation caps, threads, cache, fallback and unsupported combinations |
| 0E | Permissions, approvals, cancellation, revocation, allowlists and credential isolation |
| 1 | MiniLM tool, skill, memory and application discovery, invalidation, partial indexes, cold start and scoped embedding reuse |
| 2 | Preferences, facts, decisions, goals, episodes, interactions, working state and summaries, authorized sharing and isolation, Smart/Custom allocation, 60% compaction and 75% hard ceiling, pruning, inspection, editing, retention, deletion and verified learning outcomes |
| 3 | MiniLM routing, direct answers, clarification, missing information, tools, evidence selection, bounded reasoning and abstention |
| 4 | Supported OpenUI catalog, stream validation, bindings, editable properties, saved views, reactivity and permissions |
| 5 | React Flow node editing, executable branches, validation, runtime/editor parity, diagnostics and telemetry |
| 6 | Supported WebMCP, browser actions, screen inspection, competing/missing targets, scoped permissions, visual checks, confirmation and safe failure |
| 7 | Authorized browser-to-Docker/remote handoff, fallback, cancellation, recovery, resumability and duplicate prevention |
| 8 | Delegation, interactive and reviewed children, background scheduling, durable claims, approvals, pause/resume, restart, expiry, revocation, validation and single dispatch |

### Corrective checks in order

1. Inspect #91 before duplicating fixes. Earlier unchecked interactive runs delivered 3/40 competing values. Trace shared exact-field validation for scheduled and interactive reviews. Test correct, competing, missing, ambiguous, conflicting, pipe-separated and malformed fields, unauthorized reviewers, cancellation and revocation. Require no delivery or persistence of failed checked replies, no second dispatch. Report unchecked paths separately and address bypasses within scope.
2. Original fresh reviewer score 616/700. Experimental line-repeat wording reported 694/700, 682/700 and 686/700 with every category at least 96%. Verify digests, scorer discrepancies and development/holdout separation. If still absent and general-purpose, integrate this wording on the isolated candidate only, preserving authorization and exact-field checks. Test the actual product path on frozen banks and an independently frozen fresh bank. No benchmark-specific shortcuts. Keep rollout owner-gated.
3. Vision text extraction fell from 308/400 to 147/400 before #91. Rerun the affected frozen subset first. Compare weights/digest, quantization, prompt, template, copy-turn behavior, sampling, allocation, cache, tool formatting, scoring and runtime. Establish the corrected result and distinguish intrinsic model limits from integration defects.
4. Historical 1,200-case scores were Nano 1112, Mini 1003, Vision text 905, browser Qwen 1157 and Docker Qwen 1158. Regress affected paths against pinned baselines across all five and available remote adapters. Report live provider versus simulated transport. Do not consume paid capacity. Record per-category accuracy, abstention and safety counts.
5. Inspect s2-wallclock-post-b1bc44e-20261223.json and the prior 33-minute production timer run. Reuse credible receipts if unchanged. If implementation changed or proof is inadequate, verify real intervals, multiple slots, restarts, missed windows, crash after durable claim, revocation, cancellation, pause/resume, expiry and no duplicate dispatch. Accelerated tests cannot establish wall-clock behavior.

## C4 — Integrated journeys

Use isolated disposable environments and business-neutral synthetic records. Persist evidence of persisted state, authorization and side-effect counts for each scenario.

1. Builder → edit page → authorized workspace read and eligible tool action → draft → disconnected edit → restart → reconnect → verify saved state and sync.
2. Published application → EN/AR → eligible data → visitor chat → supported generated interface → form submission → disconnect and reconnect → verify visibility and exactly one submission.
3. Same published profile → browser → Docker or available remote → compare effective instructions, permissions and tools, retention and session behavior while another tab and user remain unaffected.
4. Two authorized agents share permitted entity context. Deny unrelated users, cases and workspaces. Revoke access and verify subsequent retrieval and offline policy.
5. Replace an isolated deployment during pending work. Observe workers, sync and runtime recovery. Reconcile counts and contents to exclude silent loss and duplicate records, submissions or tool actions.

## C5 — Performance, quality and security

Apply these constraints from the first test onward.

- One model and one heavyweight job at a time. No simultaneous build and inference. Monitor physical RAM before and during work. Maintain at least 2 GiB free, with higher startup thresholds to cover expected allocations. Pause or stop only your workloads before breaching the floor. Earlier 762 and 531 MiB dips must not recur. Continue lightweight work while waiting. Release owned sessions, profiles, workers and containers. Reuse weights and appropriate caches.
- Begin at 4,096 tokens and six verified CPU threads. Increase only for specific accepted requirements or regressions. Capture model digest, quantization, runtime/version, effective window, actual threads, cold/warm initialization, first visible text, prefill and decode counts/rates, KV reuse, snapshot/restore, peak memory, lowest free RAM, median and p95. Mark unavailable metrics explicitly.
- Measure relevant uncached Worker CPU, cold/warm latency, queries, response and bundle sizes, builds, artifacts, offline startup, sync overhead and bytes against comparable pinned workloads. The 8 ms uncached Worker CPU p95 is directional. Keep only justified changes.
- Target 95% per category directionally. Require zero unauthorized disclosures and zero wrong-source deliveries on qualified source-sensitive paths. Track selection separately from delivery. Count correct answers, clarifications, appropriate abstentions, unsupported refusals, wrong answers, invalid tool proposals/executions, timeouts and infrastructure failures separately. Never inflate accuracy through abstention or excluded failures. Use supplied evidence for grounded questions and test missing facts separately.
- Reproduce, baseline, trace cause, make the smallest correction, run short probes, add regression tests, validate fresh cases, run relevant integrated suites, record and commit. Freeze independent cases before inference. Keep development, regression and unseen banks distinct. Rotate neutral domains such as logistics, inventory, maintenance, education, scheduling and support. Stop expensive runs early when probes invalidate the approach.
- End tuning when accepted, two consecutive iterations yield no material improvement, a model limit is demonstrated, scope would expand or costs outweigh benefits. Record unresolved issues and move on. Never waive a safety failure.
- Follow AGENTS.md including pnpm -r check and pnpm -r build after code changes. Discover repository commands for unit, integration, browser, AI benchmark, conformance, offline, SQLite/PostgreSQL, isolation, permission, security mutation, contract, budget, deployment smoke, package and release gates. Repair demonstrably stale harnesses including relevant offline and F6 replay checks. Separate product, integration, fixture, environment, credential and resource failures. Never remove assertions or weaken auth, tenant isolation, memory controls, SSRF, secret protection, approvals, freshness, sync integrity or no-leak tests to pass.

## C6 — Distribution and deployment reconciliation

At handoff all eleven @frontbase-framework packages were published at latest 0.7.0. Verify current tags independently. Check frontbase, agent, backend, builder, compiler, console, edge-core, edge-infra, liteparse, translation and ui-components. Compare registry integrity and published evidence to candidate source, main, M6 and integration. Clean-install affected standalones and test framework exports. Check optional imports for unnecessary heavyweight initialization. Never republish 0.7.0 or move tags.

Verify the published CLI from a clean disposable directory. Prior result 20/20. Compare published behavior with newly built candidate archives separately.

~~~sh
npx --yes --package @frontbase-framework/frontbase@0.7.0 frontbase init my-app --full
~~~

Exercise local Docker Compose, local Cloudflare-compatible Worker/database and local Vercel function. Verify Frontbase, PostgreSQL, FrontAgent, Garage and Redis/queue defaults and supported opt-outs, environment documentation, health checks, first-admin flow, persistence and restart. Reuse reproducible equivalent evidence.

For Study in USA, Frontbase Cloud and the owner's VPS, record last proven deployed commit, version, bundle fingerprint, included changes, missing fixes, rollback point, anonymous and signed-in evidence and drift from integration. Verify safe public reads only. Do not infer a host's revision from a different host. Prepare a rollout and rollback sequence. Perform authenticated acceptance only with already authorized disposable test environments. Otherwise prepare the exact checklist for owner action covering sign-in, streaming, browser/Docker/remote inference as applicable, authorized tool reads, profile fidelity, tenant denial, visitor behavior, offline restart and reconnect.

Recommend patch, minor or no immediate release with notes, affected package matrix and qualification requirements. No publication.

## C7 — Closeout and recovery

Update this document or a linked running log after each sprint. Record branch, base, latest pushed checkpoint, completed work, current files, commands, outcomes, evidence paths, unresolved issues, exact next action, prerequisites, asset locations and credential requirements without secrets. Commit each coherent change separately. Push each meaningful checkpoint, approximately every 30–45 minutes during substantive work. Mark incomplete draft checkpoints clearly. Before lengthy benchmarks push the harness, fixtures, configuration, model checksums and invocation. Persist incremental results and commit sanitized evidence separately immediately afterward. Prioritize resumability before quota exhaustion.

Never push credentials, cookies, private records, dumps, unlicensed weights, dependencies, large images or browser profiles. Document asset acquisition, versions, licenses, digests and cache paths. Give meaningful progress reports. Open an ordered PR or coherent PR set, inspect CI and fix in-scope failures. Keep README, audit, milestones, decisions and evidence synchronized with actual claims. Do not declare general availability.

Final report must include the executive summary, planned versus actual scope, C0 matrices and archive dispositions, architecture and dependency changes, closed-channel diagnosis, offline and application QA, cross-device/PostgreSQL evidence, per-runtime/category benchmarks, wrong-source/disclosure/tool counts, reviewer and scheduler results, performance and memory deltas, host and npm matrices, deployment drift, CI links, residual risks, commit/PR and rollback references, reproduction commands, recommended merge/rollout/release order and exact owner actions.

Label each claim by actual evidence level. Distinguish inspection, local verification, independent benchmark, CI, merge, publication, deployment, anonymous and authenticated live verification, deferred, blocked and failed. Report simulations and experiments explicitly.

Ready for owner review when scoped gaps are resolved or explicitly dispositioned, P21 actionable checks and integration tests are accounted for, no unexplained experiments remain, safety and regression evidence is recorded, package and production drift are understood, documentation is current, work is pushed, PRs are open and CI is inspected. Unresolved mandatory safety failures block a positive merge recommendation.

### Deferred

Physical mobile qualification, native hosted D1 until capacity exists, hosted Vercel and Deno, full-site recrawls, speculative CPU tuning, new models, training, weight-space research, Zig revival, unqualified private/multi-tenant replication, new modules, unauthorized production or paid work. Document independently without blocking unrelated progress.

### Initial checkpoint

Planning only. Next agent begins C0 with a fresh fetch and evidence inventory. No engineering acceptance is implied by this handoff.
