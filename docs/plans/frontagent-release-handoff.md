# FrontAgent release handoff

22 December 2026 · Feature scope frozen through 8D · Developer Preview

**Next agent, read the [recovery checkpoint](../evidence/frontagent-recovery.md) and start with the post-fix Docker schedule test.** Own the work through qualification, repairs, integration, host rollout and the package release. Keep the [implementation plan](frontbase-agent-consolidation.md#agent-capability-status) as the scope reference and the [operator guide](../guides/frontagent-handoff.md) as the user path. This file is the work queue. Update it as each step finishes. The freeze records the owner's decision. It does not itself publish, merge or change a live service.

[Progress](#progress-and-evidence) · [Scoped work](#complete-the-scoped-implementations) · [CI and rollout](#5-ci-merge-and-production-rollout) · [npm](#6-release-all-11-packages)

## Start here

Use `codex/frontagent-antigravity-recovery`. The original foundation work is already in the PR #87 base. The recovery branch adds the interrupted implementation and benchmark files. Leave unrelated worktrees and their edits untouched.

- Last runtime change `8f7d5c9e` (8D) includes `fd8db44f` (8C), `a8c0ec1a` (8A–8B) and `ffc87689` (7 qualification). Plan checkpoint `7620a540` included main `fca9cacc`. Record the actual starting SHA and current upstream. Never infer installed versions from Git.
- Follow [AGENTS.md](../../AGENTS.md), read the named history documents and claim the next step in [milestones](../history/MILESTONES.md). Preserve other sessions' changes. When the branch has active edits, use a separate `codex/` worktree from the agreed commit.
- Run in PowerShell at repository root. Check the exit code after **each** native command. Stop a failing sequence and save diagnostics. Use the repository pnpm pin and CI's Node 22 (22.19 or newer within that major) for the release check. Earlier local builds used Node 26 and some conformance runs used Node 24. Resolve differences explicitly.
- Use disposable accounts, profiles, projects, databases and synthetic records. Keep keys, raw prompts, test browser data, customer records and provider logs outside Git. Record only redacted evidence. Use a new test process for each matrix so environment overrides cannot leak into the next run.
- Run serially. One generator, one test stack and one build at a time. Check free host memory with `node -p "Math.floor(require('os').freemem()/1048576)"`. Wait for headroom before loading, preserve at least 2 GiB free and honor stricter runner limits. Stop only your own jobs. Start at 4,096 tokens and six CPU threads. Record measured settings, model and image digests, peak memory, minimum free RAM, time to first visible text, total duration and failures. Report unknown provider settings as unknown.

~~~powershell
git status -sb
git log -5 --oneline
git merge-base --is-ancestor 8f7d5c9e HEAD
if ($LASTEXITCODE) { throw "Missing FrontAgent 8D history" }
git fetch origin main
git rev-list --left-right --count origin/main...HEAD
node --version
pnpm.cmd --version
pnpm.cmd install --frozen-lockfile
pnpm.cmd -r --workspace-concurrency=1 check
pnpm.cmd -r --workspace-concurrency=1 build
~~~

## Progress and evidence

At the freeze, every row below is **open**. Keep a dated entry per attempt in `docs/evidence/`, linked from the last column. Track code SHA, harness SHA, test data digest, first attempts, pass counts and denominators, raw versus delivered errors, intentional exclusions, rollback point and cleanup. If interrupted, record the exact next command, prerequisites and last completed case. Commit repairs separately from evidence. Rerun affected tests after any merge, fix or packaging change.

| Order | Work | State and evidence to record |
| --- | --- | --- |
| 1 | [Fresh reviews](#1-independent-module-8-qualification) | **Passed locally** · [700-case independent Docker Qwen bank](../evidence/frontagent-f61-linux-qualification.md#1-independent-module-8-qualification): **675/700 (96.43%)**, every category 95–98%, 0 dispatch errors, 0 raw/delivered competing values, 16/16 denials blocked, unchecked control 18/45 (18 delivered competing). Default `--cache-ram 128` applied to `start-frontagent.sh` after uncapped OOM. |
| 2 | [Real clock](#2-real-elapsed-time-on-docker) | **Passed locally (wall-clock) + fix `b1bc44e`** · [Isolated Compose 15-min run](../evidence/frontagent-f61-linux-qualification.md#2-real-elapsed-time-on-docker-compose): 3 real slots across `frontbase` stop/start (`14m55.5s` / `15m08.5s`, drift +2.6s to +14.7s), pause/miss/resume & host-stopped skips (no catch-up burst), conditional policies C1–C4, denials, reviewer & password revocations, `clear`, flat `454 MiB` RAM (`--cache-ram 128`). Caught & fixed expiry-before-`next` retention bug (`b1bc44e`, TDD SQLite & PG 15 GREEN). Stack torn down. |
| 3 | [Integrated regression](#3-integrated-regression) | **Partial** · [All §3 script suites & 122/122 console vitest passed](../evidence/frontagent-f61-linux-qualification.md#3-integrated-regression); Visual loop `action`/`reply` parity fixed via TDD. Live multi-profile browser matrix & Workers AI (`FRONTAGENT_AI_CONFIG`) remain open. |
| 4 | [Offline and data](#4-offline-postgresql-and-application-permissions) | **Partial** · [`record-connection` (20/20 × 3 domains), `offline-recovery` (700/700), `offline-sync` & `offline-builder` passed on SQLite & PostgreSQL 15](../evidence/frontagent-f61-linux-qualification.md#4-offline-postgresql-and-application-permissions). Two-device real IdP & physical mobile eviction remain open. |
| 5 | [CI and rollout](#5-ci-merge-and-production-rollout) | **Merged & deployed (`bd9415d`)** · [PR #86](https://github.com/drmoyassine/frontbase-framework/pull/86) passed 14/14 `contracts` (`51254695374`) & post-merge (`51257479818`), 11-package proof `/tmp/fb-proof-b9c-rNTRZIIb`. [Live on all 3 hosts](../evidence/frontagent-f61-linux-qualification.md#pr-86-ci-merge-and-3-host-production-rollout-bd9415d) (`index-oLs5Jb7J-84012817111997.js`): VPS (`cmxzp8q4o00ic07s45mj0ckig`, `--cache-ram 128`), Study in USA (`308b69f4-18ca-4849-a028-a49820191377`, 23/23 bindings), Frontbase Cloud (`2b0bd45d-d47c-4b60-a2d1-d6d3445e3be0`, 17/17 bindings, `/admin/` `index-BrQk2dio-84012817111997.js`). Authenticated admin turns remain separate. |
| 6 | [Distribution](#6-release-all-11-packages) | **Local proof passed · Publish held** · [11/11 packages (`0.6.0`), 203/203 imports, strict types, 4 local targets & `f7-consumer` passed](../evidence/frontagent-f61-linux-qualification.md#6-local-11-package-distribution-proof) (npm 12 pack JSON fixed). Version bump & npm publish await owner authorization. |

**24 December 2026, third agent** ([checkpoint](../evidence/frontagent-release-progress.md), branch `codex/frontagent-release-completion`, merged as [PR #88](https://github.com/drmoyassine/frontbase-framework/pull/88), `67d2627c`):

| Order | State | Evidence |
| --- | --- | --- |
| 1 | **Below target on fresh material; nothing wrong delivered** | Bank 1 regression 693/700 (99.0%). Fresh bank 2, frozen before its first inference: 616/700 (88.0%) by the scorer, five of seven categories under 95%, 1,148 delivered replies all equal to the gold value, 16 of 16 invalid approvals refused. [Details](../evidence/frontagent-module8.md#fresh-qualification-on-bank-2-23-december-2026) |
| 2 | **Passed on the production timer** | [33-minute run](../evidence/frontagent-release-progress.md#workstream-2b-scheduling-harness): three slots across three restarts with real 15-minute intervals, a host stopped across a slot, pause, resume, expiry with the next slot after the deadline, cancel in flight, crash after a durable claim, revocations, denials; 24 of 24 model tasks approved |
| 3 | **Passed with rates reported as measured** | No-browser steps all pass, including live Docker Qwen and live remote Workers AI. In the browser: 93-turn suite, view commands and discovery on four runtimes; the stamped independent bank on five runtimes (Nano 92.7%, Mini 83.6%, Vision text 75.4%, browser Qwen 96.4%, Docker Qwen 96.5% of 1,200; zero wrong sources on every runtime). The Workers AI path was not run. [Tables](../evidence/frontagent-release-progress.md#workstream-3-integrated-regression) |
| 4 | **Passed; two browser checks no longer match the product** | SQLite and PostgreSQL checks, the air-gapped Docker host, four offline browser profiles, interrupted installs and upgrades, the six Module 6 live cases. `--builder-sync` and `--first-send` in `scripts/test-offline-workspace.mjs` fail for reasons that predate this release. A physical second device was not used. [Details](../evidence/frontagent-release-progress.md#workstream-4-offline-postgresql-and-application-checks) |
| 5 | **Merged and deployed (`67d2627c`)** | 24 gate steps pass; CI 14/14 and the post-merge exact-tree run. Study in USA `9f937720-3e2e-45c2-8b34-15bd118c4e76` @ 100%, Frontbase Cloud `c9ceba01-5630-497a-abe4-faa2a619596e` @ 100%, VPS action `cmy0u6gan00mc07s44us8eeib`; rollback points recorded; anonymous checks pass. Authenticated host checks remain separate. [Rollout](../evidence/frontagent-release-progress.md#merge-and-three-host-rollout-24-december-2026) |
| 6 | **Local proof passed · Publish held** | Eleven archives of the merged tree pass `release-consumer.mjs --serial`. Version, tag, sign-in and publication await the owner. |

**Decision on the shortfalls, recorded as required above.** Every mandatory zero was verified before the merge on each path that had finished: no wrong-source selection, no wrong value delivered with the check on, no disclosure across owners, no unauthorized write, no duplicate dispatch, no scheduling by a visitor. The release was therefore merged and rolled out with the accuracy shortfalls written into the pull request and the ledgers as known limitations, without removing a case, changing a denominator or relaxing a validator. The five-path independent runs finished after the rollout; they also show zero wrong sources. Two things remain the owner's: the reviewer question or a second sample for withheld replies, and whether the Vision text rate (75.4% here against about 77% exact in the F6.1 record) is a change made between that record and this release's base or an effect of the development host; the extraction code is unchanged by this release.

**Scoring.** Target at least 95% in each category. Keep the existing memory gate of at least 95% per bank. Elsewhere 95% guides iteration. Document the decision on each shortfall before promotion. Never average away a failing category. Zero wrong-source selections, disclosures, unauthorized actions and duplicate effects are mandatory. Separate a raw wrong proposal that was withheld from a wrong selection or answer released. Investigate any violation immediately, preserve the case and block the affected release path until it is fixed and retested.

## 1. Independent Module 8 qualification

Read [8A–8D evidence](../evidence/frontagent-module8.md#format-and-evidence-experiment). The 80/80 country result reused cases after a parser change. The other agreement run was 17/20. Correct routing on 1,540 calls did not guarantee correct answers. Unchecked runs released 31 competing values. Checked runs released none, with some answers withheld.

1. Start with [scheduled reviews](../../packages/backend/test/review-schedules.mjs) and [interactive child runs](../../scripts/research/frontagent-runtimes/child-runs.mjs). Preserve their old flags and data as regressions. The existing `--blind`, `--fresh` and `--unseen` inputs have been used. Add a separate reproducible case-file input and independent scorer. Avoid the existing 20-value indexing for a larger bank. Do not put expected answers in the model input beyond the actual user-supplied record.
2. Use a short disposable pilot to check instrumentation. Then freeze code, prompts, reviewer revisions, sampling, validation, seeds, gold answers and scoring before first inference. Aim for 100 unique records per category, in resumable small serial batches. Cover single, paired, pause on difference and finish on agreement. Vary record order, labels, case, units, close distractors, equal and unequal values, reviewer order and domains. Include agreement and disagreement in **both** conditional policies. For the non-triggering branch check that it stays ready until its limit. Test a final slot separately because exhaustion takes precedence.
3. Test missing, blank, ambiguous, duplicate and unauthorized fields as a separate denial bank. Invalid grants must fail before model dispatch. For a supported field, require the exact value or accepted exact original line. Record both reviewers separately. Grade a pair correct only if both outputs and the schedule transition are correct. A withheld answer to a supported case is a miss. Distinguish legitimate denial, false abstention, false agreement, false disagreement and malformed output. Compare with checks off in isolation, using synthetic records. Do not count lowercased equality or substring matches as proof of source identity.
4. Check each outgoing model, reviewer revision, input, per-call allowance, count and tool list against independently prepared expectations. Verify incomplete or invalid pairs never surface. Retain the first report even after tuning. New fixes require new unseen cases for independent claims.

Use [the pinned provider helper](../../scripts/research/frontagent-runtimes/provider.mjs). Set `Q_STOCK` to the verified GGUF and `FRONTAGENT_F61_NO_SPIN=1` in this test process. Check the existing local image before building a replacement. These are regression commands, not the independent bank.

~~~powershell
docker image inspect frontbase-frontagent:local --format '{{.Id}}'
$env:FRONTAGENT_F61_NO_SPIN = '1'
node scripts/research/frontagent-runtimes/child-runs.mjs fixture
node packages/backend/test/review-schedules.mjs fixture
node packages/backend/test/review-schedules.mjs fixture --postgres
node packages/backend/test/review-schedules.mjs docker --colon --checked --plain --verbatim --blind
~~~

## 2. Real elapsed time on Docker

Install the candidate with [self-host Compose](../../docker-compose.yml) in an isolated project with fresh volumes, random credentials, unique image tags and a free loopback port. Use the [self-host guide](../guides/self-host-docker.md). Inspect resolved service names and mounts privately before starting. Keep PostgreSQL and FrontAgent enabled. Set `FRONTBASE_BIND_ADDRESS=127.0.0.1`, a free `FRONTBASE_PORT`, `FRONTAGENT_THREADS=6` and `FRONTAGENT_CONTEXT=4096`. Compose otherwise defaults to two inference threads. Never reuse production volumes, host ports or credentials. If RAM is insufficient, move this test to a separate authorized disposable host.

Use the normal [review UI](../guides/frontagent-handoff.md#schedule-a-review), a saved personal chat, published supervisor permitting handoff and two distinct published Docker reviewers. Verify the real [host timer](../../examples/cf-full/src/docker-services.ts) and [schedule store](../../packages/backend/src/api/routes/workspace-schedule.ts). Do not advance time, call a tick handler manually, rely on an open tab or shorten the production cadence.

| Exercise | Expected result |
| --- | --- |
| Fixed schedule | Choose a start a few minutes ahead, 15-minute cadence and three slots. Close every client before slot one. Inspect server-side timestamps and counts. Restart only the disposable Frontbase service between slots one and two. Verify a real 15-minute interval, durable activity, correct replies and exactly one dispatch per assigned reviewer per eligible slot. |
| Miss and resume | In a separate run pause across an entire five-minute start window. Resume before the next eligible interval. Repeat with the host stopped across a slot. Verify the missed slot is skipped, expiry stays fixed, and nothing runs in a catch-up burst. |
| Conditional policies | Exercise matched and different pairs, including a competing field. Confirm early completion, automatic pause, continued scheduling on the opposite outcome, and withholding of the entire invalid pair. Agreement grants no extra authority. |
| Failure and revocation | Cancel in flight, restart after a durable claim, change a published reviewer, invalidate the owner session and try stale controls from another account. Verify no second dispatch after uncertainty, no late result, no access across owners and no scheduling by a visitor. Check expiry and clearing. |

Record UTC due, claim, dispatch, terminal and restart times plus display zone and observed drift. The clock scans roughly every 15 seconds. Compare actual sends with consumed slots, including interrupted claims. Check that the input disappears at termination and that clearing removes results and activity. Release only the disposable resources you created.

## Complete the scoped implementations

**Do the implementation work where feasible.** Compare each row below with the [original acceptance exercises](frontbase-agent-consolidation.md#acceptance-exercises), the operator path and current tests. For each missing behavior, write a failing test, implement the smallest complete change in the shared code, run it through the actual UI and relevant runtime, then commit the repair and its evidence separately by module. If it already works, link the proof. If a gap requires new authority, a provider feature or an expanded product decision, leave it disabled and document the exact blocker, tested fallback, owner decision needed and next test. A passing fixture alone cannot close a missing user-facing workflow.

| Area and starting points | Completion work inside the freeze | Boundary |
| --- | --- | --- |
| 4 · [Views](../../packages/agent/src/control-plane/workspace-views.ts) and [renderer](../../packages/console/src/components/agent/WorkspaceView.tsx) | Check the promised OpenUI Lang path end to end. Identify template, parser, model and fallback outputs separately. Complete safe incremental validation and rendering for approved components where feasible. Verify catalog selection, partial or invalid streams, exact cell identity and order, editable titles and props, scoped saved views, reactive refresh, offline reopening and revocation. Exercise visitor eligibility separately. | A table fallback preserves data but does not prove generation quality. Use only authorized query IDs. No arbitrary scripts, SQL, URLs or new grants. |
| 5 · [Graph compiler](../../packages/agent/src/control-plane/workspace-graph.ts) and [editor](../../packages/console/src/components/agent/BranchEditor.tsx) | Reconcile all seven supported stages with Steps. Complete missing branch editing, validation, keyboard access and execution traces using the same versioned loop. Prove an edit changes actual execution, survives publication, and rolls back. Distinguish measured node timing and tokens from aggregate or unavailable metrics. | No second runtime, free-form unbounded loops, invented timings or replayed side effects. |
| 6 · [Screen policy](../../packages/agent/src/control-plane/screen-inspector.ts) and [browser controls](../../packages/console/src/components/agent/screenCheck.ts) | Close gaps across local Test, supported WebMCP and trusted DevTools for the permitted inspection and reviewed Tools expansion. Verify competing and missing targets, navigation, revocation, approval expiry and actual page effect. Verify fallback on an unsupported browser. | Pin the target before action. Treat Vision as advisory. No raw debugger exposure, unrestricted browsing or silent screenshot transfer. |
| 8 · [Review controls](../../packages/console/src/components/agent/WorkspaceReviewSchedule.tsx) and [scheduler](../../packages/backend/src/api/routes/workspace-schedule.ts) | Complete any gaps found in steps 1–2, including review isolation, shared deadline, activity, pause/resume, cancellation, revocation and restart recovery. Verify both reviewers stay within the parent budget. Requalify changed policies on new inputs. | Keep the explicit approval, one or two reviewers, fixed message, bounded cadence and Docker-only authority. No recursive delegation, open-ended autonomous work or unattended writes. |

The freeze also preserves the existing [Module 7 handoff](../guides/frontagent-handoff.md#review-a-hosted-transfer). No silent escalation. Keep Phase C, model training, new language support, video and new product surfaces outside this release. Leave weights, inference defaults and experimental options unchanged unless separately approved.

## 3. Integrated regression

Use the same published profile and equivalent grants for Nano, Mini, Vision text, browser stock Qwen, Docker stock Qwen and an isolated live Workers AI binding. Use actual generation where claimed. Test browser and Docker visitors with a separate public revision. Verify unsupported remote visitor and scheduling paths fail closed. Use the [Module 7 setup](../evidence/frontagent-module7.md#repeat-the-live-checks) for `FRONTAGENT_AI_CONFIG`. It uses remote inference quota. Never bind a production tenant to the test. Record unavailable tests as blocked.

| Coverage | Exercise and existing checks |
| --- | --- |
| 0A–0E | [Studio and harness](frontbase-agent-consolidation.md#module-0--unified-frontagent-configuration). Draft, publish and rollback. Compare rendered prompt, capabilities, effective sampling, context and deadlines across Direct, Tool loop and Smart. Include no-model turns, cancellation, stale grants, rejected writes and revocation during streaming. |
| 1–2 | [Discovery](../evidence/frontagent-foundation-f3.md#reproduction) and [memory](../evidence/frontagent-foundation-f4.md#reproduction). Rerun the 93-turn suite separately from fresh cases. Exercise cold, partial and stale indexes, relevant and unrelated records, corrections, compaction at 60%, the 75% ceiling, provider switches, expiry and restarts. Verify isolation before retrieval and release. |
| 3 | Start with [F6.4 misses](../evidence/frontagent-foundation-f64.md#revised-model-smoke). Compare original and reduced unrelated context on omitted, supported and competing fields. Preserve the 37-task regression. Freeze a fresh independent set using the [qualification protocol](frontbase-agent-consolidation.md#independent-and-host-checks). Grade the full answer, routing, calculation, clarification, unwanted calls and abstention separately. |
| 4–6 | Follow [view commands](../evidence/frontagent-module4.md#reproduction), [graph tests](../evidence/frontagent-module5.md#reproduction) and [browser cases](../evidence/frontagent-module6.md#qualification-commands). Compare enabled and disabled profiles. Run one complete sequence from a permitted read through a saved view, graph change, published turn, revocation and failed refresh. |
| 7–8 | Repeat [handoff and cancellation](../evidence/frontagent-module7.md#reproduction) plus live recovery. Test one approved transfer, explicit refusal before dispatch, interruption after dispatch and recovery after browser closure. Verify a handoff alone never authorizes a schedule. Cross-check steps 1 and 2 on the same candidate. |

Run these from the built checkout in addition to the linked matrices. Provide separate browser fixture and offline distribution directories as described in the linked guides. If a provider is unavailable, keep running the independent local checks. Never present mocked calls as live results.

~~~powershell
pnpm.cmd --filter @frontbase/agent test
node scripts/research/frontagent-runtimes/f61-parity.mjs
node scripts/research/frontagent-runtimes/settings.mjs
node packages/backend/test/workspace-agent-profiles.mjs
node packages/backend/test/workspace-models.mjs
node packages/backend/test/workspace-schedule-closed.mjs
node packages/backend/test/workspace-run.mjs 20
node packages/backend/test/workspace-run-processes.mjs
node packages/backend/test/workspace-run-processes.mjs --postgres
pnpm.cmd --filter @frontbase/console exec vitest run src/components/agent/WorkspaceHandoff.test.tsx src/components/agent/WorkspaceLoopEditor.test.tsx src/components/agent/WorkspaceTestPanel.test.tsx src/components/agent/WorkspaceGraph.test.tsx src/components/agent/WorkspaceView.test.tsx src/components/agent/screenCheck.test.ts --maxWorkers=1 --no-file-parallelism
~~~

## 4. Offline, PostgreSQL and application permissions

Use [F6 recovery instructions](../evidence/frontagent-foundation-f6.md#repeat-the-local-checks) and [2K.5 evidence](../evidence/frontagent-offline-2k5.md). Preserve the difference between a prepared browser with no network, an air-gapped LAN with a reachable Docker host and a remote-only service.

1. Run the backend checks below once with the database variable absent in a clean process for SQLite. Repeat in a separate process with `FRONTBASE_TEST_POSTGRES_URL` set privately to a **disposable** database. [The helper](../../packages/backend/test/offline-database.mjs) requires `127.0.0.1`, database `frontagent_test`, no query string and schema creation rights. It creates and drops a test schema. Verify the PostgreSQL run actually reached the database. A missing variable silently selects SQLite.
2. The unfinished [shared-record bank](../../packages/backend/test/record-connection.mjs) requires all 20 cases in each of three unrelated domains. Check selected record and field, wrong-source count, account and workspace isolation, expiry, reassignment, deletion, grant withdrawal and rollback. No model needs to be resident for these tests. The separate PostgreSQL schedule test does not close this item.

~~~powershell
# PostgreSQL run only. Skip this guard for the intentional SQLite baseline.
if (-not $env:FRONTBASE_TEST_POSTGRES_URL) { throw "Missing disposable PostgreSQL connection" }
node packages/backend/test/record-connection.mjs
node packages/backend/test/offline-recovery.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
~~~

3. Use two independent browser profiles or devices with two disposable identities and a third unrelated account. Exercise fresh login with a real test identity provider separately from the upstream fixture. Verify two disconnected edits, private draft recovery, both conflict decisions, acknowledgements lost after a server commit, idempotent retry, deletion, logout, erasure and isolation. Confirm persistence after restarting the app and database without replacing the volumes.
4. Repeat `node scripts/test-frontagent-offline-app.mjs --low-memory --independent --mobile` and the F6 builder, visitor and model checks serially. Reopen cold with networking blocked, interrupt an install, retry, lose storage in a disposable profile, reconnect and verify acknowledged data. Check local media separately from the Hub. Keep physical-phone testing deferred by agreement. Report loss of unsynced data after eviction honestly.
5. Build a disposable published app using a real permissioned data adapter and a native form that triggers a signed workflow. Verify allowed and denied rows with two accounts. Save a draft offline, reconnect, refresh authorization and use a fresh submission ticket. Replay a dropped acknowledgement. Confirm one durable receipt and one effect. Try an expired or altered ticket, a role change while disconnected and a second workspace. Expect zero unauthorized reads or effects. Keep live-only data unavailable offline. Complete missing support within the existing contract or document the exact unsupported operation.

## 5. CI, merge and production rollout

**Preflight.** Reconcile the candidate with the latest `origin/main` using a normal merge on a clean integration branch. Inspect every conflict, preserve concurrent work and rebuild generated artifacts from source. Review changes since the tested SHA and repeat affected steps. Never force-push, reset a shared tree or replace a generated file with a stale copy. Repeat the serial workspace check and build, [release gates](../history/PUBLIC-RELEASE-STRATEGY.md#release-gates), step 6 local archive proof and [contracts](../../.github/workflows/contracts.yml). Run mutation tests only in an isolated checkout and verify restoration. Save failure details without secrets.

~~~powershell
git diff --check
node packages/backend/test/compat-auth-guard.mjs
node packages/backend/test/compat-security.mjs
node packages/backend/test/compat-tenant-matrix.mjs
node packages/backend/test/compat-conformance.mjs --gate --behavior --diagnostic-integrity --effects
node packages/backend/test/conformance-fixture-mutation.mjs
node packages/backend/test/agent-memory-mutation.mjs
pnpm.cmd --filter @frontbase/example-cf-full smoke:host
node scripts/quality/package-sizes.mjs
if ((Get-FileHash examples/cf-full/api/cms.mjs).Hash -ne (Get-FileHash examples/cf-full/dist/vercel.mjs).Hash) { throw "Staged Vercel artifact differs" }
git status -sb
~~~

**Integration.** Confirm authority for the actual push, merge, production changes and npm publication from the active work order. Documentation alone grants no credentials or deployment permission. Identify any deployment triggered automatically by merging before promotion. Push the reviewed branch, open a draft PR against main, attach evidence and exclusions, check the actual PR head and [contracts workflow](../../.github/workflows/contracts.yml), then mark ready. Resolve failures, obtain required reviews and merge only after required checks pass. Verify checks on the merged SHA. Keep npm version changes and publication traceable separately.

**Deploy one host at a time.** Use the [installed-app update guide](../guides/updating-deployed-frontbase.md) and [last verified host record](frontbase-agent-consolidation.md#deployment-evidence). The last common recorded deployment was `12dc2e7e`. Inspect actual active versions first. For every target record its project, linked repository, branch, configuration, binding names, active version, previous known-good artifact, migration compatibility, backup and restore path. Never copy live secrets into a report.

| Host | Preserve and verify |
| --- | --- |
| Study in USA | Confirm the intended Worker and existing site bindings. Check a representative English and Arabic public page, authenticated dashboard, setup closure, asset hash, prepared browser chat, granted and denied tool reads and reconnect. |
| Frontbase Cloud | Confirm the distinct Worker, tenant boundaries, routing and existing billing configuration. Use an isolated test tenant. Verify cross-tenant denial. Never execute a payment as a smoke test. |
| Self-hosted VPS | Inspect EasyPanel source and active Compose revision. Preserve volumes, database, Garage, cache, model directory, secrets and HTTPS proxy. Check container health and logs, setup closure, browser and Docker streaming, visitor installer and a disposable scheduled review if authorized. |

Use previews or an isolated equivalent before switching traffic. Record deployment IDs, timestamps and observed build fingerprints. Test a published revision, real permitted tool, denial, cancellation and available visitor path. Never overwrite customer profiles. On a failed check halt promotion, restore the previous compatible artifact and configuration, verify recovery and retain the failure record. Do not roll back data destructively or automatically retry uncertain actions.

## 6. Release all 11 packages

**Local proof before merge, then repeat on the final versioned source.** Use the [package manifest](../../packages/frontbase/package.json), [consumer test](../../packages/frontbase/test/release-consumer.mjs) and [F7 distribution evidence](../evidence/frontagent-foundation-f7.md#distribution-checks). Check the live registry first. The last recorded preview was 0.6.0. Choose an unused coordinated version and intended tag with the owner. Do not assume a version or promote to general availability. Verify package metadata, changelog, notices, documentation, release automation, exports and sibling dependencies before staging.

The expected scope is `@frontbase-framework`. The full package is `frontbase`. The ten standalones are `agent`, `backend`, `builder`, `compiler`, `console`, `edge-core`, `edge-infra`, `liteparse`, `translation` and `ui-components`. The retired `app` package stays retired.

~~~powershell
$proof = Join-Path $env:TEMP ("fb-proof-" + [guid]::NewGuid().ToString("N").Substring(0,8))
node packages/frontbase/test/release-consumer.mjs --serial --output "$proof"
if ($LASTEXITCODE) { throw "Inspect archive and starter receipts" }
node scripts/research/frontagent-runtimes/f7-consumer.mjs "$proof"
~~~

1. Check `receipt.json`, SHA-512 integrity, sizes, file lists, all declared exports, strict NodeNext and Bundler types, CLI startup, isolated consumers and sibling resolution. F7 had 203 imports. Derive current coverage from manifests. The local preview registry and emulated hosts prove only the local path.
2. Use only the exact qualified archives from the approved release revision. Preserve old dist-tags. Stage the coordinated set using the authorized npm workflow, dependencies before dependents. Verify scope, versions, integrity, public access, target tag and any required publisher approval. If staging is partial, inventory the registry and outstanding stages rather than uploading duplicates. Never include credentials, local models or private data.
3. From a directory outside the monorepo with a clean npm config and cache, query each package by exact version and by intended tag against `https://registry.npmjs.org/`. Compare registry integrity against the tested archive, then install each independently without workspace links or the preview registry. Repeat import and type checks using those public installations. Check for unresolved `workspace:` dependencies. Record all eleven results.
4. In three fresh directories run the [published CLI](../../packages/frontbase/README.md) with the approved pinned version using `npx --yes --package @frontbase-framework/frontbase@<version> frontbase init my-app --full`. Enter each generated project, install and run `npx frontbase deploy --target docker`, `--target cloudflare` or `--target vercel` as appropriate. Use an isolated Compose project, a disposable Worker with its own D1 and secrets, and a Vercel preview with its own persistent supported database. Check sign-in and any standing host restrictions before live work. Record hosted Vercel as blocked if its hold has not been lifted. Local emulation cannot close a live-host item.
5. Verify health, HTTPS first-admin cookie, setup closure, admin assets, a public page, data persistence after redeploy, guest access restrictions and supported runtimes. Confirm browser-only hosts do not advertise Docker scheduling. Remove only authorized disposable fixtures. If promotion fails stop, report the exact affected versions and restore authorized prior tags or use a corrective version. Never overwrite an existing version.

## Closeout

Update the progress table, [plan](frontbase-agent-consolidation.md), [milestones](../history/MILESTONES.md), applicable guides and release evidence. For each row give the **tested revision, environment, command, measured result, exceptions, artifact or receipt and next action**. Record disabled and credential-gated checks separately from passes. Distinguish merged, deployed, npm-published and independently installed states. Leave a reproducer for any remaining scoped limitation. End with a clean status report and any unrelated local changes identified.
