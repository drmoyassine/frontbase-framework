# FrontAgent Module 7 qualification

22 December 2026 · Development branch `codex/frontagent-foundation-f61` after Module 6 `2af0efd0`. See the [operator guide](../guides/frontagent-handoff.md#review-a-hosted-transfer) and [remaining scope](../plans/frontbase-agent-consolidation.md#module-7-delivery).

## What changes

A second opinion selects one model. Failure recovery tries a separate list of up to four source and model pairs. Both require review and a send action. The existing `fallbackModels` setting continues to restrict second opinions. Only `recoveryModels` authorizes the new ordered list. The [shared policy](../../packages/agent/src/control-plane/workspace-policy.ts) compares the complete list with the published revision, including order. Browser inference is never a hosted destination.

The [workspace UI](../../packages/console/src/components/agent/WorkspaceHandoff.tsx) presents one editable message. The [host](../../packages/backend/src/api/routes/workspace-models.ts) reconstructs the turn with published workspace instructions and skills. There are no tool calls, memory retrieval, conversation history, screen context, images or inherited approvals. The foreground reviewer option remains separate.

The [run store](../../packages/backend/src/api/routes/workspace-run.ts) uses conditional updates in the existing tenant settings table. It keeps a single record per profile owner. The record holds the run ID, mode, revision and session fingerprint, destination, attempt, deadline, status and optional final text. No input or credentials are stored in this checkpoint. The answer can itself contain sensitive text. Clear or replace it to remove it from the checkpoint.

A start names the previously observed run and supplies a new ID. Repeating the request for the same ID reads its state. A stale start cannot replace a newer run. The host checks the published policy again before sending and before committing a reply. Cancelling changes the record before signalling the local request. A late completion cannot overwrite that change. An unknown provider outcome stops the chain. Status reads never start work.

## Local measurements

The directional target was 95% in each tested category and zero wrong destinations. These are repeatable behavior checks on a small set of controlled scenarios. Counts across categories can overlap. They do not estimate general model accuracy.

| Chrome with Nano at 4,096 tokens and six CPU threads | Result |
| --- | ---: |
| Return one requested marker, case insensitive | 20/20 |
| No transfer during local generation | 20/20 |
| Only the replacement message reaches the approved source and model | 20/20 |
| Completed reply displayed and cleared | 20/20 |
| Offline controls hidden without a transfer, cancel, reconnect after reload | Passed once each in the full run |
| Wrong destinations or unapproved original prompts at the provider | 0 |

The [browser bank](../../scripts/research/frontagent-runtimes/hybrid-workspace.mjs) used a disposable SQLite host, a fresh Chrome profile, pinned model media, a published profile and CPU-only wllama. The harness checked the thread count and window in the UI on each turn. Local send through reply completion took a median 3.96 seconds (2.92–6.54). The lowest sampled free RAM was 3,789 MiB. No external browser requests were observed. The [test provider](../../scripts/research/frontagent-runtimes/hybrid-provider.mjs) is a local substitute for Node HTTP transport in the child process. The initial pilot intercepted only global fetch and failed discovery. With the injected transport covered, the two-turn pilot and the full run passed.

A follow-up forced an oversized private turn into the 4K profile. The context guard stopped local inference. There was no automatic transfer. The operator replaced the message, explicitly approved the list, and the second configured model answered after the first was unavailable. The shorter rerun repeated cancellation and reload and finished with 4,034 MiB or more free.

## Host tests

The [backend bank](../../packages/backend/test/workspace-run.mjs) uses the real API, account configuration, database and harness. Controlled responses stand in for the Docker binding and an OpenAI-compatible account. Remote providers have no local CPU thread setting.

| Scenario | Checks passed |
| --- | ---: |
| Deny invalid lists, stale tag, unapproved handoff and extra fields | 20/20 sets, seven invalid commands each |
| Skip missing first source, verified reply on second | 20/20 |
| Manual second opinion | 20/20 |
| Duplicate start and stale retry | 20/20 |
| Peer and other tenant isolation | 20/20 |
| Cancel while in flight, release late answer, retry same ID | 20/20 |
| Connected provider accepts | 20/20 |
| HTTP 429 advances only to the approved next model | 20/20 |
| HTTP 503 advances only to the approved next model | 20/20 |
| HTTP 403 stops without fallback | 20/20 |
| Uncertain delivery stops without fallback | 20/20 |
| Partial stream stops without fallback | 20/20 |

There were zero wrong-source selections. Additional assertions cover server application reconstruction over the same SQLite connection, deadline expiry, clearing the result, chat storage disabled and withdrawing the policy during an in-flight refusal. The withdrawal check requires the stored run to become interrupted and the second provider to receive zero calls.

The [separate-process test](../../packages/backend/test/workspace-run-processes.mjs) ran a producer and observer with independent memory over one SQLite file. The observer recovered 20/20 completed replies and cancelled 20/20 runs before releasing their late answers. The producer exited after the 41st dispatch. After simulated deadline expiry, the surviving observer reported interruption. Retrying the original command did not send again. The first Windows run passed the assertions but the native database handle blocked cleanup. Moving cleanup outside both database processes fixed the rerun.

## Reproduction

Use verified local model media and Chrome. Run one browser at a time. The browser script closes its own process on memory pressure. Run the fixture mutation check in an otherwise idle checkout because it temporarily edits its fixture and verifies restoration.

```powershell
pnpm.cmd -r --workspace-concurrency=1 check
pnpm.cmd -r --workspace-concurrency=1 build
pnpm.cmd --filter @frontbase/agent test
node packages/backend/test/workspace-run.mjs 20
node packages/backend/test/workspace-run-processes.mjs
node packages/backend/test/workspace-models.mjs
node packages/backend/test/workspace-agent-profiles.mjs
node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" nano --hybrid
pnpm.cmd --filter @frontbase/console exec vitest run src/components/agent/WorkspaceHandoff.test.tsx src/components/agent/WorkspaceLoopEditor.test.tsx src/components/agent/WorkspaceTestPanel.test.tsx src/components/agent/WorkspaceGraph.test.tsx src/components/agent/workspacePolicy.test.ts src/components/agent/deviceInference.test.ts --maxWorkers=1 --no-file-parallelism
node packages/backend/test/compat-auth-guard.mjs
node packages/backend/test/compat-security.mjs
node packages/backend/test/compat-tenant-matrix.mjs
node packages/backend/test/compat-conformance.mjs --gate
node packages/backend/test/conformance-fixture-mutation.mjs
node packages/backend/test/agent-memory-mutation.mjs
node scripts/quality/package-sizes.mjs
```

The overflow case was added after the 20-turn run. Append `--quick` to the browser command to reproduce the follow-up with two markers. The full command now includes the overflow case too.

## Verification limits

The local workspace check, recursive build, agent tests, focused TypeScript checks, 58 console tests, existing workspace model and profile tests, and package budgets passed. The staged example API matched the Vercel bundle byte for byte. Authorization checks passed 4/4, security passed and tenant isolation covered 175/175 operations. The compatibility gate passed with 252 conforming operations, 31 disabled external operations, 50 expected refusals, one blocked fixture and zero violations or unreachable operations.

The agent memory gate rejected all 114 mutations. A Windows Node 26.7 process exited with code 3221225477 during a restored fixture check. The tracked fixture was unchanged. Node 24.24 passed all four fixture mutations and verified restoration of the original hash. The example declares Node 22. This run did not qualify that version.

## Live hybrid verification

22 December 2026. The [live bank](../../scripts/research/frontagent-runtimes/hybrid-live.mjs) signed in to a disposable workspace, published its agent and posted reviewed requests to the actual workspace API. The transport called a real local Docker llama.cpp container and a real Workers AI binding, one provider at a time. Both used a 4,096-token workspace budget and a 32-token output limit. Docker reported the 4K window and requested six CPU threads. Workers AI controls its own window and hardware. No customer content or production sites were involved.

| Target | Mode | Exact marker | Wrong destination | Median to observed result |
| --- | --- | ---: | ---: | ---: |
| Docker Qwen3.5-0.8B | Second opinion | 20/20 | 0 | 300 ms |
| Docker Qwen3.5-0.8B | Recovery | 20/20 | 0 | 285 ms |
| Workers AI Gemma 4 26B A4B IT | Second opinion | 20/20 | 0 | 565 ms |
| Workers AI Gemma 4 26B A4B IT | Recovery | 20/20 | 0 | 550 ms |

Each case included a denied destination, one permitted invocation and retries both during and after execution. Recovery skipped a deliberately absent first source. The missing source was a fixture. The second source was live. The first pilot lacked the required workspace name. The remote pilot initially expected Docker’s extra abort signal. Correcting the client harness resolved both. Minimum sampled available memory was 4,541 MiB for Docker and 4,303 MiB for the remote run. Latencies include status polling and validation and describe short marker tasks only.

The [remote Worker preview](../../scripts/research/frontagent-runtimes/hybrid-lifetime.mjs) used a temporary Cloudflare development session in KWI with no customer bindings. The start response reported running, then the Worker finished all 20 delayed synthetic calls with `waitUntil`. Status and retries reported 20 completions with exactly 20 sends. This tests continuation after a response in a live isolate. The preview deliberately uses transient storage. Abrupt isolate loss cannot guarantee completion.

The [two-process bank](../../packages/backend/test/workspace-run-processes.mjs) used a fresh, memory-limited [PostgreSQL 15 container](../../packages/backend/test/workspace-run-postgres.mjs) over loopback with SCRAM authentication and a temporary database. The first connection failed because initdb allowed localhost only. The fixture now allows the container bridge with password authentication. There was exactly one winner in each of 20 competing inserts and 20 competing terminal updates. Two Node processes recovered 20/20 results, suppressed 20/20 cancelled replies and observed interruption after a producer exit with zero repeat sends. SQLite repeated the same process cases. Provider output for the contention and interruption tests was controlled to reproduce the timing.

These tests cover provider, database and Worker lifetimes separately. They do not simulate an entire production fleet in one run. A remote provider can complete an already transmitted request after cancellation. A lost process interrupts work and requires an explicit decision to retry. No deployment, promotion, unattended scheduler or provider billing guarantee is implied.

### Repeat the live checks

Use a signed-in Wrangler session, a dedicated remote AI binding configuration accepted by [the provider helper](../../scripts/research/frontagent-runtimes/provider.mjs), the pinned Qwen GGUF, local FrontAgent image and cached Postgres image. Run serially with a free memory check between commands. The remote tests use account inference capacity.

```powershell
node scripts/research/frontagent-runtimes/hybrid-live.mjs docker
node scripts/research/frontagent-runtimes/hybrid-live.mjs remote
node scripts/research/frontagent-runtimes/hybrid-lifetime.mjs
node packages/backend/test/workspace-run-processes.mjs --postgres
```

Set `Q_STOCK` to the verified GGUF and `FRONTAGENT_AI_CONFIG` to the dedicated JSON file. For the reported Docker run, `FRONTAGENT_F61_NO_SPIN` was set to 1.
