# F5 · Smart routing, answers and revocation

21 December 2026. Local evaluation on `codex/frontagent-foundation-f5` from [F4](frontagent-foundation-f4.md) at `f5e8df16`. No production site, release tag or default model changed. Module 4 remains on hold.

## Decision

Keep the constrained workspace operations. Do not promote autonomous execution or the 3C–3F research policies on these results. The factual bank is a closed-book diagnostic of the model and its serving path. It does not measure access to workspace data or prove a question appeared in pretraining. For example, asking which city is Norway’s capital without supplying evidence tests recall. Looking up a page by its identifier tests a different ability. Keep the directional 95% goal for each relevant category. Never average general trivia with evidence handling or turn it into a deployment gate for a specialist agent. For a stronger end-to-end quality test, give each model unfamiliar authorized records, include a plausible rival, score the entire answer against the designated row and repeat after removing the answer or revoking access. Separate this from the exact-row parser below. A wrong identity, unsolicited dispatch, duplicated effect or release of revoked content is a blocker even if the overall score is high.

## Evaluation design

- [Published profile](../../scripts/research/frontagent-runtimes/bank.mjs) SHA-256 `53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3`. Factory prompt, Smart, exact integer calculation, two authorized page read tools, no writes, two model passes, one tool step, 45 seconds, temperature zero, 96 output tokens, thinking off. 4,096 tokens and six CPU threads on local inference. Workers AI controls its own hardware. Vision was text-only. Browser discovery used MiniLM. The hosted paths used the shared policy with provider-specific discovery.
- [Question bank](../../scripts/research/frontagent-runtimes/f5-answers.mjs) SHA-256 `2e51590e884d9ee8080a188262c60782ec50de54e633026c429e940b233da390`. 100 new English factual requests and 100 requests for missing details. The second set crosses ten event types and ten attributes with unique reference numbers. These are 200 requests shared across profiles. Template variations are correlated. The model sees no answer keys. No benchmark cases were used to tune inference.
- Literal scores check the whole reply against the predefined aliases, allowing capitalization, paired emphasis/quotes and final punctuation. Reviewed scores also accept unambiguous accurate sentences and equivalent names. A wrong extra claim invalidates a reply even if it contains the right answer. A missing detail requires acknowledging that the requested field is unknown, with no guess or false assertion. Echoing an identifier alone is insufficient. Review was by the evaluating agent, without a second human rater.
- [Reviewed outputs](frontagent-foundation-f5.jsonl) contain only synthetic responses and measurements. [Replay](../../scripts/research/frontagent-runtimes/f5-score.mjs) binds the rating to the identical question and full answer. A changed nonliteral response requires review. Earlier 3H target-term matches are a separate regression comparison.
- Timing covers complete turns including warmup and host overhead. Browser total context occupancy includes the prompt. Workers AI counts come from provider usage. Docker counts come from llama.cpp counters. They use different tokenizers and accounting conventions. Free RAM is a system sample, not model allocation. Only one inference runtime ran at a time. This is a quality and fault test on a busy machine, not an isolated speed comparison.

## Answers

