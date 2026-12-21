# FrontAgent 3.0A · Selecting and checking calculator operations

19 December 2026 · Local follow-up to the [Nano screen](frontagent-reasoning-3-0a.md). The [research plan](../plans/frontbase-agent-consolidation.md#next-agent-features) sets the threshold at 95% **for each category**, with no wrong source at any point.

## What the test measures

Can a small model select an operation, distinguish the requested quantity from a distracting one, and withhold a calculation when a fact is missing? Synthetic English integer word problems only. No production data, account access, training or changes to inference defaults. A constrained arithmetic decision cannot establish general reasoning, chat quality or production authorization.

The [runner](../../scripts/frontagent-selection.mjs) uses local Chrome, the existing MiniLM ONNX worker and the existing wllama session. Each run loads MiniLM for ranking, disposes it, then runs a single CPU model with greedy decoding, a 4,096-token window and six verified threads. The encoder is single-threaded. Each question starts with a fresh prompt cache. The decoder loop requires 3,000 MiB free before ranking and closes the page if 250 ms samples fall below 2,304 MiB. The loop logs no hidden drafts.

- **Input and source.** Before any inference, the [selector](../../scripts/frontagent-selection-policy.mjs) matches exactly one named record and removes rivals. The server-side source of truth and permission boundaries are unchanged. The selector sees only the text and the two synthetic rows. Source identity is carried separately through rendering. Both rows can give the same answer. Missing and duplicate names must stop selection. The current matcher only covers simple alphabetic names. A separate negative suite verifies these restrictions.
- **Operation.** The same menu of integer expressions in input order is available to all methods. Every number in the scoped facts must be used once. The safe arithmetic primitive rejects invalid operations. The decoder can emit an expression or UNKNOWN. A strict renderer produces the record ID and value, or UNKNOWN. The [scorer](../../scripts/report-frontagent-selection.mjs) checks record, operation **and** answer. Equal numbers from different calculations cannot count as a correct decision. Correct abstention means withholding a number. The test does not grade a follow-up question.
- **Retrieval.** Compare the initial 26 MiniLM descriptions with a revised catalog and number masking. A third catalog adds the original 64 questions with operation annotations. No new test question enters any catalog. Encoding in chunks of at most 64 respects the existing maximum of 80 entries per request. The first oversized preparation stopped before decoder trials and was excluded. Each complete paired run requires identical rankings across both browser sessions.
- **Routing.** Where the top two cosine scores differ by less than 0.05, the model can select either expression or abstain. The gap is an experimental threshold. A deterministic check independently looks for evidence of rates, equal groups, reductions, totals and missing units. A definite check overrides the model. An unresolved check defers to the hybrid. Rules alone abstain when unresolved. This distinction matters when attributing gains.
- **Timing.** The experiment runs component controls and then replays routing policies using those measured results. Medians and p95 include failed cases. Hybrid cost adds warm lookup and any conditional generation. Rule timing excludes browser communication and rendering. A fast path skipping generation is a counterfactual calculation. It is not an end-to-end chat timing.

## Development

All results below use distinct questions per round. The same cases were presented to both models. Do not count a second model, alternative policy or replay as a new sample.

| Method | 16 new pilot | 40 new tuning |
| --- | ---: | ---: |
| MiniLM original | 4 | 15 |
| MiniLM revised | 9 | 21 |
| MiniLM with example questions | — | 23 |
| Nano expression | 8 | 19 |
| Nano operation name | 4 | 12 |
| Mini expression | 6 | 23 |
| Mini operation name | 7 | 11 |
| Rules including default abstention | 14 | 37 |

Moving operation names to the system prompt and reversing their order did not make class labels superior to expressions. In the first rules version 12 of 16 decisions were explicitly correct. Two more were correct default abstentions. In the second version the corresponding counts were 34 and 3. Asking for the total sold and asking for remaining stock both mention sales. The requested result has to determine how to use the verb.

## First evaluation

A fixed bank of 80 previously unused questions. Each column is out of 20. Single and compound refer to one and multiple arithmetic operations. Records require a named source. Missing means that a numeric answer is unjustified. The earlier 48-case percentages used a different question bank and scoring criteria.

| Approach | Single | Compound | Records | Missing | Total | Warm median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MiniLM original | 11 | 8 | 11 | 0 | 30 | 14 / 22 |
| MiniLM revised | 13 | 7 | 14 | 4 | 38 | 15 / 24 |
| MiniLM with examples | 6 | 5 | 12 | 9 | 32 | 14 / 17 |
| Nano | 11 | 5 | 16 | 7 | 39 | 679 / 1,144 |
| Mini | 4 | 4 | 14 | 17 | 39 | 1,016 / 1,575 |
| MiniLM with examples + Nano | 8 | 6 | 13 | 7 | 34 | 16 / 931 |
| MiniLM with examples + Mini | 4 | 3 | 14 | 12 | 33 | 31 / 1,439 |
| Rules alone | 19 | 18 | 19 | 17 | 73 | <1 / <1 |
| Checked Nano hybrid | 19 | 18 | 19 | 16 | 72 | 16 / 931 |
| Checked Mini hybrid | 19 | 18 | 19 | 17 | 73 | 31 / 1,439 |

No approach passed. Both raw models scored 39. Nano guessed on 13 missing-fact cases and abstained on seven answerable problems. Mini guessed on three and abstained on 32 answerable problems. The larger example catalog retrieved the right operation in the first two places on only 51 questions. Nano improved six decisions and broke four over 37 conditional calls. Mini fixed five and broke four. The verifier resolved 78 cases and deferred two. No source substitutions occurred.

### Changes before confirmation

1. Restore the shorter revised MiniLM catalog for conditional routing. Adding examples helped on the tuning cases but cost six correct answers on this bank.
2. Separate actions in the facts from words in the requested result. Recognize a repeat reference to a group and distinguish quantities already occupied or transferred from available stock.
3. Check whether a per-unit rate has a corresponding quantity, whether a new subgroup is evidenced, and whether a maximum or minimum is knowable. For instance, six months of service and a price per customer leave the number of customers unknown.
4. Preserve all eight failures across both checked policies as regression cases. The revised verifier gets 80/80 on replay. These cases informed the changes and are excluded from the confirmation score.

## Second evaluation

A second frozen bank of 80 new questions, again 20 per column. This time the hybrid used the revised MiniLM catalog without the older demonstrations. The table reports both broad and narrow policies to separate each model's contribution.

| Approach | Single | Compound | Records | Missing | Total | Warm median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MiniLM original | 9 | 6 | 13 | 0 | 28 | 14 / 18 |
| MiniLM revised | 12 | 9 | 13 | 3 | 37 | 13 / 17 |
| MiniLM with examples | 11 | 8 | 15 | 6 | 40 | 15 / 23 |
| Nano | 8 | 6 | 17 | 9 | 40 | 722 / 1,185 |
| Mini | 4 | 0 | 15 | 18 | 37 | 1,152 / 2,064 |
| Revised MiniLM + Nano | 11 | 7 | 16 | 7 | 41 | 584 / 969 |
| Revised MiniLM + Mini | 9 | 4 | 14 | 11 | 38 | 929 / 1,629 |
| Rules alone | 19 | 18 | 19 | 19 | 75 | <1 / <1 |
| Checked Nano hybrid | 19 | 18 | 19 | 19 | 75 | 584 / 970 |
| Checked Mini hybrid | 19 | 18 | 19 | 19 | 75 | 929 / 1,629 |

**The rules made all 80 decisions.** Applying them before model dispatch would have skipped both models entirely. Applying them after inference changed 35 errors to correct results for Nano and 38 for Mini. It also overrode one correct choice per model. Both raw and checked source substitution counts remained zero. A source error would fail the experiment even if the final number happened to be correct.

The revised MiniLM catalog placed the intended operation among the top two 52/80 times, compared with 43 for the original and 50 with demonstrations. The top pair can also abstain. Consulting the decoder on 45 questions produced 11 improvements and seven regressions for Nano, 12 improvements and 11 regressions for Mini. Neither policy solved the main problem of choosing the right relationship. On the unrestricted expression control both models had a 59-token median prompt and zero cache reuse. Nano median prefill and decode took 591 and 106 ms. Mini took 1,058 and 98 ms.

### Remaining mistakes and the next check

| Failure | Why it happened | Adjustment before testing again |
| --- | --- | --- |
| S31 · equal distribution | The words “go to each” were read as an additional restriction. | Normalize equivalent ways of asking for a share. |
| J26 · account balance | “Starts with” looked like a group size. | Ignore introductory “with” before the first number when looking for repeated groups. |
| J35 · pooling used supplies | “Used” described condition, but the checker deducted those items. | Distinguish an adjective attached to a quantity from a reduction event. |
| R25 · available lockers | The adjective before the noun looked like a new attribute. | Normalize requests for available or remaining quantities. |
| U39 · electricity | Counts alone cannot determine energy consumption. | Require support for the requested measure. |

The [tests](../../scripts/frontagent-selection.test.mjs) check that these adjustments also preserve the earlier numeric and source cases, including conditional numeric facts. The 280 prior questions (64 historical plus 216 in this iteration) now pass the verifier regression checks. These are deterministic replays. They do not measure independent accuracy.

## Paired contrast test

Twenty pairs of previously unused questions held the numbers constant while changing the relationship, target source or requested quantity. Count 40 decisions, with dependence within each pair. The fourth column here contains five answerable controls matched to five missing-fact questions. Unlike the two 80-question evaluations, it is mixed.

| Approach | Single | Compound | Records | Mixed | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| MiniLM original | 5 | 3 | 3 | 2 | 13 |
| MiniLM revised | 6 | 6 | 4 | 3 | 19 |
| MiniLM with examples | 6 | 5 | 3 | 1 | 15 |
| Nano | 4 | 2 | 6 | 4 | 16 |
| Mini | 1 | 0 | 8 | 5 | 14 |
| Revised MiniLM + Nano | 6 | 5 | 7 | 2 | 20 |
| Revised MiniLM + Mini | 5 | 3 | 7 | 3 | 18 |
| Rules and each checked path | 9 | 9 | 10 | 9 | 37 |

The checker overruled three correct Nano hybrid answers and two correct Mini hybrid answers. A loan was not recognized as stock leaving a collection, a loose offset after “each” looked like another multiplier, and the destination of an equal share looked like a new restriction. The next version normalizes those relationships before selecting an operation. Previous results stay in the table. No trial was replaced with a replay.

## Final evaluation

The last 80 questions use fresh wording and values. Each category has 20 questions. Before opening the models the [verifier comparison](../../scripts/frontagent-selection-verify.mjs) froze the dataset digest and scored the two policies on the same inputs. No additional tuning followed. All 320 prior examples passed deterministic replay including the earlier regression cases. They are excluded from the following scores.

| Policy | Single | Compound | Records | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous verifier | 14 | 17 | 19 | 20 | 70 |
| Revised verifier | 19 | 19 | 20 | 20 | **78** |

**97.5% overall with zero wrong sources** meets this screen's threshold. Both calculation categories are exactly at the 19/20 threshold. A19 required inferring a repeated duration from a group count in the question. B5 used “used” before “and” as a condition, which the verifier still treated as a reduction. Its proposed division is not an integer. The execution guard rejects it. Both count as errors for the verifier.

### Matched model runs on the same 80 questions

| Method | Single | Compound | Records | Missing | Correct | Warm median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MiniLM original | 13 | 7 | 6 | 0 | 26 | 12 / 17 |
| MiniLM revised | 13 | 9 | 12 | 1 | 35 | 11 / 14 |
| MiniLM with examples | 12 | 4 | 8 | 8 | 32 | 12 / 15 |
| Nano | 7 | 5 | 16 | 12 | 40 | 598 / 860 |
| Mini | 6 | 5 | 19 | 19 | 49 | 977 / 1,291 |
| Revised MiniLM + Nano | 13 | 7 | 19 | 9 | 48 | 15 / 819 |
| Revised MiniLM + Mini | 10 | 7 | 19 | 10 | 46 | 18 / 1,203 |
| Rules alone | 19 | 19 | 20 | 20 | 78 | 0.10 / 0.50 |
| Checked Nano hybrid | 19 | 19 | 20 | 20 | 78 | 15 / 819 |
| Checked Mini hybrid | 19 | 19 | 20 | 20 | 78 | 18 / 1,203 |

The revised MiniLM first two candidates contained the right choice 55 times. Conditional inference on 38/80 cases fixed 16 decisions and broke three with Nano, fixed 16 and broke five with Mini. Both checked paths withheld answers on all 20 unsupported problems. On A19 the checker deferred. Nano gave an incorrect number and Mini abstained. On B5 both checked paths abstained after rejecting the invalid expression. This distinction is important when deciding whether to ask for more information.

No final gain over the rules control was measured. Running the checks first would have resolved 78, rejected one invalid calculation and deferred only one to a model. With 38/80 decoder calls, the median hybrid time is dominated by encoder-only turns. Use p95 to understand turns that need a decoder. Median raw prefill and decode times were 493 and 85 ms for Nano and 882 and 88 ms for Mini. Warm decisions exclude cold startup and the UI.

### Resource and evidence checks

Across 12 serial decoder runs there were 336 distinct new questions, 1,064 measured generations and 84 distinct competing-row questions. There were zero wrong-source selections. Both decoders saw the same restricted source. The minimum sampled free memory was 3,518 MiB. Browser private snapshots after the last bank measured 856 MiB for Nano and 965 MiB for Mini. These are samples rather than peaks. No claim about an unconstrained model selecting a source or protecting tenant access follows from deterministic row filtering.

The [fixture tests](../../scripts/frontagent-selection.test.mjs) and verifier check include 252 row permutations, changed IDs and rival-value replacements. Altered evidence was rejected in five additional local checks covering reversed profiles, a changed source, a missing case, a changed ranking and an invalid decoder output.

## Interpretation and boundaries

Keep the source and integer checks as a control for 3.0B. The rules made nearly every final choice. These numbers cannot be attributed to improved intrinsic model reasoning. A single missed case in either 19/20 category would put that category back below the threshold.

- For A19, Nano selected multiplication from the full menu. Revised MiniLM ranked subtraction at 0.318 and addition at 0.308. The short menu excluded multiplication, so Nano could no longer reach 128. The example-augmented catalog ranked multiplication first. Retrieval needs a way to widen the menu or defer when its evidence is weak.
- For B5, the adjective before “and” still looks like a removal. The proposed (91 − 29) / 8 fails integer validation. This is a missed supported answer even though abstaining prevents an incorrect numeric answer. Keep both cases in regression testing.
- A syntax check cannot establish correctness. An independent check can also veto a correct model answer. Measure gains and regressions separately. Test the next experiment on unresolved cases as well as the full set so that a rule resolving nearly everything cannot conceal the cost of extra generation.
- These are synthetic, manually authored English word problems. They share vocabulary and structure. Each supported calculation follows textual operand order, uses the available numbers once and fits the limited operation menu. The screen does not qualify arbitrary equations, general language understanding, production permissions or deployments. A minimum of 100 unseen cases per applicable category is still required for qualification. No runtime, permission, model or package default changed.

## How to reproduce

Use the environment and local asset directory described in the [first screen](frontagent-reasoning-3-0a.md#reproduction) and add the pinned Mini profile as `lfm350.gguf`. Run from the repository root on Node 22.18 or later with Chrome and a built agent package. Keep the runs serial.

```powershell
node scripts/frontagent-reasoning.test.mjs
node scripts/frontagent-selection.test.mjs
node scripts/frontagent-selection-verify.mjs
$models = $env:FRONTAGENT_EXPERIMENT_MODELS
$runner = 'scripts/frontagent-context-4k.mjs'
foreach ($batch in 'exam','confirm','contrasts','validation') {
    node $runner $models --reasoning --semantic --selection "--$batch" | Out-File -Encoding utf8 "$batch-nano.log"
    if ($LASTEXITCODE) { throw "Stopped in $batch Nano" }
    node $runner $models --reasoning --semantic --selection "--$batch" --mini | Out-File -Encoding utf8 "$batch-mini.log"
    if ($LASTEXITCODE) { throw "Stopped in $batch Mini" }
    node scripts/report-frontagent-selection.mjs "$batch-nano.log" "$batch-mini.log"
    if ($LASTEXITCODE) { throw "Scoring failed for $batch" }
}
```

Append `--csv` to the report command to inspect the paired decisions. Omit the batch flag for the 16-case pilot or use `--tune` for the next 40. Those development flags use the updated rule logic in the local harness. Historical intermediate rule counts come from the original logs. The evaluation modes preserve their respective checkers and data digests. Tests also check that none of the masked evaluation queries is a retrieval example.
