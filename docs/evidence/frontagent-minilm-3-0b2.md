# FrontAgent 3.0B.2 · MiniLM weight-space programming

19 December 2026 · Local CPU research after 716bff8a · [Protocol](../../scripts/research/frontagent-minilm/protocol.md) · [Reproduction](../../scripts/research/frontagent-minilm/README.md) · [Earlier fixed-encoder tests](frontagent-coverage-3-0b1.md)

## Decision

Keep the original encoder and production memory index. The targeted edit improved exact selection by 11 of 400 on unseen questions, with a loss on named records and uncertainty large enough to include no improvement. No variant reached the required 95/100 in any category on that bank. The source guard passed all 400 scoped examples across the four banks.

### Fresh questions

We froze the [selected edit and question digest](../../scripts/research/frontagent-minilm/selection.json) before scoring. All three graphs used the same 912 reference examples and the same retrieval policy. Each category has 25 patterns in four domains. A hit requires the exact operation using the authorized source, or explicit abstention for insufficient information. All legal calculations and expected answers were checked with the existing integer calculator. This measures English arithmetic operation selection under a restricted menu.

| Encoder | Single | Compound | Named record | Missing facts | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock | 65 | 49 | 62 | 53 | 229/400 |
| Selected edit | 71 | 51 | 56 | 62 | 240/400 |
| Shuffled gains | 64 | 50 | 57 | 53 | 224/400 |

The selected edit fixed 26 stock errors and introduced 15. The net gain was 2.75 percentage points. A paired bootstrap that resampled whole templates separately within each category gave a 95% interval from −1.5 to +7.25 points over 10,000 draws. The shuffled negative control used one fixed permutation per layer. The result offers limited evidence for a repeatable improvement.

* **Missing information accounted for nine of 11 net gains.** The edit recognized that 165 valves distributed across 15 rows do not specify the length of a row in centimetres. It still attempted 38 unsupported calculations and incorrectly declined 31 answerable questions.
* **Ranking remained weak.** Among 300 answerable requests, both stock and edited MiniLM ranked the correct operation first 196 times before the missing-information check. The top three included it 276 times for stock and 274 times for the edit. On compound requests, the edit only included the correct operation 77 times in 100. Among 160 total errors the edit chose 91 incorrect operations on supported questions, made 38 unsupported guesses and refused 31 valid requests.
* **Source identity and interpretation differ.** For example, the selected edit picked the correct record for 143 resident and 13 visiting fitters but declined to add the two groups. The rival record had been removed before encoding. A wrong decision using the right row still counts as an error. Source isolation is a property of the existing filter. No model had to choose between raw rival rows.

### What changed inside the model

The [first screen](../../scripts/research/frontagent-minilm/screen.csv) traced the six encoder layers and compared 23 analytical transformations of the final states. The reference cases supplied the labels and activations used to derive the edits. No validation or qualification activations contributed to the per-channel statistics. There was no gradient training.

The [actual graph runs](../../scripts/research/frontagent-minilm/runs.csv) changed ONNX initializers in memory. Final LayerNorm scale and bias were multiplied by a channel gain based on the spread of operation centroids relative to overall variance. An independent probe of each attention head measured between-class variation relative to total variation. The experiment scaled corresponding row groups of the quantized attention output matrices. Every graph was checked for allowed initializer changes and legal quantized ranges. The shuffled control permuted gains before applying them. The original model checksum stayed unchanged.

| Development iteration on 400 old questions | Correct | Interpretation |
| --- | ---: | --- |
| Stock | 311 | Reproduces the previous selector with the same references |
| Final normalization | 317 | 768 changed values in two tensors |
| Shuffled normalization | 313 | Part of the change also appears without targeting |
| Attention across all layers | 305 | Broad changes reduced accuracy |
| First three attention layers | 301 | Largest decline in this comparison |
| Last three attention layers | 316 | Candidate for combination |
| Normalization plus modest late gains | 319 | 280,882 changed values |
| Normalization plus final attention layer | 319 | 108,585 changed values |
| Normalization plus stronger late gains | 316 | Selected by the multi-bank rule |

