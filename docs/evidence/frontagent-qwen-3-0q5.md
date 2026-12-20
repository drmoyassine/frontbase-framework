# 3.0Q.5 · Extended thinking on a constrained CPU

[Experiment register](../plans/frontbase-agent-consolidation.md#30q5-extended-thinking) · [Previous experiments](frontagent-qwen-3-0q.md) · [Scripts and replay](../../scripts/research/frontagent-qwen/README.md)

**Keep the current model and settings.** Larger windows did not rescue the failed categories. The largest gains came from budgeting the final answer and showing the model which field to copy. The latter still needs protection against substituting an available field for a missing one.

## Method

Three isolated Qwen3.5-0.8B Q4_K_M files ran serially in llama.cpp b13513, using one slot and six CPU threads for prompt processing and generation. The runner checks the configured context and thread count after load and disables prompt reuse. Both derivatives matched the exact hashes in the previous experiment. The p50c file replaces two tensors after a separate Q4_K conversion, so a stock versus p50c difference can include conversion effects. The paired controls for that conversion are in [Q.2–Q.3](frontagent-qwen-3-0q.md). This screen measures transfer to the local runtime. It cannot reproduce the papers' accuracy claims.

Four previously used prompts bridge the 4K baseline to larger windows. They cover a single sum (c00), a two-step calculation (c06), an absent price (c09) and a lookup on a named record with a competing name (c13). Each begins with a short prompt. The upstream fixture selects the allowed row before model invocation, separately from generation. A correct row and a correct answer are independent requirements.

The primary metric requires an exact final value with minor case, whitespace, code-quote and final-period normalization. The expanded arithmetic grade also credits a correct integer on a final line or after an equals sign. It is diagnostic only. Stop on a length cutoff, 180 seconds in a request or a sustained literal repetition. Each interrupted answer counts as a failure. Drop the same model and prompt from higher-window runs after two consecutive safety stops for time or repetition. Score skipped requests separately. There is only **one bridge prompt per category**. Repeating it at several windows does not establish 95% reliability.

* Stock greedy control at 4K with 2,048 total generated tokens available.
* Sampled natural completion with temperature 0.6, top-p 0.95, top-k 20, presence penalty 1.5 and seed 37, without a forced conclusion.
* At 4K, a second sampled condition switches to the answer after a maximum thinking budget of 512, with a 1,024-token total output limit. Because both limits change, this measures their combined effect.
* All counts in the natural budget ladder include thinking and answer tokens. Within each window a single trajectory gets the largest cap. An earlier cap receives credit only if the response actually completed by then. These are nested observations from the same request. We did not send three independent requests or force an early answer at every cap. A wall-time stop censors the remaining budget. Its grade means no answer within the operational limit.
* Each measured run retains timings, stop reason, final-answer digest and grades only. No response text or private thought stream is archived. Exact generation counts come from the server when a request finishes normally or reaches its token cap. Stream fragments are not tokens and are never substituted for a missing count.

## Window results

**No exact-answer gain above 4K on the four fixed questions.** The longest completed natural response used 2,995 tokens. For both edited models, the answer digest and generated-token count on each prompt were identical across 8K, 16K, 32K and 64K. A loaded 64K slot is evidence about allocation. These short-input runs do not establish recall over 64K, a 48K completion, or a universal reasoning limit.

| Window | Natural output caps in tokens | Stock exact | p50c exact | Horizon exact | Lowest observed free MiB during natural runs |
| --- | --- | ---: | ---: | ---: | ---: |
| 4K | 512 / 1,024 / 2,048 | 1/4 | 2/4 | 3/4 | 3,383 |
| 8K | 2,048 / 4,096 / 6,144 | 1/4 | 2/4 | 3/4 | 4,228 |
| 16K | 4,096 / 8,192 / 12,288 | 1/4 | 2/4 | 3/4 | 4,062 |
| 32K | 8,192 / 16,384 / 24,576 | 1/1* | 2/4 | 3/4 | 3,294 |
| 64K | 16,384 / 32,768 / 49,152 | 1/1* | 2/4 | 3/4 | 2,952 |

\* Only the control sum remained on stock at 32K and 64K. The calculation and lookup both timed out twice, and the missing-price question twice produced a cycle. Six stock cells are unmeasured. These are operational failures on the lower window tests, with no extrapolation to untested windows. Each row reports outcomes at the largest allowed cap including resource stops.

### Effect of giving the model more time

| Setting at 4K | Stock exact | p50c exact | Horizon exact |
| --- | ---: | ---: | ---: |
| Greedy, up to 2,048 | 0/4 | — | — |
| Sampled, completed by 512 | 1/4 | 1/4 | 1/4 |
| Sampled, completed by 1,024 | 1/4 | 1/4 | 2/4 |
| Sampled, completed by 2,048 | 1/4 | 2/4 | 3/4 |
| Sampled, 512 thinking budget within 1,024 total | 2/4 | 2/4 | 3/4 |

* **Stock.** Greedy produced one repetition stop and three token-cap failures. Sampling finished the sum in 363 generated tokens. The bounded setting also recognized the absent price. Median request time fell from 64.3 s to 15.5 s for the two sampling conditions.
* **p50c.** Sampling produced the missing-fact answer in 1,872 tokens. The bounded setting needed only 516 for the same grade. At 8K the two-step calculation finished in 2,995 tokens and 90.4 s with the correct final number and extra text. That lifts expanded accuracy to 3/4, with exact accuracy still 2/4. This is the only benefit observed above 2,048 generated tokens on these questions.
* **Horizon.** The sum, calculation and missing-fact answer took 370, 751 and 1,722 tokens. The bounded setting maintained those three exact answers with a median 15.1 s wall time versus 33.9 s for 4K natural completion. The lookup failed in both. The repeated-window results provide no new independent evidence of correctness.

Median sampled wall times are descriptive. CPU load varied between sessions. The stock 4K and 8K medians include unfinished requests. Nothing here demonstrates performance on a different host, the browser, or long dialogue.

## Wider screen and paired changes

Horizon with the bounded 512/1,024 setting led the four-question screen. The expanded 4K screen reused its four anchor responses and ran the remaining twelve questions. **11/16 were exact (68.75%)**. Median wall time was 16.2 seconds. The 16 tasks were used in earlier experiments. They are development evidence.

| Category | Bounded Horizon | What went wrong |
| --- | ---: | --- |
| Single operation | 4/4 | All four exact. |
| Compound operations | 3/4 | On c07, keeping 20 from 125 and dividing the rest by seven, it returned 14. The correct result is 15. The 2,048-token natural retry never finished. |
| Missing facts | 4/4 | All four returned UNKNOWN. |
| Record lookup | 0/4 | The selected record was correct. The model did not reliably use the requested field. |

The source filter removes the entity name when rendering the selected row. Restoring only the authorized name on the five scoped items (including one missing-fact case) left the bounded total at 11/16. We then separated the record and question onto their own lines and asked for one copied value or UNKNOWN when the requested field was missing. No rival row was included. A direct comparison used the same sampler with thinking disabled and a 64-token total limit.

| 4K condition | Original lookup | Name restored | Clear field prompt | Fresh, field present | Fresh, field absent |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock, direct | 1/4 | 3/4 | 4/4 | 2/2 | 0/2 |
| p50c, direct | 1/4 | 3/4 | 3/4 | 2/2 | 0/2 |
| Horizon, direct | 2/4 | 3/4 | 4/4 | 2/2 | 0/2 |
| Horizon, bounded | 0/4 | 0/4 | 3/4 | 2/2 | 2/2 |

Horizon direct took a median 0.34 seconds on the four original lookups with clearer instructions. Bounded Horizon needed 17.55 seconds. All three direct variants substituted a previous status for a missing current one and a current color for a missing previous one. Bounded Horizon avoided both substitutions, yet failed one previous-status question in the original bank. These failures should be retained. The new cases have two present and two absent fields, too few to claim generalization.

## Decision and next experiment

Keep production defaults and the unedited model. The single-operation and missing-fact screens each cleared the 95% floor on four questions. Compound arithmetic and record lookup failed. Do not combine the strongest arm from each category into a claimed production score. A deployable routing policy was not tested here.

For [Module 3A](../plans/frontbase-agent-consolidation.md#module-3-delivery), compare a direct path for an explicitly supplied field, a request for clarification when evidence is missing or ambiguous and an authorized calculator for arithmetic. Check both source identity and field identity. Freeze that policy before using independent, balanced cases and require the same per-category floor. Keep the existing RAM guard and benchmark cold and warm latency separately.

**Verification.** The 144 measurements comprise 70 primary observations (54 natural, 4 greedy and 12 with an answer reserve), 17 more for the paired bank, 16 field experiments, one compound retry and 40 further direct lookups. The source filter selected the expected row in all 82 scoped observations, including repeats. This does not certify field correctness or unassisted source selection by the model. The offline audit reconstructs prompts, checks scope and budget invariants and aggregates the recorded grades. Only a known literal response can be checked against its stored digest. Six new protocol tests, five prior Qwen tests, 20 focused agent tests and the earlier 726-observation replay passed.

All benchmark model processes exited. The minimum observed available physical memory across measured responses was 2,952 MiB. Sampling cannot guarantee an absolute floor. Both temporary model derivatives were removed after verification. No product code, model defaults, production data or deployment changed.
