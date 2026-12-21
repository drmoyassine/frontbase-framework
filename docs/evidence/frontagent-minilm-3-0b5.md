# FrontAgent 3.0B.5 · MiniLM candidate verification

Local CPU experiment on 2026-12-19 after 18513cce. **Keep the existing runtime unchanged.** The revised shortlist reached the 95% target for candidate coverage on the new questions, but final decisions remained below target. The step-based verifier improved on the original. Adding a second text encoding for each candidate did not consistently improve the answer.

[How to rerun](../../scripts/research/frontagent-candidates/README.md) · [Question archive](../../scripts/research/frontagent-candidates/questions.jsonl) · [Fresh predictions](../../scripts/research/frontagent-candidates/test-results.csv) · [Confirmation predictions](../../scripts/research/frontagent-candidates/confirm-results.csv) · [Prior regression](../../scripts/research/frontagent-candidates/prior-results.csv)

## Did it work?

Acceptance requires at least 95% in **each** category and zero wrong-source selections. Each question counts once per method. The correct operation must be selected on supported questions. Declining an answerable question, selecting another expression that happens to yield the same number and guessing on missing information all fail.

### New bank · 400 questions, 100 per category

| Method | Single | Compound | Named | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3.0B.4 stock selector | 44 | 34 | 53 | 71 | 202 |
| Step verification, top three | 42 | 48 | 57 | 85 | 232 |
| Step verification, full menu | 42 | 52 | 57 | 85 | 236 |
| Candidate text, same cutoff, top three | 43 | 52 | 54 | 83 | 232 |
| Candidate text, tuned cutoff, top three | 39 | 47 | 52 | 87 | 225 |
| Candidate text, tuned cutoff, full menu | 39 | 51 | 52 | 87 | 229 |
| Revised shortlist and candidate text, retrospective | 39 | 51 | 52 | 87 | 229 |

The step verifier corrected 60 decisions and lost 30. Its gain was 7.5 percentage points with a paired 95% bootstrap interval of +1.5 to +13.5. The tuned candidate text approach corrected 56 and lost 33, a gain of 5.75 points with an interval of −0.5 to +12.0. These intervals use 10,000 resamples of 71 premise groups within strata. Each group keeps all domain variants and alternative questions together. The 400 cases are related synthetic prompts. They do not establish production accuracy.

### Independent confirmation · 160 questions, 40 per category

The additional bank used new wording and four further domains. It was held back until the revised shortlist was locked. Passing a column requires at least 38/40.

| Method | Single | Compound | Named | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3.0B.4 stock selector | 25 | 20 | 26 | 35 | 106 |
| Step verification, top three | 34 | 24 | 28 | 40 | 126 |
| Step verification, full menu | 34 | 23 | 28 | 40 | 125 |
| Candidate text, same cutoff, top three | 36 | 24 | 28 | 38 | 126 |
| Candidate text, tuned cutoff, top three | 35 | 24 | 27 | 40 | 126 |
| Revised shortlist and candidate text | 35 | 24 | 27 | 40 | 126 |

Only missing information reached 95% here. The revised method corrected 25 original failures but lost five correct answers. Changing the shortlist changed zero final answers relative to the paired verifier on this bank. The corrected 3.0B.4 regression bank scored 269/400 with the original, 281 with step verification, 283 with candidate text at the same cutoff, 277 with the tuned cutoff and 273 with the revised shortlist. The two new banks differed substantially in difficulty. Keep the results separate.

## What failed?

| Bank | Original top-three coverage by category | Revised top-three coverage by category |
| --- | --- | --- |
| 960 tuning cases, 240 supported per category | 232 / 210 / 236 | 234 / 234 / 238 |
| 400 new cases, 100 supported per category | 99 / 87 / 97 | 100 / 97 / 100 |
| 160 confirmation cases, 40 supported per category | 40 / 39 / 40 | 40 / 40 / 40 |
| 400 regression cases, 100 supported per category | 94 / 98 / 100 | 94 / 98 / 100 |

Coverage counts how often the correct operation was offered. On the confirmation set, **all 120 answerable requests had the correct operation in the revised shortlist**. The verifier misranked 15 and refused another 19 after ranking the correct operation first. It answered 86 supported questions correctly and declined all 40 unsupported ones. On the 300 answerable questions in the larger new set, the same retrospective breakdown was 3 omitted, 73 misranked, 82 declined despite the correct top operation, and 142 correct. It also guessed on 13 unsupported questions.

Three traces show distinct failures. The tuned sufficiency cutoff is 0.41. The scorer does not estimate calibrated probabilities.

