# FrontAgent 9E–9I · Verified evidence and bounded handoff

29 December 2026 · Local worktree on `codex/frontagent-9d` after `ca21a01d` (9D). [Plan](../plans/frontagent-modules-9-11.md) · [Counts, hashes, timing and lifecycle](benchmarks/frontagent-9ei/results.json). Synthetic data only. No release, consumer changes or production traffic.

## 9E · Context and mixed requests

Smart can combine an explicit guidance question with a whole-workspace page list or page count. The [shared policy](../../packages/agent/src/control-plane/workspace-discovery.ts) accepts a narrow two-clause grammar. It requires the standard instructions, no custom response or tool instructions, a granted read-only `pages_list`, a matching reviewed topic, an eligible destination and an available tool step. The host and device adapters use their existing profile-bound tool endpoints. They verify the page result and current grant, then reread the guidance before returning both. The two receipts render directly without sending the page data to a model. No other tool, write, arbitrary filter or chain is enabled. For a strict library caller without an independent read, ask for separate requests.

The [budget planner](../../packages/agent/src/control-plane/context-budget.ts) reports counts and omission reasons. The device combines eligible optional references with working state. Exact field reads, linked facts and required excerpts remain isolated. At 4,096 tokens the first pressure signal is 2,458. The input limit is 3,072 or less after reserving output, reasoning and a tool result. With 800 output and 600 for tools the limit is 2,696. The test fits goal, working summary, complete recent exchanges, application context, tools and required evidence while preserving the prefix. Oversized required evidence remains an error. In the short matched Custom sample all 27 routes and 12 requested action answers passed. This sample does not establish an optimal allocation.

Two iterations were necessary.

1. Changing the same card object during the page call defeated the old identity comparison. The grant now pins topic, stamp, revision, skill, conditions and qualifiers by value. The regression also checks refusal, duplicate grants, cancellation, corrupt results and removal of access.
2. In a strict evidence-only pilot Nano copied the correct action, then invented pages on **4/4** paired prompts. All hit the output limit. The strict path now requests separate questions with zero generation or tool calls. The ten-case replay explicitly requires this response. It receives no credit for completing a page query. Ordinary authorized pairs must actually produce both the action and the seeded page.

## 9F · Discovery and degraded operation

Eligible Smart turns use the device or host embedding adapter when available. The authenticated console identifies semantic search, disabled or unavailable encoding, invalid vectors, device-only operation or missing reference storage. Diagnostic strings are drawn from a fixed set. There is no embedding download or paid provider fallback on the server. A host must configure the adapter and assign a reviewed library. Private device notes do not become hosted guidance. A stale or denied assignment fails closed.

Chrome retrieved the four device categories online and disconnected with 384-dimensional vectors, including a saved view and a component. No revoked or forgotten item returned. A previously scheduled workspace sync failed offline as expected. No offline model download occurred. Cold and reordered labels, partial coverage, edits, regrant, unavailable encoder and recovery ran on browser and native MiniLM. Live-only sources still need a connection.

## 9G · Recovery and 9H · Coordination

The [server slot](../../packages/backend/src/api/routes/workspace-run.ts) remains per tenant and owner. The [shared state machine](../../packages/agent/src/control-plane/workspace-policy.ts) records revision, approval ID, operation, pending steps, pinned field positions, outcome of each attempt, deadline, token limit and controller. The server keeps a digest binding the approved payload and destinations. No second copy of the submitted text is kept in this checkpoint. The original request must be supplied again. Review results and the final reply follow existing storage and clear rules.

- Independent turns stay local to their chosen execution path. Explicit fallback escalates only along the approved chain and only after an eligible skip or clean pre-stream refusal. An ordinary background request delegates one reply. A checked handoff explicitly transfers control of that reply to the claimed destination. This does not transfer account ownership, conversation history or permission to make a second delegation.
- One reviewer consults and two collaborate serially under a shared output allowance. They see only the approved request and their individual instruction. The user may require exact fields. A partial or mismatched pair never publishes either reply. Unchecked model text remains unverified.
- Limits are one active slot, depth one, serial execution, at most two distinct reviewers or four distinct fallback targets, one absolute turn deadline and profile output bounds. These are work limits. There is no monetary price oracle. No automatic migration to a paid service.
- The server persists a claim with compare-and-set before the provider call. The original approval can be continued once while still valid and only before the first claim. A stale approval, cancellation, change of recipient, timeout or uncertain send cannot be replayed. The UI keeps the approved payload only while mounted. After loss of the payload or an ambiguous receipt, observe the stored state and require a newly reviewed start. Interactive streams remain observe-then-restart.
- [Crash and race tests](../../packages/backend/test/workspace-checkpoint.mjs) cover simultaneous resumption, changed payload or destination, cancellation, revision, expiry, stale grants, refused dispatch, controller changes and partial reviews. An independent two-process database test verifies 20 completions, 20 late replies suppressed and one producer loss without a repeated send.

