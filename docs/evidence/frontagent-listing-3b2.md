# Explicit lists and changes of subject · Sprint 3B.2

20 December 2026 · Local browser research on `86d6d81e`. [Reproduce](../../scripts/research/frontagent-listing/README.md) · [Cases](../../scripts/research/frontagent-listing/suite.mjs) · [Frozen instrument](../../scripts/research/frontagent-listing/results/frozen.json).

## Decision

Keep the [list parser](../../scripts/research/frontagent-listing/list-route.mjs) as the narrower candidate. Continue using MiniLM for semantic discovery. A complete, unambiguous read can go through the normal authorized tool path without waiting for a MiniLM vote. A pending picker still uses the coordinator. Keep the policies in research pending independent tests and host review.

## Why requests failed

1. In “Show all of my pages”, the [existing parser](../../packages/console/src/components/agent/system1Requests.ts) consumes the shorter “all ” alternative first. That leaves “of my pages”, which is not a resource. “I want to see” also needs the earlier explicit-read normalization.
2. Failing to recognize the command can send a simple read through generation. The tool can be highly ranked even if the model never requests it. A ranking cannot provide a grant.
3. In an unfinished page selection, treating a new list request as the answer to the old question can orphan the new request. The candidate submits a replacement to the clarification coordinator before returning a new plan. Replays and authorization changes take precedence.
4. Tool success requires the exact allowed name and arguments, one call, a matching fixture response and no leaked private fields or unapproved proposal. A negative command, exclusion, filter or compound request cannot silently expand to a full list. Unsupported profiles and ordinary requests keep the existing policy.

## Browser measurements

4,096 tokens, six verified CPU threads, Chrome, English, the factory workspace profile, synthetic records and a loopback endpoint. Each model runs alone with its own initial model and MiniLM warmup. The candidate parser examines the complete command before semantic ranking on a fresh turn. The confirmation variant waits for MiniLM and requires the same tool. Both use the same authorized execution and rendering code.

A 48-script Nano pilot exercised list requests, withholding and new requests during an open picker. It passed all scripts. Some cases recur in the larger experiment. An earlier pilot stopped when the test driver lacked a mapping for the new list category. Those incomplete records were excluded. All runs use disposable data.

The main run recorded 959 scripts and 1,479 turns per profile, 3,836 scripts and 5,916 turns overall. No wrong-source call, duplicate dispatch, unauthorized tool, leaked field or invalid review proposal occurred. Two Qwen comparator turns ended in an incomplete reply. Both remain failures in the [raw comparison](../../scripts/research/frontagent-listing/results/results.csv). No candidate returned a runtime error.

| Test per profile | Parser | MiniLM confirmation |
| --- | ---: | ---: |
| Original “all of” wordings | 25/25 | 25/25 |
| Prior follow-up phrases | 100/100 | 100/100 |
| Additional positive wordings | 100/100 | 100/100 |
| Negative, filtered and compound requests withheld | 100/100 | 100/100 |
| New list during selection, restart and stale reference rejected | 100/100 | 100/100 |

Each variant passed 1,700/1,700 list and withholding scripts across the four profiles. The 100 replacement conversations repeat the new positive prompts in a different state. Repetition across states or profiles is not additional independent language coverage. The confirmation request on a pending picker shares the existing semantic step. Standalone parser requests can skip it.

### Accuracy and time

All three LFM profiles completed the 31-turn regression set with no misses, giving 93/93 in total. Qwen completed its separate 31/31. Each profile passed the device-clock and compass/read controls. Timing values below are milliseconds from entry into the browser inference function to completion. The last two columns show median / p95 / maximum for the 100 additional standalone wordings.

| Profile | Previous explicit reads | Combined replay | Parser | With MiniLM confirmation |
| --- | ---: | ---: | ---: | ---: |
| Nano | 80/100 | 100/100 | 4.0 / 5.3 / 13.8 | 22.2 / 32.1 / 35.3 |
| Mini | 92/100 | 100/100 | 3.8 / 5.2 / 15.6 | 19.5 / 33.1 / 43.6 |
| Vision | 91/100 | 100/100 | 3.3 / 5.7 / 14.9 | 19.7 / 35.7 / 41.0 |
| Horizon | 90/100 | 100/100 | 3.1 / 5.2 / 12.8 | 15.7 / 30.7 / 34.6 |

The [four-way subset](../../scripts/research/frontagent-listing/results/latencies.csv) contains six common prompts per model. Three come from the previous set and three from the additional wordings. Smart and 3B.1 each passed 13/24. Both list candidates passed 24/24. Qwen's two comparator failures on “Pull up all of the site pages?” came **after** a correct read. Both generated 256 tokens in the second pass and ended with “Workspace reply incomplete” at 22.95 and 55.72 seconds. The [stream handler](../../packages/console/src/components/agent/workspaceHarnessStream.ts) groups several terminal reasons under that error. The token count is consistent with the output limit. Both candidates returned the tool result without that pass.

