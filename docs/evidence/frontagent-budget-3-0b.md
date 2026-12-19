# FrontAgent 3.0A+ follow-up and 3.0B

19 December 2026 · Local CPU experiments after 612add74 and dc5b7069. [Protocol](../../scripts/research/frontagent-budget/protocol.md) · [Replay](../../scripts/research/frontagent-budget/README.md) · [Prior study](frontagent-wsp-3-0a-plus.md).

## Decision

Keep production unchanged. All candidates failed the requirement of at least 95 correct answers per category with zero wrong-source selections. The most promising gain came from reusing prior examples when the task repeated. For unfamiliar wording the selector still confuses missing facts with valid arithmetic. Longer drafts did not resolve that problem. No other generation profile advanced from this screen.

## What could be recovered from the old answers?

The ten columns of decisions on the old 400 questions include multiple correlated variants. A perfect selector with hindsight could take a correct entry whenever any column contained one. No live policy gets that hindsight. Even the ceiling falls 31 compound cases short of perfection. The old bank is now a regression set.

| Old questions | Single | Compound | Named | Missing | Correct |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previously selected edited Mini with MiniLM | 53 | 36 | 95 | 43 | 227 |
| Most common recorded choice | 43 | 35 | 96 | 46 | 220 |
| MiniLM reranking recorded choices | 49 | 41 | 98 | 77 | 265 |
| MiniLM with every executable option available | 40 | 42 | 98 | 84 | 264 |
| Exploratory adjustment using frequency and abstention | 54 | 54 | 98 | 79 | 285 |
| Best recorded choice with hindsight | 92 | 69 | 100 | 88 | 349 |

Each column except the total is out of 100. The reranker can select only answers in the prior ten columns. The 285 score permits new choices. It weights the fraction of prior votes by 0.12 and subtracts 0.12 from the missing-information score. This pair was selected after looking at the old bank. Raising the penalty to 0.24 improved the two arithmetic categories to 60 and 61 but reduced correct abstentions to 63. These are diagnostics. Running the ten old candidates per request would defeat the purpose of a low-cost router.

### What changed in retrieval

The encoder stays frozen. The experiment compares 22 lookup methods with each of the six prior development sets withheld in turn. A nearest-neighbor sentence lookup got 160/336 correct. Combining sentence, quantity, ending and lexical features reached 283/336. The selected variant got 296/336. It uses the MiniLM states at masked quantities, neighboring tokens, text after the last quantity and double weight for word unigrams and bigrams. The similarity matrix discounts redundant support examples using a regularized solve. It is mathematically a kernel ridge classifier over labeled examples. It changes neither MiniLM nor Mini weights. Its batch cost and memory would need optimization for an interactive implementation.

The experiment first used 336 labeled examples. For new questions we compared these with adding the original 400, all separate from the fresh inputs. The original 80-row validation subset also scored 77/80 with that subset excluded from support, comprising 19, 19, 19 and 20 correct. The previously missed repeated duration (A19) and combined used and new stock (B5) both passed. This is a regression check using a larger reference library.

### How familiar wording affects the score

On the old 400 questions, access to a solved sibling in a different domain produced 400/400, as did access to three siblings. Excluding whole template families in four shuffled folds produced 32, 46, 100 and 84, or 262/400. A split based on template index modulo four was discarded because the original generation order cycles operations. The shuffled folds use seed 337. The tests with siblings are positive controls for pattern reuse. They cannot establish generalization.

A separate 40-case regression test paired very similar wording with opposing operations. With both sides excluded from support the selector got 36 right. Adding just the opposing example dropped this to 30, with six right answers lost and none fixed. This is a reason to test changed relationships and conflicting memories before trusting nearest examples.

## 3.0B budget screen

Stock LFM2.5-350M Q4_K_M ran in a warmed, disposable Chrome 159 wllama session on Windows, CPU only, using 4,096 context tokens and six threads verified on each request. The GGUF digest matched the pinned [model manifest](../../scripts/research/frontagent-wsp/assets.json). INT8 all-MiniLM-L6-v2 ran separately in ONNX Runtime on one thread. Only one model ran at once. Browser timing excludes model load, encoder lookup and transport. The stored decisions allow separate scoring and timing. These timings do not measure end-to-end Workspace Agent latency.

All 16 pilot questions were new. Each received all nine conditions. Fixed biases apply to the first token of UNKNOWN. Each draft was limited to one line, with an additional token ceiling. Each final answer used the same integer-valid grammar, including UNKNOWN. The initial prompt cache was disabled for every question and condition. A second pass could reuse the draft prefix. The prompt asks for relationships between quantities and missing facts. This tests an external prompt strategy on stock Mini. The model has no native thinking mode enabled.