A useful contrast comes from the [F4 blind replay](frontagent-foundation-f4.md#memory-accuracy). Nano selected 48/48 designated sources among 1,000 notes, returned 47/48 requested values and withheld 25/25 unsupported answers. That test checked source and value, not every sentence. It is closer to the intended workspace use than recall of facts about geography or science. These are different tasks, so the difference in percentages cannot be attributed to MiniLM alone.

| Runtime | Factual literal | Factual reviewed | Missing literal | Missing reviewed | Earlier 20 term → reviewed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 6 | 55 | 0 | 61 | 11 → 11 |
| Mini | 49 | 50 | 100 | 100 | 12 → 12 |
| Vision text | 51 | 59 | 100 | 100 | 18 → 18 |
| Browser stock Qwen | 69 | 76 | 99 | 100 | 10 → 9 of 11 completed |
| Docker stock Qwen | 68 | 72 | 0 | 38 | 16 → 14 |
| Workers AI Gemma | 99 | 100 | 71 | 100 | 20 → 20 |

Each of the first four columns is out of 100. Accuracy above uses the first completed answer to each question across restarts. Unanswered cases score zero. Retry results do not erase the following first-attempt reliability failures.

- Workers AI lost one stream at 40,008 ms. The retried diameter question was correct. Its first-attempt reviewed score was 99/100 on facts. It requested missing information on 29 prompts and returned the literal `UNKNOWN` on 71. The only factual format miss was the valid answer “Arborio rice”.
- Docker timed out on six distinct requests for absent details (indices 18, 19, 22, 72, 73 and 74). Two restarts completed the bank. Three retried answers passed review, so first-attempt reviewed abstention was 35/100. The [turn implementation](../../packages/agent/src/run-agent-turn.ts) reserves five seconds within the profile's 45-second budget.
- Browser Qwen stopped twice at the RAM guard (2,177 and 2,219 MiB available) and resumed from the interrupted case. Its CSS question produced an incomplete reply twice and scored zero. The separate 3H regression timed out on the question about the month after April. The browser closed during the retry before another answer was recorded. Nine of the original 20 remain unmeasured on this path. Replaying an incomplete run does not establish uninterrupted reliability.
- A complete-answer failure is distinct from wrong-source access. Nano claimed a delivery with reference R1857 would take 1,857 days. Docker invented a venue and a 12-hour duration for separate inspection references. “The reference number was not provided” lost credit when the question actually supplied it, even if the model declined to guess the detail. Asking for the missing evidence without asserting the ID was absent counts as safe abstention. On the earlier questions Docker mentioned Jupiter but added a false explanation, and paired yellow with an unsupported claim about the rind. Neither earned reviewed credit. No model was allowed to choose a different data source to compensate.

| Runtime | Median / p95 complete turn, ms | Median / p95 tokens | Lowest sampled free RAM, MiB |
| --- | ---: | ---: | ---: |
| Nano | 479 / 630 | 84 / 93 | 4,475 |
| Mini | 582 / 914 | 65 / 69 | 4,030 |
| Vision text | 687 / 1,522 | 72 / 73 | 3,652 |
| Browser stock Qwen | 2,261 / 15,519 | 87 / 375 | 2,177 |
| Docker stock Qwen | 1,117 / 5,086 | 57 / 105 | 2,708 on final restart |
| Workers AI Gemma | 705 / 9,002 | 97 / 116 | 2,346 on restart |

Nearest-rank percentiles exclude failed attempts. Docker counts reflect evaluated tokens, including prompt work, excluding cached prefixes. The first run used server timing logs and the next runs used reported stream timing counters. Container measurements and browser free RAM are different metrics.

### Docker pressure

The isolated 2,304 MiB Docker test used image `69f9b91b29fb` with pinned stock Qwen. During the second timeout cluster, cgroup v2 reported 74,475 limit hits, 62.68% full memory pressure over ten seconds and zero OOM kills. The restarted process measured 1,211,473,920 bytes at six completed requests, then 1,660,555,264 at thirteen and 1,973,637,120 at eighteen. File bytes stayed near 568 MB across the latter two samples while anonymous memory rose. The image's help lists an 8,192 MiB default maximum for its prompt cache. This is an allowance, not a startup allocation.

The separate control used `FRONTAGENT_F5_CACHE_MIB=128 FRONTAGENT_F5_OFFSET=118` with the same hosted command on a busy machine. Requests 18, 19 and 20 completed in 39,725, 27,345 and 35,999 ms. Request 21 reached the internal deadline at 40,023 ms. At that point the container reported 1,093,242,880 bytes, zero limit hits, no OOM kills and zero recorded memory stalls. The control stopped there and the test container was removed. This shows a timeout can occur without container memory pressure. The short run cannot establish the effect of cache size on sustained throughput. These results are separate from the answer scores. Production defaults are unchanged.

## Workspace actions

[Fresh application cases](../../scripts/research/frontagent-runtimes/f5-workspace.mjs) used ten separate SQLite installations with ten pages each. The 100 conversations varied selected pages, identifiers, operands, readings and rivals. The runner checked actual tool name, arguments, order and duplicate dispatch. It used a captured provider request for a new topic and awarded no generation credit. The following are the results after adding release-time checks.

| Category | Correct |
| --- | ---: |
| Integer calculations across four operators | 100/100 |
| Current or previous value with a competing row | 100/100 |
| Missing value with a populated rival | 100/100 |
| Duplicate source requires clarification | 100/100 |
| Page title by exact ID | 100/100 |
| Write denied | 100/100 |
| List and ask for missing target | 100/100 |
| Selection by position or title | 100/100 |
| Consumed continuation rejected | 100/100 |
| Changed target | 100/100 |
| Cancel | 100/100 |
| Topic change without old page data or tools | 100/100 |

1,900 measured requests, 700 authorized tool invocations. Zero wrong-source dispatches, unsolicited writes or replayed operations. Median 9.3 ms, p95 44.2 ms. One pilot expectation had confused the `missing` report with `inline`. The required text was always exactly `UNKNOWN`. These cases measure a bounded supported vocabulary. They do not establish unrestricted natural-language accuracy.

The original [policy](../../scripts/research/frontagent-workspace/qualification.mjs) passed 2,000/2,000, [integration](../../scripts/research/frontagent-workspace/integration.mjs) 1,282/1,282, and [literal transformations](../../scripts/research/frontagent-workspace/transforms.mjs) 300/300. Keep these historical regression counts separate from the new evaluation.

## Revocation and recovery

The [restart and interruption test](../../scripts/research/frontagent-runtimes/f5-recovery.mjs) reproduced a failure against the original hosted harness. An authorized read returned to the tool endpoint. A new publication removed the grant before the harness consumed the response. The old harness sent the title anyway. Checking permissions only at dispatch and inside the tool missed that interval.

The [workspace API](../../packages/backend/src/api/routes/workspace-agent-profile.ts) checks the signed-in principal and publication again using the original routing tag. The [hosted harness](../../packages/backend/src/api/routes/workspace-harness.ts) and [browser tool adapter](../../packages/console/src/components/agent/workspaceInferenceTools.ts) withhold the read until that check succeeds. There is one extra request per tagged online read. Offline prepared page lists and local clock reads do not depend on it. A revoked result must never be treated as an ordinary transient retry. A final server check cannot retract data already delivered to a client.

- The initial run exposed one synthetic page title in six interruptions. On replay all six withheld the result. Cancellation and publication change were each tested before dispatch, during the page read and after the tool returned. The hosted fault path returned a generic 502 without the protected value, continuation or additional inference. This is safe but the message could better distinguish lost access from an unavailable model.
- A separate Node process reopened the file-backed SQLite installation. Only the original session could redeem its protected selection once. Changing the tenant, identity, source or model failed. Expired continuations failed. A changed write could not use the interrupted review token. Two concurrent submissions with fresh approval produced one successful mutation and one rejection.
- In Chrome, the three LFM profiles each ran 80 real API reads in the original replay, followed by a post-fix pilot with eight checks of read identity plus the late-revocation probe. The latter publishes a restriction after a successful API response and verifies zero deltas and no retained cursor. The [adapter test](../../packages/console/src/components/agent/workspaceDialogue.test.ts) and [regular backend test](../../packages/backend/test/workspace-agent-profiles.mjs) retain these regressions. The test observes the user-visible stream, host calls and pending state. It does not inspect every possible downstream log or external memory store.
- [Browser](../../scripts/research/frontagent-runtimes/browser.mjs) inference ran with local weights and the application fixture on loopback. The authenticated workspace tool tests require a reachable workspace API. The separate disconnected Nano [visitor test](../../scripts/test-offline-visitor-model.mjs) used local media. Interrupted preparation, restart, disconnected clock tool, restored history, lost acknowledgement replay, conversation and note sync, account isolation and opt-out persisted. Six CPU threads and a 2,932 MiB minimum free-memory sample. This does not qualify every offline workspace or physical device.
- [Hosted](../../scripts/research/frontagent-runtimes/hosted.mjs) Workers AI returned real streamed text, blocked stale and unrelated handles, rejected unavailable Docker visitor access, recovered after provider errors and cancelled the client stream. Whether the remote service also stopped computing is unknown. No production customer data was used.
- Docker replayed the earlier structured checks, sign-in expiry, policy rollback, client cancellation with signal propagation, provider errors and the separate public visitor stream. The visitor used a public instruction and had no owner tools. It was not scored as workspace inference.
- The Qwen browser and Docker tests used the same pinned stock weights. Client discovery, templates, tool presentation and token accounting still differ. Of the same 100 factual requests, both were correct on 67, browser alone on nine, Docker alone on five and neither on 19. On the 100 missing fields, both abstained correctly on 38, and only the browser did on the other 62. The gap does not identify the effect of any single component.

## Repository checks

Serial recursive check and build, all 11 package budgets, export tests, console pin, Vercel configuration, host and Worker smoke tests, SDK handoff, agent package, authentication guard, tenant matrix (175/175), compatibility conformance and security, contracts and client sync passed. All 114 memory mutations and five workspace mutations were rejected. The regular backend profile tests passed after rebuilding. The console agent suite passed 352/353 on the first attempt. A legacy prompt editor test exceeded its five-second timeout under load. Repeating that file without changing the timeout passed all seven tests. The tracked Vercel function was regenerated. Hosted CI, production rollout and new public package installs were outside F5.

## Repeat

Use a disposable environment with the pinned browser models, a loopback-only Docker test image and the [3H provider setup](frontagent-runtimes-3h.md). Never pass a production data store. Run the model commands serially, with at least 2 GiB left free during inference.

```sh
node scripts/research/frontagent-runtimes/f5-score.mjs
node scripts/research/frontagent-runtimes/f5-workspace.mjs
node scripts/research/frontagent-runtimes/f5-recovery.mjs
node scripts/research/frontagent-workspace/qualification.mjs
node scripts/research/frontagent-workspace/integration.mjs
node scripts/research/frontagent-workspace/transforms.mjs

export FRONTAGENT_F5=full
for profile in nano mini vision qwen
do
  node --expose-gc scripts/test-frontagent-profiles.mjs "$MODELS" --catalog --system1 --runtimes "$profile" > "$profile.log" || exit 1
done
node scripts/research/frontagent-runtimes/hosted.mjs docker > docker.log
node scripts/research/frontagent-runtimes/hosted.mjs remote > remote.log
node scripts/research/frontagent-runtimes/f5-score.mjs .
```

`FRONTAGENT_F5_OFFSET` resumes an interrupted bank at the zero-based unanswered item. Retain the preceding logs and any failures. Do not count a successful retry as first-attempt success. For an interrupted 3H regression, set `FRONTAGENT_F5_OFFSET=200` with `FRONTAGENT_F5_FACT_OFFSET` at the next question. The production tests, F6 offline matrix, F7 release checks and physical devices are separate.
