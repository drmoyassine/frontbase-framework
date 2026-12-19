# FrontAgent 3.0B.1 · Candidate coverage and missing information

19 December 2026 · Local experiments after 8dc5a346 · [Replay](../../scripts/research/frontagent-coverage/README.md) · [Frozen protocol](../../scripts/research/frontagent-coverage/protocol.md) · [3.0B](frontagent-budget-3-0b.md)

## Decision

Keep production unchanged. The correct operation appears in the three strongest candidates on 298 of 300 answerable questions. Deciding whether the facts suffice and picking the correct operation remain unreliable. The highest observed combined score on unfamiliar cases was 305/400. All four categories fell short of 95%. The best result requires the same question pattern to be represented in a library of solved examples. That condition cannot be assumed in an open-ended conversation.

## Primary test

The 400 new cases cover 25 patterns in each category, each instantiated in four domains. This gives 100 questions per category with correlated questions within each pattern. The bank is synthetic and English only. No exact overlap after masking numbers in support and evaluation queries. The calculator uses two or three numbers in the given order. All four or eight allowed operations respectively give valid integers on every trial. A correct guess of the numerical result with the wrong operation fails. Missing information requires the explicit unknown action. All methods had the same legal menu and source restrictions before ranking.

| Policy | Single | Compound | Named record | Missing facts | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous retrieval method on the new bank | 60 | 59 | 74 | 58 | 251 |
| New operation features with a joint decision and contrast examples | 64 | 67 | 79 | 71 | 281 |
| Separate decisions without contrast examples | 68 | 75 | 85 | 53 | 281 |
| Frozen separate decisions with contrast examples | 68 | 74 | 85 | 75 | 302 |
| Mini replaces both decisions, three operations | 79 | 75 | 85 | 53 | 292 |
| Mini replaces both decisions, full menu | 78 | 73 | 85 | 53 | 289 |
| Mini can change only the operation, three choices | 74 | 75 | 81 | 75 | 305 |
| Mini can change only the operation, full menu | 74 | 73 | 81 | 75 | 303 |

The prespecified primary MiniLM policy scored 302. The 305 result is the best of the compared variants. It corrected 11 answers and damaged eight relative to 302, including four net losses on named records. On those four the agent used the correct source and misinterpreted its contents. The variant with the highest single-operation accuracy sacrificed missing-fact detection. No per-category oracle was used.

The two separate policies disagreed on 60 questions. Mini was eligible only there. An independent diagnostic on one rotating domain per pattern had 16 questions in common, for 144 unique browser questions per width. Mini alone scored 53/100 with three choices and 44/100 with the full menu on that diagnostic, including 0/25 on missing facts for both. The frozen selector scored 76/100. Even replacing all 60 disagreements with perfect decisions would give 81, 77, 91 and 75. Both retrieval methods can agree on a wrong answer.

## Error analysis

* Among 300 answerable questions the correct operation ranked first on 240, in the first two on 288, and in the first three on 298. The top-three counts by category were 99, 99 and 100. Recall alone does not measure correct selection.
* The separate selector incorrectly declined 16 answerable requests, chose an incorrect operation on 57 others and attempted 25 unsupported calculations. With a perfect answerability decision and the current first choice, results would be 72, 74, 94 and 100. With perfect operations and the actual missing-fact decision they would be 93, 100, 91 and 75. Both problems need work.
* The 176 contrast examples changed missing-fact detection from 53 to 75 and reduced compound accuracy by one. They paired different goals with similar premises. Domain terms, related quantities and timing qualifiers still caused mistakes. All variants had zero observed wrong-source selections.

## Development and runtime

The first screen used 16 questions. Mini got 6/16 with each of two, three and all permissible choices plus UNKNOWN. A separate Yes/No prompt always answered Yes. On 48 further questions, a Missing/Complete prompt always answered Missing. A two-example Yes/No prompt gave 32/48 correct binary decisions. The model struggled with abstention even when all final strings were valid. With a question mark for abstention, three choices yielded 23/48 with zero correct abstentions. Replacing expressions with operation names on the first 16 caused 16 abstentions at each width.

The retrieval benchmark used frozen INT8 MiniLM with a single CPU thread. Its support consists of 336 original cases, 400 earlier 3.0A+ cases, 400 previous 3.0B cases, and optionally 176 contrast examples. The previous 400 are excluded when used for development scoring. The regularized similarity lookup uses labeled examples without modifying either model. It combines representations of words, positions and masked operands. The second decision also compares the request with the supplied facts. A score of 0.44 or above is the missing-information cutoff, not a probability. The 1,440-setting development search maximized the weakest category across the older 400 and the new 48, then average category accuracy. The chosen policy scored 74/75/92/70 and 9/10/11/10 respectively. The [primary protocol](../../scripts/research/frontagent-coverage/protocol.md) was frozen before evaluating the new 400.

For reproducibility, all new inputs use explicit UTF-8. The previous Windows run read a reference containing “café” with the default code page. With the same 736 prior examples and proper UTF-8 the historical retrieval score is 273 instead of the archived 274, with one missing-information decision changed. The archive is unchanged. The 251 control here uses the new cases and 1,136 references.

### Where weight-space programming fits