| Draft cap or control | Correct /16 | Draft tokens | Cap reached | Cached tokens | Prefill ms | First final token ms | Total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 4 | 0 | 0 | 0 | 1,621 | 1,630 | 1,794 |
| Direct, bias −2 | 7 | 0 | 0 | 0 | 1,713 | 1,723 | 1,912 |
| Direct, bias +2 | 4 | 0 | 0 | 0 | 1,663 | 1,672 | 1,836 |
| 16 | 8 | 16 | 9 | 92 | 3,090 | 3,688 | 3,869 |
| 32 | 7 | 26 | 3 | 102 | 2,978 | 3,871 | 4,051 |
| 64 | 7 | 26 | 0 | 102 | 2,989 | 3,724 | 3,919 |
| 128 | 7 | 26 | 0 | 102 | 2,965 | 3,646 | 3,928 |
| 256 | 7 | 26 | 0 | 102 | 2,856 | 3,344 | 3,496 |
| 500 | 7 | 26 | 0 | 102 | 2,817 | 3,220 | 3,378 |

Token and timing columns show medians. Cap counts use reported generated tokens. Prefill sums both passes when applicable. Median final generation was four tokens. Every limit from 32 through 500 yielded the same 16 decisions. The longest unrestricted line used 47 tokens. There is no evidence here about forcing hundreds of generated tokens. Differences in timings between the large limits reflect noise and changing machine conditions.

A clock jump interrupted the first browser session during question 13. Two incomplete-block measurements were excluded. All four missing-information questions were rerun together in a fresh warmed Chrome session with the same question digest and browser version. Every question has all arms, and arm order rotates. Compare conditions within a run. Machine load changed appreciably across runs.

### Refinement on 48 new questions

The acknowledgment control supplies the same two-turn message structure and a fixed OK in place of a generated line. That controls for wording and role order. The number of input tokens can still differ.

| Arm | Single /12 | Compound /12 | Named /12 | Missing /12 | Correct /48 | False abstentions | Guesses | Median total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 1 | 3 | 8 | 7 | 19 | 20 | 5 | 853 |
| Direct, bias −2 | 4 | 4 | 8 | 4 | 20 | 12 | 8 | 880 |
| Fixed acknowledgment | 7 | 6 | 9 | 1 | 23 | 1 | 11 | 1,482 |
| 16-token draft | 4 | 3 | 10 | 8 | 25 | 14 | 4 | 1,822 |
| Retrieval with 336 examples | 4 | 8 | 11 | 11 | 34 | 7 | 1 | — |
| Retrieval with 736 examples | 5 | 10 | 11 | 10 | 36 | 5 | 2 | — |

The short draft fixed 11 direct answers and broke five. Its median time to the first final token was 1,722 ms compared with 779 ms direct. The acknowledgment arm alone fixed ten and broke six. Its 11 guesses on 12 missing-data questions make it unsuitable as a general fallback. A draft cost 3.79 seconds per success over the full set compared with 2.48 direct. The two extra hits over the acknowledgment control do not prove a general benefit. The 16-token draft hit its limit 30 times. The 0.10 retrieval margin admitted 13 second opinions, giving 36 correct for direct, 37 with a draft and 38 with the acknowledgment.

## Fresh transfer

We froze a separate 400-question challenge before scoring. Each category has 25 new templates in four domains, giving 100 observations per category. The generator produced 397 distinct texts after masking numerals. The questions came from the same research process, with no external reviewers. The four domain variants should be interpreted as related observations. No retrieval fit used the fresh challenge or the 16 or 48 screening questions.

| Method | Single | Compound | Named | Missing | Total | Unneeded abstentions | Guesses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Retrieval, 336 references | 46 | 54 | 70 | 81 | 251 | 71 | 19 |
| Retrieval, 736 references | 59 | 62 | 72 | 81 | 274 | 55 | 19 |
| Same with fixed −0.12 on UNKNOWN | 71 | 67 | 75 | 62 | 275 | 26 | 38 |
| Conditional Mini, direct | 51 | 58 | 75 | 86 | 270 | 69 | 14 |
| Conditional Mini, acknowledgment | 58 | 66 | 77 | 70 | 271 | 45 | 30 |
| Conditional Mini, 16 tokens | 54 | 59 | 77 | 82 | 272 | 60 | 18 |

All 400 decisions contributed to each score. The three conditional policies share a fixed margin of 0.10 between the best and second retrieval scores. Only the 139 low-margin rows (44, 45, 26 and 24 by category) went to Mini. It saw all executable options. The router switches only if Mini independently chooses the second option. All other requests retain the first retrieval choice. No prompt has access to expected results. This is an offline join of two serial model runs, with three measured decoder arms for each routed question.

| Mini on 139 selected cases | Fixed | Broke | Median prefill ms | Median draft / final tokens | Median KV reused | First final token ms | Median / p95 total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 18 | 22 | 857 | 0 / 4 | 0 | 862 | 945 / 1,955 |
| Acknowledgment | 17 | 20 | 1,454 | 0 / 4 | 0 | 1,458 | 1,558 / 3,259 |
| 16-token draft | 15 | 17 | 1,449 | 16 / 4 | 91 | 1,734 | 1,822 / 3,880 |

