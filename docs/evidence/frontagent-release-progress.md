# FrontAgent release completion — durable progress checkpoint

23 December 2026 · Branch `codex/frontagent-release-completion` · Third agent · **This file is the resume point.** It is updated and pushed after every meaningful step so that an interrupted session never loses its place. State labels keep these apart: *implemented*, *locally verified*, *independently benchmarked*, *CI verified*, *merged*, *deployed*, *live verified*, *npm published*, *clean public install verified*, *blocked or deferred*.

## Resume here

| Item | Value |
| --- | --- |
| Worktree | Sibling directory `../frontagent-release-completion` of the main checkout. The main checkout (branch `codex/wordpress-pilot`) carries about 430 lines of another session's uncommitted work and must not be touched. |
| Branch | `codex/frontagent-release-completion`, pushed to `origin`. Never force-push, rebase or reset it. |
| Recovery point | `f79d45b79b59f5a422def1b0e7bc18fa7717b24f` on `codex/frontagent-antigravity-recovery` is immutable. Its worktree under `.codex/worktrees/fa-rescue` was left untouched. |
| Original base | `a6f608a4938c253b5f093a6e34508dfbfb1f97f2`. At start this equalled `origin/main`; the recovery was 0 behind and 3 ahead. |
| Latest committed SHA | The commit that adds this revision of this file. |
| Feature freeze | Through Module 8D. Only completion of agreed capabilities, defect repair, reliability and acceptance gaps. |
| Owner approval still required | The exact npm version and dist-tag before publication; any hosted Vercel deployment while its hold stands; every open decision in [Owner decisions](#owner-decisions-needed). |

Next executable command and active experiments are in [Current state](#current-state).

## Environment (measured 23 December 2026)

- Windows 11 Home, Intel Core i7-1165G7, 8 logical CPUs, 15.8 GiB RAM, typically **4.0–5.0 GiB free** while unrelated desktop applications run. At least 2 GiB must stay free. Every heavy command therefore runs through a private serial runner that waits for headroom, samples free RAM every 500 ms, aborts a step when free RAM stays below 2.25–2.3 GiB and logs full output outside Git.
- Node `v26.7.0`, pnpm `10.15.1`, Deno `2.9.7`. CI uses Node 22 and no Node version manager is installed here, so local and CI results are recorded separately.
- Docker Desktop `26.1.4` with the WSL 2 engine. Its data disk was last written before this session, so images and a 20 GB build cache from earlier work exist. **Another session keeps a Supabase stack (`studygram-phase-b-staging`) running in the same engine; those containers were never touched.**
- Chrome: `%ProgramFiles%/Google/Chrome/Application/chrome.exe`. System drive had about 37 GiB free.
- Private scratch root, outside Git and outside the checkout: `%LOCALAPPDATA%/frontagent-release/` (`tools/` runner and stack helpers, `logs/`, `results/`, and one `item2-*/` directory per disposable Compose project holding its environment file, private state and results). Credentials, authenticator secrets and cookies stay there and are never committed.

### Model media (verified, no download needed)

All eight pinned assets from [the manifest](benchmarks/frontagent-f61/manifest.json) already existed under `%USERPROFILE%/.codex/visualizations/2026/12/03/01a23d25-1d89-7432-902d-e016fef4b47e/`. Each was re-hashed and matched the manifest byte size and SHA-256: `model_int8.onnx`, `tokenizer.json`, `LFM2.5-230M-Q4_K_M.gguf`, `LFM2.5-350M-Q4_K_M.gguf`, `LFM2.5-VL-450M-Q4_K_M.gguf`, `mmproj-LFM2.5-VL-450m-Q8_0.gguf` and `Qwen3.5-0.8B-Q4_K_M.gguf` in `sprint2k5/media/`, and `mmproj-F16.gguf`, stored one level up as `qwen35-08b-mmproj-F16.gguf`. Filenames were not trusted; only the digests were.

## Workstream status

| # | Workstream | State | Evidence |
| --- | --- | --- | --- |
| 0 | Recovery verification, reading, claim, checkpoint | **Locally verified** | This file |
| 1 | Scoped implementations (Modules 4, 5, 6, 8) | **Audited; repairs in progress** | [Verified findings](#workstream-1-independent-audit) |
| 2A | Benchmark preservation | **Re-verified offline at recovery; live rerun pending** (the exact-field validator changes, so the existing bank becomes a regression and a fresh bank is required) | [Benchmark directory](benchmarks/frontagent-f61/README.md) |
| 2B | Real elapsed-time Docker scheduling | **Harness repaired and extended; image build and live run pending** | [Scheduling harness notes](#workstream-2b-scheduling-harness) |
| 3 | Integrated regression across Modules 0–8 | Not started | — |
| 4 | Offline, cross-device, PostgreSQL and application checks | Not started | — |
| 5 | Security gates, CI, integration, merge | Not started | [Known failure](#remaining-failures) |
| 6 | Production deployment and live qualification | Not started | [Deployment caution](#standing-constraints-read-from-the-history-ledgers) |
| 7 | npm release preparation and deployment qualification | Not started | — |

## Completed work

### Recovery verification

- Both refs matched the work order; the worktree was created from the recovery ref; `git merge-base --is-ancestor f79d45b7 HEAD` passed; `origin/main...HEAD` was `0 3`.
- Mandatory documents were read. The three history ledgers were read in full by parallel analysts except the slices named under [Standing constraints](#standing-constraints-read-from-the-history-ledgers).
- The build regenerates the tracked `examples/cf-full/api/cms.mjs`. The committed copy predates the recovered console changes, so a fresh build differs from it by the new console asset hashes. A fresh `api/cms.mjs` equals `dist/vercel.mjs` byte for byte. The regenerated artifact is committed with the implementation on this branch.

### Baseline serial test run (23 December 2026, Windows, Node 26.7.0)

Nineteen steps ran one at a time through the runner. Minimum free RAM over the whole run was 3.68 GiB. Exact results are in [Exact results](#exact-results).

## Workstream 1 — independent audit

Four read-only auditors checked every claimed row of [the scoped-implementations document](frontagent-scoped-implementations.md) against the plan, the code and the test bodies; each was followed by an adversarial verifier that tried to refute its findings. Modules 4, 5 and 8 are complete; Module 6 is being repeated because its auditor was stopped by an API rate limit. All spot-checked `VERIFIED` labels held, and every Module 8 server file is byte-identical to main `a6f608a4` — the recovery changed only display code there.

Verified items now being repaired, test first:

| Module | Kind | Finding |
| --- | --- | --- |
| 8 | Correctness | The exact-field check rejected a correct reviewer reply that copied the assigned line with non-canonical spacing such as `Region : West`, although the field picker accepts that line. Roughly 18 of the 25 withheld benchmark answers come from it. |
| 8 | Operability | `tick()` logged a fixed warning without the schedule key or error name, and a persistent authority error left one schedule unable to transition or expire. Only the logging half is repaired. |
| 8 | Tests, display | No test proved scheduling fails closed without the Docker clock; the fixture missed several branches; comparison counts used untrimmed text; the “matching answers can still be wrong” note was missing beside results. |
| 4 | Correctness | A saved view kept stale display preferences after a rename elsewhere, and a “Save display” button could write the stale preferences back. The prose verifier also rejected correct replies whose one-letter label also occurs inside a connector word (“A has 9”). |
| 4 | Tests, docs | No test covered the new editors, the history wiring or the offline reopen with preferences; the path list in the evidence document omitted the unverified generic views path. |
| 5 | Correctness, parity | The graph compiler did not validate the `toolCalling` enum (the server did); the tool exception was editable in Visual loop but hidden in Steps when no tools were selected; keyboard users could not activate a node; two parity asymmetries were overstated as full parity. |
| 6 | Scope | The Tools-only guard chain (four-field read, zero-argument tool, pinned target, invalidation, 30 s and 120 s timers, no batching, rollback, stale-handle rejection) is real and genuinely unit-tested. The recovery also wired a **second production action, a Skills panel**, which the frozen plan does not approve (“Opening Tools is the only action”), without opt-in, documentation or a test of the real wiring. It is being taken back out so that Tools is again the only registered action; the generic registry stays so the owner can approve Skills later as a small reviewed change. |
| 6 | Correctness | The generalized `invokeAction` accepted any single true-valued result key where the original Tools path checked the exact key, and a null registry entry produced a raw `TypeError` instead of the canonical denial. Both are being tightened. |

A separate gap outside the modules: CI currently runs only three FrontAgent console test files, no agent-package tests and none of the Module 4–8 suites. The new regression tests only protect the release if CI runs them, so the pull request adds them to the `contracts` workflow.

## Workstream 2B — scheduling harness

The recovered [wall-clock harness](../../scripts/research/frontagent-runtimes/schedule-wallclock.mjs) had never run end to end. Reading it against the scheduler showed: it hard-coded a Postgres image the Compose file does not use; its crash-after-claim check expected `interrupted` about 50 seconds after a restart although production leaves a crashed claim `running` until its 60-second deadline; its “cancel in flight” check never confirmed the request had reached the model; it counted a request-path log line that the pinned `llama.cpp` image never writes (the server logs one `slot launch_slot_` line per inference task instead); its expiry exercise restarted the host only *after* `expires`, which passes with or without the `b1bc44e` fix; and it used two-slot schedules with no three-slot, cross-owner or visitor coverage.

The harness was repaired and extended. It keeps every original exercise and adds a three-slot schedule across three restarts, a genuine `next > expires` reproduction with the host running, cross-owner and visitor denials, database checks that clearing removes results and activity, per-slot receipts with due, claim and terminal times, and provider-task totals that must account for every dispatch. Scheduling properties are asserted strictly; whether the model returned the designed answer is recorded separately, because a model miss is not a scheduler failure. It has passed a syntax check only and **has not been executed yet**.

## Standing constraints read from the history ledgers

From a full-coverage read by eight analysts (line numbers refer to the ledgers on this branch before this session's claim entry). Not read by an analyst: release audit lines about 506–1851 and milestones lines 1–636; the newest milestone entries (1–14) were read directly. Treat anything there as unchecked.

- **Scope freeze through 8D** (decisions line 1). Completion of scoped Modules 4, 5, 6 and 8 only.
- **Hosted Vercel and Deno checks are paused** (audit line 1: “leave hosted Vercel and Deno checks paused”). Local Vercel qualification continues; hosted Vercel needs the owner.
- **Phase C consumer cutover, model training, video and multilingual expansion are deferred.** Production weights, reasoning, transfer and retry defaults stay unchanged.
- **No scheduling authority follows from an interactive handoff**; a durable claim consumes one slot even after a crash; textual agreement is never permission or truth (decisions lines 3 and 5).
- **Study in USA** stays on Workers Free; its domain cutover is on hold; the M5 crawl acceptance is narrow.
- **Frontbase Cloud**: payments remain disabled; no live Stripe or Google Ads action; cloud stages C–G are on hold.
- **npm**: the public registry was queried on 23 December 2026. All eleven packages have `latest` = `0.6.0` (published 13 December), `next` still points at the older `0.5.0`, published versions are `0.0.0-stage`, `0.3.0`, `0.4.0`, `0.5.0`, `0.6.0`, and nothing is deprecated except the retired `@frontbase-framework/app` (0.3.0). Version and tag need the owner's confirmation. Working recommendation: `0.7.0` on `latest`, leaving `next` as it is.
- **CF-22 is retired** as a planning umbrella and must not be restarted.
- **Rules for agents**: main changes only through approved pull requests; never force-push, rebase or reset; secrets never enter argv, commits or logs; generated `api/cms.mjs` is kept equal to the build; security, mutation and no-leak gates are never weakened; “memory-killed mutation chains must not be restarted” (audit line 326), so mutation runs are serial with headroom.
- **Browser harnesses need an idle machine**: `scripts/test-offline-workspace.mjs` refuses to start below 3,650 MiB free (Nano, Mini), 3,900 MiB (Vision) or 4,190 MiB (Qwen) and stops itself under 2,230 MiB. This host has 4.0–5.0 GiB free when idle, so browser runs must not overlap the Compose stack, image builds or other test suites.
- **Deployment baseline** (unauthenticated fingerprints taken on 23 December 2026): all three hosts answer `/health`, serve `/sw.js` (2,783 bytes), return 401 for `/api/auth/me`, `/api/setup/status` and an anonymous schedule command. Study in USA and the VPS serve the admin bundle `index-oLs5Jb7J-84012817111997.js` and Frontbase Cloud serves `/admin/` with `index-BrQk2dio-84012817111997.js` — exactly the build recorded for PR #86 (`bd9415d`), which is an ancestor of main. Every other recorded host build checked (`88fe95d8`, `12dc2e7e`, `2324c198`, `68c1d890`) is also in main. A rollout would therefore be a forward upgrade from a known revision, but the active revision of each host must be identified again immediately before deploying. The `test_mode: true` field in the health response is a hard-coded constant in the health contract, not an environment flag.

## Exact results

| Check | Command | Result |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | Pass, exit 0, 1,041 packages, 0 downloaded |
| Build | `pnpm -r --workspace-concurrency=1 build` | Pass, exit 0 |
| Check | `pnpm -r --workspace-concurrency=1 check` | Pass, exit 0 (run after the build) |
| Agent tests | `pnpm --filter @frontbase/agent test` | Pass |
| Harness parity | `node scripts/research/frontagent-runtimes/f61-parity.mjs` | Pass |
| Settings | `node scripts/research/frontagent-runtimes/settings.mjs` | Pass |
| Profiles | `node packages/backend/test/workspace-agent-profiles.mjs` | Pass |
| Models | `node packages/backend/test/workspace-models.mjs` | Pass |
| Background runs | `node packages/backend/test/workspace-run.mjs 20` | Pass |
| Two processes | `node packages/backend/test/workspace-run-processes.mjs` (SQLite) | Pass, 20 completions, 20 late answers suppressed, 1 producer loss, zero repeat sends |
| Child runs | `node scripts/research/frontagent-runtimes/child-runs.mjs fixture` | Pass |
| Schedules | `node packages/backend/test/review-schedules.mjs fixture` (SQLite) | Pass |
| Console | `vitest run WorkspaceView.test.tsx` | Pass, 82/82 |
| Console | `vitest run WorkspaceGraph.test.tsx` | Pass, 6/6 |
| Console | `vitest run screenCheck.test.ts` | Pass, 26/26 |
| Console | `vitest run WorkspaceHandoff.test.tsx` | Pass, 6/6 |
| Console | `vitest run WorkspaceLoopEditor.test.tsx` | Pass, 4/4 |
| Console | `vitest run WorkspaceTestPanel.test.tsx` | Pass, 4/4 |
| Console | `vitest run FrontAgentSettings.test.tsx` | **Fail, 6/7** — see [Remaining failures](#remaining-failures) |
| Console | `vitest run WorkspaceHistory.test.tsx` | Pass, 19/19 |
| View binder | `node scripts/research/frontagent-runtimes/view-bindings.mjs` | Pass, 100/100 |
| Module 4 parity | `node scripts/research/frontagent-runtimes/module4.mjs` | Pass |
| Docker target build | `pnpm build --target docker` on the host | Pass, 241 s |
| Console build, heap 1,536 MiB | `pnpm --filter @frontbase/console run build` with `NODE_OPTIONS=--max-old-space-size=1536` | Pass, 101 s, output hashes identical to the unbounded build |

## Remaining failures

- **`FrontAgentSettings.test.tsx` › “edits and reorders a legacy prompt with preview headings excluded from model input” timed out at 5,000 ms** (5,579 ms). The other six tests in the file take 0.5–3.7 s each. Not yet diagnosed; the timeout has not been changed.
- **The official Docker image build does not fit this host's memory budget as written.** Inside Docker the development dependency install exceeded 1.6 GiB and was killed, and the console build alone peaks at 2.1 GiB. An unguarded first attempt drove free RAM down to 1,894 MiB for a few seconds before the guard aborted it, and the host measurement run dipped to 2,196 MiB — both above or near the 2 GiB floor, but closer than intended. The remedy in use is a private copy of the official Dockerfile with one added line that bounds the V8 heap in the intermediate build stage (runtime stages do not inherit it), built inside a dedicated builder capped at about 2.1 GiB with one build step and one package build at a time. It has not been run yet.

### Incidents

- A shell mistake backgrounded a whole command chain including its `cd`, so a `pnpm build --target docker` ran for about five seconds in the **main checkout** instead of this worktree. It failed immediately with TypeScript argument errors. A scan found **zero files modified** there. Every command that writes now prints its branch first and no chain with `cd` is backgrounded.

## Decisions made inside the freeze (reversible, recorded for the owner)

1. The exact-field validator accepts a reviewer reply when it is exactly one complete original line of the approved text, that line's label equals the assigned field under the field picker's own label rule, and the derived value still equals the reference. It never substitutes, looks up or repairs an answer. The alternative is to tighten the field picker instead.
2. Scheduling qualification runs with directed reviewer personas for the long fixed schedules so that timing evidence does not depend on model accuracy; the four conditional cases keep the exact-field check.
3. The local qualification image is built from the official Dockerfile plus the one heap-bound line described above. The official build is still proven where it belongs: in CI and on the deployment host.
4. Module 6 ships Tools as the only registered disclosure action again, as the frozen plan states. The generic action registry and inspector hardening stay, so a later owner approval of the Skills panel is a small, reviewed change rather than a restoration.
5. New regression tests are placed where the repository's CI can run them: agent-package logic in a node test appended to that package's `test` script, console behaviour in the existing console suites, and the CI step list is extended to run the Module 4–8 suites.

## Owner decisions needed

1. The npm version and dist-tag for the eleven packages (recommendation above).
2. Whether the hosted Vercel deployment hold is lifted for the published-CLI qualification.
3. Module 6: whether the Skills panel may join Tools as a second reviewed disclosure action. It is being removed from the shipped UI because the frozen plan approves Tools only; the generic registry stays, so approving it later is a small reviewed change.
4. Module 4: keep source maps off for `ui-components` (smaller archive) or restore them and re-baseline; whether free model-authored tables need a source-integrity check (a new capability).
5. Module 8: whether one administrator's long generation may delay another's slot (tick fairness), and whether an authority error should revoke a schedule or leave it for the next tick.
6. Module 6: whether a Vision bank measured with four threads may be reported as a separately labelled result, or whether six threads stay the only qualified configuration (the frozen contract is being restored meanwhile).

## Current state

- **Active:** the Module 8 repair agent and the Module 6 audit. No Docker stack, build or inference is running.
- **Next executable commands**, in order: finish the Module 4, 5 and 6 repairs the same way; rebuild the workspace serially and regenerate `api/cms.mjs`; build the qualification image; start an isolated Compose project with fresh volumes; run the harness `smoke` phase; on a fresh stack run `setup`, `slot1`, `conditionals`, `interrupt`, `revoke`, `slot2`, `expiry`, `final`; then the benchmark regression and a fresh bank.
- **External prerequisites:** a signed-in Wrangler session and an isolated Workers AI binding for the remote part of Workstream 3; the owner's approval for publication and hosted Vercel.

## Safe cleanup and restart

- To restart this work: `git fetch origin`, re-create the worktree if the directory is gone, and re-read this file.
- Disposable Docker resources belong to Compose projects named `frontagent-item2-<8 hex>` and are removed with `docker compose -p <project> --env-file <private .env> -f docker-compose.yml down -v`. Never run that against any other project.
- A dedicated BuildKit builder named `fa-rc*` may exist; remove it with `docker buildx rm <name>` when no image build is running. Never prune Docker globally: another session's containers and images share the engine.
- `%LOCALAPPDATA%/frontagent-release/` was created by this work and holds only disposable private state and tooling. Delete it when the release is finished.
