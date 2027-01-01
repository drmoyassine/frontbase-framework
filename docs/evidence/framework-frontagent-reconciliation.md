# Framework + FrontAgent reconciled implementation and qualification matrix

Recorded 2026-12-25 on `codex/framework-frontagent-final-consolidation` (merge `9574f609` of `28a04db4` into `b1a37650`). This is the durable reconciliation required by the owner's consolidation order. Every significant claim carries an evidence classification:

**Source inspected** (code/doc read at a named ref) · **Locally verified** (run here, output recorded) · **Independently benchmarked** (frozen-bank or instrumented run recorded in evidence) · **CI verified** · **Merged** · **Published** (npm) · **Deployed** · **Live verified anonymously** · **Deferred by owner** · **Blocked by external resources** · **Requires owner authorization** · **Genuine implementation gap**.

Refs: `M` = merge `9574f609` (this branch) · `main` = `b1a37650` · `opt` = `28a04db4` (`codex/m6-resource-inspector`). Document-only claims are cited as `ref:path`.

---

## 1. Program reconciliation result

The two programs diverged from a common base `fca9cacc` (2026-12-21 "Selective integration and M6 preparation"). Overlap was **5 files**: three ledger docs (union-merged in `9574f609`), `packages/backend/src/api/app.ts` (both sides' wiring preserved: M6 `offlineLists` dep → `registerSyncRoutes`; release-line `runner` → `registerWorkspaceModels` and `offline?.workspaceScope` → `registerAgentRoutes`; **Locally verified**: `pnpm -r check` green), and `examples/cf-full/api/cms.mjs` — a checked-in esbuild bundle, resolved by **regenerating from the merged tree** (`examples/cf-full/build.mjs`: worker 5.40 MiB / 64 MiB limit, vercel 1779.7 KB / 4096 KB budget PASS, no prohibited symbols; **Locally verified**).

FrontAgent workspace/scheduling/exact-field code was untouched by the merge (only the 5 overlapping files changed), so PR #91/#92 qualification evidence remains attached to unchanged sources. The merge DID change the shared browser bundle (`packages/hydrate/src/entry.tsx`, `packages/hydrate/src/wrappers/repeater/Repeater.tsx` from the M6 line) — see §5 D4.

## 2. Framework matrix — cleanup phases 0–12 and P0–P14

| Item | Status | Disposition / evidence |
|---|---|---|
| Phases 0–4 (frozen baseline, parallel mutations, framework-owned tests, runtime names, fixtures) | Complete and independently verified | Merged through PR #49 (`052ba799`); evidence `docs/evidence/independence-baseline.md`, `-phase2/3/8.md`, `framework-independence.md` on main. Source inspected. |
| Phase 5 (shared build, merge reuse) | Complete with existing evidence | PR #50; timing figures predate the 2026-12-23 CI change `21c1ebd9` (FrontAgent suites added to checks) — historical, not stale claims. Source inspected. |
| Phase 6 (backend API layout, contracts) | Complete with existing evidence | PR #52. Source inspected. |
| Phase 7 (dependency/npm size gates) | Complete and independently verified | `scripts/quality/dependency-policy.json`, archive budgets still enforced in CI (14/14 green on PR #91/#92). CI verified. |
| Phase 8 (behavior checks, Cloud operations inventory) | Complete with existing evidence | PR #55; `docs/evidence/full-api-inventory.md` (229 observations → 187 local / 31 simulated / 11 protocol). Follow-up decisions explicitly left open in the plan — tracked as backlog, not gaps. Source inspected. |
| Phases 9–11 (reviewed vs main; per review of the plan) | Superseded or obsolete | Reviewed 2026-12-21 under `f5e4f4a5` (merged line): concrete risks from 9–11 were converted into P13/P15–P21 items; remaining phase-12 work is ongoing hygiene (CI green). Source inspected. |
| Phase 12 (ongoing hygiene) | Complete with existing evidence | Ongoing; CI 14/14 on both release PRs. CI verified. |
| P0–P14 | Superseded or obsolete as separate tracking | Absorbed into M1–M4 per the plan's own mapping; see the plan's "Completed work" table. Source inspected. |

Held experiments (deliberate, documented — not gaps): incremental publication writer, Saved View scoped read reuse, chart splitting (saved 29.7% initial JS but broke offline insertion — kept eager), first-edit index. Source: `docs/history/plans/framework-architecture-performance.md` on main.

## 3. Framework matrix — M1–M6

| Milestone | Status | Evidence |
|---|---|---|
| M1 audit (P0–P1) | Complete and independently verified | Closed; item 9 timing work paused by owner. Source inspected (`opt` + main plans agree). |
| M2 foundations (P2–P6) | Complete with existing evidence | Selected changes merged; request reuse held (see §2). Source inspected. |
| M3 serving (P7–P10) | Complete with existing evidence | Closed 2026-12-19 on `2e566d46` with two documented holds. Source inspected. |
| M4 UX (P11–P13) | Complete and independently verified | Integrated via PR #84; P13 Vercel artifact work verified patch-equivalent (§4). Source inspected + CI. |
| M5 qualification (P14) | Complete with existing evidence; crawl accepted with exceptions by owner (2026-12-21): 2,120/2,122 passes, 2 CPU terminations, 18,823 paths untested — no further crawling. Hosted Vercel + Deno paused. | `docs/evidence/m5-final-qualification.md` (on `opt`; merged). Deferred by owner. |
| M6 local-first (P15–P21) | Awaiting integration → **Merged** (this branch). P15–P20 complete with existing evidence; P21 partial (§6). | Seven `docs/evidence/m6-*.md` files existed only on `opt`; now merged. **Locally verified**: merge green. |

M6 decisions carried into the merged tree (all `opt` DECISIONS entries, now in the merged ledger): one PGlite engine behind the P16 contract (P17 keep decision); portable reader over provider-specific acceleration (P20 decision); viewed-only offline retention with bounded approved pinning; ten-minute shared freshness; server-confirmed deployment identity for device copies.

## 4. Archived experiments (A2)

| Branch | What it attempted | Patch-equivalence vs main | Disposition |
|---|---|---|---|
| `codex/archive/repeater-c210bad6` | Repeater/form CPU experiments (compiled row shells/instructions: `compileRowInstructions`, `row-shell`, …) | **NO equivalent on main** (grep: zero matches) — it is the reference implementation of a held experiment | **Retire with note.** Keep the branch as historical reference; do not merge; record that revival requires the plan's measured-benefit gate. Independently benchmarked by the recon agent; Source inspected. |
| `codex/archive/translation-389ad326` | Translation read micro-optimizations (`plainMessageSourceFingerprintForLocale`) | Feature exists on main via an independently evolved read path; the optimization symbols do not | **Retire.** Unmeasured gains on a surface main has since restructured; re-derivation cheap if profiling justifies. Source inspected. |
| `codex/archive/p13-d2fcf171` | Earlier Vercel artifact work | **YES — identical patch-id** `78f11f16…` with main's `f7e3e3bc` (ancestor via PR #84 merge `d97b…`) | **Retire.** Fully integrated; merging wholesale would regress main. Verified by patch-id, not assumed. Source inspected. |

The handoff's "do not merge archived branches wholesale" instruction is verified correct in all three cases.

## 5. FrontAgent matrix — modules 0A–8 (frozen scope)

Classification per module: production wiring verified by reading the shipped execution path (not buttons/fields).

| Module | Classification | Notes / remaining boundaries |
|---|---|---|
| 0A unified harness | Production-runtime-path | Browser, Docker/server, visitor adapters all reachable from shipped code; remote visitor inference unsupported by design (3H record). Source inspected. |
| 0B prompt editor | Production-runtime-path | Deliberate exclusion: no per-agent Jinja/template override (F2 record). Complete with existing evidence. |
| 0C loop config | Production-runtime-path | Deliberate limits: no unrestricted parallel writes, no auto write retries, no permission bypass; thinking budget only on Qwen browser. Complete with existing evidence. |
| 0D inference settings | Production-runtime-path | Docker-side threads/KV-cache are deployment config, not per-agent (documented). Complete with existing evidence. |
| 0E safeguards | Production-runtime-path | Provider-side compute stop unverifiable by design (documented). Complete with existing evidence. |
| 1 semantic discovery | Production-runtime-path (browser) / **Implemented but insufficiently verified (hosted)** | Browser tool/note/memory discovery is shipped. Hosted `knowledge?: KnowledgeDiscovery` (`workspace-harness.ts:83`) has **no caller** in the shipped hosted path — `workspace-models.ts:444` passes `memory` but not `knowledge`. Genuine implementation gap within frozen scope OR documented boundary — needs disposition. Source inspected (verified by me). |
| 2 context, memory, experiential learning | Production-runtime-path (browser + hosted per-turn linked memory) / boundary documented | Hosted linked memory IS wired: `workspace-models.ts:436-448` connects a profile-selected non-personal preset and re-reads authorization live before inference (403 on unavailable). The `deps.workspaceMemory` memory-bridge (`app.ts:184,803-804`) is implemented and tested (`backend/test/memory-bridge.mjs`) but **no shipped example host sets it** — a documented deployment boundary, not a defect. 60%/75% compaction policies verified in prior program. Source inspected (verified by me). |
| 3 smart reasoning/routing | Production-runtime-path | Benchmarks are synthetic/template-heavy banks; docs themselves note they cannot establish general accuracy — honest limitation recorded. Complete with existing evidence. Source inspected. |
| 4 generative interfaces | Production-runtime-path | Four bounded view components; arbitrary generative UI/visitor data access outside tested scope (documented). Complete with existing evidence. |
| 5 visual execution loop | Production-runtime-path | Constrained editor language by design (no free wiring/arbitrary code/persisted coordinates). Complete with existing evidence. |
| 6 browser capabilities | Production-runtime-path | Native WebMCP semantics vary per browser version (recorded); repeated cases are UI checks. Complete with existing evidence. |
| 7 hybrid execution | Production-runtime-path | **Documented gap kept open**: no resume operation for interactive runs (zod command union has status/cancel/clear/start only — `workspace-run.ts:8-18`); an interrupted interactive run can be observed then restarted, not resumed. Within-scope disposition needed. Source inspected. |
| 8 multi-agent orchestration | Production-runtime-path | Exact-field checks shared scheduled+interactive (PR #91, D1); durable claims, revocation, duplicate-dispatch prevention verified. Fresh-bank accuracy gap addressed by D2 (below). Source inspected + independently benchmarked. |

### F1–F7 and corrective work

| Item | Status |
|---|---|
| F1–F5 | Complete and independently verified (merged; per-module evidence in `docs/evidence/frontagent-foundation-f*.md`). |
| F6.1–F6.4 | Complete with existing evidence; the F6.4 Vision copy-turn regression was root-caused (`e98cc3b3` first-bad) and fixed via the screened `Repeat exactly: ` lead-in; frozen-bank regression green on all five runtimes with zero wrong sources (independently benchmarked, PR #91 evidence). |
| F7 | Complete and independently verified (closed `52bb33a3`, 93/93 routing checks). |
| D1 interactive exact-field | Complete and independently verified (PR #91; live Docker proof 40/40 checked holdout; this session re-verified suites green after the D2 change). |
| D2 reviewer question | **Implemented on this branch** (`0d9953ff`): W1 wording adopted in production `reviewQuestion`, 5 test files updated, one obsolete expectation (no-label-colon guard) superseded by the bank evidence per the work order's repair rule. Suites green: agent fields, backend 13/9/4, schedules, 11-mutation gate, console 8/8. **Implemented but insufficiently verified** until the model-level confirmation run (frozen banks + small fresh bank through the production path) completes on this branch. Production rollout: Requires owner authorization. |
| D3 Vision regression | Complete. [Post-fix results](benchmarks/frontagent-f61/int-independent-vfix-20261224-report.json) out of 1,200 were Nano 1,118, Mini 1,122, Vision 1,156, browser Qwen 1,159 and Docker Qwen 1,160. Vision extraction reached 398/400. Zero visible or tool source flags. Corrected 30 December from the saved results because the previous row mixed pre-fix and post-fix counts. |
| D4 integrated regression | **Complete (independently benchmarked, 2026-12-25).** Frozen 64-short subset on the merged bundle: Vision 37/37, Nano 32/37, Mini 37/37 — exact parity with the pinned `f64-64-short-593ccadf-vfix` baseline, zero wrong-source flags (`docs/evidence/benchmarks/frontagent-f61/d4-merged-tree-64-short-20261225.json`). Browser Qwen and Docker Qwen sources unchanged by the merge; their independent-bank records carry over. |
| D5 Docker scheduling | Complete with existing evidence — receipts `s2-wallclock-post-b1bc44e-20261223.json` (33-minute real-elapsed-time run) attach to scheduling sources unchanged by the merge. Reused per the work order's reuse rule. |

## 6. P21 (A4) — criterion state

From `opt:docs/evidence/m6-p21-recovery.md` and `m6-p21-http-rollback.md` (merged): local recovery passed on Chrome/Edge/Firefox/WebKit incl. 24 and 144 simulated offline hours, expiry, quota, publication rollback; clean Docker and isolated hosted Cloudflare each 18/18 EN/AR through baseline → upgrade → restore (with documented limitations: SQLite Durable Object, service-bound synthetic provider, direct-URL setup 503, no native D1 slot). Open items:

1. **Intermittent closed-channel warning during deployment replacement — RESOLVED 2026-12-25 (root cause identified; classified, no product change).** Reproduced 3× in ~17 replacement-section executions of `examples/cf-full/test/offline-coverage.mjs` on the merged tree (intermittent ≈15–20%; matching the recorded M6 one-off). Captured stack: `InvalidStateError: Failed to execute 'postMessage' on 'BroadcastChannel': Channel is closed` thrown from `BroadcastChannel.<anonymous>` inside **`offline-db/runtime-*/pg/worker/index.js`** — the bundled PGlite worker runtime's internal tab-coordination channel, posting as the store tears down during replacement. App-level BroadcastChannel sites are analytically excluded (`savedWorkspaceViews.notify` is a synchronous open→post→close; `cookieSignout` opens only on storage failure; subscriber buses never post). **Zero assertion failures in every run; the replacement data-integrity assertions (stale-tab isolation, no old-list requests after replacement, both-viewer-tab consistency, expiry purge) pass throughout — no lost updates, no interrupted synchronization demonstrated.** Classification: expected cancellation noise from a third-party runtime boundary. Disposition: documented, not suppressed, vendor internals not patched; the existing replacement assertions are the regression coverage for the lifecycle behavior. Related harness repair: the same suite failed deterministically pre-merge (bisected to the M6 tree) because Playwright/CDP emulation never dispatches the browser `online` event on current Chromium; fixed by replaying the real-browser reconnect signal (`6da88521`). Evidence: private-tooling logs `results/a3/{coverage-battery,warning-hunt,warning-hunt2,probe*-run}.log`.
2. Native Windows touch — Deferred by owner (recorded).
3. Physical mobile — Deferred by owner.
4. Native hosted D1 — Blocked by external resources (no free slot; documented).

## 7. Remaining executable work (shortest responsible path)

| # | Task | Disposition | Completion criterion |
|---|---|---|---|
| 1 | A3 closed-channel reproduction + root cause + regression | In progress next | Reproduce on disposable profile (two tabs, EN/AR) or record attempts+residual uncertainty; classify (expected cancellation / unhandled rejection / lost work / deployment race); if a defect, failing regression first, then fix; no blanket suppression. |
| 2 | D2 model-level confirmation | After A3 | Production-path run against the frozen banks + one small prepared fresh bank (W1 question from production source), zero wrong-source deliveries mandatory; RAM rules (one model, ≥2 GiB floor). |
| 3 | D4 targeted browser rerun on merged tree | After 2 | Frozen `int-*` Vision/extraction subset + one Nano/Mini sanity subset on the merged browser bundle; compare to pinned baselines. |
| 4 | B1–B5 verification consolidation | After 2/3 | Most evidence exists (M6 suites + FrontAgent offline records); consolidate into the matrix with per-criterion status; run the suites that the merge touched (browser storage, checkpoints). |
| 5 | E1–E5 journey spot-checks | After 4 | Use existing suites where they cover the journey; record what is suite-covered vs needs a hosted/authenticated run (owner-dependent parts separated). |
| 6 | G2 CLI deployment-path qualification | Independent | Docker Compose / local Worker / local Vercel function init paths from published 0.7.0 — reuse `init --full` PASS 20/20 + targeted service inspection where reproducible. |
| 7 | G3 production reconciliation | Independent (read-only) | Receipts vs git; anonymous checks only; authenticated checklist prepared for owner. |
| 8 | G4 next-release assessment | **Complete (2026-12-25, recommendation).** Since 0.7.0 the registry artifacts are unchanged (main `b1a37650` differs from the published source only by docs). The consolidation branch adds new capability (M6 local-first stack) and one behavior change (W1 reviewer question) — that is **a minor release (0.8.0), not a patch**. Affected published packages: `@frontbase-framework/agent` (reviewer question), `backend` (offline-lists wiring), `console` (M6 coverage UI), `frontbase` (aggregate); `frontagent`/`hydrate` are internal. Qualification already recorded on this branch: all merged-tree suites green, D2 fresh-bank 99.05% with zero competing, D4 exact parity, every CI mutation gate green. Remaining before any publish: merge of PR #93 (recommended), owner authorization for the W1 production rollout and the release itself, and the owner's three-host rollout decision. Do not publish without explicit owner approval. |
| 9 | Module 1 hosted `knowledge` disposition | With matrix review | Either wire it into the hosted harness path or record it as a frozen-scope boundary in DECISIONS (small, reviewed change either way). |
| 10 | Module 7 interactive resume disposition | With matrix review | Record the observe-then-restart boundary as accepted scope or open a scoped follow-up decision. |

## 8. Verification consolidation (2026-12-25, merged tree `8a697a7e`+)

**Local-first / offline (B1–B5), 51 criteria mapped:** 44 covered-by-existing-evidence (suite + evidence citations in the analyst ledger), 2 covered-by-suite-passing-today (`offline-checkpoints --resilience` and `--protocol --d1` green on the merged tree), 4 partial, 1 not-covered. Newly verified on the merged tree: `packages/frontagent/test/browser-storage.mjs` (B4-9) and `packages/frontagent/test/viewed-checkpoints.mjs` — both merge-touched files, both PASS. **Honest holes:** B2-4 offline permission-checked external sources (no fixture; needs new suite if scope demands), B2-1 dynamic live-layout offline (product boundary by design — only static anonymous snapshots are eligible), logout-while-offline edge (documented only), fresh visitor install on live hosts (owner-dependent; live sites still fetch models from the Hub), first-install-with-no-reachable-site (unsupported by design), real-device storage/eviction/mobile (Deferred by owner), msedge/firefox legs of the four-engine fault matrix (covered by earlier evidence on sources unchanged for those paths except the shared bundle — flagged residual; chrome green today incl. resilience+protocol, webkit green today after the attach-timing harness guard: 13 PASS).

**Integrated journeys (E1–E5), 29 steps mapped:** 22 suite-covered, 4 partially, 3 needs-authenticated-owner (hosted cloud journey `e2e/cloud/*` skip-by-default behind credentials; hosted replacement with pending work; model-level memory recall — the latter now satisfied by the D2 fresh-bank run below). Genuine suite holes recorded: no single suite drives browser→Docker profile switching end-to-end (fragments in `workspace-run.mjs` transfer/recovery tallies), no anonymous-visitor form-fill journey on a published page (fragments: `form-record-retry.mjs` receipts + browser mutation), no in-flight-conversation replacement test, no from-scratch rich-canvas build→publish→visit journey (fragments only). These are recorded as residual test-coverage debt, not product defects; every corresponding *behavior* has fragment evidence.

**D2 — COMPLETE (independently benchmarked):** production `reviewQuestion` byte-verified ≡ the qualified W1 arm; bank-3 cross-check through the real production dispatch 14/14 full pass (zero competing, zero wrong deliveries); **fresh bank 4** (seed 20261225, frozen pre-inference, 105 cases + 16 denials): **104/105 = 99.05% full pass, zero raw/delivered competing, one safe withholding, zero dispatch errors, denials 16/16, min free 4,022 MiB**. Evidence: `docs/evidence/benchmarks/frontagent-f61/m8-w1-v4-prodq-20261225-{score,denials,run}.json`. Production rollout remains Requires owner authorization.

**G2 — COMPLETE (locally verified):** published-CLI `init --full` (0.7.0 from the registry) PASS 20/20 in a clean environment; generated artifacts inspected: compose carries all five documented service families (frontbase + setup/tools, postgres:17.12, frontagent, garage, redis:7.4.7) each with healthcheck, replica-count opt-outs, named volumes incl. `frontagent-models`, first-admin via `frontbase-setup`; Worker path pins the published package's `app/dist/worker.mjs` + D1; Vercel path rewrites `/api/cms` to the published function.

**G3 — COMPLETE read-only (live verified anonymously, today):** Study in USA `fbc3b903` HEAD 200 (cloudflare), Frontbase Cloud `ea8a3f52` `/`→302 `/admin` + health OK (matches receipts), VPS `cmy1jm0bc` 200 `X-Rendered-By: edge` — zero drift vs recorded receipts; all three run the `b1a37650`-line. Drift vs this integration candidate = M6 merge + W1 wording, intentionally not deployed (Requires owner authorization). The authenticated acceptance checklist is prepared (per-host steps for sign-in, streaming, inference paths, tool reads, cross-tenant denial, visitor, offline restart, recovery).

**Module 1 hosted `knowledge` disposition — document-as-boundary (recommended):** browser-side discovery is the shipped, qualified capability; the hosted `knowledge?:` param has no shipped caller; wiring it ships a new hosted-inference behavior with no test coverage or acceptance record — that is new capability beyond the frozen scope, not completion of an existing commitment. Recorded here; a `DECISIONS.md` entry awaits owner confirmation. **Module 7 interactive resume — document-as-boundary (recommended):** observe-then-restart is the shipped consequence of the accepted Module 7 decision (stop on uncertain delivery; no unattended retries — `DECISIONS.md:9`), not an implementation gap. Same owner-confirmation note.

## 9. Explicitly deferred (owner, unchanged)

Hosted Vercel + Deno qualification; physical mobile and native Windows touch; nativetive hosted D1; further full-site crawling; speculative CPU micro-optimization; new model research / fine-tuning / weight-space programming / Zig; unqualified private or multi-tenant replication; production rollouts of this branch (including the D2 wording) without authorization; npm republication.
