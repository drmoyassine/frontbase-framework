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
