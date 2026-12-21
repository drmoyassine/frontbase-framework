# FrontAgent 3.0A+ | Stock Mini, weight edits and semantic routing

Local research on Windows, 19 December 2026. Original checkout e6fc56d6 with the local 3.0A runner. This records an experiment. No training, model installation into Frontbase, persistent index rewrite, workspace access, deployment or public submission.

[Research scripts and model-free replay](../../scripts/research/frontagent-wsp/README.md)

## Decision

No candidate met the predeclared 95/100 floor in each category. Keep stock Mini and the production MiniLM index unchanged. The original bank, fresh synthetic transfer and prompt controls answer different questions. No general reasoning, production or cross-device inference claim follows.

## Fresh transfer results

The raw model, edited model and routers see the same permitted record. A hit requires both the target arithmetic relationship and correct integer result, or UNKNOWN for insufficient data. A unique answer coincidence cannot earn credit. Every row is evaluated on the same 400 prompts. Routing replays use measured choices. Their latencies are unmeasured end to end.

| Path | Single /100 | Compound /100 | Record /100 | Missing /100 | Correct /400 | Unneeded abstentions /300 | Guesses /100 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock Mini | 28 | 21 | 86 | 51 | 186 | 139 | 49 |
| Edited Mini | 52 | 32 | 98 | 36 | 218 | 95 | 64 |
| MiniLM descriptions | 43 | 38 | 66 | 9 | 156 | 3 | 91 |
| MiniLM with centered bias | 33 | 22 | 57 | 56 | 168 | 72 | 44 |
| MiniLM with examples | 36 | 31 | 68 | 56 | 191 | 52 | 44 |
| Projected MiniLM with examples | 43 | 39 | 73 | 39 | 194 | 38 | 61 |
| Stock + primary router | 29 | 26 | 87 | 56 | 198 | 128 | 44 |
| Edited + primary router | 53 | 36 | 95 | 43 | 227 | 91 | 57 |
| Stock + projected router | 31 | 25 | 86 | 53 | 195 | 123 | 47 |
| Edited + projected router | 52 | 35 | 93 | 40 | 220 | 85 | 60 |

**Source boundary.** Each decoder processed 100 competing-record cases, including 25 that would have yielded the same answer from both rows. There were zero source substitutions. The existing row selector enforces this before inference. Record accuracy measures solving the remaining problem. Separate checks swapped row order, changed the rival values, removed the requested name and supplied an ambiguous name, for each record. This is no evidence about unrestricted model access or authorization.

**Sample design.** 100 synthetic templates, each varied across four domains. Each category has 25 template families and 100 distinct cases. No exact number-masked question repeats from development. This is a local holdout created by the experiment author. The families share vocabulary and structure. A new independent writing team and broader transfer tasks remain necessary. The answer key was separate from browser requests, with choices constructed by arithmetic grammar from the scoped question. The pre-scoring lock chose the controls before ranks or held-out decoder choices were scored. The 400-case answers are now regression data.

## Paired results

The preselected comparison applies the same primary router to each decoder. Also report the two decoders alone and the alternate projection. Corrected and lost refer to the same prompts. Intervals are percentile bootstrap intervals for change in percentage points over the 100 template families with 5,000 draws, seed 33278. These are descriptive and may understate uncertainty across domains.

| Change | Corrected | Lost | Net points | 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Edit alone | 50 | 18 | +8.00 | +2.75 to +13.25 |
| Edit with primary router | 45 | 16 | +7.25 | +2.25 to +12.25 |
| Edit with projected router | 41 | 16 | +6.25 | +1.75 to +11.00 |
| Add primary router to stock | 21 | 9 | +3.00 | -0.75 to +7.00 |
| Add projected router to stock | 18 | 9 | +2.25 | -1.50 to +5.75 |

## Where the gain came from

Among 50 corrections by the standalone weight edit, 37 came from answering instead of abstaining. Only 13 changed one incorrect arithmetic operation into a correct one. Of 18 regressions, 15 were lost correct abstentions. The edited model guessed a product when an archive served 26 readers over 11 days and was asked how many records were handed out. No rate was supplied. These changes are consistent with output calibration. Evidence for newly acquired reasoning is insufficient.

A retrospective oracle that could always select any correct **final choice** from the ten recorded paths could reach at most 92 single, 69 compound, 100 named-record and 88 missing-fact decisions. This is an upper bound on switching among these final choices only. It uses the test labels and is unavailable at inference. On 31 compound cases none of the tested paths produced the required operation. The next comparison should elicit alternative operations and verify whether all quantities needed to compute a result are present before committing to the answer.

## Browser measurements

Chrome 159.0.8154.59 on CPU through Frontbase wllama. Warm weights, no prompt reuse, 4,096 tokens, six verified threads, greedy output and a 32-token expression cap. Each model ran alone. No additional runtime model is required for the edit. Sequential runs reflect changing machine load and hardware temperature. A controlled speed comparison needs interleaving and replicas. The memory figures are end snapshots of browser private bytes and sampled available system RAM.

| Decoder | Median first output ms | Median total ms | p95 ms | Prefill tok/s | Decode tok/s | Private MiB | Minimum free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock Mini | 1048.5 | 1155.0 | 1472 | 56.077 | 37.151 | 936 | 4057 |
| Edited Mini | 833.5 | 920.0 | 1232 | 68.883 | 44.15 | 938 | 5427 |

## Initial screening and provenance

P1 reran the 80 previous questions in [the operation study](frontagent-selection-3-0a.md). The existing grammar bypassed open reasoning. The previously published comparison scored stock 49/80, reproduced here. The delivered KoarAI GGUF scored 29/80. It corrected five and lost 25 relative to stock. The prior pair-shortlisting policy reached 46 and 38 respectively. Unnecessary or necessary UNKNOWN choices totaled 46 and 62. Both models failed the strict expression-only format on all 16 open-generation pilots, including seven Thinking replies reaching the 96-token cap. This format metric does not grade the semantic content of arbitrary prose.