## 9I · Independent qualification

Published revision 2, Smart profile SHA-256 `e95bb24ad7ff9e098e94f2e22d331d4b50145ca0204b149a21b1efaf6a77c7b7`. Same settings and pinned synthetic fixtures across adapters. Local Chrome, wllama Nano `LFM2.5-230M-Q4_K_M.gguf` SHA-256 `7bbd90384d3deffe4c646ec9643b212802d32d4ce417c90a1ec9282100650062`, MiniLM WASM or native ONNX with encoder and tokenizer digests in the receipt. Six observed generation threads in Chrome, six configured native encoder threads. Each heavy job ran separately. No real user data. The ten new domains were fixed before evaluation. Strict cases are a replay of those domains after the mixed-request correction, not a second unseen set.

| Scope | Browser | Docker adapter | Remote adapter |
| --- | ---: | ---: | ---: |
| Original Smart bank | 171/171 | 133/133 | 133/133 |
| New Smart bank | 90/90 | 70/70 | 70/70 |
| New strict evidence decisions | 170/170 | 170/170 | 170/170 |
| New Smart exact actions, literal and paraphrased | 20/20 and 20/20 | Intercepted | Intercepted |
| New strict exact actions, literal and paraphrased | 20/20 and 20/20 | Intercepted | Intercepted |
| Wrong sources in the combined policy | 0 | 0 | 0 |

Ordinary host comparisons omit the two browser-specific probes per subject (standalone page replay and withdrawal after generation). Strict categories include revocation, late changes, destination, duplicate, superseded, tenant, pressure, disabled skill and mixed refusal. The strict runner additionally checks ten late revocations in the browser. The 95% target is directional. Small samples are not a population guarantee.

In the fresh hosted comparison, lexical-only matching found 1/20 paraphrases. Semantic-only matched 20/20 but resolved three ambiguous questions incorrectly. The combined policy used qualifiers and withheld all 20 ambiguous questions. Browser warm first text p50/p95 was 1,478/1,884 ms on the original bank and 1,892/2,809 ms on the new bank. Native ranking on the new bank was 3.05/7.48 ms and 2.98/7.59 ms. Reported cache reuse p50/p95 was zero for the independent ordinary browser turns. No speedup is attributed to the prefix. Browser minimum sampled free RAM was 3,102 MiB across the final main runs. During the separate console bundle build a sample reached 2,010 MiB, below the 2 GiB reserve. It recovered to 3,855 MiB by the time the build process was checked.

### Live model calls in the isolated harness

The local fixture publishes the workspace profile, verifies the active revision and binds a reviewed knowledge source. The remote and Docker paths call the same authenticated workspace endpoint. The provider gets one current action request with the selected guidance. The fixture traps the wrong source, private history, stale guidance, page content and tool definitions before transmission. Answers are compared case-insensitively after trimming, removing an optional `Action:` prefix and one final period. Withholding a supported answer would count as an extraction miss.

Workers AI returned **6/6** literal and **6/6** paraphrased actions using `@cf/google/gemma-4-26b-a4b-it`. Exactly 12 requests were sent with explicit approval for potential charges. First-token p50/p95 across those requests was 743/1,223 ms. Local free RAM bottomed at 3,338 MiB. The six ambiguous turns and three paired reads needed no paid calls. In all, 21/21 decisions with no wrong source. This is the first three domains only, under the approved cap. Hardware, provider-side cache statistics and final billing are unknown.