### Replaying the long Qwen turn

For `transfer-read94`, the prior [298.4 s timeout](frontagent-intent-3b1.md) remains recorded. No timeout recurred. The traces below use the same profile and request. Time to dispatch includes the first model pass. A dash indicates that stage did not run.

| Policy | MiniLM ms | First generation ms | Dispatch at ms | Tool wait ms | First visible ms | Total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Smart | 10.2 | 14,781 | 14,797 | 7.1 | 15,752 | 16,904 |
| 3B.1 | 25.2 | 32,753 | 32,785 | 6.5 | 34,124 | 35,886 |
| Parser | — | — | 0.4 | 3.4 | 4.3 | 4.3 |
| Confirmation | 25.3 | — | 26.0 | 4.5 | 31.3 | 31.3 |

The extra model pass dominated these two slow runs. Earlier logs do not isolate the original stall. A single replay cannot assign its cause. Initial generator calls took 7.92, 6.15, 6.09 and 10.43 seconds respectively for Nano, Mini, Vision and Horizon. They are excluded from the warmed timings. Minimum sampled available memory during the main inference run was 2,991 MiB.

### Answers after interruptions

The [combined regression replay](../../scripts/research/frontagent-listing/results/replay.csv) covers 3,108 known scripts per profile. It substitutes 63 browser recordings per profile for 25 affected reads, the 31 conversation controls and seven definitions where wording had changed. It checks the new list policy against each remaining question before reusing earlier responses. This is a comparison on known cases. It includes no new arithmetic generation.

| Profile | Original 20 categories | Direct answers | Arithmetic | Original topic switches | Separate 100 topic switches after answer review |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 1,910/2,000 | 59% | 88% | 63% | 78% |
| Mini | 1,914/2,000 | 67% | 88% | 59% | 65% |
| Vision | 1,935/2,000 | 73% | 88% | 74% | 85% |
| Horizon | 1,938/2,000 | 75% | 88% | 75% | 76% |

Each profile reached the directional 95% target in 17 of 20 original categories. The explicit-read gains are in the separate transfer set. Its 400 topic changes all ended the old request. The [answer review](../../scripts/research/frontagent-listing/results/words.csv) preserves the original single-option rubric, first extraction rule and a later exploratory punctuation and relative-clause correction. It reproduced 304 supported conclusions, leaving 96 misses. The [older diagnostics](../../scripts/research/frontagent-intent/diagnostics.csv) identified 68 rival choices and 28 other misses. The same outputs can demonstrate safe interruption and poor answer quality.

On the additional 12 topic switches per profile, all 48 routes were tool-free. The original experimental conclusion matcher accepted 21 replies. A separate pass, with the profile, variant and answer key hidden from the selection function, accepted 31. One unresolved response simply said “or”. Another explicitly selected “ash” as the first word of “ash teak” with an inverted sentence the extraction rule missed. Keep the automatic scores. These observations do not substitute for independent review or improve model behavior.

## Limits and next test

- The randomized order is reproducible by script and arm. Models see the same sequence. Each arm has a different position in that sequence, so KV reuse, CPU load and cache order can affect timings. No competing inference request was scheduled. There is no broker queue timestamp in this driver. Keep queue delay unmeasured. Initial probe latency excludes the browser launch and setup before the call.
- Live clock requests use the device clock. The visitor compass question and page read use the same wording as [2K.5](frontagent-offline-2k5.md) under a simulated reader grant. These results cannot establish remote provider, production network or Docker latency. Qwen uses the pinned Horizon artifact. Vision is tested on text.
- The supervisor pauses for low available RAM. Six-thread counters describe the generator. A direct read does not run six generation threads. Cancellation with a late result uses the dispatch adapter and a controlled asynchronous response. The browser picker restart restores the coordinator checkpoint within the fixture.
- Preserve exact original grading for the old bank. Count a wrong answer separately from stale target execution. An honestly withheld answer is still a miss on a supported question. Fixes to scoring rules do not change what a model said.
- Next, lock a release candidate before collecting unseen language families. Recheck commands, ambiguous instructions, changed grants, disallowed sources, mixed topics, custom agents, offline inventory, live clocks, interrupted turns and late results across hosts. Measure real queues, return latency and generated text separately. Keep directional 95% per category and block any wrong-source selection or unauthorized disclosure. Keep training and Phase C on hold.

## Verification

The earlier 90 routing and clarification checks passed. The [seven new tests](../../scripts/research/frontagent-listing/test.mjs) cover parser and grant agreement, exclusions, answer extraction, late replies and stale picker changes. The scratch [replay](../../scripts/research/frontagent-listing/verify.mjs) rebuilt the manifest byte for byte and reproduced all four tables. The raw scorer still exits 1 for the two recorded Qwen control errors. The replay requires their presence, compares every table, and rejects source violations and candidate errors. No inference, editor or host defaults were changed.
