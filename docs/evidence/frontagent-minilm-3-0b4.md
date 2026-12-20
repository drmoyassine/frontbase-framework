# FrontAgent 3.0B.4 · Does distinguishing the request from the facts help MiniLM?

Local research, 2026-12-19. **Keep the existing production settings and weights.** No independent selector reached 95/100 in any category. Changing the scoring approach improved the observed total but lost two named-record answers. The targeted weight edit tied a shuffled control and trailed the same scorer with stock weights by one.

[Reproduction instructions](../../scripts/research/frontagent-minilm-goals/README.md) · [Initial predictions](../../scripts/research/frontagent-minilm-goals/results.csv) · [Corrected predictions](../../scripts/research/frontagent-minilm-goals/corrected/results.csv) · [Weight search](../../scripts/research/frontagent-minilm-goals/edits.csv) · [Blend search](../../scripts/research/frontagent-minilm-goals/combined.csv)

## Audited comparison

Each cell counts correct operation or missing-information decisions out of 100. The four rows use the same corrected questions. The new stock selector is experimental.

| Configuration | Single | Compound | Named | Missing | Correct / 400 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original selector and stock MiniLM | 59 | 72 | 57 | 64 | 252 |
| Goal-aware selector and stock MiniLM | 66 | 77 | 55 | 71 | 269 |
| Same selector and targeted weights | 65 | 79 | 52 | 72 | 268 |
| Same selector and shuffled gains | 66 | 78 | 57 | 67 | 268 |

- Compared with the original, the goal-aware stock selector fixed 42 and broke 25. The observed difference was +4.25 percentage points, with a paired 95% bootstrap interval from −2.00 to +10.50.
- Compared with the new stock selector, the targeted edit fixed eight and broke nine, −0.25 points with an interval from −2.25 to +1.75. It fixed eight and broke eight against shuffled gains. These results do not establish a benefit from the weight edits.
- Of 100 pairs with identical facts, the stock and edited goal-aware selectors both distinguished answerable from unanswerable questions 56 times. Both final decisions were correct on 48 pairs for stock and 50 for edited, against 42 for the original. On 100 missing-information cases, the stock and edited selectors still guessed 29 and 28 times respectively.
- Source isolation passed. Each arm preserved the expected record on 132 scoped requests, including 32 missing-information cases. There were zero wrong sources in 528 scoped decisions on the corrected bank. The filter runs before inference. MiniLM never received the competing record.

## How coverage changes the result

The same 400 questions were evaluated in complementary half catalogs and a full catalog. Every question was tested once with its example family present and once absent. The full-catalog column uses the same questions again. These are diagnostic comparisons on familiar patterns.

| Policy | Matching family present | Family withheld | All examples available |
| --- | ---: | ---: | ---: |
| Stock, match facts only | 362 | 110 | 359 |
| Stock, match facts and goal | 400 | 124 | 400 |
| Stock, apply calibrated threshold | 378 | 260 | 375 |
| Edited, match facts only | 381 | 110 | 378 |
| Edited, match facts and goal | 400 | 125 | 400 |
| Edited, apply calibrated threshold | 363 | 260 | 361 |

With a matching template, stock and edited MiniLM both achieved 400/400 when the nearest legal example supplied the operation. With no matching template, this same policy transferred a wrong operation 238 times on stock and 235 on edited. Even with a threshold, all nine stock and eight edited overrides on uncovered questions were harmful. These are wrong decisions on the correct source. The full-coverage result only establishes that cross-domain template reuse can work. It does not meet the generalization requirement.

## How the comparison worked

The [previous sprint](frontagent-minilm-3-0b3.md) found that similar premises could require different decisions. This test asked whether separating the request from the facts could fix those errors and whether changing MiniLM weights added value. It measured selection of a permitted arithmetic operation or a request for missing information. It did not measure free-form chat, arbitrary data access or the ability to identify an authorized row from raw records.

1. Fit on 912 existing reference examples. There were 93 pairs with the same masked facts and opposite answerability. Only the references contributed to weight directions and fitted scores. Use five older banks totaling 1,760 queries for development. The former 3.0B.3 test bank is development data here.
2. Use the existing source filter before encoding. Supply only that row's facts, the question and permitted calculator operations. Mask numbers in two encodings of the full text. Also encode the facts and request independently. Use the number positions, their neighborhoods, the request and its alignment with the facts to rank operations. A separate score estimates whether the needed information is missing. The split uses sentence punctuation and English cues, with the full text as a fallback.
3. Screen alternative rankings, the missing-information decision and the weight edits using only old banks. Optimize the weakest category first, then total correct, then fewer previously correct decisions lost. Compare identical selectors with and without weight changes. Freeze the result and [input and graph digests](../../scripts/research/frontagent-minilm-goals/frozen.json) before scoring the new bank.
4. Score 25 templates in each of four categories, with four domain variants per template. All 400 normalized inputs were distinct and absent from the reference and development inputs. There are 100 supported vs missing pairs and 12 pairs with identical records but different required operations. The paired intervals resample 72 premise groups within strata 10,000 times, keeping repeated wording, domains and linked questions together. They describe this synthetic bank only.
5. Run retrieval separately after the locked comparison. Each of 100 examples uses a fifth domain. Only the operation can transfer. A transferred operation still uses the current record and operands. Calibrate cutoffs and margins on the older 400 cases using randomized complementary coverage and a penalty of five fixes per harmful override. For each test fold, remove withheld examples before centering vectors or computing lexical similarity. The full catalog is a positive control for near-duplicate templates.