Median MiniLM encoding was 2.85 ms per challenge query on one ONNX thread. Batched scoring with 736 support rows took 330 ms for the full challenge in the first run. Index construction and process startup are excluded. The additional Mini calls totaled 151 seconds direct, 253 seconds with an acknowledgment or 296 seconds using a draft. Latencies depend on load and case mix. Always compare paired arms within a bank.

### Where the accuracy limit comes from

| Per 100 | Single | Compound | Named | Missing |
| --- | ---: | ---: | ---: | ---: |
| Retrieval correct at rank one | 59 | 62 | 72 | 81 |
| Correct option within top two | 84 | 86 | 94 | 99 |
| Best possible after the margin gate and two-choice restriction | 71 | 71 | 81 | 89 |

Of 126 misses from the 736-reference retriever, 37 had no correct option in the top two. Another 51 had the right second choice but the margin excluded them. Only 38 were fixable under the policy. An ideal second opinion could reach 312/400. Widening only the margin could at best reach 363/400 under the same top-two rule. More generated tokens cannot recover the excluded choices. The 55 unnecessary abstentions included 17 additions and 13 multiplications. Lowering the abstention score gained only one answer overall while doubling guesses on missing information.

A paired sensitivity check resampled the 25 templates per category with replacement 5,000 times, keeping all four domain variants together. The middle 95% of the change from a 16-token second opinion ranged from 14 losses to 10 gains. The corresponding old-bank improvement of 38 from reranking ranged from 11 to 66 gains. These are descriptive measures on synthetic prompts. Repeated exposure and recipe selection limit inference beyond these tasks.

### Historical rule control

Applying the existing verifyRelations checker alone to the new 400 yielded 36, 40, 44 and 72 hits, totaling 192. It left 68 cases unresolved and proposed 11 unavailable actions. Across the 79 cases, 35 overlapped the low-margin group. We retained the three responses for each overlapping case and ran the other 44 using identical settings in a separate warm session. The checker was only a comparison. Its decisions did not affect any of the primary arms.

| Unresolved or rejected inputs | Single /28 | Compound /27 | Named /20 | Missing /4 | Total /79 |
| --- | ---: | ---: | ---: | ---: | ---: |
| MiniLM with 736 references | 8 | 19 | 19 | 4 | 50 |
| Direct Mini | 4 | 4 | 16 | 4 | 28 |
| Fixed acknowledgment | 20 | 12 | 15 | 0 | 47 |
| 16-token draft | 10 | 2 | 12 | 3 | 27 |

Median decoder time was 939, 1,533 and 1,796 ms respectively for direct, acknowledgment and short draft. The draft fixed nine and broke ten relative to direct. The acknowledgment moved the bias toward attempting an answer, including all four cases with missing facts. This is a secondary analysis selected by the pre-existing checker, separate from the locked 400-case routing comparison.

### Next experiment

Before trying multiple correction rounds, test candidate coverage and answerability independently. Compare full menus, top three with explicit abstention, and a model-based answerability decision with counterexamples that change one relationship or omit one fact. Keep this bank for regression and use independently written questions for qualification. Keep the 95/100 requirement in every category and zero wrong sources. No production promotion or repeated checking on untrusted writes.

## Verification and boundaries

Only the requested row enters MiniLM, the decoder or the arithmetic tool. Scoring requires the correct row and exact operation, including UNKNOWN for missing information. An expression producing a coincidentally correct integer through another operation receives no credit. All available syntax and arithmetic are checked by the existing FrontAgent integer tool. There are two or three operands in input order, 12 arithmetic operations, integer arithmetic and an explicit abstention. This does not test free-form calculator inputs, general reasoning, production permissions or real customer data.

The bank audit rederived 2,352 actions across 464 questions and challenged 116 named records with reordered, duplicate and absent rows. Every valid named record resolved to the same source after a row swap. Duplicates and absent targets failed closed. No source errors were observed. The selector only decides an operation after isolation. It cannot choose a rival identity. A wrong operation on the correct row still fails.

Retained 885 paired-condition trials over 247 distinct browser questions, comprising 144 pilot, 192 refinement, 417 low-margin and 132 supplemental trials. All used local, read-only fixtures, with no invalid final outputs. The minimum free memory sampled during the browser tests was 4,608 MiB. The largest recorded end-of-session Chrome private memory snapshot was 946 MiB. Sampling cannot establish peak process memory. Logs retained for analysis contain final operation IDs, scope, counts and timings only.

The 64-fixture reasoning tests, 256-case selection tests, historical verifier, model-free replays and scope checks passed. The workspace check and build ran serially with a 2,200 MiB Node heap ceiling. Both passed on Node 26.7 with a Node 22 engine warning for cf-full and Vite chunk-size warnings. No credentials, hosted tests, model training, weight changes, package publication, deployment or live data were involved. No security or release conclusion follows from these results.