- **False refusal** · In `test-0-6-0`, seven paddlers split a 42-credit bill. Division led at 0.659 and the next operation scored 0.065. The missing-information score was 0.610, so the verifier declined the correct answer.
- **Wrong composition** · In `confirm-1-1-0`, the task required adding 120 morning and 12 afternoon appointments per week and multiplying by six weeks. Adding all three numbers scored 0.311. Adding then multiplying scored 0.198. This loses the relationship between a weekly rate and a duration.
- **Unsupported guess** · In `test-3-2-0`, the prompt specified hours of operation and tanks consumed, then asked for litres per tank. The verifier accepted division, with a missing-information score of 0.178. There was no volume measurement.

The two opposite sufficiency errors cannot both be fixed by shifting one global threshold. Under the original shortlist, step verification got both answers correct on 46/100 matched pairs that differed in answerability and 4/16 matched pairs requiring different operations. With the tuned candidate text, those counts were 44/100 and 2/16.

## What was tested?

1. Freeze the [3.0B.4 stock selector](frontagent-minilm-3-0b4.md) and verify its rankings on the archived development and regression rows. Keep the 912-reference first stage. For the new scoring heads use those references and 800 earlier cases, with 960 separate older cases for tuning. The reference expansion is part of the change from the original. Improvements over the original cannot be attributed solely to architecture.
2. Encode the question paired independently with each legal operation description, including an unknown option. Fit a binary ridge score per operation on answerable cases plus a separate missing-information score on all fit cases. Use the same fit labels for the question-only control. On the 960 tuning cases the original scored 559, the question-only control 602 and the simple text-pair scorer 570.
3. Predict the first and last steps across compatible operations. Combine the step estimates with the complete operation score and check the relation between the question and the evidence. Fit the sufficiency check using 181 matched opposite-label pairs in the fit set. This reached 659/960. Adding information from unmatched request words and the best candidate score reached 668/960 with the original shortlist.
4. Tune the weakest category first, then total correct, then fewer regressions. The [first lock](../../scripts/research/frontagent-candidates/lock.json) fixes two controls at 0.44 and the paired verifier at 0.41. The paired score uses 75% of the step estimate and 25% of a classifier combining paired and question-only kernels. The same-cutoff control isolates the effect of that added score. Independent encodings for the top three took a median of 16.08 ms summed per request on the new 400. That excludes initial retrieval, solving the fitted systems and generation. All allowed pairs were measured for the full-menu comparison. A mutation set every excluded score to 10,000 and left every top-three decision unchanged.
5. After inspecting the first new results, vary the weight used to nominate operations on the original tuning split only. The [second lock](../../scripts/research/frontagent-candidates/nomination.json) selected 87.5% step score and 12.5% original rank score. The selection criterion prioritized lowest category coverage, then overall coverage, then smaller change. No new weights were written to MiniLM.
6. Evaluate example reuse separately on the 400 new requests. Only an operation may transfer. The current record always supplies the numbers. Two complementary sets of 50 examples from a fifth domain give each request one covered and one uncovered evaluation. Fit similarities on active examples only. With a matching family, nearest-example reuse reached 383/400 under the original shortlist and 400/400 for the full menu. Without it, the two results were 126 and 105. The old 0.55 threshold limited top-three harm to 10 previously correct answers lost, but 18 transfers were incorrect. Requiring agreement from the lexical, goal and combined rankings did not remove those failures.

## Scope and verification

- The upstream Frontbase source filter selected the named row before encoding. None of the eight evaluated configurations changed the record on any of the 132 new, 52 confirmation or 132 regression requests with named sources. This measures downstream preservation of the authorized record. MiniLM never received the competing row.
- Source audits changed decoy numbers and row order and rejected missing targets, ambiguous names and duplicate IDs. They checked 2,528 legal expressions on the new bank, 1,008 on confirmation and 632 on the example catalog. The replay reconstructs all decisions, checks eight deliberate corruptions and validates the example transfers. Both new banks are English synthetic arithmetic tasks.
- One stock INT8 MiniLM CPU session at a time, with one inference thread. The launcher waited for 2,770 MiB free and the research guard interrupted below 2,304 MiB. The lowest sampled free memory during model encoding was 2,517 MiB. This was an encoder test. No LFM, browser generation, Docker service, remote credentials or production deployment was involved.
- The model-free replays for 3.0B.4 and 3.0B.5, source audits, Python static checks and Node syntax checks passed. Both pnpm -r check and pnpm -r build passed with workspace concurrency 1. Existing warnings included the Node 22 example running on Node 26.7 and Vite chunk sizes. The serial build started with 3,755 MiB free. A sample during console bundling showed 1,358 MiB free, below the intended 2 GiB reserve even without model sessions. Keep model runs and bundles separate and budget more headroom for Vite.

## Next experiment

Keep the original runtime. In a separate experiment, predict which evidence supports each operand and the unit of the requested output. Compare that support with each proposed calculation before accepting or declining it. Include swaps of direction, units and time intervals under the same numbers. Test false refusals and unsupported guesses separately on unseen wording. Keep all current banks as regression data and preserve the 95% per-category and zero wrong-source gates.
