# FrontAgent 3.0Q · Qwen on a constrained CPU

19 December 2026 · [Research scripts and replay](../../scripts/research/frontagent-qwen/README.md) · [Plan](../plans/frontbase-agent-consolidation.md#30q-quantized-qwen)

**Keep the pinned Qwen and current runtime defaults.** No candidate reached 95% in every category. No new model is installed in Frontbase. These are local CPU experiments using the existing Qwen3.5-0.8B Q4_K_M model and seven isolated derivatives.

## What this tests

The [p50c experiment](https://github.com/RikiyaT/lm_understand-logs/tree/main/exp8_math) allows exact verification of the edits to two original BF16 tensors. The [Horizon paper](https://arxiv.org/html/2612.19633v1) describes a separate edit to four recurrent heads. We test whether either helps in a short, latency-sensitive agent turn. Full-precision, high-budget paper scores require a separate reproduction. We did not run the full public benchmarks, a full BF16 model, GPU inference or a remote service.

The primary grade requires a completed response containing only the expected value, ignoring letter case, whitespace, surrounding backticks and a final period. A second, post hoc metric also accepts the correct integer on a final line or after an equals sign for arithmetic. Timeouts and output-length stops always fail. Wrong-source selection means a different record was selected from the authorized candidates. The shared source filter runs before inference. A wrong field or an obsolete value within that row is still an answer failure. Zero wrong rows in these trials does not demonstrate that Qwen can perform record selection unassisted.

## Q.1 · Stock at 4,096 tokens

Six CPU threads, one native llama.cpp b13513 slot, prompt reuse disabled, greedy sampling, no model overlap. Four one-operation questions, four compound questions, four with a missing fact and four record lookups from the earlier [Mini study](frontagent-correction-strategies.md). Five of the sixteen have competing named sources. With this small bank even one miss fails a category. Four correct answers cannot establish 95% population accuracy.

| Thinking, 256 total output tokens | Exact | With final-number credit | Cutoffs | Median wall time |
| --- | ---: | ---: | ---: | ---: |
| Disabled | 1/16 | 3/16 | 0 | 0.66 s |
| Enabled, no forced finish | 0/16 | 0/16 | 16 | 13.94 s |
| Force finish after a 64-token thinking budget | 1/16 | 6/16 | 2 | 5.27 s |

The model returned operand values on some requests and equations on others. Rewording the instructions on the same bank with a 64-token cap increased final-number credit from 3 to 5. It added four cutoffs and did not improve exact accuracy. The next comparison tested shorter forced thinking to preserve answer space.

## Q.2 and Q.3 · Paired edits and conversion controls

Verified both base and edited BF16 tensor hashes against the [published manifest](https://raw.githubusercontent.com/RikiyaT/lm_understand-logs/main/exp8_math/runs/p50c/edit/manifest.json). Only the down projections in layers 15 and 19 are replaced. The mixed-precision control keeps those two tensors in BF16, with every other tensor copied from the pinned GGUF. The matched conversion uses llama.cpp reference Q4_K quantization on both original tensors and again after the edit. The direct route adds the BF16 delta to dequantized stock and repacks affected 256-value blocks. Its control repacks those same blocks without the delta. All untouched data is compared byte for byte. Offsets change for mixed precision.

| Route | Edited positions with a changed dequantized value | Other changed values | Cosine with original delta, layers 15 / 19 |
| --- | ---: | ---: | ---: |
| Matched conversion | 120,691 / 130,188 | 2,868,325 | .933 / .895 |
| Direct versus repacked control | 114,577 / 130,188 | 2,370,457 | .985 / .981 |

A changed position indicates a nonzero difference, with no guarantee of the exact requested value. Q4_K shares scales within blocks. The direct route more closely preserves the direction of the edit, yet the downstream task score shows no consistent advantage.

| Variant | Thinking off, exact / expanded | Forced, exact / expanded | Forced expanded by category, each out of 4 | Forced cutoffs |
| --- | --- | --- | --- | ---: |
| Stock | 1 / 3 | 1 / 5 | 4, 0, 0, 1 | 4 |
| Matched control | 1 / 3 | 1 / 5 | 4, 0, 0, 1 | 2 |
| Matched p50c | 1 / 3 | 2 / 7 | 4, 1, 0, 2 | 3 |
| Repacked control | 1 / 2 | 1 / 6 | 4, 1, 0, 1 | 4 |
| Direct p50c | 1 / 3 | 1 / 6 | 4, 1, 0, 1 | 3 |
| Mixed BF16 control | 1 / 2 | 1 / 5 | 4, 0, 0, 1 | 3 |
| Mixed BF16 p50c | 1 / 3 | 1 / 6 | 4, 1, 0, 1 | 3 |
| Horizon | 2 / 3 | 3 / 7 | 3, 1, 0, 3 | 3 |

All scores are out of 16. The expanded grade includes final-number credit. The category order is single operation, compound, missing fact and lookup. Thinking off uses up to 64 generated tokens. Forced runs have a 32-token thinking budget and 96 total output tokens. Paired questions alternate the order of these settings. Each model runs separately. A difference of one item on this bank is 6.25 percentage points.

On forced answers, matched p50c added one exact lookup (c14) plus one expanded arithmetic answer (c05). Direct p50c fixed c05 and lost c06 on the expanded metric. Keeping the two projections at BF16 restored only c05 on that metric. Horizon added two exact lookups (c13 and c14), gained c05 and lost c03 on the expanded metric. Neither the edit nor higher precision fixed unsupported guesses. Full response time varied markedly under other CPU load, including a 65-second observation during the repacked control. Do not rank intervention speed using these timings.

## Q.4 · Horizon and context

Verified all 48 entries in the three affected GGUF vectors against the original checkpoint using the [llama.cpp conversion](https://github.com/ggml-org/llama.cpp/blob/b13513/conversion/qwen.py). This checkpoint has equal key and value head counts. Multiplying the stored negative exponential by 4,096 implements the published log-space change at zero-based heads (12,12), (13,4), (14,7) and (14,9). No other weight is changed.

Across the 140 native context measurements, all 104 code responses were exact. No retired code was returned. This includes 4 placements at each of 4K, 8K, 16K and 32K on each of stock, matched p50c and Horizon. The other tests comprise 36 short decision replays. We kept one item from each of the four original categories fixed across larger windows. Every variant missed all four exact outputs at 8K, 16K and 32K, just as in the 4K thinking-off comparison. These repeats are not independent examples.

The depth ladder held the configured window at 32K, disabled prompt caching and varied filler length. One test places a current and retired code on the same authorized record. The other places a single code before or after filler. At each step, require both placements correct with prefill at or below 15 seconds, then stop after the first failing step. This is a CPU prefill proxy for first-token latency. The full time to stream a usable answer also includes generation. The table gives measured input tokens rather than filler targets.

| Model | Current and retired, last passing input | First slow prefill | Single code, last passing input | First slow prefill |
| --- | ---: | ---: | ---: | ---: |
| Stock | 1,537 | 2,049 in 15.73 s | 2,019 | 3,043 in 39.16 s |
| Matched p50c | 2,049 | 3,073 in 20.76 s | 2,019 | 3,043 in 20.73 s |
| Horizon | 513 | 1,025 in 19.52 s | 67 | 227 in 20.08 s |

One separate cold test at 8K correctly returned a single code from **4,195 input tokens** with 23.41 seconds of prefill. It establishes that the model consumed input beyond 4K. These probes do not verify a full 8K, 16K or 32K prompt. The ladder used randomly selected simple words and synthetic codes. Real dialogue, permissions, tools and mixed evidence require their own tests. CPU contention was substantial, particularly on Horizon. Differences between rows cannot be attributed to the edits. Stock 4K with about 1,500 uncached input tokens is a provisional starting point for further measurement on this device. No full reasoning profile is qualified.

## Follow-up iterations

* **Output grammar.** Restrict native completions to an integer or UNKNOWN for arithmetic and an alphabetic word for status. The same grammar covers all complete and missing-fact arithmetic. All 16 answers finished in each run. Exact scores remained 1/16 for stock, 1/16 for matched p50c and 2/16 for Horizon. Stock's unconstrained short answers had also all finished. Forcing syntax did not repair reasoning.
* **Examples.** Three unrelated solved examples replaced the short response instruction on the development bank. Exact totals were 2/16 stock, 2/16 matched control, 4/16 matched p50c and 0/16 Horizon. The best exact result comprised two single operations and two lookups, with no compound or missing-fact successes. No independent qualification followed.
* **Strategy transfer.** On the separate 40-item [3.0D bank](frontagent-correction-strategies.md) we requested the exact option text with thinking off. Stock scored 22/40. Horizon scored 19/40. In order of sequence, analysis, deduction, diagnosis, inquiry, divergent, convergent and analogy, stock scored 3, 1, 1, 2, 3, 5, 3, 4 out of five. Horizon scored 3, 0, 1, 2, 2, 4, 3, 4. These questions were previously used to evaluate Mini.
* **Public math.** Use the first two eligible short integer-answer rows from each of [MATH-500](https://huggingface.co/datasets/HuggingFaceH4/MATH-500) and [GSM8K](https://github.com/openai/grade-school-math) under the filter in `trial.py`. Require a completed boxed answer. The sample uses temperature 0.6, top-p 0.95, top-k 20, presence penalty 1.5 and seed 37. At a cap of 160, stock with thinking on and off, matched control, p50c and Horizon all ran out of tokens on all four items. At 512 tokens with thinking enabled, stock, matched control and matched p50c each exhausted both attempts, one per dataset. With a thinking budget of 256 within 512 total tokens on all four, the matched control finished two and got one correct. Matched p50c finished one and got zero correct. Those tiny counts cannot support a paper-level performance claim.
* **Browser.** Local Chrome, wllama, Q4_K_M, 4K, six verified CPU threads, thinking off, 64 generated tokens. Stock and Horizon each returned 1/16 exact answers, 3/16 with terminal-number credit and 4/4 exact codes. The corresponding native text responses matched in 15/16 and 14/16 cases respectively. Median wall time for the 16 decisions was 4.82 s for stock and 2.80 s for Horizon, measured in separate sessions under varying host load. These are raw inference tests through WllamaSession. The source selected by the filter is supplied to both engines.

## Evidence and limitations

The replay covers 48 initial decisions, 292 paired and control observations, 140 native context measurements, 206 follow-up observations and 40 browser measurements. The 726 total includes repeats. The scoped selection count includes 160 repeated applications of the filter to cases with explicit source keys. We found zero incorrect source selections. In the copy tests the selected row stayed fixed, with zero retired values returned. These checks cover the synthetic fixture only. No model earned promotion.

The lowest sampled free physical RAM on a recorded answer was 3,062 MiB. During one 16K p50c startup, the watchdog stopped the server at 2,542 MiB free before any answer. We raised the startup threshold to eight successive measurements at or above 4,600 MiB and resumed at that window. Timing and RAM include other processes. The memory guard samples rather than reserving physical memory. A missing field in the copy scorer was also fixed before the first depth record and is covered by a regression test.

Run the [offline replay](../../scripts/research/frontagent-qwen/README.md) to regenerate the input and scoring checks. The original LFM selector ceiling uses 240 saved 3.0D answers. Even an oracle choosing the right response whenever one existed could solve only 26/40 native and 20/40 browser tasks. No new LFM inference was used.

**Next step**

Keep edits experimental. Prioritize Module 3A routing and clarification on the unchanged harness, with disjoint development and transfer questions, authorized tools for calculations and evidence checks for unsupported answers. Keep the 95% per-category and zero wrong-source gates. A separate high-budget research replication would require enough decode time, matched precision, repeated samples and the complete datasets.
