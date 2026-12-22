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

Fixed schedules use one approval per owner on self-hosted Docker. They run a reviewed message with one or two revision-pinned reviewers. The server claims the slot before inference, rechecks grants at release and skips missed intervals. Optional exact field checks withhold the entire result on mismatch.

Run `node packages/backend/test/review-schedules.mjs fixture` after building the workspace to verify fixed runs, revocation, cancellation and process recovery.
