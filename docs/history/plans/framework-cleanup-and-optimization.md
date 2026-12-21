# Framework cleanup and optimization

Initial inventory from `2324c198`. Reviewed 2026-12-21 · main `17a000c8` · pre-merge control `c3405c00` · integration head `f76d916a`. [Release audit](../PUBLIC-RELEASE-AUDIT.md) · [Milestones](../MILESTONES.md) · [A/B staging results](../../evidence/cloud-scope-ab.md#ab3-hosted-verification)

## Resume here

**2026-12-21 · Cleanup 0–8 and A/B.3 complete.** The [architecture roadmap](framework-architecture-performance.md#five-milestones) owns P0–P14. M1–M3 are closed. [PR #83](https://github.com/drmoyassine/frontbase-framework/pull/83) merged 14 selected changes. [Combined P13 evidence](../../evidence/m4-p13-combined.md). M4 closed locally. Keep all three P13 changes with the native contention repair and rebuilt Vercel entry. The runtime candidate is `2f15ad4c` on `codex/p13-combined-review`. Cleanup 9–11 reviewed on the [qualification candidate](../../evidence/m5-qualification-followup.md). Phase 12 records remain active.

### How the plans fit together

Follow the [integrated roadmap](framework-architecture-performance.md#integrated-roadmap) for sequence. The original cleanup phases and P0–P14 keep their exit criteria. [M6 local-first with sync](framework-local-first-sync.md#proposed-delivery-sequence) is a proposed extension after M5. Its P15–P21 numbers belong to the architecture plan. No cleanup phase is renumbered or reopened.

When M6 is reviewed, carry forward the existing checks below. Phase 9 owns CI coverage for restart, replay and tenant boundaries. Phase 10 measures WASM size, dependency duplication, memory and cold open before any browser engine change. Phase 11 checks real provider, account and project behavior. Phase 12 records which data can be saved, synchronized or submitted on each tested deployment. Keep the current holds on implementation.

The two numbering systems track different work. Reuse results only for the same revision, workload and environment. Keep CI time, build time, browser latency and Worker CPU separate.

| Cleanup phase | Evidence to reuse | Remaining decision when cleanup resumes |
| --- | --- | --- |
| 9 · CI | P14 verification inventory, Builder panel, performance and no-leak gates | Refresh full PR and reused-main timings separately. Compare elapsed and runner cost with unchanged gate coverage before changing job structure. |
| 10 · Dependencies | [P13 distribution checks](framework-architecture-performance.md#item-10-and-release-qualification) and [descriptor build evidence](../../evidence/m4-shared-descriptor.md) | Measure the current package set and browser imports, including Console’s Builder dependency. Review each version split on its own. |
| 11 · Integrations | [A/B.3](../../evidence/cloud-scope-ab.md#ab3-hosted-verification) and matching P14 provider evidence | Recheck invitation and project-switch failures. Exercise remaining real provider and cross-tenant operations. Simulated checks remain labeled separately. |
| 12 · Records | [Roadmap status](framework-architecture-performance.md#execution-order-and-exit-evidence), [audit](../PUBLIC-RELEASE-AUDIT.md) and [milestones](../MILESTONES.md) | Refresh inventories, compatibility exceptions, package sizes and support boundaries. Record unresolved decisions before closeout. |

**Next decision.** [M5 Cloudflare preflight](../../evidence/m5-cloudflare-preflight.md) passed on isolated fixtures. The [M5 live crawl](../../evidence/m5-live-crawl.md) reconciled all historical URLs but failed sustained serving. Keep M5 open. Use a short interleaved control and investigate metadata before repeating [host qualification](framework-architecture-performance.md#qualification-checklist). Installed Node, Docker, local Workers with D1 and the [local HTTP libSQL test](framework-architecture-performance.md#why-http-libsql) passed. Keep the [chart split](../../evidence/m4-browser-comparison.md) out. The planning branch contains held experiments and must stay separate. No hosted setup or database migration is proposed.

The older branch `codex/phase9-api-inventory` delivered [PR #56](https://github.com/drmoyassine/frontbase-framework/pull/56). Its inventory is complete. Phase 9 below means CI optimization. These numbers are specific to this cleanup plan and independent of FrontAgent development.

1. Read [AGENTS.md](../../../AGENTS.md), the audit, milestones, decisions and release strategy. Inspect Git status, the latest main commit and any work in progress. Preserve unrelated changes. Check merged PRs for changes since this snapshot.
2. Pick the first open item in the authorized scope. Claim it in the audit or milestones with the date, branch and base commit. Keep changes independently reversible. Record the previous behavior and the rollback step.
3. At handoff, update this checklist, the audit and milestones. Include the tested revision, PR, commands or CI run, before/after measurements, failures, skipped checks, blockers and exact next action. Keep an item open when evidence is missing. Record implementation, merge, npm publication and production rollout separately.
4. Preserve the original evidence. Compare results to the current baseline and explain differences. Close the plan only after the four phases have evidence or an explicit owner decision on remaining items. Keep the holds below separate.

## Completed work

| Status | Scope | Evidence |
| --- | --- | --- |
| Done | Dependency cleanup 1–6, generated client comparison, three-host qualification | [PR #47](https://github.com/drmoyassine/frontbase-framework/pull/47) · [Staging follow-up](../../evidence/dependency-staging-followup.json) · [0.5.0 reference](../../evidence/release-050-baseline.json) |
| Done | 0. Frozen API, upgrade and rendering baseline | [Baseline](../../evidence/independence-baseline.md) |
| Done | 1. Parallel mutation tests and documentation routing | [Initial timings](../../evidence/ci-phase1.md) |
| Done | 2. Framework-owned tests without a legacy product checkout | [Gates and controls](../../evidence/independence-phase2.md) |
| Done | 3. Runtime names, public aliases and persisted compatibility | [Consumer migration](../../evidence/independence-phase3.md) |
| Done | 4. Historical fixtures, current demo snapshots and documentation | [Independence record](../../evidence/framework-independence.md) · [PR #49](https://github.com/drmoyassine/frontbase-framework/pull/49) merged 0–4 at `052ba799` |
| Done | 5. Shared build, isolated jobs, verified merge reuse | [CI evidence](../../evidence/ci-phase5.md) · [PR #50](https://github.com/drmoyassine/frontbase-framework/pull/50) |
| Done | 6. Backend API layout and contract consistency | [PR #52](https://github.com/drmoyassine/frontbase-framework/pull/52) |
| Done | 7. Dependency and npm size checks | [Package checks](../../../scripts/quality/README.md) · [PR #54](https://github.com/drmoyassine/frontbase-framework/pull/54) |
| Done | 8. Behavior checks and inventory of missing Cloud operations | [PR #55](https://github.com/drmoyassine/frontbase-framework/pull/55) · [Historical inventory](../../evidence/full-api-inventory.md) |
| Done | Cloud console, plan picker, team roles and invitation lifecycle | [PR #57](https://github.com/drmoyassine/frontbase-framework/pull/57) · [Console tests](../../evidence/cloud-team-console.md) |
| Done | A. Workspace profiles, usage, tenant administration and plan limits | [Workspace evidence](../../evidence/cloud-scope-ab.md) |
| Done | B and A/B.2. Draft projects, roles, grants, project isolation and migration 32 | [Scope and limits](../../evidence/cloud-scope-ab.md) |
| Done | A/B.3. Exact revision tested on Docker, Cloudflare and Vercel staging | [PR #58](https://github.com/drmoyassine/frontbase-framework/pull/58) · tested `4bd7134a`, merged as `b4a9077d` with matching tree |

## Phase 9 · CI optimization

**2026-12-21 review.** Three 14-job run comparisons recorded. Latest job span 850 s and 3,802 summed job seconds. Review the two longest sync steps without removing coverage. [Details](../../evidence/m5-qualification-followup.md#6--cleanup-phases-911)

Two historical observations are available. PR #83 took 13m 30s for all 14 jobs and its identical-tree main verification took 30s. The earlier [reference PR run](https://github.com/drmoyassine/frontbase-framework/actions/runs/49521960655) took 15m 54s. The `checks` job took 12m 20s. The longest mutation group took 5m 43s. [Main verification](https://github.com/drmoyassine/frontbase-framework/actions/runs/49524837882) took 32s. Job inventories and runner time must match before attributing a gain. Compare full runs separately from reused results.

- [ ] Capture a fresh inventory, elapsed time, queue delay and summed runner time. Inspect the [workflow](../../../.github/workflows/contracts.yml), [routing](../../../scripts/ci/contracts.mjs) and [merge verifier](../../../scripts/ci/verified-merge.mjs).
- [ ] Evaluate independent jobs for offline recovery and sync (3m 12s), PostgreSQL private drafts and sync (3m 24s), browser acceptance (1m 23s), bootstrap security (1m 18s) and Cloud smoke (1m 03s). Share the verified build. Isolate mutable artifacts, databases, browsers and fixtures. Keep dependent steps ordered.
- [ ] Update required results and merge verification together. Test missing jobs, failed jobs, documentation routing, changed bases, manual runs and identical-tree merges. Run `node --test scripts/ci/*.test.mjs` and compare the full test and mutation inventories.
- [ ] Record comparable GitHub run links and elapsed and runner times. Aim for 9–11 minutes per full PR. Report actual savings and runner cost. Preserve every gate even if the estimate is missed.

## Phase 10 · Dependency review

**2026-12-21 review.** Reviewed dependency ownership across 14 package manifests. Require emitted-byte evidence before deduplication. [Details](../../evidence/m5-qualification-followup.md#6--cleanup-phases-911)

**Measurement handoff only.** [Build and distribution baseline](../../evidence/m4-distribution.md) compares `8c605704` and `f9d41c22`. The [active plan](framework-architecture-performance.md#item-10-and-release-qualification) records the [Builder package repair](../../evidence/m4-builder-size.md) and its verification. [M4 dependency inventory](../../evidence/m4-dependency-ownership.csv) and [ONNX comparison](../../evidence/m4-dependency-ownership.md) inform this phase. M4 subsequently qualified the [Console ONNX dependency change](../../evidence/m4-onnx-image.md) locally. The [shared bundle profile](../../evidence/m4-shared-bundles.md) identifies AI SDK and PostgREST version overlap. Keep Undici and the offline assets until a tested replacement preserves their contracts. Broader cleanup remains parked. The client hash and archive inventory are pinned. Repeat measurements when cleanup resumes.

- [x] Confirm the current archive list against the 11-archive reference. Measure a frozen clean install, the full archive set, generated API client hashes and delivered browser assets before changes. Follow the [package guide](../../../scripts/quality/README.md) and [dependency policy](../../../scripts/quality/dependency-policy.json).
- [ ] Review `c8` for coverage, `@tailwindcss/typography` for prose CSS and `immer` for state middleware. Keep `@mcp-ui/client` during active FrontAgent development. Check configuration, dynamic references and actual consumers.
- [ ] Evaluate the six version splits individually across `esbuild`, `jsdom`, `typescript`, `vitest`, `@supabase/supabase-js` and `@supabase/postgrest-js`. Verify builds, browser tests, LiteParse, authentication, WebAuthn types and database adapters where affected.
- [ ] Record a keep, align or remove recommendation for each, with evidence. Measure compressed, extracted and installed bytes separately. Make any authorized changes in isolated commits. Require a clean install, byte comparison of generated clients, `pnpm quality:packages` and affected flow tests. A documented reason to retain a dependency is a valid outcome.

## Phase 11 · Integration reliability

**2026-12-21 review.** Local invitations and OAuth simulations passed. Remote credentials, provider callbacks and delivery remain separate checks. [Details](../../evidence/m5-qualification-followup.md#6--cleanup-phases-911)

Use evidence from an M5 host report only for cases it actually exercises. A Vercel function talking to local sqld does not exercise provider routing, remote credentials or the invitation flow. [Phase 8](../../evidence/independence-phase8.md) supplemented 229 inconclusive observations with 187 local, 31 simulated provider and 11 protocol checks. Preserve those distinctions.

- [ ] Check P14 evidence for the same revision and provider before rerunning an overlapping case. Repeat invitation creation, acceptance, revocation and two-tab project selection after reload. Collect sanitized request IDs, timings and server errors for the single HTTP 500 and selector timeout in A/B.3. Record recurrence, cause if known, and regression tests for confirmed fixes.
- [ ] On isolated staging, verify signed storage downloads, cross-project access denial, real queue delivery and archive handling, connected-account and datasource grants, and agent binding isolation. Include pooled PostgreSQL schema selection after `40a2984e`. Test revocation with existing sessions.
- [ ] Map simulated cases to available provider sandboxes. Record which interactions were live, simulated or blocked. Verify both intended effects and denied actions. Use synthetic tenants, keep secrets out of evidence and clean up temporary resources.
- [ ] Test affected flows on the same candidate on Docker, Cloudflare and Vercel in supported modes. Record revision, artifact hashes, host configuration, failures and retests. Retain open gaps for any unavailable live checks.

## Phase 12 · Documentation and closeout

- [x] Record A/B.3 completion, scope, limitations and links in the audit, milestones and Cloud evidence.
- [x] Reconcile M1–M5 and P0–P14 through `e3b9f856` against main `12dc2e7e`. Record branch overlap, review groups, experiments on hold and missing qualification.
- [x] Check the combined package inventory, permission changes, timer recovery and Smart routing on the isolated candidate. See [coverage and limitations](framework-architecture-performance.md#integration-check).
- [x] Verify the integrated tree through [PR verification](https://github.com/drmoyassine/frontbase-framework/actions/runs/50646137879) and [main verification](https://github.com/drmoyassine/frontbase-framework/actions/runs/50647695074). All 14 PR jobs passed on the first attempt in 13 min 30 s. Main verified the same tree in 30 s and reused those results. Both figures measure wall time.
- [x] Pair [EN/AR browser measurements](../../evidence/m4-browser-comparison.md) at `c3405c00` and `17a000c8`. Keep the chart prototype out.
- [x] Pair [build and cold startup measurements](../../evidence/m4-p13.md) at those revisions.
- [x] Measure [eager imports and first use](../../evidence/m4-p13-node.md) and separately verify native file migrations under contention, interruption and rollback.
- [x] Repeat [initialized starts and first use](../../evidence/m4-p13-restart.md) in one image, with same-build controls and a migration-only comparison.
- [x] Verify the [Vercel function, Git upload inputs and CLI staging](../../evidence/m4-p13-vercel.md) against clean Windows and Linux builds. Regenerate the tracked entry when merging changes to build inputs.
- [x] Reconcile main `17a000c8`, the [two startup commits](../../evidence/m4-p13-restart.md) and [Vercel artifact fix](../../evidence/m4-p13-vercel.md) after pushing both branches. None of the three later commits is on main.
- [ ] Record the combined candidate and control, review the migration and startup trade-offs, and verify the committed Vercel snapshot against the combined build. Retain rollback steps.
- [ ] Record clean imports, archive limits, browser exclusions and [local package acceptance](framework-architecture-performance.md#why-http-libsql) for each target. Review M4 gaps and holds before selecting a candidate.
- [ ] Reuse [M5 results](framework-architecture-performance.md#qualification-checklist) only for an exact match of revision, provider and scenario. Keep the Cloudflare CPU cases separate from Vercel hosting evidence.
- [ ] Reconcile older API inventories with current coverage while preserving historical counts. Refresh CI timings and archive measurements after the other phases. Explain changes from offline and FrontAgent development.
- [ ] Check links and reconcile open items with the audit and milestones. Record final evidence, unresolved risks and the next owner action. Keep release claims within the [release strategy](../PUBLIC-RELEASE-STRATEGY.md).

## Guardrails and holds

Preserve public exports and aliases, stored data, existing UI, SDK contracts, tenant isolation, authentication, SSRF and secret protections, mutation controls and frozen fixtures. Run `pnpm -r check`, `pnpm -r build` and relevant regression suites after code changes. Protect the 334 community probes, 389 full contracts, two-tenant upgrade and 15 render comparisons. Confirm current counts before interpreting any intentional contract evolution.

The [A/B inventory](../../evidence/cloud-scope-ab.md#hold-until-active-development-consolidates) accounts for 33 positively tested Cloud-only operations and 22 held operations. Keep **C** platform FrontAgent administration (6), **D** credits and analytics (5), **E** managed infrastructure and add-ons (8), **F** vector search and ingestion (2) and **G** alternate signup slug validation (1) on hold. Preserve their contracts and recoverable UI. No feature removal or implementation is authorized by this plan.

Two owner decisions remain open. Keep the default site on the tenant hostname and secondary projects draft-only until publication routing is chosen. Keep refusing invitations for existing accounts until a verified cross-tenant joining process is chosen. Do not infer membership from matching email.

Leave separate API behavior questions about GPU readiness, Redis TTL reads and synchronous storage moves in the [Phase 8 follow-ups](../../evidence/independence-phase8.md#follow-up-decisions). No deployment, publication or change to active FrontAgent features is implied by this checklist.