The stock and normalization-only graphs agreed with the corresponding activation simulations on all 400 decisions. The largest absolute state difference across those checks was below 0.000001. Thirteen graph configurations ran on the first bank. The eight shortlisted variants were also compared on the earlier transfer and follow-up banks. The selection rule prioritized the minimum category percentage across the three banks and then overall accuracy. The selected variant raised the weakest cell from 13/40 to 15/40. Both it and stock scored 695/960. The variant with the highest total reached 701/960 but only 14/40 on its weakest category.

The selected graph changes 373,024 values across five tensors, using the normalization gain and an attention adjustment up to 70% in the final three layers. It is specific to this pinned encoder and experiment. There is no evidence of general tool-use, conversation, or personal memory quality gains. No graph was shipped.

## Memory coverage changes the result

These diagnostic runs began after all three primary decision tables were written. A solved sibling uses the same template in another domain with independently drawn quantities. Four folds ensure each query is excluded from its own references. This experiment deliberately gives the selector labeled examples from the new bank. It measures repeated patterns separately from generalization.

| Reference coverage | Stock | Selected edit | Shuffled |
| --- | ---: | ---: | ---: |
| No fresh templates represented | 229 | 240 | 224 |
| Alternating half represented | 273 | 292 | 274 |
| Every template represented | 399 | 400 | 399 |

All counts are out of 400. For the alternating half, 200 queries had siblings. The selected edit scored 200/200 with siblings and 92/200 without. The full-coverage result is driven largely by having a solution for the same pattern. Even a shuffled intervention got 399/400 there.

A [follow-up check](../../scripts/research/frontagent-minilm/balanced.csv) reversed which half was covered. This let each of the same 400 questions be tested both with and without a matching pattern while the additional library size stayed at 50 examples. Every row still contained the current question's own permitted operands.

| Matching example omitted | Single | Compound | Named | Missing | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock | 46 | 38 | 52 | 37 | 173 |
| Selected edit | 53 | 39 | 56 | 44 | 192 |
| Shuffled | 44 | 40 | 48 | 41 | 173 |

For the edit, adding related examples while omitting the matching pattern fixed 17 and broke 65 relative to its baseline of 240. For instance, “How many imported pieces?” became an addition request after the library included a similar question about all pieces. This is a wrong use of a precedent, even though there was no wrong database-row selection. An overall gain from memory can conceal significant harm on unfamiliar requests.

**Next experiment.** Keep the 960 older cases and these 400 for development only. Compare the base decision with and without retrieved examples under different random library assignments. Test whether matching the requested quantity, condition and unit can prevent harmful reuse when a premise is similar. Measure lost correct answers, unsupported guesses and wrong sources separately. Preserve a fresh qualification set. Do not promote a weight edit or reuse policy on the strength of familiar examples alone.

## Reproducibility

The [frozen selector](../../scripts/research/frontagent-minilm/measure.py) held the previous lexical features, masked MiniLM inputs, kernel weights, regularization and 0.44 cutoff constant. The 400 prior challenge labels were removed from the 3.0B.1 reference library for every bank. All 1,360 stock decisions, rankings and missing-information scores matched a separate invocation of the previous classifier using the same 912 references. The earlier 3.0B.1 comparison with those extra 400 examples in support is a different baseline. No fresh questions were used to modify the weights.

Each of 24 scored graph runs re-encoded both the reference library and the evaluation questions. The stock model, six-layer trace and attention probes ran in separate sessions. All 24 recorded graph fingerprints and coordinate counts reproduced. MiniLM ran alone, on one ONNX Runtime CPU thread, with a 2,304 MiB stop threshold and 3,764 MiB minimum sampled available RAM. The earlier 4K and six-thread settings apply to the generative decoder. There was no text generation in this experiment. Variable system load precludes a speed comparison. The times in the CSVs measure both encoding passes and exclude index construction.

The fixture audit validated 8,031 legal operations on 1,360 questions. The 400 named-source questions included 272 previous and 128 new items. Reordered rows preserved the intended source. Missing targets, duplicate row IDs and ambiguous names failed closed. Five negative replay tests passed. The 64 reasoning fixtures, 256 selection cases, 192 row mutations, 78/80 historical verifier and 720-trial 3.0B.1 replay passed their existing checks. No customer data, credentials, hosted tests, deployment, release or changes to persistent memory were involved.

The serial workspace check and build passed using a 2,200 MiB Node heap limit. Node 26.7 emitted the existing Node 22 engine warning for cf-full and Vite reported large chunks. The generated example bundle was restored after comparing its pre-build and post-build Git hashes.
