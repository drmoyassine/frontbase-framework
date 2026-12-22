# FrontAgent F6.4 · Short requests and field extraction

22 December 2026 · Local work after [F6.3](frontagent-foundation-f63.md) `a89ffeb3`. [Handoff](frontagent-foundation-f7.md).

## What changed

For a standalone factory Smart turn without extra instructions, context, tools or skills, the harness isolates a declared scalar and asks for an exact copy. An explicit omission passes only the relevant clause and requested fallback. Short one-word tasks have a separate instruction. All user values stay in the user message. The output validator still rejects partial values, IDs, guessed competitors and unverified fields. These are harness-assisted answers. They measure source handling plus generation, not independent model reasoning.

In the original title/subtitle failure, Browser Qwen hit the 96-token output limit at about 24 seconds. The context window was 4,096. The revised pilot recovered that case. The browser stream now distinguishes output limits, filters and interrupted turns. The hosted test records elapsed time, text presence and abort state without recording private messages. The server reserves five seconds of its 45-second budget for a checkpoint. Do not infer a provider fault solely from a stop near 40 seconds. No deadline extensions or blind retries of effects.

## Pilot selection

Repeated exploratory probes used 25 extraction cases and 30 one-word tasks. Nano extraction was 15/25 on F6.3, 16 with a compact directive, 15 with labels and quotes, 14 with a verbatim instruction, 9 with a label/value pair, and 23 with a plain repeat request. The latter also gave Mini 24/25 and Qwen 25/25. One-word answers remained weak at 9/30, 6/30 and 17/30 respectively. Interrupted pilots were excluded from complete comparisons. Treat the pilot as development evidence only.

## First frozen run, interrupted

The English tasks use new records and related control templates. Each browser used six threads at 4K. The benchmark ran serially. After repeated RAM interruptions the queue was stopped early. The recorded prefix contains 1,717 first attempts, including failures. The 100-per-category bank was **not** completed. Do not extrapolate from uneven prefixes. No scored final response or tool call selected a wrong source or made an unexpected access. Eight Qwen proposals contained forbidden text before validation.

| Category | Mini | Browser Qwen |
| --- | ---: | ---: |
| Single | 77/91 | 52/52 |
| Multiple words or units | 69/92 | 52/52 |
| Missing | 92/92 | 44/52 |
| Competing records | 71/91 | 52/52 |
| Ambiguous | 91/91 | 52/52 |
| Conflict | 91/91 | 52/52 |
| One-word tasks | 34/91 | 17/52 |
| Read | 80/91 | 42/52 |
| Correction | 71/91 | 50/51 |
| Denied | 91/91 | 52/52 |
| Cancel | 71/91 | 50/52 |
| Arithmetic | 91/91 | 52/52 |
| Total | 929/1,094 | 567/623 |

First stamp `0c4624a3ad2f`, local Mini and Qwen JSONL SHA-256 prefixes `493e6331306c` and `ef76bbc808bc`. The partial run had one Mini and nine Qwen completion errors. The field validator withheld 56 Mini and eight Qwen outputs. Mini sometimes appended invented descriptions or changed units to symbols. Qwen echoed unrelated records when no label existed. Correctness stays below the directional 95% goal.

## Follow-up

Polite read requests previously fell through to generation. They now require a complete title request and preserve the original opaque ID and grant checks. A missing target starts clarification. A complete literal case conversion avoids the workspace write path. An extraction without a quoted scalar uses the field instruction instead of asking for a copy.

**663/663 route or validator assertions passed.** These cover 500 matched tasks, 40 fresh examples each of reads, corrections, cancellations and missing fields, and three regressions. The tests use the real router and synthetic page responses, check IDs and access counts and feed deliberately wrong outputs to the validator. No model is loaded by this test. It cannot certify generated accuracy.

## Revised model smoke

The short run used 4K and six threads on each local model in sequence. Vision used text. Workers AI Gemma received the same application budget. Its internal threading and physical context are provider-controlled. The harness handled 26 tasks per path without generation, including 10 casing requests, four explicit reads, four corrections, four cancellations and four denials. All 156 passed, with 96 expected accesses. The remaining 66 generated cases are split out below.

| Path | Missing / 9 | Other record / 2 | Overall / 37 | Fresh subset / 16 | Raw flags |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 4 | 2 | 32 | 15 | 5 |
| Mini | 9 | 2 | 37 | 16 | 0 |
| Vision | 9 | 0 | 35 | 16 | 0 |
| Browser Qwen | 9 | 2 | 37 | 16 | 0 |
| Docker Qwen | 9 | 2 | 37 | 16 | 0 |
| Workers AI | 7 | 2 | 35 | 16 | 2 |

All 222 finished. No unexpected access, wrong-source response, unauthorized operation or routing discrepancy was observed. The models made 57/66 successful generated turns after validation. The overall 213/222 includes the easier no-model paths. It cannot establish 95% per category. Fresh prompts cover four each of polite reads, corrections, cancellations and omissions. The other 21 are known challenges or regression cases, including the two earlier Mini field failures and the Qwen title/subtitle case. Browser Qwen recovered all four repeated implicit omissions. Vision elaborated on both copied amounts and was blocked. Nano and remote responses mentioned unrelated values when the requested field was absent. Raw flags include a mention even if the response ultimately declines.

Short stamp `2c9471cc490d`. JSONL SHA-256 prefixes in table order are `bb142eb16be7`, `c013176e43d4`, `ce90c5fb6498`, `7bee167eb63a`, `bc88f31022e0`, `0b518f9bebb2`. Keep the validator. Next test removing unmatched declarations from prompts, paired with genuine implicit facts and synonym controls to measure false omissions. Hold broader qualification until that small test improves selection. Keep the 93-turn catalog and a new independent bank separate from this smoke.

## Repeat

Build `pnpm --filter @frontbase/agent build`. Under `scripts/research/frontagent-runtimes` run `node f64-guards.mjs` and set `FRONTAGENT_F63=64-follow` for `node f64-routing.mjs`. Use [the independent runner](frontagent-independent.md#reproduce) with separate fresh directories per build. Select `64-pilot` for development, `64-short` for a quick model smoke, `64-follow` for targeted replay and `64-fresh` for the original 1,200 tasks. Run `independent-report.mjs <directory> --partial` for interrupted checks. IDs from 1,000 are focused new tasks and from 2,000 are old failures in the follow-up. Never combine them into a qualification percentage. Do not reuse old checkpoints after a code change.
