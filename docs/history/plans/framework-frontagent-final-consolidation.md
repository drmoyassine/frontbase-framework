# Framework + FrontAgent final consolidation — implementation and qualification record

Durable handoff for the owner-approved consolidation program. A future agent must be able to resume from this file plus Git alone. Update continuously; commit checkpoints every 30–45 minutes while substantive work exists.

## Program identity

- Work order: reconcile the framework optimization program (`codex/m6-resource-inspector` at `28a04db4`, last tested revision `f910d29c`) with the FrontAgent release line (`main` at `b1a37650`, npm 0.7.0 published, three hosts deployed), complete the remaining frozen-scope verification (P21, closed-channel warning, module acceptance matrix, local-first journeys), and produce one consolidated report. No new feature scope. No production, DNS, billing or npm changes without owner authorization.
- Integration branch: `codex/framework-frontagent-final-consolidation`
- Worktree: `C:/Users/drmoy/OneDrive - studygram.me/VsCode/frontbase-consolidation`
- Starting commit: `b1a37650` (origin/main at claim time; npm 0.7.0 source `f8e2ca3c` = release closure merged)
- Framework-optimization line to merge: `28a04db4` (`codex/m6-resource-inspector`; 15 commits ahead of merge-base `fca9cacc`, 98 behind main; overlap with main limited to 5 files: three ledger docs, `packages/backend/src/api/app.ts`, `examples/cf-full/api/cms.mjs`)

## Status

- 2026-12-25: claimed in `PUBLIC-RELEASE-AUDIT.md`; worktree and branch created.
- 2026-12-25 · `9574f609` — merge of `28a04db4` complete: ledger docs union-merged, `app.ts` both-sides wiring preserved, `cms.mjs` (checked-in bundle) regenerated from merged sources via `examples/cf-full/build.mjs` (budgets PASS). `pnpm -r check` and `pnpm -r build` green on the merged tree.
- 2026-12-25 · `0d9953ff` — D2: W1 line-repeat reviewer question adopted in production `reviewQuestion`; 5 test files updated (one obsolete no-label-colon expectation superseded by the bank evidence per the repair rule); agent/backend/console suites + 11-mutation gate green. Model-level confirmation on frozen banks still owed on this branch.
- 2026-12-25 — reconciled matrix recorded at `docs/evidence/framework-frontagent-reconciliation.md` (cleanup phases, M1–M6, P15–P21, archived branches, modules 0A–8, D1–D5, remaining work queue). Recon artifacts: 7 read-only analysts; archived branches dispositioned by patch-id/symbol evidence; closed-channel recon produced 8 ranked hypotheses (rank 1: PGlite worker close/reopen race across tabs, `store.ts:66-76`; rank 2: "closed BroadcastChannel" text originates in built PGlite 0.6.3).
- 2026-12-25 · `775bae4d` + `8df6fab7` — D2 COMPLETE. Production question byte-verified ≡ qualified W1 arm; bank-3 cross-check through the production dispatch 14/14, zero competing; fresh bank 4 (seed 20261225, frozen pre-inference) through the production path: **104/105 = 99.05% full pass, zero raw/delivered competing, zero dispatch errors, denials 16/16, min free 4,022 MiB**. Evidence: `docs/evidence/benchmarks/frontagent-f61/m8-w1-v4-prodq-20261225-*.json`. Draft PR #93 open (CI).
- 2026-12-25 — Merged-tree suites green: `offline-checkpoints --resilience` (24h/144h restarts, pressure, expiry purge, A/B/A rollback) and `--protocol --d1` (schema scope, permissions, revision conflicts, cross-tenant EN/AR). G2: published-CLI init 20/20 reproduced; compose verified (five service families, healthchecks, replica opt-outs, volumes incl. frontagent-models; Worker path published worker.mjs + D1; Vercel /api/cms).
- 2026-12-25 — A3 findings. (1) Bisected a deterministic `offline-coverage.mjs` failure (AR edited-title wait timeout) to the PRE-merge M6 tree — not a consolidation regression; root cause: Playwright/CDP offline emulation does not dispatch the browser `online` event on current Chromium, so the records page never revalidates after `setOffline(false)` (probe: zero post-reconnect translation-provider calls; page-level probe confirmed the event never fires). Repaired the harness by replaying the real-browser reconnect signal (`6da88521`); suite green 4/4 + 1 on the merged tree. (2) The closed-channel warning REPRODUCED once at the deployment-replacement section: `InvalidStateError: postMessage on 'BroadcastChannel': Channel is closed`, no assertion failure — matching the recorded M6 one-off. App-level post sites are analytically ruled out (only `savedWorkspaceViews.notify` sync open→post→close + `cookieSignout` fallback); prime hypothesis is the built PGlite runtime's internal channel during store reopen. 12-repeat stack hunt running (`results/a3/warning-hunt2.log`).
- 2026-12-25 · `eb633bde` — A3 RESOLVED. Stack captured on 2 of 12 clean runs (3 reproductions over ~17 replacement executions): `postMessage on 'BroadcastChannel': Channel is closed` thrown inside the bundled `pg/worker/index.js` — PGlite worker teardown noise during replacement, vendor boundary, zero assertion failures anywhere, replacement integrity assertions always pass. Documented; no suppression, no vendor patch. Harness repair `6da88521` (Playwright/CDP never dispatches `online`; replay the real-browser signal).
- 2026-12-25 — CI bundle fix landed (`7de965c7`): clean `pnpm -r build` + neutral `dist/vercel.mjs` byte-matched; committed function updated (4-line diff). First CI run on it: build/api/8 mutation groups green; runtime-mutation shard canceled by the newer push (not a content failure); fresh run on `9e458897`. WebKit suite green after the cosmetic-scroll guard (13 PASS, exit 0) — the attach-timing fragility was harness-only. D4 on the merged bundle: **Vision 37/37 and Nano 32/37 (5 withheld, 5 raw flags) — exact parity with the pinned `f64-64-short-593ccadf-vfix` baseline; zero wrong-source flags anywhere.** Mini run in flight; Qwen/Docker runtimes unchanged by the merge (their bank evidence carries over).
- Next executable task: record mini parity → D4 evidence file + matrix/plan updates → CI green confirmation → G4 assessment + consolidated final report; PR #93 ready-for-review summary.

