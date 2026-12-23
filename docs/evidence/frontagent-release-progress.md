# FrontAgent release completion — durable progress checkpoint

23 December 2026 · Branch `codex/frontagent-release-completion` · Third agent · **This file is the resume point.** It is updated and pushed after every meaningful step so that an interrupted session never loses its place. State labels used below keep these apart: *implemented*, *locally verified*, *independently benchmarked*, *CI verified*, *merged*, *deployed*, *live verified*, *npm published*, *clean public install verified*, *blocked or deferred*.

## Resume here

| Item | Value |
| --- | --- |
| Worktree | Sibling directory `../frontagent-release-completion` of the main checkout. The main checkout (branch `codex/wordpress-pilot`) carries ~430 lines of another session's uncommitted work and was not touched. |
| Branch | `codex/frontagent-release-completion`. Push with `git push -u origin codex/frontagent-release-completion`. Never force-push, rebase or reset it. |
| Recovery point | `f79d45b79b59f5a422def1b0e7bc18fa7717b24f` on `codex/frontagent-antigravity-recovery` is immutable. Its existing worktree under `.codex/worktrees/fa-rescue` was left untouched. |
| Original base | `a6f608a4938c253b5f093a6e34508dfbfb1f97f2`. At start this equalled `origin/main`; the recovery was 0 behind and 3 ahead (`e51d7a20`, `14c39f8f`, `f79d45b7`). |
| Latest committed SHA | The commit that adds this file. Earlier: `f79d45b7`. |
| Feature freeze | Through Module 8D. Only completion of agreed capabilities, defect repair, reliability and acceptance gaps. |
| Owner approval still required | The exact npm version and dist-tag before publication. Any hosted Vercel deployment if its hold is still active. Expanded product scope. |