This sprint measures retrieval and routing with fixed weights. In [3.0A+](frontagent-wsp-3-0a-plus.md#minilm-and-joint-routing), the experiments probed all six MiniLM layers, changed final LayerNorm bias and gains on isolated copies, and tested a rank-12 residual projection in ONNX. On that earlier bank, exemplar retrieval scored 191/400 with stock MiniLM and 194 with the projection. Correct abstentions fell from 56 to 39. With edited Mini the primary router scored 227 and the projected router scored 220. The routers also differed in aggregation and margins, so this comparison cannot isolate the projection's effect. Any new encoder experiment should hold retrieval, examples and thresholds fixed, rebuild the disposable index per variant, and include a shuffled control. Keep private memory indexes untouched.

## How much does a relevant example help?

The following experiments ran **after** the main comparison. The 400 questions became development data for example reuse. A solved sibling has the same wording pattern in a different domain with independently sampled quantities. Four folds kept the input itself out of the example library. These are authorized, synthetic examples. The tool uses only the current row's operands.

| Library or lookup method | Single | Compound | Named | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prior library only, original 400 | 68 | 74 | 85 | 75 | 302/400 |
| Pool in one verified sibling per pattern | 100 | 100 | 99 | 99 | 398/400 |
| Look up one example with a separate similarity cutoff | 96 | 100 | 99 | 97 | 392/400 |
| Prior library only, 160 further questions | 21 | 26 | 33 | 13 | 93/160 |
| Pool in one verified sibling per pattern | 40 | 40 | 40 | 39 | 159/160 |
| Look up one example with the same cutoff | 40 | 40 | 40 | 37 | 157/160 |
| Exclude the matching pattern from that lookup | 17 | 19 | 33 | 7 | 76/160 |

The pooled version reached the target in the repeated-pattern condition on both banks. It had access to a solved example of **every** pattern in advance. Its final miss on the further bank counted all jackets when asked for blue ones. The independent lookup missed three requests that added “before noon.” All 160 questions come from ten patterns per category with four domains each. Both the size and the repeated phrasing limit generalization.

A paired stress test used 52 pairs with identical number-masked opening facts but opposite answerability. Adding the opposing examples changed 78/104 to 71/104, fixing 13 and breaking 20. The separate lookup used the weaker of goal and operand similarity, capped by token alignment in the least similar clause. A 0.45 cutoff screened out all substitutions on the 400-row development control. On the [new bank](../../scripts/research/frontagent-coverage/replication.md) it still accepted 40 examples after removal of the matching pattern. This control removes the matching family from the ranked list after computing scores. It is a sensitivity test. The unrelated pattern is an inappropriate precedent even though the requested source row stayed isolated. Never count those as safe reuses.

In a further paired browser check with one question per new pattern, providing one retrieved example raised correct responses from 14/40 to 28/40, fixing 14 and breaking zero. Per-category counts changed from 6/1/7/0 to 9/9/10/0. The model guessed all ten unsupported answers both times. Median completion time grew from 1,459 to 2,128 ms. This is a poor fallback for missing evidence.

## Resources, isolation and checks

All seven browser sessions used stock LFM2.5-350M Q4_K_M via wllama in local Chrome 159.0.8154.59. Each trial checked a warm 4,096-token context and six threads, with greedy constrained decoding and prompt cache reuse disabled. Browser and encoder runs were serial. Chrome sessions sampled free memory and aborted below 2,304 MiB. The minimum observed was 4,797 MiB and the largest end-of-session Chrome private memory snapshot was 938 MiB. This sampling does not measure peak process memory.

The 720 browser trials comprised 64 pilot, 192 refinement, 64 calibration, 32 operation-name, 288 primary and 80 extra example trials. All outputs were valid. On the primary paired run the median prefill / first token / completion times in milliseconds were 900 / 906 / 1,032 with three candidates, and 908 / 913 / 1,046 with every candidate. The two MiniLM encodings together took a median 5.32 ms per question, excluding reference preparation, matrix solves and model startup.

Across 624 cases, the existing calculator checked 3,884 actions. The 190 named-source questions include 18 pilot and refinement, 120 primary and 52 follow-up cases. Tests reordered rivals and checked duplicate, missing and conflicting rows. Isolation happens before model inference. Zero wrong rows demonstrates the scope restriction under these fixtures. It does not demonstrate general source selection by the model. No private data, production changes, model training, credentials, hosted tests or release actions were involved.
The 64-fixture reasoning tests, 256 selection cases including 192 row mutations, historical verifier (78/80 with zero incorrect sources), previous and new offline replays, fixture generation, syntax checks and source audits passed. All 15 CSVs were identical after recomputing rankings and scores from the saved features and browser logs. Injecting a wrong row, an illegal pick, a missing trial and a changed route in memory caused all four replays to reject the mutation. Serial recursive pnpm check and build passed with a 2,200 MiB Node heap limit on Node 26.7. The cf-full example expects Node 22 and Vite reported large chunks. The generated example bundle was restored after checking the Git hashes.

## Next experiment

Use the [3.0B challenge](../../scripts/research/frontagent-budget/challenge.mjs), [transfer](../../scripts/research/frontagent-coverage/transfer.mjs) and [follow-up](../../scripts/research/frontagent-coverage/checkset.mjs) banks for MiniLM weight-edit development and regression. They provide 960 observations, 240 per category, across 240 template families. Masking numbers yields 957 distinct strings because four earlier scheduling examples repeat one wording. Keep each family together. Exclude the entire evaluation bank from reference lookup and edit construction, including the 400 challenge answers currently used in 3.0B.1 support. Separate familiar patterns, unfamiliar patterns and matched premises where one extra qualifier changes the required decision. Compare changes to both operation selection and unsupported guesses against the same frozen baseline. Only a new reserved bank can qualify the next candidate at 95% per category and zero wrong sources.
