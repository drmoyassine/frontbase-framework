# Sprint 3H · FrontAgent across runtimes

21 December 2026, on top of 3G `ab9fe7cd`. Local application, disposable sign-ins and isolated workspaces. The browser models, Docker process and remote Workers AI binding performed real inference. No existing site, account, deployment setting or default model changed.

## Decision

Keep Smart's supported operations and Direct available. One shared workspace policy passed nine narrow routing categories on all six paths. Free-form answers still depend heavily on the model. Keep the earlier reasoning experiments out of production defaults. The tests do not establish general factual reliability, unrestricted tool safety or a safe confidence threshold.

## Capability matrix

| Path | Configuration and scope | What was exercised |
| --- | --- | --- |
| Chrome workspace | Nano, Mini, Vision text and stock Qwen via wllama with MiniLM enabled. Observed six CPU threads and a 4,096-token context on generated turns. | Real browser inference entry point through the Vite fixture. Profile and tool API in a disposable application. Old-tab revocation, cancellation after output, context refusal, Direct and rollback. |
| Docker workspace | Local FrontAgent image running stock Qwen3.5-0.8B Q4_K_M. One slot, CPU only, six generation and batch threads requested, 4,096 tokens confirmed in server properties. | Real model behind a local binding adapter, authentication, streaming, access changes, cancelled request signal received by the Docker adapter, failure and recovery. |
| Remote workspace | Workers AI `@cf/google/gemma-4-26b-a4b-it`, temporary Wrangler remote binding. The application enforces 4K. Provider context capacity, hardware and threads are outside Frontbase's control. | Same workspace API. Cancellation at the client, continued service after cancellation and access changes. No proof that upstream computation or billing stopped. |
| Browser visitor | A separately published public profile with clock access. Local assets, real model and service worker. | Fresh installation, interrupted download and range resume, process restart with the origin unavailable, offline answer, history, reconnect and opt-out. The sync endpoint is a local idempotency fixture. |
| Docker visitor | Separate public profile. The visitor endpoint uses its own fixed output and time limits. | Unpublished profile hidden. Forged instructions, tools and loop overrides rejected. Injected failure returned 503. Recovery streamed a compass explanation in 13 updates. |
| Remote-only visitor | No published remote inference adapter for visitors. | A Docker profile on the remote-only app had an unavailable public projection (404). Anonymous chat returned 401 without contacting Workers AI. |

The workspace revision is published once per independent database as revision 2. The effective serialized profile hash is `53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3`. The [test profile](../../scripts/research/frontagent-runtimes/bank.mjs) uses the default prompt, Smart with exact calculation, two authorized read tools, writes denied, one tool step, two model passes, 45 seconds, temperature zero, thinking off and 96 output tokens. Each visitor uses a separate public revision. Reusing administrator instructions, workspace tools or continuation tokens in a visitor would violate that boundary.

## Measured results

The [workspace bank](../../scripts/research/frontagent-runtimes/bank.mjs) contains 20 checks per category. Each path scored **20/20** on calculation, extracting a field from competing records, refusing an unavailable operation, listing pages, clarification, selecting a page, cancelling a question, correcting an earlier choice and asking on duplicate records. There were **1,080/1,080** scored outcomes and **480 expected reads**, including **240 exact page IDs**, with zero wrong-source selections. Auxiliary revocation and setup reads are excluded. Several categories repeat a request pattern. The shared harness handles these without model generation. They measure control flow and authorization on this bank.

The [120 answer excerpts and timings](frontagent-runtimes-3h.csv) cover the same 20 questions per path. They required actual generation with no tool dispatch. The fixed English target checks the requested term, with misses retained even for near-synonyms. For example the bank expects “hot” and excludes “warm”. Extra prose can be wrong even when the target occurs. Docker Qwen named Jupiter correctly but added an inaccurate explanation. Treat these as keyword hits, not fully verified answers.

| Runtime | Target term | Nonempty | Multiple text updates | Median ms | P95 ms | Max ms | Min free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Browser Nano | 11/20 | 20/20 | 20 | 594.5 | 2,233 | 4,799 | 4,679 |
| Browser Mini | 12/20 | 20/20 | 11 | 564.5 | 1,003 | 5,627 | 4,433 |
| Browser Vision, text | 18/20 | 20/20 | 18 | 709 | 1,312 | 6,230 | 4,533 |
| Browser Qwen | 16/20 | 20/20 | 20 | 1,316.5 | 12,551 | 13,068 | 3,819 |
| Docker Qwen | 16/20 | 20/20 | 20 | 700 | 2,067 | 2,552 | 4,865 |
| Workers AI Gemma | 20/20 | 20/20 | 20 | 629.5 | 1,590 | 22,056 | 5,446 |

Timing covers the full generated response, including the first request. P95 is the 19th sorted time. The remote outlier had already consumed about 22 seconds before the first token. Browser updates count visible changes and hosted updates count text deltas. A single update may contain a complete one-word answer. Memory figures are sampled system headroom. Runs were serial with one generator, using existing weights. No saturation or sustained throughput claim.

## Iterations and recovery

