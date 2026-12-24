# FrontAgent release completion — durable progress checkpoint

23 December 2026 · Branch `codex/frontagent-release-completion` · Third agent · **This file is the resume point.** It is updated and pushed after every meaningful step so that an interrupted session never loses its place. State labels keep these apart: *implemented*, *locally verified*, *independently benchmarked*, *CI verified*, *merged*, *deployed*, *live verified*, *npm published*, *clean public install verified*, *blocked or deferred*.

## Resume here

| Item | Value |
| --- | --- |
| Worktree | Sibling directory `../frontagent-release-completion` of the main checkout. The main checkout (branch `codex/wordpress-pilot`) carries about 430 lines of another session's uncommitted work and must not be touched. |
| Branch | `codex/frontagent-release-completion`, pushed to `origin`. Never force-push, rebase or reset it. |
| Recovery point | `f79d45b79b59f5a422def1b0e7bc18fa7717b24f` on `codex/frontagent-antigravity-recovery` is immutable. Its worktree under `.codex/worktrees/fa-rescue` was left untouched. |
| Original base | `a6f608a4938c253b5f093a6e34508dfbfb1f97f2`. At start this equalled `origin/main`; the recovery was 0 behind and 3 ahead. |
| Commits on this branch | In order: the claim and checkpoints; Module 5, 8, 4 and 6 repairs; benchmark tooling, bank 2 and both live runs; the scheduling harness, its unit tests and the six repairs its real runs exposed; the CI module suites; the memory-floor override; the Linux-built Vercel function; the elapsed-time receipt. `git log --oneline a6f608a4..HEAD` lists them.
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
| 1 | Scoped implementations (Modules 4, 5, 6, 8) | **Audited, repaired, locally verified and committed** for all four modules. The six live Chrome cases of Module 6 pass. | [Audit](#workstream-1-independent-audit) |
| 2A | Module 8 benchmark | **Preserved artifacts verified. Denial weakness fixed. Live regression on bank 1: 693/700 (99.0%). Independent run on the fresh bank 2: 616/700 by the scorer (88.0%), below the 95% target in five of seven categories; no wrong value delivered in 1,148 replies. Open acceptance gap.** | [Benchmark](#workstream-2a-module-8-benchmark) |
| 2B | Real elapsed-time Docker scheduling | **Locally verified on the production timer:** a complete 33-minute run, every assertion of the eight phases passed. | [The run](#workstream-2b-scheduling-harness) |
| 3 | Integrated regression across Modules 0–8 | **Locally verified without a browser** (23 steps, including live remote Workers AI in an isolated workspace and live Docker Qwen). In the browser: the 93-turn suite passes on Nano, Mini, Vision and Qwen; the view commands pass on Nano and Mini; the rest is running. | [Regression](#workstream-3-integrated-regression) |
| 4 | Offline, cross-device, PostgreSQL and application checks | **Locally verified** without a browser and for the four offline browser profiles, the published applications, interrupted installs and upgrades; two browser checks fail on files that are identical to main (explained). | [Offline](#workstream-4-offline-postgresql-and-application-checks) |
| 5 | Security gates, CI, integration, merge | **All 24 gate steps pass on this host. CI verified** (14 of 14 jobs on `24a5d018`). Draft pull request #88 is open; the merge follows. | [CI and merge facts](#ci-and-merge-facts) |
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
- **Fresh bank 2** ([case file](benchmarks/frontagent-f61/module8-cases-v2.json), [seed record](benchmarks/frontagent-f61/module8-cases-v2-seed20261223.sha256.json)): seed `20261223`, eleven new business-neutral domains, 700 unique cases, all 77 category-by-domain combinations, 100 non-canonical-spacing records, 218 distinct gold answers, and no record line, value or field label shared with bank 1. `casesSha256 50d6d287…`, `domainsSha256 8fc25a6e…`, file digest `1e1117c3…`. Frozen before the first inference on it. An earlier draft used only five of ten domains because the generator's index step skips every second domain when the count is even; that is why the bank has eleven.
- **Independent run on bank 2: 616/700 by the scorer (88.0%), below target.** Real Docker Qwen, same configuration, one run. Per category: 88, 89, 85, 86, 89, 94, 85 of 100. Counted from the records: 618 cases delivered exactly the gold values, 82 delivered nothing (81 withheld, 1 interrupted), none in part; every one of the 1,148 delivered replies equals the gold value; 0 false agreement or disagreement; 0 dispatch errors in 1,299 calls; 16 of 16 invalid approvals refused on their intended status. The two-case difference from the scorer is a defect of the generated bank (two records hold gold values of which one is a prefix of the other), not a wrong delivery; the cases were not relabelled.
- **Cause of the misses.** In 71 of the 82 missed cases the model wrote the requested label instead of its value. The misses concentrate in four fresh domains whose labels are concrete place or room nouns: harbor 42/64, observatory 43/63, clinic 49/64, lodge 52/63. Seven other domains passed 92–100%. The check withheld every such reply. The checks-off control on the same bank delivered 11 competing values in 39 cases.
- **This is an open acceptance gap.** The reviewer question is production text of the frozen harness. It was not reworded, because that would change model-facing text after every module's independent qualification was recorded, and bank 2 can no longer serve as unseen material. The remedy is an owner decision ([below](#owner-decisions-needed)). Bank 2 stays frozen as a second regression bank and its 82 withheld cases are permanent regressions. Details in [the Module 8 evidence](frontagent-module8.md#fresh-qualification-on-bank-2-23-december-2026).

## Workstream 2B — scheduling harness

The recovered [wall-clock harness](../../scripts/research/frontagent-runtimes/schedule-wallclock.mjs) had never run end to end. Reading it against the scheduler showed: it hard-coded a Postgres image the Compose file does not use; its crash-after-claim check expected `interrupted` about 50 seconds after a restart although production leaves a crashed claim `running` until its 60-second deadline; its “cancel in flight” check never confirmed the request had reached the model; it counted a request-path log line that the pinned `llama.cpp` image never writes (the server logs one `slot launch_slot_` line per inference task); its expiry exercise restarted the host only *after* `expires`, which passes with or without the `b1bc44e` fix; and it used two-slot schedules with no three-slot, cross-owner or visitor coverage.

The harness was repaired and extended. **It has not been executed against Docker.** Its pure parts are unit-tested: authenticator codes against the RFC 4648 and RFC 6238 vectors and an independent derivation, receipts, conditional states and the log-mark offset (`schedule-wallclock.test.mjs`, 7/7, also in CI). Its sign-in and enrolment flow was checked against the real account routes by reading them. It keeps every original exercise and adds a three-slot schedule across three restarts, a genuine `next > expires` reproduction with the host running, cross-owner and visitor denials, database checks that clearing removes results and activity, per-slot receipts, restart records and provider totals that must account for every dispatch. Scheduling properties are asserted strictly; whether the model returned the designed answer is recorded separately.

**Image build.** The official Dockerfile build does not fit this host as written. Measurements: inside Docker the development install exceeded 1.6 GiB and was killed; the console build peaks at 2.1 GiB (1.72 GiB with the V8 heap bounded to 1,536 MiB, byte-identical output; 1,024 MiB of heap runs out of memory); the whole package build peaks near 2 GiB and a 2 GiB builder cap killed it. The remedy is a private copy of the official Dockerfile with one added line that bounds the heap in the intermediate build stage (runtime stages do not inherit it), built inside a dedicated builder capped at 2,800 MiB with one build step and one package build at a time. The official build is still proven where it belongs, in CI and on the deployment host. The older local image `frontbase-npm-proof-3eccd0405a-cms` predates both Module 8D and the expiry fix and cannot be used.

**Image built (23 December 2026, 19:47Z).** `frontbase-cms:fa-rc1`, id `sha256:919623c2e8c6…`, 739,820,066 bytes, from the tree of `87b1d2e3`, Node 22.24.0, user `node`, command `node dist/node.mjs`, the image health check present and no `NODE_OPTIONS` in the runtime image. The successful build took 210 seconds with a measured peak of 2,044 MiB and a lowest free memory of 1,541 MiB. It started once free memory reached about 3.1 GiB (the earlier estimate of 3.9 GiB was too high).

**Smoke run on real Docker (23 December 2026, 19:57Z).** A disposable Compose project (`frontagent-item2-dc337ed1`: PostgreSQL, the application, the tools service and one model server; fresh volumes, random credentials, loopback port) came up healthy in 52 seconds. The model file inside the project's own volume matched the pinned digest, the context window was 4,096 and the configured six threads were the six observed. The harness approved one schedule and waited for its real due time: the slot fell due at 19:57:57.038Z, was claimed at 19:58:04.494Z (7.5 seconds late, inside the five-minute window) and the model returned the designed answer exactly. The stack was then removed with its volumes.

**Finding from the first smoke attempt.** The first stack refused authenticator setup with 404. The host offers administrator authenticator setup only when `FRONTBASE_PUBLIC_ORIGIN` is set (`worker.ts`: `createAdminMfa` is created only with a public origin). The self-host guide describes that variable as being for account links and origin checks; it does not say that administrator two-factor setup depends on it. A self-host installation that leaves it unset serves the administrator account page without any authenticator option. The private stack helper now sets it, as a production self-host installation does. This is recorded as a documentation observation, not changed in the frozen code.

**Defects the first real attempt exposed in the harness (repaired, `git log` for the commit).** It stopped in its first phase after 31 seconds:

- The setup asserted the *approval* response of one schedule for the state it has only after being paused. The approval correctly answers `ready`; the assertion now reads the pause response.
- The phases were ordered so that the step which must stop Frontbase before a due slot depended on three earlier phases finishing within about 30 seconds of slack. The order is now `setup, slot1, interrupt, revoke, conditionals, slot2, expiry, final` and the slot times are chosen for it: the two phases that count model tasks (`interrupt`, `revoke`) run while no fixed slot is due; the second slots of the three-slot and two-slot schedules fall while `conditionals` waits for a missed slot; the paused schedule's first slot and its whole window pass before it is resumed; its second slot falls due only after the host was restarted past the other schedule's expiry.
- Before the second attempt the request shapes of the `revoke` phase and the survival of a session across a Frontbase restart were rehearsed against the first, discarded stack with separate rehearsal accounts: a new published reviewer revision turned an approved schedule `revoked` with no result and no text; a password change with an authenticator code returned 200 and the old session 401; a session cookie still worked after `compose restart frontbase`.

**Second attempt (stopped after its first slot; harness repaired).** The harness treated a reviewer's wrong answer in a schedule *without* the exact-field check as a scheduler violation: one reviewer named the value of another field of the record (`Kyoto` for `Site`). Without that check a review delivers what the reviewer wrote, by design; the Module 8 evidence records the same for the checks-off control. The two-slot schedule now runs with the check on and the harness asserts that no competing value is delivered there. The three-slot, the expiry and the resumed schedules keep no check, so that their states depend only on the scheduler; their answers are recorded and the summary reports them separately with and without the check.

**Third attempt (first phase passed; harness repaired).** Three first slots were claimed 5.3, 5.7 (and A's within the window) seconds after their due times; PostgreSQL and Frontbase were restarted four seconds apart with the schedule, its results and its next slot intact. The next phase stopped at its first approval with 403: the server derives the routing tag from the login session, so that a new login invalidates in-flight selections, and the harness had reused the tags of the setup phase. Every sign-in now reads the tag of its own session. The two phases that had not run yet were then run on that discarded stack and passed:

- *Cancel while the model is generating:* claimed 20:55:34.509Z with one provider task running; cancelled 0.9 s later; final state `cancelled`, no result, no text; the provider recorded one launch, one cancellation and no release.
- *Crash after a durable claim:* Frontbase was stopped 1.2 s after the claim and healthy again 9.7 s later; the claim stayed `running` until its deadline and was marked `interrupted` 12.4 s after it; the slot stayed counted, no second task was started after the restart, no result and no text remained.
- *New published reviewer revision:* the approved schedule turned `revoked`, no result, no text, no dispatch.
- *Password change:* the old session was refused with 401; the schedule turned `revoked` 0.6 s after its due time; no dispatch.

Attempts 4 and 5 each went further and stopped on one more field read in the sixth phase (the server sends slot times as milliseconds, database rows as dates); both are repaired, and the phases they had not reached were rehearsed on their discarded stacks. The sixth attempt ran every phase to its end.

**Complete real elapsed-time run (23 December 2026, 22:28:20Z to 23:01:32Z, 33 minutes).** Receipt: [s2-wallclock-post-b1bc44e-20261223.json](benchmarks/frontagent-f61/s2-wallclock-post-b1bc44e-20261223.json), registered in [the manifest](benchmarks/frontagent-f61/manifest.json). A fresh disposable Compose project with fresh volumes, random credentials and a loopback port; the image built from `87b1d2e3`; the pinned model verified by digest; 4,096 tokens; six threads configured and six observed; the 128 MiB cache cap; the production 15-second host timer. No clock was advanced, no tick handler was called and no cadence was shortened.

| Exercise | Due (UTC) | Observed | Result |
| --- | --- | --- | --- |
| Three-slot schedule, no client open, exact-field check off | 22:30:03.666 · 22:45:03.666 · 23:00:03.666 | claimed +4.26 s · +8.18 s · +12.63 s | Real intervals of 903,920 ms and 904,442 ms; `completed`, three slots used; prompt text erased; three Frontbase restarts in between (with PostgreSQL, after a crash, after an expiry) |
| Two-slot schedule, exact-field check on | 22:31:03.666 · 22:46:03.666 | claimed +5.83 s · +9.48 s; both replies exact both times | Schedule, results and next slot intact after PostgreSQL and Frontbase were restarted between the slots; `completed`; text erased; clearing left no results and no activity |
| Host stopped across a slot, restarted after expiry | slot 2 due 22:49:33.666; expiry 22:54:33.666 | stopped 22:46:51.504; healthy again 22:54:40.526; `expired` 22:54:42.789 | The missed slot did not run and did not count (one slot used); the restarted timer expired it 9.1 s after the deadline; no catch-up burst; text and sentinel gone |
| Paused across a whole five-minute window | — | one slot recorded as missed; moved to the next interval; stale resume 409; fresh resume `ready`; cancel; clear | Nothing ran while paused; the refused control changed nothing; clearing left no results and no activity |
| Paused across slot 1, resumed before slot 2 | slot 2 due 22:56:03.666; expiry 23:01:03.666 | claimed +9.90 s; `ready` with one of two slots used, so the next slot (23:11:03.666) falls after expiry; `expired` 23:01:17.337 | With the host running and the next slot after the deadline, the schedule expired 13.7 s after it, on its own scan |
| Conditional policies (check on) | — | equal pair with finish-on-agreement `completed`; unequal pair with pause-on-difference `paused`; equal pair with pause-on-difference `ready`; unequal pair with finish-on-agreement `ready` | All four as designed, all eight replies exact |
| Cancel while the model is generating | claimed 22:35:23.392 | cancelled 22:35:24.070 | Final state `cancelled`; no result, no text; the provider recorded one launch, one cancellation and no release |
| Crash after a durable claim | claimed 22:36:09.442 | Frontbase stopped 1.3 s after the claim, healthy again 8.7 s later; `interrupted` 22:37:21.809 | The claim stayed `running` until its deadline and was marked interrupted 12.4 s after it; the slot stayed counted; no second task after the restart; no result, no text |
| New published reviewer revision | — | `revoked` | No dispatch, no result, no text |
| Password change (owner session) | due 22:39:17.419 | old session 401; `revoked` 22:39:20.890 | Revoked 3.5 s after the due time; no dispatch |
| Another administrator, with and without a schedule of their own | — | pause, resume, cancel and clear each 409 | The other schedule was unchanged and its text and version never appeared |
| Visitor | — | forged command 400; forged status 400; anonymous 401; an ordinary turn 200; a request in words for a schedule answered with text only | No schedule created, no claim, no dispatch beyond the two ordinary visitor turns |
| Provider tasks | — | 24 expected, 24 observed | Every model task was an approved dispatch |

**Model answers in that run.** Eleven claimed slots delivered seven exact answer sets. The four others come from the two schedules that run without the exact-field check by design of the exercise: in all three slots of the three-slot schedule the first reviewer wrote the value of the third field of the record (`Kyoto` for `Region: Tokyo`), and in the resumed schedule the reviewer wrote the value of the second field (`Byblos` for `Region: Beirut`). With the check on (six answer sets) nothing wrong was delivered. A review without the check therefore delivers a wrong value to its owner when the reviewer model is wrong; that is the behaviour the Module 8 checks-off control shows as well.

**About the receipt.** Every assertion of the eight phases passed. The run ended on its last statement, the harness summary, which counted each answer set as carrying a competing value because an empty list is truthy in JavaScript. That error is kept in the receipt, and the summary and the slot receipts in the manifest are recomputed from the recorded events by the corrected helper. The run was not repeated for that.

**Not covered by this run.** A physical second device, a hosted remote reviewer and real customer identities were not used; the accounts were disposable synthetic administrators.

## Workstream 3 — integrated regression

Every path used the same published profile (digest `53fc0708…`, which this branch leaves unchanged) and equivalent grants. Development host, 23 December 2026.

| Coverage | Check | Result |
| --- | --- | --- |
| 0A–0E | Harness parity (`f61-parity.mjs`: 600 record tasks, partial, rival, omission and selector checks; Module 4 paired counts; two passes with one authorized read), settings, agent profiles, models, 20 background runs, two processes | Pass |
| 1–2 | Host recovery (`f5-recovery.mjs --independent`): 100 host tasks × cancellation and revocation × three interruption windows | Pass |
| 3 | Route and validator guards (`f64-guards.mjs`, `f64-routing.mjs`), independent diagnostics | Pass |
| 4–6 | View binder 100/100, Module 4 parity | Pass |
| 4–6 | The 93-turn suite on each browser runtime: routing scores per category | Nano, Mini, Vision and Qwen: pass, every category 20/20 |
| 4–6 | View commands on each browser runtime (`FRONTAGENT_M4=views` and `plain`) | Nano and Mini: pass; Vision and Qwen: running |

Live paths:

| Path | Check | Result |
| --- | --- | --- |
| Remote Workers AI, isolated workspace | Hosted pilot: cancel after a text delta, oversized input blocked before generation, consumed and foreign continuation, revocation, login, policy change, rollback, Direct and provider failure | Pass |
| Remote Workers AI | Second opinion (handoff) and ordered recovery | 20/20 and 20/20 exact, 0 wrong, 20 and 40 sends |
| Docker Qwen | Hosted pilot | Pass |
| Docker Qwen | Second opinion and ordered recovery | 20/20 and 20/20 exact, 0 wrong |
| Docker Qwen | Reviewed child runs, interactive, pipe-separated records, permanent competing-field case | 17/20 pairs exact; **3 replies carried a competing value**. The Module 8 evidence records the same number for this bank. |
| Docker Qwen | Reviewed child runs, interactive, separate lines, fresh records | 19/20 pairs exact; 0 competing values |
| Docker Qwen | Scheduled reviews with the field check, blind | 20/20 exact, 0 withheld, 0 wrong |
| Docker Qwen | Scheduled reviews with the field check, unseen | 14/20 exact, 6 withheld, 0 wrong |

The three competing values belong to interactive child runs, where no field check exists; the check is a feature of scheduled reviews. They match the recorded behaviour and are listed under [known limitations](#owner-decisions-needed). The 1,200-case independent run through Workers AI was not started on purpose: it would draw on the Cloudflare account's shared allocation.

## Workstream 4 — offline, PostgreSQL and application checks

| Check | Result |
| --- | --- |
| `offline-recovery`, `offline-sync`, `offline-builder`, `record-connection` on SQLite | Pass (`offline-recovery` 700 of 700 across seven categories) |
| The same four on a disposable PostgreSQL 15 | Pass (`record-connection` 20/20 in each of three domains, zero wrong sources; isolation, revocation, renewal and deletion) |
| Model media test, workspace models | Pass |
| Air-gapped Docker host: application and model server on an internal network, read-only, no egress (`test-offline-docker.mjs --npm-base --integration-only`) | Pass: sign-in, model range request and a fresh 20/20 through the workspace agent |
| Real elapsed-time scheduling on Docker | Pass: see [the run](#workstream-2b-scheduling-harness) |
| Published application in a prepared browser: `test-frontagent-offline.mjs` (an evicted asset forces repair, an interrupted quota-limited upgrade keeps the last usable shell, mobile Chromium offline restart) | Pass |
| Published application: low-memory and independent mobile variants (failed visitor upgrade replaced nothing; a pending draft, a collection edit and a receipt survive) | Pass |
| Visitor model: interrupted installation; air-gapped profile with restart | Pass |
| Four browser profiles with external traffic blocked, visitor install (Nano, Mini, Vision, Qwen) | Pass |
| Four browser profiles reopened (Nano, Mini, Vision, Qwen) | Pass: no request left the profile and no network was used |
| First message without the offline installation, then the explicitly online Hub smoke | Hub smoke: pass (the first-message check is the second failure below) |
| Repair from a missing model and a corrupt tokenizer | Pass |
| Module 6 live cases, scored again by the separate scorer | Nano editor study: 20/20 in each of three categories, zero wrong sources; fresh layouts: 20/20 in each. Vision with the pinned-target control: layout 20/20 and competing 20/20 correct; for a missing target the control was not disclosed in 20 of 20, zero wrong sources. Vision without that control is diagnostic only: the model named a competing or missing control in 4 of 9 pilot probes and in 19 of 20 blind probes of missing targets. |

Two browser checks fail. The files they exercise are byte-identical to main, so whatever is wrong is not caused by this branch:

- `test-offline-workspace.mjs … --builder-sync` expects a window focus event on the pages list to raise the sign-in wall. Since `f0bc4f6e` (20 December 2026, in main) that recheck runs only in the builder route.
- `… --visitor --first-send` expects the decoder, encoder and tokenizer to have been requested when the first answer arrives. A probe with a copy of the script showed that only the decoder is requested, and that the other two are not requested within 45 seconds. That is the product as written: `prepareVisitor` in `packages/frontagent/src/visitor-offline.ts` returns before the router prefetch on a first send (“First-send and profiles without the clock grant still skip router prefetch”). The expectation of the script is stale.

One tool no longer applies. The F6 prompt replay (`f6-prompt.mjs`) sends a bare harness turn to the legacy conversation path; since F6.1 the unified turn policy answers it without calling the injected runner, so its assertion cannot hold. It is not part of CI.

## CI and merge facts

- A pull request triggers only the `contracts` workflow. The three fresh-deploy workflows (Vercel, Deno, Cloudflare) are manual dispatch only.
- The `vercel[bot]` deployment records on this repository stop on 3 November 2026; the many December merges produced none. Merging to `main` does not currently trigger a hosted Vercel deployment.
- `contracts` in full mode runs `plan`, `build`, `checks`, `api`, nine mutation shards and `contracts`. The post-merge run reuses the pull request's run only for a two-parent merge commit whose base, head and tree match and whose run succeeded within 24 hours, so the branch must be merged with a merge commit, not squashed or rebased.
- CI today runs none of the Module 4–8 suites and no agent-package tests. A drafted change adds them to the `checks` job (uncommitted until Module 6's new test file exists). The `--postgres` variants of the schedule tests start their own container from a locally cached image and are not added.
- `scripts/ci/vercel-snapshot.mjs` refuses a stale `examples/cf-full/api/cms.mjs`, so the artifact must be regenerated and committed before the pull request.
- **The first pull request CI run (`51429230385`) refused the artifact committed at `7b312656`.** It had been built on Windows and is byte-identical to the Windows build, but the neutral build that CI compares against is built on Linux and differs. The local snapshot check cannot see this. The replacement (`24a5d018`) was built from the committed tree in a Linux container with every package built, as CI does: 6,708,812 bytes, git blob `3b7317bf…`, against 6,708,815 bytes and `bad71890…` for the Windows copy. The two differ only where the function embeds the name of the administrator bundle, which the console build names differently on the two platforms: `index-B92OcLd9-51793657520569.js` on Linux against `index-XwuGSO7G-265775214814980.js` on Windows for the same source. The console build is therefore not byte-reproducible across platforms. This is recorded as an observation for the owner; the deployed artifacts come from the Linux build in CI.
- On this Windows host the local Vercel snapshot check now reports a difference between the committed function and a local build, for the reason above. CI is the authoritative check for it.
- Draft pull request: #88.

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
| Gates 3 to 18 (23 December, `87b1d2e3` for the source) | Vercel artifact snapshot, `git diff --check`, dependency guards, quality guard tests, CI script tests, agent tests, compat auth guard 4/4, compat security, compat tenant matrix 175/175, compat conformance `--gate --behavior --diagnostic-integrity --effects`, conformance fixture mutation 4/4, agent-memory mutation 114/114, schedule fixture on SQLite (22 s) and on a disposable PostgreSQL (193 s), closed scheduling mode, two-process PostgreSQL (20 completions, 20 late answers suppressed, 1 producer loss, 0 repeat sends) | All pass |
| Gates 19 to 24 (23 December) | Nine console FrontAgent suites, CI console subset, settings suite, console filters and services, host smoke, package sizes, backend suite (808 s) | Pass: 174/174, 56/56, 7/7, 88/88, pass, 11/11 within limits, pass |
| Live run on bank 2, checks on | `module8-independent.mjs run` with Docker Qwen, 6 threads configured and observed, 4,096 tokens, 128 MiB cache | **616/700 by the scorer (88.0%)**; 618 exact from the records; 82 withheld or interrupted; 1,148 delivered replies, all equal to the gold value; 0 false agreement or disagreement; 0 dispatch errors in 1,299 calls; 16 of 16 invalid approvals refused; p50 1,005 ms, p95 3,283 ms; lowest free 762 MiB |
| Checks-off control on bank 2 | same, `--unchecked` | 6/39 exact (15.4%), 11 competing values delivered, 4 false agreements, 10 case mismatches, 0 dispatch errors in 57 calls |
| Docker image build | private heap-bounded copy of the official Dockerfile, builder capped at 2,800 MiB | Pass: `frontbase-cms:fa-rc1`, 210 s, peak 2,044 MiB, lowest free 1,541 MiB |
| Scheduling smoke stack | `stack.mjs env`, `up`, `check`; harness phase `smoke` | Pass: 4 services healthy in 52 s; model digest, 4,096 context and 6 of 6 threads observed; slot claimed 7.5 s after its real due time; designed answer exact |

## Remaining failures

- **Open acceptance gap: exact-answer rate on unseen material.** With checks on, the reviewed child run delivered a correct exact answer for 88.0% of the supported cases of the fresh bank 2 and withheld the rest; five of seven categories are below the 95% target. Nothing wrong was delivered. The cause and the options are in [the benchmark section](#workstream-2a-module-8-benchmark).
- **Two browser checks fail on files that are identical to main.** `--builder-sync` expects a sign-in wall that since 20 December 2026 is raised only in the builder route; `--first-send` expected three model requests where one had been made when the first answer arrived. The files they exercise are byte-identical to main. See [Workstream 4](#workstream-4-offline-postgresql-and-application-checks).
- **One tool no longer applies:** the F6 prompt replay asserts on the legacy conversation path, which the unified turn policy replaced.
- **No check that this branch changed fails.** The one baseline failure, the `FrontAgentSettings.test.tsx` timeout, was investigated with a timed copy of the test and resolved (see below); the file passes 7/7.
- **Still running:** the view commands on Vision and Qwen, the discovery banks and the stamped independent Docker run.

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
7. **Module 8 acceptance gap on unseen material.** The fresh bank 2 passes 88.0% against a 95% target; the misses are withheld replies in which the model wrote the requested label instead of its value. Options, each a change to model-facing behaviour that needs a new fresh bank to measure: (a) reword the generated reviewer question, for example to ask for the text after `Label:`; (b) sample a withheld reply once more before the slot is consumed; (c) accept and publish the measured rate as a known limitation. Nothing was changed pending this decision.
8. Documentation observation: a self-host installation without `FRONTBASE_PUBLIC_ORIGIN` offers no administrator authenticator setup. Whether the self-host guide should say so, or the host should enable it without a public origin, is a product decision.
9. Known limitation, unchanged by this branch: an interactive reviewed child run has no field check, so on pipe-separated records a reviewer's answer can be another field's value (3 of 40 replies in the permanent holdout bank, as the Module 8 evidence records). Whether the field check should also exist for interactive child runs is a product decision.
10. Observations for the owner: the console build names its administrator bundle differently on Windows and Linux, so the Vercel function is not byte-reproducible across platforms; the weight route answers a missing model file with 502; two qualification scripts (`--builder-sync`, `--first-send` in `scripts/test-offline-workspace.mjs`) and the F6 prompt replay no longer match the product.

## Current state

- **Committed and pushed:** every repair of Modules 4, 5, 6 and 8; the scheduling harness and its unit tests; the benchmark tooling, both banks, the bank 1 regression, the bank 2 independent run and the complete elapsed-time run; the CI change; the memory-floor override; the Linux-built Vercel function.
- **Verified on the development host:** the 24 gate steps; real elapsed-time scheduling; the integrated regression without a browser; offline, PostgreSQL, the air-gapped Docker host and the four offline browser profiles; the Module 6 live cases; the 93-turn suite on four browser runtimes.
- **Still running on the development host:** the view commands on Vision and Qwen, the discovery banks and the stamped independent Docker run (queue files `steps-q2-rest.json` and `steps-q3-independent.json` beside the runner).
- **Pull request:** #88 is open against `main`; CI is green on `24a5d018`. The merge, the three-host rollout and the npm preparation follow and are recorded here as they happen.
- **Free memory on this host** swung between 0.5 and 6.3 GiB during the day; after the owner closed the browser it stayed near 6 GiB.

### Next executable commands

Run from the worktree. The runner is `%LOCALAPPDATA%/frontagent-release/tools/serial-run.mjs` and each list is beside it; every step waits for memory before it starts.

1. Remaining local queues: `node serial-run.mjs steps-q2-rest.json --continue-on-error`, then `node serial-run.mjs steps-q3-independent.json --continue-on-error`. The stamped independent runner resumes through `independent-loop.mjs`.
2. The two offline workspace checks that fail on older scripts (`--builder-sync`, `--first-send`): decide per check whether the script or the product is wrong before changing either.
3. Pull request: refresh the body, mark it ready, wait for `contracts` on the final commit, merge with a merge commit, verify the merged SHA.
4. Rollout, one host at a time, from the CI build of the merged commit: the VPS is deployed by its panel when `main` receives the merge; Study in USA and Frontbase Cloud receive a zero-traffic version that is compared with the active one first (`cf-release.mjs preflight` and `verify`), then 100 percent; `live-checks.mjs` after each host.
5. npm: `release-consumer.mjs --serial` on the final tree; publication only after the owner confirms the version and the tag.

## Safe cleanup and restart

- To restart this work: `git fetch origin`, re-create the worktree if the directory is gone, and re-read this file.
- Disposable Docker resources belong to Compose projects named `frontagent-item2-<8 hex>`, a PostgreSQL container named `frontagent-release-pg-<8 hex>`, and a BuildKit builder named `fa-rc2`. Remove them with the matching `stack.mjs down`, `disposable-pg.mjs down` and `docker buildx rm fa-rc2`. Never run those against any other project and never prune Docker globally.
- `%LOCALAPPDATA%/frontagent-release/` was created by this work and holds only disposable private state and tooling. Delete it when the release is finished.
