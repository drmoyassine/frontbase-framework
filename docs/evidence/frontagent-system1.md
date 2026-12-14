# FrontAgent System 1 qualification

Development branch codex/frontagent-system1, based on the [0.6.0 release merge](https://github.com/drmoyassine/frontbase-framework/pull/60). These changes are separate from the 0.6.0 archives.

For the original classifier run without a dedicated greeting filter, see the [93-turn catalog comparison](frontagent-catalog-system1.md). For current LFM routing see the [0.45 cutoff and verification](frontagent-catalog-policies.md).

## Local Nano regression check, 2026-12-14

Using a local console build in headless Chromium, run the real Nano Q4_K_M decoder at 8,192 tokens with six CPU threads. Use the published-profile shape with only the built-in clock enabled and a reconstruction of the reported three instruction blocks. Start each prompt as a single user turn. Serve the pinned weights, MiniLM encoder and tokenizer locally. Check the routing status, native tool proposals and executed calls separately. This checks the reported behavior, without using a live account.

| Prompt | Earlier build, MiniLM off | Earlier build, MiniLM on | Revised routing, MiniLM ready |
| --- | --- | --- | --- |
| hi | Asked for date/time information | Greeting | Greeting, zero tools offered |
| Hi | Called the clock | Greeting | Greeting, zero tools offered |
| What time is it? | Called the clock | Declined the request | Clock alone offered and called once |

The exact refusal on the lowercase greeting did not reproduce. These observations cannot establish which files or settings were present in the reported browser. The final run used the shared runtime assets under the visitor asset directory. A separate check with that directory missing exercised the unavailable-encoder path. Both greetings were still tool-free and the explicit time request retained the authorized read. No greeting-specific filter was used. The three prompts do not establish general model quality.

## Bare greetings (historical)

This was a clock-only experiment. The subsequent [full-catalog experiment](frontagent-catalog.md) removed the social-turn filter from native and text mode.

On 13 December 2026, fresh Workspace Agent chats in isolated local Chrome used the published default prompt and the stock Q4_K_M browser models at 4K and six CPU threads. Each received the exact text “hi” first with only the clock granted, then without any tools. MiniLM was off. The original smoke test used an explicit introduction request and no tools.

| Model | Before with clock | Before without tools | After with clock |
| --- | --- | --- | --- |
| Nano | Refused the request | Normal greeting | Normal greeting |
| Mini | Called local_date and reported device time | Normal greeting | Normal greeting |
| Vision | Discussed unavailable tools and the clock | Normal greeting | Normal greeting |

After the change, each model gave the same greeting with and without clock access, with nine visible updates and 37 context tokens on each attempt. The LFM models were responding to the availability of tools even though no action was requested. The text-mode fallback also had an unconditional clock prefix. The new guard matches the entire message. Unit tests cover a greeting followed by a clock question. Results are for these six pairs of local turns. They do not establish universal model behavior.

## English routing

The [worker](../../packages/console/src/components/agent/miniLMWorker.ts) shares one MiniLM embedding between tool ranking and [the classifier](../../packages/console/src/components/agent/system1Classifier.ts). The frozen system1-en3 parameters from the earlier synthetic English experiment use 384 embedding values and 72 text features. The weights file records the size of the original fit (971 synthetic examples) and the pinned encoder fingerprint. No new training or production data collection was performed.

A replay of stored vectors from the prior 165-case holdout returned 145 correct intents, 145 correct support decisions and 156 correct complexity levels. Clarification recall was 16 of 30 with five false positives. This regression check reuses earlier examples. The scores are uncalibrated. Follow-ups retain conversational context. The exact read parser matched the prior 40 positive and 80 negative shortcut fixtures. Only the literal parser can trigger a direct read. The model path still enforces the same grants and confirmation checks.

[Reproduction guide](../guides/frontagent-browser.md#reproduce-the-offline-browser-smoke-test). The local browser fixture returned the synthetic page title Orchid Observatory from one authenticated-route mock in 207 ms on the first exact read. No decoder or encoder was requested for that turn. The separate rank probe had already run and released its worker. This latency includes local UI and simulated network time. Live API performance remains unmeasured.

## Verification

The development build passed the recursive checks and build with one package at a time. The console agent suite passed 141 tests. The final focused run passed 66 tests, including the 14 new policy cases. These runs overlap. A separate TypeScript check of the agent folder still reported ten errors in untouched files (agent profile, token and budget handling, workspace tool typing, Zig tests and the test setup). No changed file was flagged.

The local browser smoke ran serially with a 2,950 MiB start guard, a 2 GiB stop guard and garbage collection between models. All three models streamed an introduction, ignored the clock on a bare greeting and used pages_list once for a multi-clause request. Vision answered “Red” for the image. The existing backend tests for workspace profiles, model authorization and requests passed. The backend mutation suite detected all 24 injected faults and restored the source files. Compatibility conformance found 252 conforming operations and zero violations out of 334 operations. The other 82 were 31 disabled external operations, 50 expected refusals and one fixture limitation. No remote deployments, model training or profile changes were made during this verification.