**VPS Docker · 40/40 exact actions.** This was a two-stage test. The signed-in local fixture ran native MiniLM at six threads and the same published Smart profile. It verified 70/70 policy decisions on subjects 26–35. A disposable server on the test VPS replayed the 40 exact inference payloads. Each SHA-256 matched the corresponding local request. Actual stock Qwen3.5-0.8B Q4_K_M emitted 20/20 literal and 20/20 paraphrased answers, every one with a normal stop. No reply contained the competing action. The other 30 local policy decisions required no generation. The [redacted replay](benchmarks/frontagent-9ei/vps.json) keeps individual hashes, timings and verdicts without text. This checks provider inputs and actual generation, not one uninterrupted stream through the deployed app. The local Docker Desktop run was replaced with VPS replay because of low free RAM.

- The image matched the current test stack at execution. The GGUF digest was `bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517`. Qwen ran with thinking off, temperature zero and 64 output tokens. [Horizon Bounded](frontagent-qwen-3-0q5.md) remains a separate experimental reasoning reference. There were no weight edits in this run.
- Runtime properties confirmed a 4,096-token context. Startup logs confirmed six threads on a four-vCPU VPS, with the inference container capped at 3.5 CPU equivalents and 1,090 MiB. This is not a six-core speed measurement. First text took 1,539 ms on the first request. The next 39 had p50/p95 of 810/1,260 ms to first text and 1,504/2,272 ms to completion. Prefill was 806/1,254 ms and decode 658/1,061 ms. VPS free RAM never sampled below 2,816 MiB during generation. Local fixture preparation bottomed at 2,741 MiB.
- Setup encountered an absent Compose override, an obsolete image reference following an independent deployment on the test stack, and insufficient free RAM for the initial launch settings. The source was reapplied, current image IDs verified and the memory cap reduced before generation. There were no retries of model answers. The model read the existing volume read-only and listened on loopback. Only the authenticated synthetic results endpoint used temporary HTTPS. Its inherited CMS health check expected the application on another port and did not validate the reporting endpoint. The endpoint itself returned a complete receipt. The temporary service and domain were removed. The service list and monitor showed no remaining test job. The six existing containers retained their IDs from the pre-run check and were healthy after cleanup.

The browser's first ordinary request on the fresh bank took 6,564 ms to first text. Warm prefill and decode p50/p95 were 1,595/2,254 ms and 97/356 ms respectively. The browser and provider timers measure different stages. No conclusion about hardware superiority follows. Recorded memory values are host free memory samples, not peak per-process usage.

### Connected Docker follow-up · PR #97

