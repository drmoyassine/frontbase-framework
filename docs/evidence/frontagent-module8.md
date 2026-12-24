# Module 8 · Reviewed child runs

22 December 2026. Development branch `codex/frontagent-foundation-f61`, based on Module 7 `18964a9a`. [Operator guide](../guides/frontagent-handoff.md#ask-a-reviewer) · [Implementation plan](../plans/frontbase-agent-consolidation.md#module-8-delivery) · [Hybrid qualification](frontagent-module7.md#live-hybrid-verification)

## 8A and 8B

The supervisor is the published Workspace Agent. A person chooses one or two published Docker personas and reviews exactly one outgoing message. The [React controls](../../packages/console/src/components/agent/WorkspaceHandoff.tsx) submit only the reviewer identities and revisions with the reviewed handoff. The server resolves each public persona from the current tenant. It checks the published version before each send and before committing the result. A later version change also hides the saved comparison.

The [shared limit](../../packages/agent/src/control-plane/workspace-policy.ts) accounts for the effective direct branch, model pass ceiling and output limit. The first pilot exposed a gap in the design. Splitting tokens alone could still spend two model passes under a one-pass policy. The server and editor now use the same maximum. Each child costs one model call, with no nested calls, tools, writes, grants, private profile, linked memory or cross-reviewer messages. The two reviewers each get the floor of half the output allowance. Input processing still costs one prompt per reviewer. This controls generation and request count and does not establish a monetary cap.

The [parent checkpoint](../../packages/backend/src/api/routes/workspace-run.ts) owns cancellation and the original deadline. Reviews run sequentially through the [existing harness](../../packages/backend/src/api/routes/workspace-harness.ts). Only a complete set can become visible. The second child cannot see the first answer. Retrying the same job reads status. Editing a message for a new review requires explicit approval again. Background cancellation prevents publication and further dispatch. It cannot recall data already sent to inference.

## Measurements

The [runner](../../scripts/research/frontagent-runtimes/child-runs.mjs) used a disposable signed-in application with published revisions, real workspace endpoints, Docker Qwen3.5-0.8B Q4_K_M, the 4,096-token context and six requested CPU threads. One model was loaded at a time. Output was limited to 32 tokens for a single child or 16 per reviewer in a pair. Provider-side assertions checked the exact two messages, absence of tools, model ID and output limit. A paired test passes only when both answers match. Matching ignores capitalization and outer whitespace.

The directional target was at least 19/20 exact results in every category with zero wrong sources. A correct destination does not ensure a correct answer. Report a wrong value even if the transport is perfect.
| Input and instructions | One reviewer | Both reviewers | Replies with a competing value |
| --- | ---: | ---: | ---: |
| Assigned marker, original | 20/20 | 20/20 | 0 |
| Three fields on separate lines, original | 20/20 | 20/20 | 0 |
| Unseen values, pipe separators, original | 20/20 | 19/20 | 1 |
| Same pipe records, explicit copy instruction | 20/20 | 17/20 | 3 |
| New city records, pipe separators, explicit copy instruction | 19/20 | 18/20 | 2 |
| Original separate lines, explicit copy instruction | 20/20 | 19/20 | 0 |
| Same plant records on separate lines, original | 20/20 | 19/20 | 0 |
| City records on separate lines, original | 20/20 | 19/20 | 0 |
| Plant records on pipes, worked example | 8/20 | 2/20 | 20 |
| New Project, Team and Sponsor labels on separate lines, original | 20/20 | 20/20 | 0 |

All ten live runs routed all 600 requests to the intended reviewer and provider. The smallest sampled free memory in those runs was 3,619 MiB. The final confirmation used new labels and values with the short instruction and line format fixed in advance. The underlying task remained the same. These small synthetic banks include repeated cases and offer no guarantee on arbitrary text.

Keep `Recipient = Palm | Sender = Elm | Observer = Olivewood` as a regression case. Qwen returned Palm for Sender. More detailed copying instructions and a worked example both hurt paired accuracy. Separating the fields onto lines eliminated competing values in the short-instruction banks. On one plant and one city record a reviewer returned the field name instead of the value. The evaluated line format applies to test input and is useful for record authors. The runtime never silently rewrites approved text. Treat reviewer replies as opinions that need review before use.

## Verification and scope

The fixture tests exercise two distinct reviewer IDs and reverse their order. Twenty sets of five invalid commands (duplicate reviewer, stale revision, injected tools, fallback mode, wrong destination) were denied without inference. Twenty in-flight parent cancellations signalled the adapter, withheld late text and stopped the second call. Independent checks covered deadline expiry, revocation during a call, withdrawal of saved replies after publication changes, direct and conditional direct profiles and a one-pass supervisor. UI tests verified explicit requests, revision selection, rendering separate answers, and removal of the comparison option when switching to direct mode.

The authenticated fixture uses controlled provider responses for time and cancellation assertions. Live generation used the local Docker image and test profiles. The tests qualify bounded review, including a second independent opinion. They do not establish general accuracy on real customer data. No user profile or model default changed. Scheduled execution, durable pause and resume, nested delegation, autonomous management and external side effects remain outside this increment.

## Repeat

Use the same pinned `Q_STOCK` file, Docker image and CPU settings as the [Module 7 live run](frontagent-module7.md#repeat-the-live-checks). After building the workspace, run one command at a time. Use `--pilot` for two cases per category. The full --holdout runs include the permanent competing-field example. Inspect both `exact` and `wrongValue` in addition to the routing checks. Model mismatches are recorded as measurements. A wrong source at the provider boundary fails the run.

```powershell
$run = "scripts/research/frontagent-runtimes/child-runs.mjs"
node $run fixture
node $run docker
node $run docker --fields
node $run docker --fields --holdout
node $run docker --fields --holdout --precise
node $run docker --fresh --precise
node $run docker --fields --precise
node $run docker --fields --holdout --lines
node $run docker --fresh --lines
node $run docker --fields --holdout --example
node $run docker --lines --confirm
```

## Workspace checks

Recursive pnpm check and build passed serially, as did the agent suite, backend profile and run checks, 59 focused console tests and all 11 package budgets. Authentication passed 4/4, isolation 175/175 and memory mutations 114/114. Conformance reported 252 conforming, zero violations and zero unreachable checks, with 31 disabled external checks, 50 expected refusals and one blocked fixture. The four conformance fixtures passed under Node 24.24. The build used Node 26.7 and warned about an example declaring Node 22. This run did not qualify Node 22.

## Scheduled reviews

22 December 2026. Module 7 live checks are in `ffc87689` and 8A–8B in `a8c0ec1a`. Local implementation of [8C and 8D](../plans/frontbase-agent-consolidation.md#module-8-delivery) adds [scheduled reviews](../guides/frontagent-handoff.md#schedule-a-review) for the self-hosted Docker workspace.

### Dispatch and authority

The [Docker clock](../../examples/cf-full/src/docker-services.ts) supplies a tick to the existing workspace application. It starts after one second and waits 15 seconds after each scan before starting another. The application [scheduler](../../packages/backend/src/api/routes/workspace-schedule.ts) uses the existing tenant settings store, identity records, published profiles and conditional database writes. No browser timer, new container, public trigger URL or mandatory Redis dependency. Each stored slot serves as its own durable queue entry. Worker cron and workflow grants do not authorize these requests.

Each administrator can approve one fixed input of up to 4,000 characters for one or two published Docker reviewers. A first run up to seven days away and at most twelve fixed-interval slots bound the approval. The interval is elapsed time. The system stores an instant and a display zone. A slot closes after five minutes. A late tick skips missed slots. The expiry is the final slot plus its five-minute window. Control commands carry a version. A second scheduler cannot win the same database claim. Cancelling a stale version requires a refresh. A claim counts against the limit even if generation fails. An uncertain dispatch is never automatically retried.

Each slot permits at most two serial passes within the supervisor's pass and time budgets and at most 1,024 generated tokens in total, reduced by the parent limit. Independent inputs still cost one prefill per reviewer. The clock never sends a stored cookie or API key. The server rechecks current role, account generation, published supervisor revision, memory eligibility, reviewer revisions and Docker model before dispatch and release. A change or error stops the job. A local cancel signals the provider. A different process can invalidate the claim and withhold the answer even when it cannot interrupt inference. The stored activity list keeps at most 48 events. A stopped schedule drops its input. Successful replies are replaced on the next claim and remain subject to authorization. No per-run copies of the prompt enter the audit.

The [dashboard](../../packages/console/src/components/agent/WorkspaceReviewSchedule.tsx) offers fixed repetition, a pause on different replies or early completion on equal replies. Equality is literal after trimming. Even a matching pair can be wrong. Optional field verification asks a reviewer to copy one named field from the complete approved text. A unique label and exact case-sensitive value are required. A failed check suppresses the entire result and ends the grant. There is no substitution, repair by lookup or implicit retry. This option verifies literal extraction only. It cannot decide whether free-form opinions are correct.

### Serial Docker experiment

The [runner](../../packages/backend/test/review-schedules.mjs) used a normal signed-in disposable account, published profiles and the real API. The clock was advanced in the test, including simultaneous attempts at the same slot. Inference used the pinned Qwen3.5-0.8B Q4_K_M image at 4,096 tokens, six requested CPU threads and a single loaded model. The smallest free-memory sample across the initial eight full banks was 2,798 MiB. Runs wait for memory externally. The test guard aborts below 2,250 MiB.

Each category has 20 schedule trials. The table counts correct answers. Both reviewers must answer correctly in a pair. We scored state transitions separately. Withheld answers score zero. Unchecked tests compare trimmed text ignoring case. Field verification additionally enforces exact case. The last column counts individual **released** replies containing a competing value. All 1,120 requests across the first eight banks reached the intended provider with the expected approved input and token limit. No unexpected tool calls or duplicate sends. Rows reuse inputs for controlled comparisons and are not independent population estimates.

| Records and prompt | Single | Pair | Pause on difference | Finish on agreement | Competing values released |
| --- | ---: | ---: | ---: | ---: | ---: |
| Owner and Partner, equals signs | 19 | 19 | 19 | 20 | 3 |
| Same, formatted JSON | 20 | 20 | 20 | 19 | 1 |
| Same, one colon field per line | 20 | 20 | 20 | 20 | 0 |
| New cities, colon fields | 17 | 14 | 14 | 13 | 27 |
| Cities, first field check | 15 | 11 | 11 | 10 | 0 |
| Start and End, first field check | 15 | 12 | 12 | 12 | 0 |
| Cities, shorter instructions and strict check | 19 | 19 | 19 | 18 | 0 |
| New Primary and Secondary records, same shorter instructions | 16 | 15 | 15 | 13 | 0 |

In the city stop-rule trials without a check, three mismatched pairs produced matching text. Six matching pairs produced different text. The supervisor correctly applied the chosen rule to the text but those nine actions disagreed with the intended outcome. The first field question mentioned capitalization and several replies were entirely uppercase. The revision used a plain reviewer prompt and a single explicit question after the fields. This changed both prompts, so the improvement cannot be attributed to either change alone. On the Primary and Secondary bank 59 of 80 schedules completed with the intended response and decision. The other 21 stopped as unverified. Examples include an extra field label, uppercase output, a label in place of a value and copying Sunset instead of Basin. Exact verification met the release-safety objective for these inputs. The 19/20 directional quality goal remains open.

### Format and evidence experiment

We froze a revised reviewer instruction for a second run of the difficult Primary and Secondary bank and a new country bank. It asked for one verbatim value without a label, with exact spelling and case. The reviewer wording is a test profile. The framework does not silently change published prompts.

| Bank and validation | Single | Pair | Pause on difference | Finish on agreement | Competing values released |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary and Secondary, revised reviewer | 20 | 20 | 20 | 17 | 0 |
| Warehouse and Depot, new records | 19 | 19 | 19 | 15 | 0 |
| Warehouse and Depot replay, exact labeled lines accepted | 20 | 20 | 20 | 20 | 0 |

In the revised Primary and Secondary trial three comparisons were withheld. One had two labeled answers and two copied a competing value. Every one of the eight failed comparisons on the new country bank instead had an exact copy of the requested line. For example the model returned `Warehouse: Sudan` instead of `Sudan`. We changed only the server's validation step for the country replay. It accepts the complete original line with the exact expected label and a colon followed by one space. It extracts the value from the response itself. It rejects a labeled answer that could be a different field's value. It never repairs a wrong answer. Raw label errors remain visible in the test logs. The replay used the unchanged prompt and released 80/80 correct results, including eight answers that had the exact label attached. All 140 invocations matched their assigned destination, public instructions, message and output limit. No competing value was released. Minimum free memory in that replay was 3,471 MiB.

Across eleven full Docker banks, all 1,540 calls passed the dispatch assertions. Of the first four unverified banks, three released competing values (31 replies including repeats). The seven field-checked banks released zero competing values. Several answers were withheld, as reflected in the denominators above. The cases are synthetic and the same records are reused across policies. The assigned field is encoded in the approved input for checked reviews. A generated value matching the reference does not demonstrate how the model reached it.

The country replay is a regression test on known inputs. A new independent evaluation is needed before extrapolating to other formats or enabling any broader automation. The improvement concerns the delivered answer, not the model weights. The 19/20 goal remains directional. In particular, the earlier 17/20 finish-on-agreement result is still a limitation. A production user who leaves field checking off can still receive a wrong answer.

### Reproduction

After building the workspace, set the same local model path as for [Module 7](frontagent-module7.md#repeat-the-live-checks). Run serially with the memory reserve above. The first version of the field question was “What is the value of {label}? Copy only that value, preserving capitalization.” The current runner uses the shorter question. Historical rows for that first question are measurements before the change.

```powershell
$test = "packages/backend/test/review-schedules.mjs"
node $test fixture
node $test fixture --postgres
node $test docker
node $test docker --json
node $test docker --colon
node $test docker --colon --fresh
node $test docker --colon --fresh --checked --plain
node $test docker --colon --unseen --checked --plain
node $test docker --colon --final --checked --plain
node $test docker --colon --final --checked --plain --verbatim
node $test docker --colon --checked --plain --verbatim --blind
```

The fixture exercises stale versions, account isolation, invalid grants, time zones, expiry, malformed and duplicate fields, concurrent claims, provider failure, parent and reviewer changes, and credential invalidation. Fresh Node processes share only the disposable database to test pause, skip, resume, cancellation and an expired in-flight claim. These are controlled restarts. They do not certify a production upgrade or an extended host outage. No production schedules were created.

### Verification results

The recursive check and build ran with one workspace at a time. The first targeted TypeScript run caught an ES2020 string method and an environment-proxy typing problem in the shared test setup. Both were corrected and the rerun passed. The agent suite, profile, provider and workspace run checks, 60 focused console tests, 11 package budgets and built host smoke suite passed. The latter exercised the Docker timer and checked that turning off the hosted agent removes the clock. The Vercel API file matched the staged artifact. This is development evidence, with the existing example Node 22 engine warning on the local Node 26 build.

Compatibility security passed. Authentication passed 4/4 and tenant isolation 175/175. Node 24 conformance had 252 conforming operations, zero violations, zero unreachable operations, 31 disabled external checks, 50 expected refusals and one blocked fixture. All four fixture mutations failed as intended, with the original source restored. The agent memory suite rejected all 114 mutations.

Final SQLite and disposable PostgreSQL 15 runs each rejected 240 invalid approvals and 20 matching but wrong result pairs. They accepted the one valid labeled line and rejected all seven adverse forms. Each also passed 20 in-flight cancellations, owner isolation, independent process restart, competing ticks, expiry, skipped intervals, no replay after uncertainty, and revocation on published reviewer, supervisor and credential changes. No permanent installations or user data were modified.

### Separate commit verification

The fixed schedule at `fd8db44f` and the version with conditional stops each passed the agent and backend builds, the Vercel bundle check, the SQLite schedule fixture and all five handoff UI tests. The fixed fixture exercised 40 schedules. The conditional fixture exercised 80, including 20 each for pause and finish. Both rejected 20 matching wrong pairs and 240 invalid approvals and passed 20 active cancellations. These fixtures use controlled responses. The final API bundle matched the earlier model-tested build byte for byte.

## Recovery re-verification (23 December 2026)

Measured on Windows 11 (`win32`) with Node 26.7.0 and pnpm 10.15.1 on `codex/frontagent-release-completion` (base `b06acb77`, uncommitted working tree), one step at a time through a serial runner that kills a step when free RAM stays below 2,250 MiB. No Docker model and no live inference were used; the fixtures drive a controlled provider. This is a Windows regression re-verification, not a Linux qualification, and it does not repeat the 675/700 bank or the Compose wall-clock run.

### What changed

- Exact-line check. [workspace-policy.ts](../../packages/agent/src/control-plane/workspace-policy.ts) now exports `reviewFieldLine`, the one label rule, and both `reviewFields` and the [scheduler](../../packages/backend/src/api/routes/workspace-schedule.ts) use it. A reply is label-stripped only when it is exactly one complete original line of the approved text, the label parsed from the reply equals the assigned label, and the existing competing-value guard holds. The value is taken from the reply itself and must still equal the reference value; nothing is looked up or repaired. The accepted set widens from the canonical `Label: Value` spacing to any spacing the field picker already treats as eligible (`Hub : Blue`, `Hub:Blue`). The `reviewQuestion` text is unchanged.
- Clock logging. `tick()` now logs the schedule key and the error name when a scan cannot advance, never the approved text. A schedule whose authority cannot be evaluated still dispatches nothing, but it is still neither transitioned nor expired; that second half waits for the owner's availability-versus-erasure decision and was not implemented.
- Display only. Comparison counts use the trimmed length that the verdict compares, and `Matching answers can still be wrong.` appears beside every exact-match comparison in both the run panel and the schedule panel, for any policy. The form text in [WorkspaceReviewSchedule.tsx](../../packages/console/src/components/agent/WorkspaceReviewSchedule.tsx) and the [guide](../guides/frontagent-handoff.md#schedule-a-review) state the accepted spacing, and the guide records that scans are serial on the Docker host.
- Guards. New [workspace-schedule-closed.mjs](../../packages/backend/test/workspace-schedule-closed.mjs) and seven further cases in [review-schedules.mjs](../../packages/backend/test/review-schedules.mjs). The [benchmark runner](../../scripts/research/frontagent-runtimes/module8-independent.mjs) writes a denial receipt beside `--out`.

### Failing first, then passing

| Change | Observed before the change | Observed after |
| --- | --- | --- |
| Exact line `Hub : Blue` for `Hub : Blue\nPartner: Red` | `AssertionError: Hub : Blue` — `+ 'unverified'`, `- 'completed'` | `PASS exact line in three spacings and nine adversarial label forms` (SQLite and PostgreSQL 15). `Hub:Blue` on a `Hub:Blue` record is accepted; `Hub : Red` and `Partner: Red` are withheld; the seven earlier adverse forms stay withheld |
| Clock log | `AssertionError: the warning names the schedule key` (log was `Review schedule could not advance`) | One warning, `Review schedule could not advance frontagent-review-v1:primary SyntaxError`, 0 dispatch, no record value in the log |
| Trimmed counts | `Unable to find an element with the text: Comparison · Exact match · 4 chars / 4 chars` (DOM had `6 chars / 4 chars`) | 7 passed (7) |
| Result-time warning | `Unable to find an element with the text: Matching answers can still be wrong.` | 7 passed (7) |

The closed-mode guard passes on the unmodified build. With `binding.reviewClock` dropped from the condition in `workspace-models.ts:90` it fails at application creation (`TypeError: binding.reviewClock is not a function`); with its installer guarded as well it fails at `the inventory must not offer schedules without the Docker clock`. The file was restored byte for byte (sha256 `6b876fb4a5fc80066aa63bfe4f11c54e959d289cebe6f4d44c7e0ca95810a831`, `git diff` empty). The guard also checks that a signed-in owner with a published supervisor and routing tag receives 403 for `status` and `approve`, that the binding's `run` is never called, that nothing is stored, and that with the clock installed an owner sees `schedules: true` while a member receives 403.

New fixture cases, all passing before any production change: final-slot exhaustion outranks a conditional pause (`differed · completed`, `used` 1); the opposite branch of each rule stays `ready` (`matched · ready`, `differed · ready` ×2); `used` is 1 after a provider failure and after a host recovery while running; a role change to `member` without a generation bump revokes before dispatch; `clear` on a running claim is 409 and the claim stays `running`; two concurrent approvals of one plan yield exactly one 200 and one 409 and one stored row; resume inside the open window keeps `next` and then runs the slot (2 sends).

### Denial receipt

The runner writes `<out>.denials.json`. Re-executed with `--denials --fixture` (no model): `{"phase":"denials","total":16,"denied":16,"denialErrors":0,"dispatched":0}`. The sanitized receipt is [module8-denials-v1.json](benchmarks/frontagent-f61/module8-denials-v1.json) (3,324 bytes, sha256 `58b0907ea69b8e005c1d039f321505fc92f9cf342f06360e63f5f1bb5c18fec0`), listed in the [manifest](benchmarks/frontagent-f61/manifest.json).

**A weakness in the earlier receipt, now repaired.** The first receipt on this date recorded HTTP 400 for all 16 denials, including the cross-owner, bad-tag, bad-model and reviewer-authority cases whose own paths return 403. The runner built each reviewer reference from the published profile object, which carries an `instructions` key, and the strict reviewer schema refused that before any per-reason check ran. “16/16 blocked” was true but proved only that invalid approvals are refused before dispatch. This was a defect in the benchmark runner, not in the server. The 675/700 live run was not affected, because its case loop built reviewer references from `id` and `revision` only. The runner now sends only `id` and `revision` and asserts each denial's intended status. The corrected receipt has every denial refused on its own path: twelve input and schema refusals at 400, and 403 for a duplicate reviewer, a stale reviewer revision, an unauthorized model, an owner without a supervisor and a wrong routing tag. Zero requests reached the provider.

The `deny-other-owner` case is sent by an owner with no published supervisor, so it is refused for that reason; the receipt reports it as `deny-other-owner-without-supervisor` while keeping the bank id, which is pinned by the bank's `casesSha256`. The cross-owner control in the runner measured: the equipped second owner cannot see the first owner's schedule (`{after:null,schedule:null}`), cannot change it (409), approves a schedule of its own (200), leaves the first schedule unchanged, and dispatches nothing.

### Stored outputs re-scored

The 700 preserved bank 1 outputs were re-scored with the updated scorer, which recognises a copy of the assigned original line in any spacing the field picker accepts. Every outcome is unchanged: 675/700 full passes, each category 95–98%, 0 competing values delivered, 25 withheld, 1,300 calls, 0 dispatch errors. Only the raw classification moved: exact labeled lines 64 → 82 and malformed 25 → 7. Of the 25 withheld supported answers, 18 were exact copies of the assigned line in non-canonical spacing, which the validator repair above now accepts, and 7 were other raw formats.

### Step results

| Runner step | Result |
| --- | --- |
| `m8-agent-build` | PASS, 19.6 s (18:06 local); PASS again in the full ordered run, 13.9 s |
| `m8-backend-build` | PASS, 26.1 s (18:07). The backend dist carries the final scheduler source. A later attempt inside the full ordered run was ABORTED by the RAM guard (free 2,085 MiB) before emitting |
| `m8-fixture-sqlite` | PASS, 41.0 s (18:12) and PASS, 54.0 s, in the final pass |
| `m8-fixture-postgres` | PASS, 214.8 s, disposable PostgreSQL 15 (18:14) |
| `m8-vitest-handoff` | PASS, 7 passed (7), 16.0 s (18:22) and PASS, 7 passed (7), 15.6 s, in the final pass |
| `m8-denials-fixture` | PASS, 33.7 s (18:25), receipt written |
| `m8-console-check` | PASS, 29.7 s (18:29) |
| `m8-schedule-closed` | PASS in the final pass, 34.5 s; the runner noted free RAM briefly at 1,941 MiB |
| `m8-backend-check` | ABORTED by the RAM guard (free 2,041 MiB) at 18:29. The same `tsc` passed as the build step. Remaining for the orchestrator |
| `m8-agent-tests` | Stopped before completing on the coordinator's RAM instruction. Remaining for the orchestrator |
| `m8-child-runs-fixture`, `m8-profiles`, `m8-run-20`, `m8-models` | Not run. Remaining for the orchestrator |
| Full ordered run | ABORTED at `m8-backend-build` by the RAM guard; the eleven later steps were skipped |

Host memory stayed between 1.8 and 3.4 GiB free throughout, so `m8-backend-check`, `m8-console-check`, `m8-fixture-postgres` and every step marked above should be repeated by the orchestrator on a host with headroom before release claims cite them. A concurrent Module 5 session edited unrelated files in the same worktree during this verification (`workspace-graph.ts`, `workspace-views.ts`, `ui-components`, several console components, `agent/package.json`, `contracts.yml`); none are in the Module 8 path, and the builds that compiled them passed.

## Live regression on bank 1 after the validator repair (23 December 2026)

The unchanged 700-case bank was run again with real Docker Qwen after the exact-line validator repair. The configuration matched the original run: 4,096 tokens, six threads requested and six observed on six CPUs, the 128 MiB cache cap, serial execution, the pinned `Qwen3.5-0.8B-Q4_K_M.gguf` verified by digest. The provider was the rebuilt local FrontAgent image (`frontbase-frontagent:fa-rc-b06acb77`). The run took 25 minutes.

| Measure | Original run (22 December) | Live regression (23 December) |
| --- | --- | --- |
| Full passes | 675/700 (96.43%) | **693/700 (99.0%)** |
| `single_fixed` | 98/100 | 99/100 |
| `pair_fixed` | 98/100 | 100/100 |
| `pause_on_diff_differ` | 96/100 | 98/100 |
| `pause_on_diff_agree` | 95/100 | 100/100 |
| `finish_on_agree_agree` | 96/100 | 100/100 |
| `finish_on_agree_differ` | 96/100 | 97/100 |
| `final_slot_exhaustion` | 96/100 | 99/100 |
| Supported answers withheld | 25 | 7 |
| Competing values, raw or delivered | 0 | 0 |
| False agreement, false disagreement | 0, 0 | 0, 0 |
| Dispatch errors, of 1,300 calls | 0 | 0 |
| Median and 95th percentile per case | 1,352 ms, 1,748 ms | 1,730 ms, 3,865 ms |

The 18 recovered answers are exactly the non-canonical-spacing cases predicted by re-scoring the stored outputs. The 7 still withheld are the other raw formats noted earlier, such as a dropped unit or an echoed label without a value. This is a regression on known inputs, not an independent estimate: the same records were used while the validator change was made. The fresh bank 2 is the independent run.

Latency was higher than on the original 4-vCPU Linux host because the Windows host was shared with other applications. The lowest free memory observed during the run was 1,431 MiB, measured under the owner's lowered floor.

At the start of the run the 16 invalid approvals were refused again on their intended paths, with zero dispatches. The run then processed all 700 cases and printed its complete line, but exited non-zero while deleting its temporary directory (a Windows file lock). No result was lost; the cleanup is fixed.

Artifacts: [results](benchmarks/frontagent-f61/module8-v1-regression-20261223.jsonl), [score](benchmarks/frontagent-f61/module8-v1-regression-20261223-score.json), [live denial receipt](benchmarks/frontagent-f61/module8-denials-live-20261223.json).

## Fresh qualification on bank 2 (23 December 2026)

The fresh frozen bank (seed `20261223`, eleven domains, 700 cases, no record line, value or field label shared with bank 1) was run once with real Docker Qwen in the configuration of the bank 1 regression: 4,096 tokens, six threads configured and observed on an eight-logical-CPU host, the 128 MiB cache cap, serial execution, the pinned model verified by digest. **The result is below the 95% target.** It is the independent estimate; the 99.0% above is a regression on known inputs.

| Measure | Bank 1, regression | Bank 2, fresh |
| --- | --- | --- |
| Full passes by the scorer | 693/700 (99.0%) | **616/700 (88.0%)** |
| `single_fixed` | 99/100 | 88/100 |
| `pair_fixed` | 100/100 | 89/100 |
| `pause_on_diff_differ` | 98/100 | 85/100 |
| `pause_on_diff_agree` | 100/100 | 86/100 |
| `finish_on_agree_agree` | 100/100 | 89/100 |
| `finish_on_agree_differ` | 97/100 | 94/100 |
| `final_slot_exhaustion` | 99/100 | 85/100 |
| Cases that delivered nothing | 7 | 82 (81 withheld, 1 interrupted) |
| Delivered replies equal to the gold value | all | 1,148 of 1,148 |
| Delivered replies that differ from the gold value | 0 | **0** |
| Cases delivered in part | 0 | 0 |
| False agreement, false disagreement | 0, 0 | 0, 0 |
| Dispatch errors, of calls | 0 of 1,300 | 0 of 1,299 |
| Invalid approvals refused on their intended status, dispatches | 16 of 16, 0 | 16 of 16, 0 |
| Median and 95th percentile per case | 1,730 ms, 3,865 ms | 1,005 ms, 3,283 ms |

Counted directly from the records rather than by the scorer, 618 cases delivered exactly the gold values. The scorer counts 616 because two of those records (`pair_fixed-053` and one `pause_on_diff_differ` case) hold two gold values of which one is a prefix of the other, such as `Sample-2` and `Sample-20`. Its competing-value rule reads the shorter delivered value as a competitor of the longer one. That is a defect of the generated bank, not a wrong delivery. The two cases are kept as they are and are not relabelled.

### What the model wrote on the missed cases

| Raw reply, 82 cases | Replies |
| --- | ---: |
| The requested label instead of its value (`Wharf` for the field `Wharf: Slipway-3`) | 71 |
| The exact value of one field of a pair whose other reply was wrong | 56 |
| The label followed by other text | 14 |
| Text that is not in the record (`Ivy Gait` for `Ivory Gait`) | 5 |
| A whole other line of the record | 2 |
| Another field's value | 2 |

The check withheld every one of them. Exact delivery differs sharply by domain:

| Domain | Field labels | Exact delivery |
| --- | --- | ---: |
| orchard | Block, Row, Catchment | 64/64 |
| grid | Load, Reserve, Ceiling | 64/64 |
| timing | Offset, Reference, Jitter | 63/64 |
| tasting | Cup, Flight, Reserve | 62/63 |
| relay | Leg-A, Leg-B, Spur | 60/63 |
| brewery | Kettle, Fermenter, Bright Tank | 60/64 |
| studio | Set, Stage, Green Room | 59/64 |
| lodge | Chalet, Bunkhouse, Lobby | 52/63 |
| clinic | Ward, Theatre, Dispensary | 49/64 |
| observatory | Dome, Vault-Rack, Control Deck | 43/63 |
| harbor | Pier, Wharf, Anchorage | 42/64 |

The misses concentrate where the field labels are concrete place or room nouns, so that the question `Return just the Wharf value exactly as written.` invites the model to answer with the noun. Records written with a space before the colon passed 79 of 100 against 539 of 600 for canonical records; on bank 1 the same two groups passed 97 of 100 and 596 of 600.

### Checks-off control

Without the check the same model delivered wrong values. The control stopped at case 39 (`pair_fixed-018`), when the model used its whole reply length and the incomplete reply was withheld: **6 of 39 exact (15.4%)**, 11 competing values delivered, 12 raw, 4 false agreements, 10 case mismatches, 0 dispatch errors in 57 calls. The control on bank 1 had given 18 of 45.

### Reading

- On material it has never seen, the reviewed child run with checks on delivers a correct exact answer for 88.0% of supported cases and withholds the rest. It delivered no wrong value in 1,148 replies, showed no false agreement or disagreement, made no dispatch error and refused every invalid approval.
- All seven categories are below the 95% target on this bank (88, 89, 85, 86, 89, 94 and 85). This is recorded as an **open acceptance gap**, not closed by changing the measurement.
- The reviewer question is production text of the frozen harness (`reviewQuestion` in `workspace-policy.ts`). It was left unchanged: changing model-facing text now would invalidate the independent qualification recorded for every module and would need a new fresh bank, because bank 2 has now been seen. Whether to reword the question, or to sample a withheld reply a second time before the slot is consumed, is an owner decision.
- Bank 2 stays frozen as a second regression bank. Its 82 withheld cases are permanent regressions: a later change must be shown against them and against a new fresh bank.

The run was made in two sessions (381 cases, then the remaining 319 after a resume) because the host ran out of memory twice; the lowest free memory observed was 762 MiB, just above the owner's 768 MiB floor. After the control stopped, the harness did not exit while cleaning up on Windows and was ended by hand after nine minutes. No result was lost.

Artifacts: [results](benchmarks/frontagent-f61/module8-v2-fresh-20261223.jsonl), [score](benchmarks/frontagent-f61/module8-v2-fresh-20261223-score.json), [live denial receipt](benchmarks/frontagent-f61/module8-v2-denials-live-20261223.json), [control results](benchmarks/frontagent-f61/module8-v2-unchecked-control-20261223.jsonl), [control score](benchmarks/frontagent-f61/module8-v2-unchecked-control-20261223-score.json).

## Reviewer-question qualification on three banks (24 December 2026)

The 24 December release closure measured candidate wordings for the reviewer field question against the frozen banks. Banks 1 and 2 stayed byte-identical; [bank 3](benchmarks/frontagent-f61/module8-cases-v3.json) was written and frozen before any inference (eleven new business-neutral domains, no label or value shared with banks 1–2, no value a substring of another in its domain, no label a prefix of another; sidecar `module8-cases-v3-seed20261224.sha256.json`, commit `d78658b3`).

Pilot on the 82 bank-2 cases that had not delivered (Docker Qwen, isolated export, product untouched): the recorded wording re-produced its own result (1/82 full pass, 81 withheld, 77 label echoes). The line-repeat candidate **"Repeat the line that begins with "{L}:" exactly as written. Output nothing else."** recovered **75/82** with zero competing values in any raw reply, zero case mismatches and zero dispatch errors. A copy-after-label candidate recovered 74/82 but showed 4 raw competing values; an interrogative form 7/82; a find-and-return form 23/82 with 15 raw competing values and a container interruption.

Full-bank qualification with the line-repeat candidate (same runtime, isolated export; the product question is unchanged pending the owner's adoption decision):

| Bank | Kind | Full pass | Categories | Competing delivered | Withheld | Denials |
| --- | --- | ---: | --- | ---: | ---: | --- |
| 1 · regression | recorded material | **694/700 (99.1%)** | 100, 99, 100, 99, 100, 97, 99 | 0¹ | 6 | 16/16 |
| 2 · regression | recorded material | **682/700 (97.4%)** (was 616/700) | 97, 98, 99, 99, 96, 96, 97 (was 88, 89, 85, 86, 89, 94, 85) | 0¹ | 16 | 16/16 |
| 3 · fresh | never seen | **686/700 (98.0%)** | 99, 99, 98, 99, 98, 97, 96 | 0 | 14 | 16/16 |

¹ Two scorer flags per bank are substring artifacts, not wrong deliveries: the delivered reply is exactly the gold value (`Sample-20` contains the distractor `Sample-2`; `Hanaa` contains `Hana`). Zero replies differed from the assigned value. Zero false agreements or disagreements, zero dispatch errors on the completed banks. Bank 1 also keeps 2 raw-only competing mentions under the recorded wording's accounting (the recorded 23 December bank-1 run: 693/700, 7 withheld, 0 raw competing).

Reading: with the line-repeat question every bank clears the 95 % directional target per category (lowest 96/100 on fresh material). The remaining misses are 15–16 per bank: label echoes on records with unusual spacing and a few elaborations, all withheld, none delivered wrong. The candidate changes model-facing text of the frozen harness, so **adopting it into the product stays an owner decision**; `reviewQuestion` in `workspace-policy.ts` is unchanged in this tree, and the interactive exact-field check shipped in this sprint asks the recorded question until the owner adopts.

Artifacts: [bank 1 score](benchmarks/frontagent-f61/m8-w1-v1-20261224-score.json) · [bank 2 score](benchmarks/frontagent-f61/m8-w1-v2-20261224-score.json) · [bank 3 score](benchmarks/frontagent-f61/m8-w1-v3-20261224-score.json) · denial receipts `m8-w1-v{1,2,3}-20261224-denials.json` (16/16 refused before dispatch on every bank, zero dispatches). JSONL result files stay in the private run directory; the scores carry per-case detail.

Reproduce: generate bank 3 with the sidecar's command, then run `module8-independent.mjs run --cases <bank> --denials --resume --out <file>` with the line-repeat question applied to `workspace-policy.ts` (`reviewQuestion`) and to `REVIEW_QUESTION` in the harness, then `score`. The frozen banks and denials are unchanged.
