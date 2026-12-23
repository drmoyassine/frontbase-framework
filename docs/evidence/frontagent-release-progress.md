# FrontAgent release completion — durable progress checkpoint

23 December 2026 · Branch `codex/frontagent-release-completion` · Third agent · **This file is the resume point.** It is updated and pushed after every meaningful step so that an interrupted session never loses its place. State labels keep these apart: *implemented*, *locally verified*, *independently benchmarked*, *CI verified*, *merged*, *deployed*, *live verified*, *npm published*, *clean public install verified*, *blocked or deferred*.

## Resume here

| Item | Value |
| --- | --- |
| Worktree | Sibling directory `../frontagent-release-completion` of the main checkout. The main checkout (branch `codex/wordpress-pilot`) carries about 430 lines of another session's uncommitted work and must not be touched. |
| Branch | `codex/frontagent-release-completion`, pushed to `origin`. Never force-push, rebase or reset it. |
| Recovery point | `f79d45b79b59f5a422def1b0e7bc18fa7717b24f` on `codex/frontagent-antigravity-recovery` is immutable. Its worktree under `.codex/worktrees/fa-rescue` was left untouched. |
| Original base | `a6f608a4938c253b5f093a6e34508dfbfb1f97f2`. At start this equalled `origin/main`; the recovery was 0 behind and 3 ahead. |
| Commits on this branch so far | 22 before this revision: `b06acb77` claim and checkpoint · `d3a940b5` scheduling harness · `9f333a24`, `c0a7a0de`, `67cb38a4`, `5da7e9e6` checkpoints · `968ca3fb` Module 5 repairs · `38949bd5` Module 8 repairs · `2c3a34d7` benchmark tooling and bank 2 · `f2763564` scheduling harness unit tests · `e9defffd` Module 4 repairs · `8bd0d26e` settings suite timeout · `1f0e3351` Module 6 repairs · `79358fe3` scoped record · `21c1ebd9` CI module suites · `aa40e5db` memory-floor override · `99f9155a` browser harness reserve · `2f6b5f51` benchmark cleanup · `7b312656` regenerated Vercel artifact · `eac66354` live bank 1 regression. |
| Recovery diff to know about | The recovery commit `e51d7a20` also changed the file mode of `packages/compiler/bin/frontbase.mjs` from 100644 to 100755. That is the only mode change against the original base. It is benign (npm marks a package's own `bin` executable when it packs, and the Docker build stage excludes the file and lets the install set its permissions), and it is left as recovered rather than rewritten. |
| Feature freeze | Through Module 8D. Only completion of agreed capabilities, defect repair, reliability and acceptance gaps. |
| Owner approval still required | The exact npm version and dist-tag before publication; any hosted Vercel deployment while its hold stands; every open decision in [Owner decisions](#owner-decisions-needed). |

Next executable commands and active experiments are in [Current state](#current-state).

## Environment (measured 23 December 2026)

- **Memory floor: 768 MiB free, by owner instruction.** The brief asked for at least 2 GiB free. Late on 23 December 2026 the owner said “keep going, allow lower memory” after the host had fallen to 1.6–1.9 GiB free with none of this work running. Every step now keeps 768 MiB free and is killed within about two seconds below 868 MiB. The earlier 2 GiB threshold remains recorded below for the results measured under it.
- Every heavy command runs through a private serial runner (`%LOCALAPPDATA%/frontagent-release/tools/serial-run.mjs`) that holds a machine-wide lock, waits until the floor plus the step's expected peak is free, aborts a step within about two seconds if free RAM falls below the floor plus 100 MiB, and writes full logs outside Git. Free RAM is sampled once a minute into `results/host-ram.log`.
- Windows 11 Home, Intel Core i7-1165G7, 8 logical CPUs, 15.8 GiB RAM. Free memory was 5.0–5.2 GiB at the start of the session and fell to **1.6–2.7 GiB** by the afternoon while unrelated desktop applications ran (page file about 10 GiB allocated, under 0.5 GiB in use). Under the original 2 GiB rule only a few hundred MiB were available for this work.
- Node `v26.7.0`, pnpm `10.15.1`, Deno `2.9.7`. CI uses Node 22 and no Node version manager is installed here, so local and CI results are recorded separately.
- Docker Desktop `26.1.4` with the WSL 2 engine. **Another session keeps a Supabase stack (`studygram-phase-b-staging`) running in the same engine; those containers were never touched and Docker is never pruned globally.**
- Chrome: `%ProgramFiles%/Google/Chrome/Application/chrome.exe`.
- Private scratch root, outside Git and outside the checkout: `%LOCALAPPDATA%/frontagent-release/` (`tools/`, `logs/`, `results/`, `banks/`). Credentials, authenticator secrets and cookies stay there and are never committed.

### Memory a step needs

Free RAM needed to start is the 768 MiB floor plus the step's expected peak plus a margin of at least 450 MiB.

| Step | Expected peak | Free RAM needed to start |
| --- | --- | --- |
| Agent package build, type check, most fixtures | 0.3–0.5 GiB | about 1.2–1.4 GiB |
| Console test suites | 0.6–0.7 GiB | about 1.6 GiB |
| Backend suite, workspace type check | 0.9–1.1 GiB | about 2.0 GiB |
| Console Vite build (heap bounded to 1,536 MiB) | 1.75 GiB | about 2.7 GiB |
| Workspace build, host smoke | 1.8 GiB | about 2.7 GiB |
| Docker image build (builder capped at 2 GiB) | 2.0 GiB | about 3.1 GiB |
| Browser harness (`scripts/test-offline-workspace.mjs`) | — | 3.65 GiB (Nano, Mini), 3.9 GiB (Vision), 4.19 GiB (Qwen): the script refuses to start below this and stops itself under 2.23 GiB |

Several repository scripts carry their own guards written for the original 2 GiB rule (the live benchmark stops below 2,048 MiB; several Docker fixtures below 2,250 MiB). Where one of those has to run under the lower floor, it needs an explicit, recorded override; its default stays unchanged.

### Model media (verified, no download needed)

All eight pinned assets from [the manifest](benchmarks/frontagent-f61/manifest.json) already existed under `%USERPROFILE%/.codex/visualizations/2026/12/03/01a23d25-1d89-7432-902d-e016fef4b47e/`. Each was re-hashed and matched the manifest byte size and SHA-256. Filenames were not trusted; only the digests were.

## Workstream status

| # | Workstream | State | Evidence |
| --- | --- | --- | --- |
| 0 | Recovery verification, reading, claim, checkpoint | **Locally verified** | This file |
| 1 | Scoped implementations (Modules 4, 5, 6, 8) | **Audited, repaired, locally verified and committed** for all four modules. The live Chrome probes of Module 6 remain to be run. | [Audit](#workstream-1-independent-audit) |
| 2A | Module 8 benchmark | **Preserved artifacts verified. Denial weakness fixed. Fresh bank frozen. Live regression on bank 1: 693/700 (99.0%), zero competing values. Live run on bank 2 and the checks-off control: in progress.** | [Benchmark](#workstream-2a-module-8-benchmark) |
| 2B | Real elapsed-time Docker scheduling | **Harness repaired, extended and unit-tested. Image build in progress; live run not started.** | [Harness notes](#workstream-2b-scheduling-harness) |
| 3 | Integrated regression across Modules 0–8 | Scripted (21 steps); not started | — |
| 4 | Offline, cross-device, PostgreSQL and application checks | Scripted (19 steps) once a disposable PostgreSQL exists; not started | — |
| 5 | Security gates, CI, integration, merge | **CI change committed. Workspace build and type check pass; the committed Vercel artifact is regenerated. The remaining 23 gate steps are queued.** | [CI and merge facts](#ci-and-merge-facts) |
| 6 | Production deployment and live qualification | Not started; hosts fingerprinted | [Deployment baseline](#standing-constraints-read-from-the-history-ledgers) |
| 7 | npm release preparation and deployment qualification | Not started; registry state checked | [Owner decisions](#owner-decisions-needed) |

## Completed work

### Recovery verification

- Both refs matched the work order; the worktree was created from the recovery ref; `git merge-base --is-ancestor f79d45b7 HEAD` passed; `origin/main...HEAD` was `0 3`.
- The mandatory documents were read. The three history ledgers were read in full: by parallel analysts, and for the newest milestones entries directly.
- The build regenerates the tracked `examples/cf-full/api/cms.mjs`. The committed copy predates the recovered console changes. A fresh `api/cms.mjs` equals `dist/vercel.mjs` byte for byte. The regenerated artifact must be committed with the implementation; CI refuses a stale copy.

### Baseline serial test run (23 December 2026, Windows, Node 26.7.0)

Nineteen steps ran one at a time. Minimum free RAM over the whole run was 3.68 GiB. Eighteen passed; see [Remaining failures](#remaining-failures) for the one that did not.

## Workstream 1 — independent audit

Four read-only auditors checked every claimed row of [the scoped-implementations document](frontagent-scoped-implementations.md) against the plan, the code and the test bodies; each was followed by an adversarial verifier that tried to refute its findings. All four modules are complete. Every spot-checked `VERIFIED` label held, and every Module 8 server file was byte-identical to main `a6f608a4`.

| Module | Finding | State |
| --- | --- | --- |
| 8 | The exact-field check rejected a correct reviewer reply that copied the assigned line with non-canonical spacing such as `Region : West`, although the field picker accepts that line. Roughly 18 of the 25 withheld benchmark answers come from it. | **Repaired and committed** (`38949bd5`). The picker and the server share one label rule. A reply is label-stripped only when it is exactly one complete original line, its parsed label equals the assigned field and it is not another field's value; the value comes from the reply and must still equal the reference. |
| 8 | The scan loop logged a fixed warning without the schedule key or error name. | **Repaired and committed.** Only the logging half; whether an authority error should also revoke is an owner decision. |
| 8 | No test proved scheduling stays closed without the Docker clock; the fixture missed several branches; comparison counts used untrimmed text; the result-time warning was missing. | **Repaired and committed.** Fixture green on SQLite and a disposable PostgreSQL 15; closed-mode guard green; console suite 7/7. |
| 5 | The graph compiler did not validate the `toolCalling` enum; the tool exception was editable in Visual loop but hidden in Steps without tools; keyboard users could not activate a node; an invalid unrelated field blocked stage edits with a confusing message; parity was overstated. | **Repaired and committed** (`968ca3fb`). Graph suites 22/22, agent tests, settings round trips, harness parity and profile tests passed. One justified deviation: React Flow 11 emits no selection callback for controlled nodes, so keyboard selection uses its node-change event. |
| 4 | A saved view kept stale display preferences after a rename elsewhere, and a “Save display” button could write them back. The prose verifier rejected correct replies whose one-letter label also occurs inside a connector word (“A has 9”). No test covered the new editors, the history wiring or the offline reopen with preferences. The path list omitted the unverified generic views path. | **Repaired and committed** (`e9defffd`). View suite 89/89, history 19/19, agent package tests, binder, parity, settings and console type check pass on the final source. |
| 6 | The Tools-only guard chain is real and tested, but the recovery wired a **second production action, a Skills panel**, which the frozen plan does not approve (“Opening Tools is the only action”), without opt-in, documentation or a test of the real wiring. The generalized `invokeAction` accepted any single true-valued result key, and a null registry entry produced a raw `TypeError`. | **Repaired and committed** (`1f0e3351`). Tools is the only registered action; the generic registry is kept; both validator gaps are tightened. 37/37 across the two files, CI console subset 56/56. |

Two refinements were added by hand after the Module 4 agent finished; both are tested and committed with it:

- A Card or Metric value may break lines (through the JSON escape); every other control, bidi and line-separator character is rejected. Applying the title's check to values unchanged would have rejected legitimate multi-line Card text.
- The slow “maps only to existing builder entries” test now loads the builder palette in `beforeAll` instead of racing the unchanged 5 s limit inside the test.

Known limits left as documented, not fixed: with no tools selected the Visual loop still draws the branch handles, so `directWhen` can be set by dragging although its select is hidden (pre-existing); an invalid draft shows its error more than once in Visual loop; the console type check does not cover `src/components/agent`.

## Workstream 2A — Module 8 benchmark

- **Preserved artifacts.** All ten files in [the benchmark directory](benchmarks/frontagent-f61/README.md) match the manifest byte size and SHA-256. Bank 1 (700 cases, 16 denials) regenerates byte-for-byte: `casesSha256 df70aed2…`, file digest `7be1dc83…`.
- **Weakness found.** In the preserved denial receipt every one of the 16 refusals was HTTP 400: the harness built reviewer references from objects carrying an extra `instructions` key, so the strict schema refused them before each case's intended path ran. “16/16 blocked” was true but proved less than it claimed. The 675/700 live result is unaffected (its references were built correctly). The harness now sends only `id` and `revision` and asserts each denial's intended status (400 for input and schema refusals, 403 for authority, model, owner and routing-tag refusals). The corrected receipt has every denial on its intended path with zero dispatches.
- **Live regression on bank 1** after the validator repair (real Docker Qwen, 4,096 tokens, six threads requested and observed, 128 MiB cache cap, serial, 25 minutes): **693/700 full passes (99.0%)**, every category 97–100%, 7 supported answers withheld (down from 25), 0 competing values raw or delivered, 0 false agreement or disagreement, 0 dispatch errors in 1,300 calls. The 18 recovered answers are the non-canonical-spacing cases predicted by re-scoring. This is a regression on known inputs, not an independent estimate. Lowest free memory during the run: 1,431 MiB. Details in [the Module 8 evidence](frontagent-module8.md#live-regression-on-bank-1-after-the-validator-repair-23-december-2026).
- **Scorer.** It now recognises a copy of the assigned original line in any spacing the field picker accepts. It stays independent of the production parser.
- **Fresh bank 2** ([case file](benchmarks/frontagent-f61/module8-cases-v2.json), [seed record](benchmarks/frontagent-f61/module8-cases-v2-seed20261223.sha256.json)): seed `20261223`, eleven new business-neutral domains, 700 unique cases, all 77 category-by-domain combinations, 100 non-canonical-spacing records, 218 distinct gold answers, and no record line, value or field label shared with bank 1. `casesSha256 50d6d287…`, `domainsSha256 8fc25a6e…`, file digest `1e1117c3…`. Frozen before the first inference on it. An earlier draft used only five of ten domains because the generator's index step skips every second domain when the count is even; that is why the bank has eleven.
- **Still to run:** the live fresh run on bank 2, its score and a checks-off control (in progress).

## Workstream 2B — scheduling harness

The recovered [wall-clock harness](../../scripts/research/frontagent-runtimes/schedule-wallclock.mjs) had never run end to end. Reading it against the scheduler showed: it hard-coded a Postgres image the Compose file does not use; its crash-after-claim check expected `interrupted` about 50 seconds after a restart although production leaves a crashed claim `running` until its 60-second deadline; its “cancel in flight” check never confirmed the request had reached the model; it counted a request-path log line that the pinned `llama.cpp` image never writes (the server logs one `slot launch_slot_` line per inference task); its expiry exercise restarted the host only *after* `expires`, which passes with or without the `b1bc44e` fix; and it used two-slot schedules with no three-slot, cross-owner or visitor coverage.

The harness was repaired and extended. **It has not been executed against Docker.** Its pure parts are unit-tested: authenticator codes against the RFC 4648 and RFC 6238 vectors and an independent derivation, receipts, conditional states and the log-mark offset (`schedule-wallclock.test.mjs`, 7/7, also in CI). Its sign-in and enrolment flow was checked against the real account routes by reading them. It keeps every original exercise and adds a three-slot schedule across three restarts, a genuine `next > expires` reproduction with the host running, cross-owner and visitor denials, database checks that clearing removes results and activity, per-slot receipts, restart records and provider totals that must account for every dispatch. Scheduling properties are asserted strictly; whether the model returned the designed answer is recorded separately.

**Image build.** The official Dockerfile build does not fit this host as written. Measurements: inside Docker the development install exceeded 1.6 GiB and was killed; the console build peaks at 2.1 GiB (1.72 GiB with the V8 heap bounded to 1,536 MiB, byte-identical output; 1,024 MiB of heap runs out of memory); the whole package build peaks near 2 GiB and a 2 GiB builder cap killed it. The remedy is a private copy of the official Dockerfile with one added line that bounds the heap in the intermediate build stage (runtime stages do not inherit it), built inside a dedicated builder now capped at 2,800 MiB with one build step and one package build at a time. It needs about 3.9 GiB free to start. The install layers are cached; the second attempt is queued. The official build is still proven where it belongs, in CI and on the deployment host. The older local image `frontbase-npm-proof-3eccd0405a-cms` predates both Module 8D and the expiry fix and cannot be used.

## CI and merge facts

- A pull request triggers only the `contracts` workflow. The three fresh-deploy workflows (Vercel, Deno, Cloudflare) are manual dispatch only.
- The `vercel[bot]` deployment records on this repository stop on 3 November 2026; the many December merges produced none. Merging to `main` does not currently trigger a hosted Vercel deployment.
- `contracts` in full mode runs `plan`, `build`, `checks`, `api`, nine mutation shards and `contracts`. The post-merge run reuses the pull request's run only for a two-parent merge commit whose base, head and tree match and whose run succeeded within 24 hours, so the branch must be merged with a merge commit, not squashed or rebased.
- CI today runs none of the Module 4–8 suites and no agent-package tests. A drafted change adds them to the `checks` job (uncommitted until Module 6's new test file exists). The `--postgres` variants of the schedule tests start their own container from a locally cached image and are not added.
- `scripts/ci/vercel-snapshot.mjs` refuses a stale `examples/cf-full/api/cms.mjs`, so the artifact must be regenerated and committed before the pull request.

## Standing constraints read from the history ledgers

Line numbers refer to the ledgers on this branch before this session's claim entry.

- **Scope freeze through 8D** (decisions line 1). Completion of scoped Modules 4, 5, 6 and 8 only.
- **Hosted Vercel and Deno checks are paused** (audit line 1: “leave hosted Vercel and Deno checks paused”). Local Vercel qualification continues; hosted Vercel needs the owner.
- **Phase C consumer cutover, model training, video and multilingual expansion are deferred.** Production weights, reasoning, transfer and retry defaults stay unchanged.
- **No scheduling authority follows from an interactive handoff**; a durable claim consumes one slot even after a crash; textual agreement is never permission or truth (decisions lines 3 and 5).
- **Study in USA** stays on Workers Free; its domain cutover is on hold; the M5 crawl acceptance is narrow. A framework update to the Worker is separate from the domain cutover.
- **Frontbase Cloud**: payments remain disabled; no live Stripe or Google Ads action; cloud stages C–G are on hold.
- **npm**: the public registry was queried on 23 December 2026. All eleven packages have `latest` = `0.6.0` (published 13 December), `next` still points at the older `0.5.0`, and nothing is deprecated except the retired `@frontbase-framework/app` (0.3.0). Version and tag need the owner's confirmation. Working recommendation: `0.7.0` on `latest`, leaving `next` as it is.
- **CF-22 is retired** as a planning umbrella and must not be restarted.
- **Rules for agents**: main changes only through approved pull requests; never force-push, rebase or reset; secrets never enter argv, commits or logs; generated `api/cms.mjs` is kept equal to the build; security, mutation and no-leak gates are never weakened; “memory-killed mutation chains must not be restarted” (audit line 326), so mutation runs are serial with headroom; no paid resource, plan upgrade or AI spend.
- **Deployment baseline** (unauthenticated fingerprints, 23 December 2026): all three hosts answer `/health`, serve `/sw.js` (2,783 bytes), return 401 for `/api/auth/me`, `/api/setup/status` and an anonymous schedule command. Study in USA and the VPS serve the admin bundle `index-oLs5Jb7J-84012817111997.js` and Frontbase Cloud serves `/admin/` with `index-BrQk2dio-84012817111997.js` — exactly the build recorded for PR #86 (`bd9415d`), which is an ancestor of main. Every other recorded host build checked (`88fe95d8`, `12dc2e7e`, `2324c198`, `68c1d890`) is also in main. A rollout would be a forward upgrade from a known revision, but the active revision of each host must be identified again immediately before deploying. The `test_mode: true` field in the health response is a hard-coded constant in the health contract, not an environment flag.

## Exact results

| Check | Command | Result |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | Pass, exit 0, 1,041 packages, 0 downloaded |
| Build | `pnpm -r --workspace-concurrency=1 build` | Pass, exit 0 |
| Check | `pnpm -r --workspace-concurrency=1 check` | Pass, exit 0 (run after the build) |
| Agent tests | `pnpm --filter @frontbase/agent test` | Pass (baseline, and again after the Module 4 and Module 5 changes) |
| Harness parity | `node scripts/research/frontagent-runtimes/f61-parity.mjs` | Pass |
| Settings | `node scripts/research/frontagent-runtimes/settings.mjs` | Pass (baseline; with `FRONTAGENT_M41=1` after Module 5) |
| Profiles | `node packages/backend/test/workspace-agent-profiles.mjs` | Pass |
| Models | `node packages/backend/test/workspace-models.mjs` | Pass (baseline) |
| Background runs | `node packages/backend/test/workspace-run.mjs 20` | Pass (baseline) |
| Two processes | `node packages/backend/test/workspace-run-processes.mjs` (SQLite) | Pass, baseline: 20 completions, 20 late answers suppressed, 1 producer loss, zero repeat sends |
| Child runs | `node scripts/research/frontagent-runtimes/child-runs.mjs fixture` | Pass (baseline) |
| Schedules | `node packages/backend/test/review-schedules.mjs fixture` (SQLite) | Pass, baseline and after Module 8 (54 s, with the new cases) |
| Schedules | `node packages/backend/test/review-schedules.mjs fixture --postgres` | Pass after Module 8, 215 s, disposable PostgreSQL 15 |
| Closed mode | `node packages/backend/test/workspace-schedule-closed.mjs` | Pass after Module 8 |
| Console | `vitest run WorkspaceView.test.tsx` | Pass 82/82 (baseline); pass 88/88 after Module 4, before the two hand refinements |
| Console | `vitest run WorkspaceHistory.test.tsx` | Pass 19/19 |
| Console | `vitest run WorkspaceGraph.test.tsx` and three graph files | Pass 22/22 after Module 5 |
| Console | `vitest run WorkspaceHandoff.test.tsx` | Pass 7/7 after Module 8 |
| Console | `vitest run screenCheck.test.ts` | Pass 26/26 (baseline) |
| Console | `vitest run WorkspaceLoopEditor.test.tsx` | Pass 4/4 (baseline) |
| Console | `vitest run WorkspaceTestPanel.test.tsx` | Pass 4/4 (baseline) |
| Console | `vitest run FrontAgentSettings.test.tsx` | Fail 6/7 at baseline (one test over 5 s on a loaded host); **pass 7/7** after `8bd0d26e` |
| View binder | `node scripts/research/frontagent-runtimes/view-bindings.mjs` | Pass, 100/100 |
| Module 4 parity | `node scripts/research/frontagent-runtimes/module4.mjs` | Pass |
| Package sizes | `node scripts/quality/package-sizes.mjs` | Pass after Module 4 |
| Console type check | `pnpm --filter @frontbase/console check` | Pass after Modules 4, 5 and 8 |
| Docker target build | `pnpm build --target docker` on the host | Pass, 241 s, peak process 2,100 MiB |
| Console build, heap 1,536 MiB | `pnpm --filter @frontbase/console run build` with `NODE_OPTIONS=--max-old-space-size=1536` | Pass, 101 s, peak process 1,719 MiB, output hashes identical |
| Benchmark artifacts | SHA-256 against the manifest | 10 of 10 match |
| Bank 1 regeneration | `module8-independent.mjs generate --seed 20261222 …` | Identical to the recorded digest |
| Benchmark harness unit tests | `schedule-wallclock.test.mjs`, `memory-floor.test.mjs` | Pass 7/7 and 5/5 |
| Module 6 suites | `screenCheck.test.ts`, `ScreenCheckControl.test.tsx` | Pass 37/37; CI console subset 56/56 |
| Module 4 suites on the final source | `WorkspaceView.test.tsx`, `WorkspaceHistory.test.tsx`, agent package tests, binder, parity, settings, console type check | All pass (view 89/89, history 19/19) |
| Denial receipt, corrected | `module8-independent.mjs run --denials --fixture` | Pass: 16 of 16 on their intended paths, 0 dispatches |
| Stored outputs re-scored | `module8-independent.mjs score` on the preserved bank 1 results | Every outcome unchanged: 675/700; 18 of the 25 withheld were non-canonical spacing |
| Live bank 1 regression | `module8-independent.mjs run` with Docker Qwen, 6 threads, 4,096 tokens | **693/700 (99.0%)**, 0 competing values, 0 dispatch errors in 1,300 calls, 7 withheld |
| Workspace build | `pnpm -r --workspace-concurrency=1 build` | Pass, 329 s, minimum free 2,161 MiB |
| Workspace check | `pnpm -r --workspace-concurrency=1 check` | Pass, 91 s |
| Vercel snapshot | `node scripts/ci/vercel-snapshot.mjs` | Pass on the committed tree (`7b312656`) |
| Console build, heap 1,024 MiB | `pnpm --filter @frontbase/console run build` | Fail: JavaScript heap exhausted; 1,536 MiB is the minimum that works |

## Remaining failures

- **One gate step failed on its first run and has been repaired; its rerun is queued.** Gate 19 (nine console FrontAgent suites) failed 1 file of 9 with 85 tests passed and 89 skipped: in `WorkspaceView.test.tsx` the one-time load of the large builder palette in `beforeAll` passed the 10 s hook default while the host had 1.1 GiB free. That hook is a module load, not a test of behaviour, so it now carries a wide limit of its own with the measurement beside it; every test keeps the default limit. The file had passed 89/89 in the earlier, unloaded runs. The other eight files passed in the same run.
- **Gates passed so far (23 December, Windows, Node 26.7.0, final source):** Vercel snapshot, dependency guards, quality guard tests, CI script tests, agent tests, compat auth guard, compat security, compat tenant matrix, compat conformance (`--gate --behavior --diagnostic-integrity --effects`), conformance fixture mutation, agent-memory mutation, schedule fixture on SQLite and on a disposable PostgreSQL, closed scheduling mode, two-process PostgreSQL, CI console subset 56/56, settings suite 7/7, console filters and services 88/88, host smoke, package sizes. Per-step numbers are in the private runner summaries and are copied into the table below once the last steps finish.
- **Not yet run:** the rest of the live run on bank 2 (381 of 700 stored) and its checks-off control, the Docker image build, the real elapsed-time scheduling run, and Workstreams 3, 4, 6 and 7.

### Investigated: the settings suite timeout

`FrontAgentSettings.test.tsx` › “edits and reorders a legacy prompt…” timed out at the 5 s default on a loaded host. Before changing anything, a temporary instrumented copy of the test measured where its time goes:

| Part of the test | Time |
| --- | --- |
| First render and lazy-loading the sections editor | about 1.1 s |
| Adding the first custom-instructions section | about 0.4 s |
| Adding the second section | about 0.8 s and 0.6 s |
| Loading and rendering the preview | about 0.7 s |
| Switching back to the sections editor | about 0.7 s |

The cost is real editor work in the test DOM: each prompt section creates its own ProseMirror editor. No file under test changed on this branch (`FrontAgentSettings`, `WorkspacePromptEditor`, `PromptSectionsEditor`, `PromptRichText` and the test itself), so it is not a regression. With the limit lifted the test takes 9.4 s on this host; the other two tests that open the sections editor take 3.8–5.2 s. The lazily loaded editor modules are now loaded once in `beforeAll`, and this one file has a 15 s timeout with the measurements beside it (`8bd0d26e`). The default timeout of every other test is unchanged, and the file is not part of CI.

### Incidents

- A shell mistake backgrounded a whole command chain including its `cd`, so a `pnpm build --target docker` ran for about five seconds in the **main checkout** instead of this worktree. It failed immediately with TypeScript argument errors. A scan found **zero files modified** there. Every command that writes now prints its branch first and no chain with `cd` is backgrounded.
- **The 2 GiB floor was crossed three times for short periods** while four repair agents overlapped: 1,998, 1,941 and 1,789 MiB free. The guard then reacted only after eight seconds and some steps had no guard at all. It now reacts within about two seconds, every step has one, a step needs at least 450–900 MiB of headroom above the floor before it starts, and no more than one agent runs steps at a time. No other application was stopped.
- An unguarded first image build drove free RAM to 1,894 MiB before the guard aborted it; a host measurement run dipped to 2,196 MiB.
- The runner briefly took its lock *before* waiting for memory, so one waiting step blocked all others for twenty minutes. Memory is now awaited before the lock.
- **All background jobs were ended at once at 18:42Z** by the desktop session's own memory-pressure cleaner while the host was critically low and the session looked idle: six jobs stopped, among them the bank 2 run at 381 of 700 cases. The 381 stored results were checked line by line (381 valid records, 381 distinct cases, no truncated line) and the run resumes from them. The session now stays active in the foreground while jobs run.
- **Two model servers ran at the same time for about a minute.** The aborted bank 2 run left its server container running (about 1.3 GiB). The next step started a second one, and free memory fell to **531 MiB** — below the 768 MiB floor for under two seconds — before the guard ended that step. The orphan was stopped by hand; no container of the other session was touched. The private runner now records the containers a step's image had before the step and stops only those that appeared during it, also after a timeout or a memory abort, and recovers the same way after the runner itself is killed. It never stops a container that was already running and never one named `supabase_*`.

## Decisions made inside the freeze (reversible, recorded for the owner)

1. The exact-field validator accepts a reviewer reply when it is exactly one complete original line of the approved text, that line's label equals the assigned field under the field picker's own rule, and the derived value still equals the reference. It never substitutes, looks up or repairs an answer. The alternative is to tighten the field picker instead.
2. Scheduling qualification runs with directed reviewer personas for the long fixed schedules so that timing evidence does not depend on model accuracy; the four conditional cases keep the exact-field check.
3. The local qualification image is built from the official Dockerfile plus the one heap-bound line. The official build is still proven in CI and on the deployment host.
4. Module 6 ships Tools as the only registered disclosure action again, as the frozen plan states. The generic action registry and inspector hardening stay, so a later owner approval of the Skills panel is a small, reviewed change.
5. New regression tests are placed where CI can run them: agent-package logic in a node test appended to that package's `test` script, console behaviour in the console suites, and the CI step list is extended to run the Module 4–8 suites.
6. A Card or Metric value may break lines; every other control and bidi character in a value is rejected.

## Owner decisions needed

1. The npm version and dist-tag for the eleven packages (recommendation above).
2. Whether the hosted Vercel deployment hold is lifted for the published-CLI qualification.
3. Module 6: whether the Skills panel may join Tools as a second reviewed disclosure action. It is being removed from the shipped UI because the frozen plan approves Tools only.
4. Module 4: keep source maps off for `ui-components` (smaller archive) or restore them and re-baseline; whether free model-authored tables need a source-integrity check (a new capability).
5. Module 8: whether one administrator's long generation may delay another's slot (tick fairness), and whether an authority error should revoke a schedule or leave it for the next tick.
6. Module 6: whether a Vision bank measured with four threads may be reported as a separately labelled result, or whether six threads stay the only qualified configuration (the frozen contract is being restored meanwhile).

## Current state

- **Committed and pushed:** every repair of Modules 4, 5, 6 and 8; the scheduling harness and its unit tests; the benchmark tooling, bank 2 and the live bank 1 regression; the CI change; the memory-floor override; the regenerated Vercel artifact; the gate 19 hook repair and this revision.
- **Running or queued behind the shared lock** (each waits for the memory it needs): the last gate step (backend suite); the bank 2 remainder with its score and the checks-off control; the rerun of gate 19; the Docker image build (starts once about 3.1 GiB are free; the builder is capped at 2,800 MiB and the measured peak of the heap-bounded package build is near 2 GiB).
- **Not started:** the real elapsed-time scheduling run; Workstreams 3, 4, 6 and 7.
- **Free memory on this host** swings between about 0.8 and 4.5 GiB with other applications in active use, so heavy steps start only in windows.

### Next executable commands

Run from the worktree. The runner is `%LOCALAPPDATA%/frontagent-release/tools/serial-run.mjs` and each list is beside it; every step waits for memory before it starts.

1. Read the outputs of the three queued jobs: `results/m8-v2-checked-score.json` and `results/m8-v2-unchecked-score.json` (bank 2 and its control), the gate summaries `summary-steps-gates-rest-*.json`, and the image build `img-build-cms.log`. Publish the bank 2 results into the benchmark directory and the evidence, as was done for bank 1.
2. If the image is still missing: `node serial-run.mjs steps-image.json` (needs about 3.9 GiB free; the builder `fa-rc2` keeps its cache).
3. `node serial-run.mjs steps-ws2b.json`: the smoke stack and the harness `smoke` phase. Fix anything it exposes, tear the smoke stack down, then create a fresh stack with `stack.mjs env` in a new private directory, `up`, `check`, and run the eight real phases in one locked step with `run-schedule-phases.mjs <dir> results.json setup slot1 conditionals interrupt revoke slot2 expiry final` (about 33 minutes, nothing else heavy running).
4. Start a disposable PostgreSQL with `disposable-pg.mjs up <dir>`, generate the list with `make-ws4-steps.mjs`, stop it afterwards with `down`.
5. `node serial-run.mjs steps-ws3.json`: the integrated regression. The remote steps use the isolated Workers AI proxy configuration in `%LOCALAPPDATA%/frontagent-release/private/`.
6. `node serial-run.mjs steps-ws4.json`: offline, PostgreSQL and application checks.
7. Push, open the pull request, follow CI, merge with a merge commit, then the three-host rollout and the npm preparation.

## Safe cleanup and restart

- To restart this work: `git fetch origin`, re-create the worktree if the directory is gone, and re-read this file.
- Disposable Docker resources belong to Compose projects named `frontagent-item2-<8 hex>`, a PostgreSQL container named `frontagent-release-pg-<8 hex>`, and a BuildKit builder named `fa-rc2`. Remove them with the matching `stack.mjs down`, `disposable-pg.mjs down` and `docker buildx rm fa-rc2`. Never run those against any other project and never prune Docker globally.
- `%LOCALAPPDATA%/frontagent-release/` was created by this work and holds only disposable private state and tooling. Delete it when the release is finished.