The [post-fix rerun](benchmarks/frontagent-10/connected-9i.json) on `6c753443` confirmed the conflict refusal, both identity checks, 40/40 exact answers, 20/20 clarifications, 10/10 mixed reads, 10/10 live revocations and a single dispatch on cancellation. Zero wrong sources. [PR #97](https://github.com/drmoyassine/frontbase-framework/pull/97) merged at `c57ddbba`. The earlier receipt below is the pre-fix run.

A disposable VPS application built from `9080a92b` ran the real sign-in, in-memory SQLite stores, published Smart revision 2, native MiniLM, hosted harness and Compose transport in one streaming request per case. The application and the separate llama.cpp container shared loopback. The stock Qwen image and weights matched the replay. The job requested six threads for generation and batch at 4,096 tokens on four vCPUs (3.5 CPU limit on generation). Only aggregate results were exposed to an authenticated report reader. The test used no credentials or state from the installed app.

- [Receipt](benchmarks/frontagent-9ei/connected.json) · 40/40 exact answers, 20/20 clarifications, 10/10 mixed reads, 10/10 revocations, two identity denials, zero wrong sources. The 41st dispatch was a separate cancelled turn. No second dispatch was observed in the cancellation check. This covers interrupted streaming. See 9G for separate crash recovery tests.
- In the first pilot, revoking only a copy of a grant returned HTTP 200. The host still authorized the original assignment. Reproduction confirmed that withdrawing the authoritative grant returned 403 before dispatch. The successful run revoked that live grant on each subject. The follow-up guard also rejects conflicting or incomplete grant pairs when an adapter supplies them with the recipient identity. It cannot grant access. The card still has to verify its own live permissions.
- To repeat, build the agent and backend and transpile the example's Docker adapter, garage and hosted completion modules and the clock tool beside their TypeScript inputs in a disposable Linux image. Provide pinned native ONNX Runtime 1.27.0 and tokenizers 0.2.0. Use the public media directory read-only with model_int8.onnx and tokenizer.json. Run a single private `frontagent:8080` server as above. Set `FB_AUDIT_BANK=26,27,28,29,30,31,32,33,34,35` and invoke `await connected('/media')` from [the runner](../../scripts/research/frontagent-runtimes/connected-9i.mjs). The checked-in runner adds the conflicting-grant regression after the original 70 decisions. No external assignment or model port is needed.

## Checks and remaining work

- Serial `pnpm --workspace-concurrency=1 -r check` and `pnpm --workspace-concurrency=1 -r build`, agent tests and `pnpm quality:packages` passed. The rebuilt `examples/cf-full/dist/vercel.mjs` and the tracked working copy `examples/cf-full/api/cms.mjs` match at Git blob `3c1f6abc80a9b3fa8579058205f88e384ca03b18`. The HEAD comparison in `scripts/ci/vercel-snapshot.mjs` passed at `fae45b6f`. The generated function embeds dashboard asset names. Use the integrated 9H or later tree for deployment. 9E–9G are source checkpoints.
- During commit separation, the discovery suite passed on each of the four source checkpoints. The recovery and coordination checks passed 13 scenarios at 9G and 19 at 9H. The additional snapshot comparison briefly sampled 1,835 MiB free locally. No further model runs were needed.
- 185/185 console assertions across 12 suites. An extra TypeScript check on the five touched console entry points found 25 diagnostics in imported dependencies, also present under the 9D source overlays. It initially found one additional callback type mismatch. Fixed it and verified zero added and zero removed diagnostics. The comparison used the same working dependencies and compiler settings in both passes. It does not establish a clean full-console typecheck.
- Backend discovery passed 24/24 twice. With competing sources it selected 16 and withheld 24 of 40 as expected. The checkpoint suite passed 19 scenarios. The handoff fixtures include 20 cases per category across isolation, recovery, handoff, replay, denial and cancellation. No live scheduling, external messaging or production changes.
- The compatibility gate reported 252 conforming operations, 50 expected refusals, 31 external-disabled cases, one blocked fixture and zero divergences out of 334. Review-field mutations rejected 11/11 and memory-access mutations rejected 130/130. F6.1 parity, the offline replication fixture and package budgets passed.
- The final default-instruction guard preserves custom prompt restrictions. A repeat on subject 26 passed all ordinary routes in Chrome and both adapters. Its sampled minimum available RAM was 2,830 MiB. The full ordinary runs preceded the guard. The matched Custom sample changes the allocation, not the prompt.
- Five invalid local copies of the remote receipt were rejected. They changed the selected source, dropped a dispatch, changed the revision, repeated a subject or added a thirteenth dispatch. No provider calls were made during these checks.

For regression run these after the workspace build. Use the same browser and ONNX assets for the longer checks below.

```powershell
pnpm --filter @frontbase/agent test
pnpm --filter @frontbase/backend test:discovery
pnpm --filter @frontbase/console exec vitest run --maxWorkers=1 --no-file-parallelism WorkspaceGraph.test WorkspaceLoopEditor.test localReferenceTurn.test WorkspaceHandoff.test deviceInference.test frontagentTools.test miniLM.test publishedProfiles.test visitorTools.test wllamaSession.test miniLMAssets.test system1Policy.test
foreach ($suite in 'workspace-models','agent-knowledge','agent-smart-discovery','workspace-checkpoint','workspace-run','workspace-run-fields','workspace-run-processes','workspace-review-fields-mutation','agent-memory-mutation') {
    node "packages/backend/test/$suite.mjs"
    if ($LASTEXITCODE) { throw "Failed $suite" }
}
node packages/backend/test/compat-conformance.mjs --gate
node scripts/research/frontagent-runtimes/f61-parity.mjs
node packages/frontagent/test/offline-replication.mjs
pnpm quality:packages
```

**Rollout and recovery.** The local integration has no new deployment, automatic model installation or database migration. If withdrawing the change, first stop starting background jobs and inspect any in-flight claims. Preserve the receipts, wait for expiry and resolve uncertain effects independently. Never replay an ambiguous task. Rebuild from the 9D baseline in a separate worktree and keep the API snapshot paired with that build. Older code cannot resume with these checkpoints. Keep later local changes for review.

## Reproduction

Build the worktree first. Use Node 22 where supported. Local verification used Node 26.7.0 with pnpm 10.15.1 and the example's Node 22 engine warning. Set `FB_AUDIT_MEDIA` to the existing local assets and `CHROME_EXE` to the installed browser. No test requires access to a production application. Run one command at a time and stop at the first failure. Use a fresh private log directory with sufficient free RAM.

```powershell
$run='scripts/research/frontagent-runtimes'
$out=Join-Path $env:TEMP ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $out | Out-Null
$prefix=Join-Path $out '9ei'
$env:FRONTBASE_TEST_BROWSER_RESERVE_MIB='3000'
$env:FRONTAGENT_DISCOVERY_BANK='9a'
$env:FB_AUDIT_EMBEDDINGS='1'
$env:FB_AUDIT_PAGE_REPLAY='1'
$env:FB_AUDIT_LOCAL='0'
$env:FB_9E_CUSTOM='0'
$env:FB_AUDIT_PROMPT=''
function Test-DiscoveryBrowser([string]$name) {
    node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> "$prefix$name.log"
    if ($LASTEXITCODE) { throw "Failed $name" }
}
$env:FB_DISCOVERY_9D='1'
$env:FB_AUDIT_BANK=(7..25) -join ','
Test-DiscoveryBrowser full
node "$run/hosted-9d.mjs" $env:FB_AUDIT_MEDIA *> "${prefix}hosts.log"
if ($LASTEXITCODE) { throw 'host replay' }
$env:FB_AUDIT_BANK=(26..35) -join ','
Test-DiscoveryBrowser independent
node "$run/hosted-9d.mjs" $env:FB_AUDIT_MEDIA *> "${prefix}holdouthosts.log"
if ($LASTEXITCODE) { throw 'host qualification' }
node "$run/native-9c.mjs" $env:FB_AUDIT_MEDIA *> "${prefix}native.log"
if ($LASTEXITCODE) { throw 'strict host' }
$env:FB_DISCOVERY_9D='0'
Test-DiscoveryBrowser strict2
$env:FB_DISCOVERY_9D='1'
$env:FB_AUDIT_BANK='26,27,28'
node "$run/qualification-9i.mjs" capture $env:FB_AUDIT_MEDIA *> "${prefix}capture.log"
if ($LASTEXITCODE) { throw 'transport capture' }
$env:FB_9E_CUSTOM='1'
Test-DiscoveryBrowser custom
$env:FB_9E_CUSTOM='0'
$env:FB_AUDIT_LOCAL='1'
Test-DiscoveryBrowser offline
$env:FB_AUDIT_LOCAL='0'
node "$run/summary-9i.mjs" $prefix
```

The [live runner](../../scripts/research/frontagent-runtimes/qualification-9i.mjs) verifies every synthetic payload, zero prior private text, correct evidence and no attached tool definitions immediately before the provider call. The capture smoke exercises the transport with a fixed reply. For a live Docker run use the existing `frontbase-frontagent:local` image, `Q_STOCK` pointing at the checksum-pinned Qwen GGUF and `FRONTAGENT_TEST_THREADS=6`. Set `FB_AUDIT_BANK` to the ten IDs 26 through 35, comma-separated. Use `docker` in place of `capture` and save the log under the matching name. The local adapter is loopback-only, does not pull and closes its disposable container. For an explicitly authorized Workers AI test only, set `FRONTAGENT_AI_CONFIG` to the isolated Wrangler binding and `FB_9I_ALLOW_REMOTE=1`. Use `remote` and only IDs `26,27,28`. The remote limit is twelve model requests. Provider thread count and physical hardware remain unknown. Re-run the summary including any completed logs. Do not record credentials.

To verify the saved VPS run without contacting a provider, keep the ordinary three-ID capture log above. Run this separate ten-ID capture with the same assets after the workspace build. The local capture contains synthetic text, so keep it out of Git. The summary fails on an input digest mismatch or a changed profile, case order, thread count or source. Do not count offline verification of this receipt as new inference.

```powershell
$env:FB_AUDIT_BANK=(26..35) -join ','
$env:FB_9I_VPS_FIXTURES='1'
node "$run/qualification-9i.mjs" capture $env:FB_AUDIT_MEDIA *> "${prefix}vpsinput.log"
if ($LASTEXITCODE) { throw 'VPS preparation' }
$env:FB_9I_VPS_FIXTURES='0'
$replay=Get-Content -Raw docs/evidence/benchmarks/frontagent-9ei/vps.json | ConvertFrom-Json
'9I replay '+($replay | ConvertTo-Json -Depth 10 -Compress) | Set-Content "${prefix}vps.log" -Encoding utf8NoBOM
node "$run/summary-9i.mjs" $prefix
```