### Iterations on the development cases

| Approach | Single | Compound | Named | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original selection | 280 | 281 | 327 | 275 | 1,163 |
| First joint selection | 239 | 266 | 277 | 331 | 1,113 |
| Revised gate with original ranking features | 282 | 284 | 310 | 278 | 1,154 |
| Combined ranking with stock weights | 283 | 281 | 315 | 278 | 1,157 |
| Same ranking with targeted edits | 281 | 286 | 303 | 283 | 1,153 |

Each column covers 440 questions. The first joint attempt declined 299 supported questions. The combined stock selector declined 178. It used 75% of the position and lexical ranking and 25% of the order-sensitive ranking, with a separate cutoff of 0.44 for missing information. This score is uncalibrated.

The search included 39 initial and 12 refined weight settings, then 360 blends across the stock and edited alternatives. We tested both signs of the attention intervention. The selected graph used a positive coefficient of 0.20 on attention output projections in layers 4 and 6 and an exponential scale of 0.31 on the final normalization weights. The direction combined the contrast between separately encoded requests and facts with operation differences at number positions. In total 111,688 and 103,000 INT8 coordinates and 384 floating-point scales changed. The search reused encoder states for final-scale variations. The actual edited ONNX graph reproduced all 1,760 development picks and rankings. The shuffled comparison permuted the same gain patterns across heads and channels. The original ONNX file stayed unchanged.

### Audit correction

The initial generator asked how many containers were empty when fewer individual items had been removed than any container held. The correct count was zero, which the menu could not express. The original key incorrectly treated that as missing information. The [repair script](../../scripts/research/frontagent-minilm-goals/repair.mjs) replaces only this question with a request for the number of packers, which the evidence does not specify. It preserves all numbers, menus, assigned records, model settings and original files. This affects four test inputs and one donor. The rerun is a sensitivity check on the original 400 observations.

The initial totals were 252 original, 269 goal-aware stock, 267 targeted and 267 shuffled. All four controls missed the category thresholds. The initial targeted edit gained seven answers and lost nine against the new stock selector.

## Why the target is still open

The 300 answerable questions did not change during the audit. The table counts how often each selector included the right operation before deciding whether it should decline. These are ceilings for an ideal second decision using the indicated shortlist. They are not achieved accuracy.

| Selector | Single first / top three | Compound first / top three | Named first / top three |
| --- | ---: | ---: | ---: |
| Original | 75 / 97 | 80 / 97 | 72 / 100 |
| Goal-aware stock | 79 / 94 | 82 / 98 | 70 / 100 |
| Goal-aware edited | 77 / 96 | 83 / 98 | 69 / 100 |
| Shuffled | 79 / 95 | 83 / 98 | 73 / 100 |

The stock goal-aware ranker put the right operation first on 231/300 supported items. The sufficiency decision then declined 33 of those. Of 69 cases with an incorrect top operation, it declined 16 and attempted the wrong operation on 53. Perfect knowledge of missing facts could bring this selector to at most 331/400 with its first choice unchanged. Even ideal selection from its top three would miss the single-operation threshold by one.

One named record held 112 pencils in the east wing and 16 in the west. All four selectors chose addition both for total inventory and for how many more were in the east. The right record, operands and legal operation were available in both prompts. Across 12 such pairs, the original got both operations right twice, each other selector three times. A near-identical example also exposed unstable weight effects. The edit fixed the occupied-places operation for a row of hinges and broke the same operation for coins. The calculator cannot repair a wrong operation.

## Next experiment

Freeze this bank for regression only. Test an independently scored comparison of the candidate operation, the quantity requested and the evidence, including an explicit insufficient-information option. Start with the entire legal menu for two operands and compare shortlists for longer cases. Include cause-specific tests for units, direction of comparison, scope and missing conditions. Compare to the unchanged MiniLM ranker on unseen wording and unseen domains, with and without relevant examples. Measure harmful overrides independently of wrong record selection. Require at least 95% in every category, zero wrong sources and comparable latency before considering a runtime change.

## Verification and resource limits

- The Node audits passed on both versions, including 2,528 allowed expressions in each 400-question bank, 632 in each donor bank and 10,527 on the older development cases. They cover reordered sources, duplicate identifiers, missing targets, ambiguous records, the 100 opposite-answerability pairs and 12 operation changes.
- The model-free replay verified the development selections, source and operation constraints, the paired scores, complementary catalogs, frozen settings and identical predictions, scores and rankings for all 396 unchanged questions per arm. Six deliberate corruptions were rejected. The calibration tables were identical before and after correction.
- Both workspace commands passed with one package at a time, `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build`. Node 26.7.0 triggered the existing Node 22 example-engine warning. Vite reported large chunks. Python static checks passed.
- One ONNX session at a time with one inference thread. Each job waited for 2,770 MiB free and used a 2,304 MiB runtime guard. The lowest sampled free RAM in the development encoder runs was 3,046 MiB. The corrected four-model comparison sampled at least 3,960 MiB free. The measurements describe free host memory at sample times.
- No production inference, new model installation, deployment, credentialed checks or browser generation was required. No product defaults, source policy or release claims changed.