Next executable command, prerequisites and active experiments are at the bottom in [Current state](#current-state).

## Environment (measured at start, 23 December 2026)

- Windows 11 Home, Intel Core i7-1165G7, 8 logical CPUs, 15.8 GiB RAM with only **4.5–5.2 GiB free** while unrelated desktop applications were running. At least 2 GiB must stay free, so every heavy step runs serially and nothing else was stopped.
- Node `v26.7.0`, pnpm `10.15.1`. CI uses Node 22 and no Node version manager is installed here, so a difference between local and CI results must be resolved explicitly rather than assumed away.
- Docker Desktop client `26.1.4`; its Linux engine was **not running** at the start. The Docker data disk was last written on 23 December, so previously built images may be reusable; verify image IDs before use.
- Chrome: `%ProgramFiles%/Google/Chrome/Application/chrome.exe`.
- Disk: about 37 GiB free on the system drive.
- Private scratch root, outside Git and outside the checkout: `%LOCALAPPDATA%/frontagent-release/` (sub-directories `item2/` for the isolated Compose project's environment file, private state and results; `logs/`). Credentials, TOTP secrets and cookies stay there and are never committed.

### Model media (verified, no download needed)

All eight pinned assets from [the manifest](benchmarks/frontagent-f61/manifest.json) already existed under `%USERPROFILE%/.codex/visualizations/2026/12/03/01a23d25-1d89-7432-902d-e016fef4b47e/`. Each was re-hashed on 23 December and matched the manifest byte size and SHA-256: `model_int8.onnx`, `tokenizer.json`, `LFM2.5-230M-Q4_K_M.gguf`, `LFM2.5-350M-Q4_K_M.gguf`, `LFM2.5-VL-450M-Q4_K_M.gguf`, `mmproj-LFM2.5-VL-450m-Q8_0.gguf`, `Qwen3.5-0.8B-Q4_K_M.gguf` (in `sprint2k5/media/`) and `mmproj-F16.gguf` (stored there as `qwen35-08b-mmproj-F16.gguf`). Filenames were not trusted; only the digests were.

## Workstream status

| # | Workstream | State | Where the evidence is |
| --- | --- | --- | --- |
| 0 | Recovery verification, reading, claim, checkpoint | **Locally verified** | This file; [milestones](../history/MILESTONES.md) |
| 1 | Validate and finish scoped implementations (Modules 4, 5, 6, 8) | **In progress** — independent audit running | [Gap analysis under review](frontagent-scoped-implementations.md) |
| 2A | Benchmark preservation and verification | **Locally verified at recovery**; re-verification pending | [Benchmark directory](benchmarks/frontagent-f61/README.md) |
| 2B | Real elapsed-time Docker scheduling (post-`b1bc44e`) | **Not started** — first live experiment | To be recorded in [Linux qualification](frontagent-f61-linux-qualification.md#2-real-elapsed-time-on-docker-compose) or a successor section |
| 3 | Integrated regression across Modules 0–8 | Not started | — |
| 4 | Offline, cross-device, PostgreSQL and application checks | Not started | — |
| 5 | Security gates, CI, integration, merge | Not started | — |
| 6 | Production deployment and live qualification | Not started | — |
| 7 | npm release preparation and independent deployment qualification | Not started | — |

## Completed work

### Recovery verification (23 December 2026)

- `git fetch origin main codex/frontagent-antigravity-recovery`; both refs matched the work order (`origin/main` = `a6f608a4`, recovery = `f79d45b7`).
- Created the worktree and branch from the recovery ref. `git merge-base --is-ancestor f79d45b7 HEAD` passed; `git rev-list --left-right --count origin/main...HEAD` = `0 3`. Nothing from main needed reconciling.
- Read the mandatory documents. The three large history ledgers were read in full by eight parallel read-only analysts, each covering every line of its slice and quoting constraints with original line numbers; their digest is summarised in [Standing constraints](#standing-constraints-read-from-the-history-ledgers).
- `pnpm install --frozen-lockfile`: 1,041 packages, 1,037 reused from the local store, 0 downloaded, exit 0, clean status.
- `pnpm -r --workspace-concurrency=1 build`: exit 0.
- `pnpm -r --workspace-concurrency=1 check`: see [Exact results](#exact-results).
- Observation: the build regenerates the tracked `examples/cf-full/api/cms.mjs`. The copy committed by the recovery predates the recovered console changes, so the fresh build differs from it by the new console asset hashes. The fresh `api/cms.mjs` and `dist/vercel.mjs` were byte-identical (SHA-256 `dafad280…`). The regenerated artifact is committed together with the implementation changes on this branch, not left stale.

## Standing constraints read from the history ledgers

Filled in from the full-coverage ledger read. Until a constraint is listed here as lifted, treat it as in force.

- **Hosted Vercel and Deno checks are paused** (release audit, 21 December 2026: “leave hosted Vercel and Deno checks paused”). Local Vercel qualification continues; a hosted Vercel deployment needs the owner's approval.
- **Phase C consumer cutover is on hold.** No consumer-specific behaviour enters the framework.
- **Model training, video, multilingual expansion and new languages stay deferred.** Production weights, reasoning, transfer and retry defaults are unchanged.
- **CF-22 is retired** as a planning umbrella (owner decision, 22 October 2026).
- **npm**: the last recorded public state is `0.6.0` on `latest` for all eleven `@frontbase-framework` packages. The version and tag for this release need the owner's explicit confirmation before publication.
- **Release gates** in [the strategy](../history/PUBLIC-RELEASE-STRATEGY.md#release-gates) still apply: truth, security and recoverability cannot be waived.

## Exact results

| Check | Command | Result |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | Pass, exit 0 |
| Build | `pnpm -r --workspace-concurrency=1 build` | Pass, exit 0 |
| Check | `pnpm -r --workspace-concurrency=1 check` | Pass, exit 0 (run after the build; `check` needs built declarations) |

## Remaining failures

None recorded yet. Failed attempts will be kept here with their exact output rather than removed.

## Current state

- **Active experiment:** none.
- **Next executable command:** the serial baseline test run (agent package tests, then the focused console suites listed in the work order, one at a time), then start Docker Desktop for Workstream 2B.
- **External prerequisites:** Docker Desktop must be started for Workstream 2B; a signed-in Wrangler session and an isolated Workers AI binding are needed for the remote part of Workstream 3; npm publication needs the owner's version and tag approval.

## Safe cleanup and restart

- To restart this work: `git fetch origin`, then `git worktree add ../frontagent-release-completion codex/frontagent-release-completion` if the directory is gone, and re-read this file.
- Disposable Docker resources use the Compose project name recorded in the private results and are removed with `docker compose -p <project> --env-file <private .env> -f docker-compose.yml down -v`. Never run that against any other project, and never reuse production volumes, ports or credentials.
- `%LOCALAPPDATA%/frontagent-release/` was created by this work and holds only disposable private state. Delete it when the release is finished.