## Workstreams (owner work order, sections 6–12)

- A Framework consolidation — A1 historical reconciliation (P0–P14, phases 1–12, M1–M6, P15–P21), A2 archived experiments (`codex/archive/repeater-c210bad6`, `codex/archive/translation-389ad326`, `codex/archive/p13-d2fcf171`; compare patch equivalence before retiring), A3 closed-channel warning root cause (start: `examples/cf-full/test/offline-checkpoints.mjs`, `offline-resilience.mjs`; reproducible failing regression then fix; no blanket suppression), A4 P21 completion (forward deploy, rollback, interrupted updates, reconnection, sync recovery; retain EN/AR checks; no full-site crawls).
- B Local-first/offline consolidation — verify B1 offline Builder, B2 published apps, B3 cross-device sync (disposable accounts), B4 storage resilience, B5 air-gapped operation (Nano/Mini/Vision/Qwen); consolidate shared infra only where justified; keep private sync and multi-tenant replication disabled.
- C FrontAgent functional reconciliation — modules 0A–8 acceptance matrix distinguishing production-runtime-path / test-harness-only / ui-only / runtime-without-config-surface / not-found; complete genuine gaps within the frozen scope.
- D Corrective qualification — D1 verify interactive exact-field checks (PR #91), D2 integrate the verified W1 line-repeat reviewer question into the production path on this branch ONLY (authorized by this work order; keep authorization + exact-field policy intact; no production rollout; no benchmark-specific hardcoding), D3 Vision regression corrected measurements (frozen subset first), D4 integrated regression vs pinned baselines (directional 95%; zero wrong sources and zero unauthorized disclosures mandatory), D5 reuse Docker scheduling receipts (`s2-wallclock-post-b1bc44e-20261223.json`) unless implementation changed.
- E Integrated journeys E1–E5 (builder+agent, published app+visitor, cross-runtime, memory authorization, deployment replacement).
- F Resource discipline — serial, one model at a time, ≥2 GiB free floor, 4,096-token context + six threads start, pinned baselines, stop when gains flatten.
- G Distribution — npm verified at 0.7.0 latest 11/11 (re-verified 2026-12-25); do not republish or retag; G2 CLI deployment-path qualification (Docker Compose, local Worker, local Vercel function), G3 production reconciliation read-only, G4 next-release assessment (patch/minor/none; notes only, no publish).

## Evidence index

- `docs/evidence/npm-0.7.0-published.json` — publication record (state published, integrity byte-matched).
- `docs/evidence/frontagent-release-progress.md` — release closure sprint + three-host rollout receipts.
- `28a04db4:docs/evidence/m5-final-qualification.md`, `28a04db4:docs/evidence/m6-sync-compatibility.md`, `28a04db4:docs/evidence/m6-p21-recovery.md`, `28a04db4:docs/evidence/m6-p21-http-rollback.md` — M5/M6/P21 evidence on the optimization branch (to be merged).
- `28a04db4:docs/history/plans/framework-team-handoff.md` — framework-optimization handoff (38 lines; prescribes the finish order used by this program).

## Verification commands (repository-discovered; extend as work proceeds)

~~~powershell
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
$env:P21_ENGINE = 'chrome'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --resilience
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --protocol --d1
$env:P21_ENGINE = 'webkit'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs
~~~

## Checkpoint log

- (append: date · HEAD · what landed · next executable task)

## Checkpoint log (append)
- 2026-12-25 · PR #93 merged as main `110e0ae4` (CI 14/14 on the tip). Owner approved all five actions: merge, three-host rollout of W1+M6, 0.8.0 minor (exact version/tag re-confirmed pre-publish), both module boundaries as accepted scope (recorded in DECISIONS), standing holds unchanged. Executing: boundaries/claim docs PR → sequential rollout (Study in USA → VPS → Frontbase Cloud, rollback points recorded) → 0.8.0 staging → owner version/tag confirmation → publication → registry verification → receipts PR.
- 2026-12-25 · **Study in USA DEPLOYED** (approval wave): version `5c4ee05f-5b1c-4508-99ca-2ce830dd5bf1` (v226) at 100 %, deployment `06c56a69` 07:59:33Z, staged from main `110e0ae4`'s CI build (artifact of run 51746172022, tree-identical deploy inputs; console 127 files incl. the M6 additions). Two pre-promotion refusals caught and fixed before promotion: the staged config lacked the live `global_fetch_strictly_public` flag (declared in the staged private copy, matching the live state exactly) and carried the shared config's D1/Hyperdrive bindings that Study live never had (stripped from the staged copy — the Cloud-episode carry made them unconditional; per-host live state is the source of truth). Compare: 23 bindings byte-identical, same flags/handlers/limits, only the script etag differs. Checks: /health 200, / 200, /sw.js 200, /api/auth/me 401, /api/setup/status 401, /admin 404 (designed). **Rollback point: version `fbc3b903-c2f0-4ef3-9155-dbeb7e945eae` (deployment `66fe8615-3ee6-4b42-8747-8f564b0cc67d`).** VPS deploy + Cloud console build in flight.
- 2026-12-25 · **Frontbase Cloud DEPLOYED**: version `25e93f64-1cef-42a7-adc0-1e62bd4a824f` (v81) at 100 %, deployment `8a09d254` 08:10:43Z (script `frontbase-cloud-staging` — the historical name serving app.frontbase.dev). Staged from main `110e0ae4`'s CI build with the Linux-rebuilt /admin console: 42/42 community bundles byte-identical with the CI console-dist (the tool's older name-embedding proxy is stale — the function now embeds only the entry name, which matches); admin entry `index-DLVspzwR` served. Compare: 17 bindings byte-identical (DB D1 + HYPERDRIVE carried; live compat flags `nodejs_compat` carried exactly — no flag flip), same handlers/limits. Checks: /admin 200 (new bundle), /health 200, / 302 → /admin, /api/auth/me 401, /api/setup/status 401, /sw.js 200. **Rollback point: version `ea8a3f52-3e96-4db9-891d-b1c727c60ea3`.** First VPS deploy attempt (action `cmy2pb26h00q807s4gz8g3o3v`) was killed at 08:06 when the MCP connection dropped; redeploy re-triggered.
- 2026-12-25 · **VPS (frontbase-selfhost) DEPLOYED**: panel action `cmy2pogoc000307pdhmmdbmg5` done 08:14:33Z (deploy of the PR #93 merge; the first attempt `cmy2pb26h00q807s4gz8g3o3v` was killed with the MCP connection drop and re-triggered). Anonymous checks: / 200 `X-Rendered-By: edge`, /api/auth/me 401, /api/setup/status 401, /sw.js 200, anonymous schedule command 401. **Rollback point: action `cmy1jm0bc00op07s44us8eeib`.** All three hosts now run the consolidation (M6 local-first + W1 reviewer question). Next: 0.8.0 staging and publication with the exact-version confirmation.