P4 followed directly. The [Liquid source](https://huggingface.co/LiquidAI/LFM2.5-350M/tree/9921cd4d82c0e3986887aa4b376f9446729ef8a3) and the [newer KoarAI source](https://huggingface.co/KoarAI/LFM2.5-350M-Thinking/tree/ea154343a657fa80cd36c9800433458690fa4780) agreed in 148 tensor shapes and 354,483,968 parameters. Token vocabularies matched. The newer source had a relative weight difference of 7.36% using the ratio of Frobenius norms. Several unquantized tensors in the [GGUF](https://huggingface.co/KoarAI/LFM2.5-350M-Thinking-GGUF/tree/be0063c4198876a5397a6a85f5fcd49769a89653) differed from that source. The [prior revision](https://huggingface.co/KoarAI/LFM2.5-350M-Thinking/tree/1a503d18ceb80457ad2aa5d44e1984aecd26447e) predates the GGUF and matched sampled unquantized tensors exactly. The quantized samples were closer too. Its relative difference was 3.70%, cosine 0.999319. This is sampled attribution, not a bit-reproducible conversion proof. The template in the delivered GGUF also differs from the current source. No GGUF template was changed.

A 16-question pilot without the integer filter scored stock 6 and the donor 5. Transferring blocks 0–3 or 12–15 separately reached 9 each, with lower abstention accuracy. In a separate 12-case two-operand FP32 probe, self-patches at layers 8, 12 and 15 preserved the logits. Donor residuals at the same two positions changed the score from 6 to 4, 4 and 5. Global interpolation, extrapolation and component transfers scored at most 6. This diagnostic compares the numeral against the first UNKNOWN token and probes the next operator after forcing that numeral. It approximates a decision in the original weights and does not reproduce full GGUF decoding. No further donor tuning after the owner prioritized stock. Unrun channel and low-rank donor exports do not contribute outcomes.

## Stock interventions

The label-free activation probes used question text only. The small edit shifts the tied embedding of the first UNKNOWN token along the mean prompt-end activation. A stronger edit loses four additional missing-fact answers relative to the weaker one. A second approach separates the prompt-end and operator positions with a two-vector pseudoinverse. Centering operator logits after a forced operand improved conditional accuracy on 20 supported development items from 15 to 19. The selected edit combines a −2 target shift at the decision position with 75% centering at the operator position. The existing Q6_K scales for these rows within Q4_K_M remain fixed. The byte audit found 946 changed quantized coordinates in five tied rows and no other file changes. Shared input/output embeddings mean unrelated behavior can change. No evidence establishes acquisition of general reasoning.

| Matched 40-case development | Single | Compound | Record | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock | 5 | 3 | 7 | 8 | 23 |
| Small abstention shift | 6 | 4 | 7 | 8 | 25 |
| Strong shift | 6 | 4 | 7 | 4 | 21 |
| Position-specific shift | 6 | 4 | 7 | 8 | 25 |
| Center operators | 5 | 3 | 9 | 8 | 25 |
| Both edits | 6 | 4 | 9 | 8 | 27 |
| Stock, prompt variant | 8 | 5 | 10 | 3 | 26 |
| Both edits, prompt variant | 8 | 4 | 10 | 1 | 23 |

The selected edit scored 52/80 on the earlier P1 bank, including 15/20 missing cases compared with stock's 19/20. The primary router reached 58/80 with either decoder on those old questions.

## MiniLM and joint routing

The pinned INT8 encoder ran separately on one CPU thread in ONNX Runtime. Probes examined all six layers, altered final LayerNorm bias and gains and compared shuffled gains. Descriptions alone scored 21/40. Centering the bias reached 19/40 with improved missing-case recall. Inverse gains reached 22/40 with one of ten missing questions correct. The projection trial inserted a fixed rank-12 residual projection into the ONNX graph using the span of centered operation prototypes. The vector shortcut agreed with the graph numerically. All indexes were rebuilt within each trial. None is used for personal memory.

A 261-item catalog combined 45 descriptions with 216 archived development cases distinct from the 40 tuning items and 80 P1 items. The primary router uses stock MiniLM, 40% full question and 60% final sentence similarity, pooling the best five references per operation. It keeps the decoder when the margin is below 0.06 or the proposed operation is in the top two, otherwise taking the top match. The alternative uses a projection gain of 2, nearest exemplar and a 0.15 margin. Both reached 29/40 with the edited decoder in development. All combinations were selected on development, optimizing the weakest category then total. Several strategies tie. There was no fine-tuning or handwritten semantic solver. These are local experiments involving labeled examples and calibrated choices.

## Adjacent behavior

After scoring the held-out bank, the existing FrontAgent catalog and discovery fixture ran separately for both decoders, using the unmodified production MiniLM and a disposable database. The 44 final texts matched exactly across both runs. Both passed the reply-quality checker on 12 conversation turns, 12 controls without grants, 12 additional requests and 8 authorized reads. The reads all used direct harness execution. There were 29 generated turns per arm. System 1 also handled some arithmetic directly. Discovery checks passed. This 44-case smoke test cannot qualify general tool calling, memory safety or free-form conversation. No customer services or accounts were used.

## Evidence boundaries

Local results and integrity checks support further investigation only. No training, deployment or default change. The [publication outline](frontagent-research-studies.md) separates this work from the memory study. Before promotion, independently repeat with new authors and realistic operations, compare to direct logit bias, vary grammar and operand order, and verify conversation, tool, memory and permission regressions. Latency and model checks are separate from the framework build and release gates.