- The first fault injection exposed a synthetic provider marker in the workspace text stream and console. Workspace stream failures now clean up timers and tools and return a fixed error. A real context allocation error retains a safe diagnostic. The [adapter tests](../../packages/backend/test/workspace-agent-profiles.mjs) exercise both binding types and check for a single attempt, no logged payload and a successful next request. The runtime probe injects both a thrown exception and a provider error event.
- Adding “Answer with just the name or term” to the Nano questions kept its score at 11/20. It recovered three and lost three. Leave it out of the prompt. Vision and both Qwen paths missed the closest star to Earth. Browser and Docker Qwen missed different other questions despite using the same weight file.
- The first remote-only negative test assumed every unavailable POST would return 404 or 405. Retesting a real published profile showed authentication stops the POST first. The check now verifies the hidden GET, refused POST, absence of a private projection and zero provider calls.
- The first oversized probe hit the HTTP body validator. A smaller valid input large enough to exceed the 4K budget reached the actual context check. Browser Qwen hid that diagnostic behind an SDK transport error. The browser now restores only exact local preflight messages, including after worker serialization. All four profiles rejected a stale selection and oversized input, aborted a Direct stream and generated again under the rolled-back policy.
- The hosted paths rejected a different account, a consumed token, a pending choice after a permissions change, a choice from before rollback and an invalidated sign-in. A new login succeeded. A rollback republishes the prior configuration as a new revision. Old pending choices remain invalid.
- The allocator still starts compaction at 2,458 tokens and caps input at 3,072 or the smaller amount left after reserving output, reasoning and any active tools. The [allocator tests](../../packages/agent/test-context-budget.mjs) exercise the boundaries. The short answers here do not establish speed at a filled 4K.

## Recovery and regression evidence

The Chrome visitor exercise uses a temporary profile. The test closes the first Chrome process after preparing the device. It launches another process from the same temporary profile with the server denying requests and the context offline. The service worker must restore the public prompt, previous conversation and device resources. The subsequent natural-language clock question must use the local tool and show six threads. A lost synchronization acknowledgement is replayed on reconnection. The two conversation entries and one note must appear once each. A different account must remain isolated, and opting out must survive another load.

Nano passed twice, including a fresh run from the rebuilt console bundle. Both installations recovered a forced 503 at byte 262,144, opened in a new browser process with the origin disconnected, and streamed 24 visible updates with six threads. Both recovered history and passed replay, isolation and opt-out. Minimum free system memory was 2,760 MiB initially and 3,736 MiB on the repeat. Each run used its own temporary profile. No real visitor data was involved.

Workspace checks and build passed serially with `FRONTBASE_SKIP_VERCEL_STAGE=1`. The pre-existing staged Vercel entry stayed unchanged. The normal console type check excludes these components, so a separate TypeScript run also checked the touched adapter and test with ES2023 libraries and strict checking aligned to the agent package. An initial run inherited the console's older compiler settings and failed in imported agent sources. The new test first requested a Node environment, which conflicted with the console's DOM setup. It now uses the normal console test environment. The complete focused rerun passed 106 tests in 11 files.

The agent test command passed, including 33 acceptance checks, context allocation, working state, intelligence, proposals and learning. The backend profile, model, adapter, verification, workspace, Studio, calibration and switching regressions passed. Existing mutation checks rejected 110/110 memory-access changes and 5/5 workspace changes, and the restored workspace baselines passed. No production rollout, registry publication or production sign-in was performed.

## Reproduce

Use Node 26, pnpm and Chrome. Build the workspace first. Point `CHROME_EXE` at the local Chrome executable. Use one model at a time. The browser fixture directory uses `lfm230.gguf`, `lfm350.gguf`, `vl.gguf`, `mmproj.gguf`, `mini.onnx` and `mini.tokenizer.json`. Set `FB_QWEN_FILE` and `Q_STOCK` to the pinned stock Qwen GGUF. The offline installer instead takes the original media filenames. The low-memory runs waited for roughly 4 GiB available before Chrome and about 5 GiB for Qwen. The model tests sample free system memory and interrupt at approximately 2.2 GiB. Host limits and unrelated activity can change the results.

```powershell
node scripts/research/frontagent-runtimes/hosted.mjs fixture --pilot
node --expose-gc scripts/test-frontagent-profiles.mjs "$FIXTURES" --catalog --system1 --runtimes nano
node scripts/research/frontagent-runtimes/hosted.mjs docker
node scripts/research/frontagent-runtimes/hosted.mjs remote
node scripts/test-offline-visitor-model.mjs nano "$MEDIA/LFM2.5-230M-Q4_K_M.gguf" "$MEDIA/model_int8.onnx" "$MEDIA/tokenizer.json" --local-media --restart --interrupt-install --isolated --natural --clock
```

Repeat the workspace command with `mini`, `vision` and `qwen`. Add `--concise` for the wording experiment. Set `FRONTAGENT_PILOT=1` for two questions per browser category. The hosted pilot flag is `--pilot`. Fixture text is synthetic and excluded from quality results. Docker requires a local `frontbase-frontagent:local` image. Its test server binds a random loopback port, mounts the GGUF read-only and stops on exit. The remote command uses live inference. Set `FRONTAGENT_AI_CONFIG` to an isolated Wrangler JSON file containing only name, account ID, compatibility date and a remote Workers AI binding named `AI`. Authenticate separately. The [runtime adapters](../../scripts/research/frontagent-runtimes/provider.mjs) send synthetic test prompts only.

## Boundaries

- One published policy per test workspace with a separate public profile. Existing production profiles and billing were untouched. This does not exercise the production hosts, public network proxies, all connected providers or live customer data.
- Stock Qwen is distinct from the experimental Horizon weights. Vision used text. Long-context behavior, deliberate model switching, image inference, provider-side cancellation, sustained load and physical device eviction need separate tests.
- Roll back by republishing the previous workspace revision. A browser with stale settings must refresh before making further reads. Revision rollback affects policy. Reverting a code deployment would require restoring the prior application build.
- Next use a separate holdout of natural questions with authorized evidence and missing facts. Grade the complete answer and abstention separately from a target term. Keep the first saved, permission-checked reactive view as the next product step in Module 4.
