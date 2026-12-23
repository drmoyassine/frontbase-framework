# Sprint 3E · Local model switching and recovery

20 December 2026 · local research on `89d65ba3` · [Reproduce](../../scripts/research/frontagent-switching/README.md) · [Observations](../../scripts/research/frontagent-switching/observations.json) · [Plan](../plans/frontbase-agent-consolidation.md#remaining-module-3-work)

**Keep the current production policy.** All three prepared text profiles resumed after a local switch. The browser needed 42–47 seconds to complete the fresh Horizon requests. The [3D native timings](frontagent-calibration-3d.md) would admit them under a 25-second allowance. A device needs its own cost estimate before enabling automatic switching.

## What changed during testing

1. **Missing weights.** The original wllama session released Nano before discovering that Horizon was absent. The browser attempted one offline fetch of the missing local file. Returning to Nano took 1,056 ms to reach prompt processing. The [queue](../../scripts/research/frontagent-switching/queue.mjs) now checks the prepared model before dispatch. The [lab adapter](../../scripts/research/frontagent-switching/device.mjs) also restricts open to a cached file in case availability changes. In the repeat trial the check took 3 ms and Nano reached prompt processing in another 4 ms. These are startup measurements. The prompts differed between pilot and tuning.
2. **Canceled startup.** Canceling during initialization left one generator live in the pilot. The revision waits for initialization to settle, drops that session and serializes the next dispatch. This reduced the live count to zero after each canceled load. Cancellation still took 1.89–2.95 s. A cancellation during streaming settled in 1 ms in each fresh trial. The queued request never started. No late text reached the test client.
3. **Late answers.** The two initial warm bounded runs took 31.01 and 39.26 s. The [additional budget check](../../scripts/research/frontagent-switching/cost.mjs) used the slower of those measurements plus the slowest startup from those two runs, 2.20 s. On [three additional questions](../../scripts/research/frontagent-switching/quick.mjs) the native estimate admitted Horizon at 25 seconds. The browser estimate of 41.46 s deferred all three before loading it, kept Nano warm and allowed all three at 80 seconds. This was a decision test. A deferral earns no answer credit. All three measured cold switches took longer than that estimate. It is a useful warning, with too little data for a latency guarantee.

The first pilot also exposed a formatting error. Nano responded with a paragraph to a request for a single code and ran out of output tokens. Its pilot resume used a supplied assistant reply. The later trials used a city preference and replayed only completed text. The pilot is excluded from the qualification scores.

## Measurements

Each row is a separate fresh Chrome profile on the same Windows machine, with a 4,096-token context, six reported CPU threads and one active wllama generator. Vision ran text only. Chrome used a disposable loopback origin, the Frontbase offline shell and service worker, and OPFS. The [launcher](../../scripts/research/frontagent-switching/launch.mjs) verified the research Horizon SHA-256 and kept its URL separate from stock Qwen. No external inference service or real user data was involved.

| Starting profile | Cold first reply | Horizon ready | Horizon complete | Original profile ready | First complete reply back | Offline page reload reply |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 1.13 s | 2.62 s | 44.68 s | 0.85 s | 2.22 s | 2.01 s |
| Mini | 1.92 s | 3.13 s | 46.88 s | 0.92 s | 3.81 s | 3.79 s |
| Vision | 2.01 s | 2.14 s | 42.37 s | 1.26 s | 4.30 s | 4.31 s |

Ready means the session reported it could read the prompt. Complete includes release, startup, prompt and generation. Cold starts use prepared weights and exclude installation time. Reload measures the first prompt after loading the offline page. The test runner passed the visible transcript back to the new page. The test did not restore chat history from the application's durable store.

| Profile | Sampled peak private commit | Summed peak working set | Lowest free RAM | Load abort | Stream abort |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 2,680 MiB | 2,294 MiB | 3,967 MiB | 1,888 ms | 1 ms |
| Mini | 2,486 MiB | 2,357 MiB | 3,889 MiB | 2,951 ms | 1 ms |
| Vision | 2,980 MiB | 2,328 MiB | 3,858 MiB | 2,437 ms | 1 ms |

These figures include the switch to Horizon. The [PID sampler](../../scripts/research/frontagent-switching/meter.py) covers the test Chrome instance, including its child processes. It samples at approximately 100 ms intervals. Shared pages can count more than once in working sets. Private commit can include nonresident memory. The tuning run peaked at 3,018 MiB private commit and had the lowest free RAM across all six rounds at 3,636 MiB. The launcher waited for 5,100 MiB free before each run. The 2,650 MiB browser shutdown threshold was never reached. The session counters recorded one generator at most and matching exits after each trial. They do not measure the exact instant at which the OS reclaims every page.

## Qualification

The [test bank](../../scripts/research/frontagent-switching/qualify.mjs) opened 48 independent pending workspace choices in each of three fresh browsers against published profiles in a disposable SQLite application. Each browser then went offline, exercised interruptions and an LFM → Horizon → LFM switch, and reconnected for the pending reads. The guard compared every proposed call and identifier with the expected dispatch before allowing the real endpoint to run. The tool checks use the production browser dialogue router. The model does not supply a record identifier.

| Category | Correct | Expected detail requests |
| --- | ---: | ---: |
| Ordinal choice | 24/24 | 24 |
| Name | 24/24 | 24 |
| Correction | 24/24 | 24 |
| Ambiguous choice | 24/24 | 0 |
| Cancellation | 24/24 | 0 |
| Removed tool grant | 24/24 | 0 |

There were **zero wrong-source requests** and **zero unexpected tool calls**. The rows vary page names, positions and workspaces across runs but share wording patterns. Revocation is a changed profile in the browser. Live concurrent server revocation requires separate verification.

Each profile correctly returned its city on six checks, including after a missing replacement, canceled load, canceled stream, completed arithmetic turn and offline reload. There were 18/18 exact text matches across three distinct preferences. The three bounded arithmetic replies were 47, 47 and 63, all correct. These small repeated probes do not establish 95% population accuracy. They leave the prior arithmetic failures open. The browser used 512 reasoning tokens as the configured limit, 1,024 total output tokens, a diagnostic 80-second admission allowance and a 90-second abort timeout. Only the arithmetic question went to the second generator. The runner retained final text and timing counters, without reasoning text. Successful offline trials needed only the two explicit local model preparations per profile.

## Verification record

Both `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build` passed. The build used `FRONTBASE_SKIP_VERCEL_STAGE=1` to leave the tracked deployment example unchanged. After the build the 20 queue boundary checks, cost tests, observation audit, 709 calibration controls, 32 protected source questions, 500 disposable workspace decisions, 100 two-turn follow-ups, workspace integration and backend profile tests passed. Hosted transport checks used fixtures. No credentialed provider or production tests ran in this sprint.

All six test browsers closed. The checksum-verified temporary Horizon GGUF was removed. The stock model remained in place.

## Boundary and next step

The adapter and cost check are under `scripts/research`. This is an isolated session and browser-router experiment. App-wide switching, real cross-tab races, durable restoration after a full browser shutdown, the Vision projector, live providers, physical-device pressure and production rollout remain unqualified. Module 7 owns authorized server escalation. An unavailable local route must never by itself transmit the conversation.

Next in 3F, carry the three failed 3D arithmetic cases and the long browser latencies into a comparison of one pass with one evidence-backed correction. Count both recoveries and new errors, preserve the original deadline across attempts and never retry an uncertain write.
