# FrontAgent 3.0B.3 · MiniLM weight optimization and generalization

19 December 2026 · Local research after 4d6cb8f1 · [Protocol](../../scripts/research/frontagent-minilm-optimization/protocol.md) · [Reproduction](../../scripts/research/frontagent-minilm-optimization/README.md) · [Prior experiment](frontagent-minilm-3-0b2.md)

## Qualification decision

Keep stock MiniLM. No tested graph passed the requirement of at least 95 correct answers out of 100 in each of four categories and zero wrong sources. The leading guarded change gained two answers on 400 new questions. Its paired 95% interval includes a loss. No encoder, persistent index, site, production cutoff or package was changed.

This experiment measures English arithmetic operation selection under a restricted menu. Each case requires either the exact operation sequence on the isolated source or recognition of missing information. It does not measure text generation, free-form reasoning or autonomous retrieval from arbitrary records.

| Graph on the reserved questions | Single | Compound | Named record | Missing facts | Total | Fixed / lost vs stock |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock | 53 | 64 | 57 | 65 | 239 | — |
| 3.0B.2 | 49 | 63 | 52 | 62 | 226 | 11 / 24 |
| 3.0B.3 guarded selection | 53 | 63 | 60 | 65 | 241 | 3 / 1 |
| Shuffled gain control | 52 | 61 | 59 | 64 | 236 | 2 / 5 |
| Highest development accuracy | 53 | 66 | 51 | 62 | 232 | 13 / 20 |

The [frozen selection](../../scripts/research/frontagent-minilm-optimization/locked.json) preceded any model evaluation on the [new questions](../../scripts/research/frontagent-minilm-optimization/reserved.mjs). Each category has 25 patterns with four domain variants. The 95% interval for the guarded change against stock was −0.5 to +1.5 percentage points around +0.5, resampling whole patterns within each category in 10,000 paired draws. The raw development winner lost 1.75 points with an interval from −5.5 to +2.25. These are descriptive estimates for this bank. Some categories share premises and only one shuffled control was used.

[Five real graph fingerprints](../../scripts/research/frontagent-minilm-optimization/graphs.csv) and [2,000 decisions](../../scripts/research/frontagent-minilm-optimization/reserved.csv) are retained. Each graph re-encoded all 912 references with the existing two masked passes. The 128 named questions included 100 supported and 28 underspecified records. Across all five graphs we observed zero wrong sources in 640 decisions over those same 128 questions. The existing source filter selected the record before inference. Independently, swapping rows preserved the target and missing targets, duplicate IDs and ambiguous names failed closed. This verifies the filter within these fixtures. MiniLM never had access to both rival rows. The audit checked 2,496 legal calculator expressions on this bank, 10,527 including development.

## What happened to the 15 regressions

All 400 questions used for the 3.0B.2 confirmation are now development data. We switched five changed tensors on and off in 32 combinations. At both endpoints all decisions and rankings matched the prior evidence. [Case-level interventions](../../scripts/research/frontagent-minilm-optimization/changes.csv) reproduce eight original regressions with at least one single edit. Seven required combinations. Seven were false refusals, seven selected the wrong operation and one made an unsupported guess. Twelve involved named records. The minimal combinations describe changes in correctness and may lead to different wrong decisions.

The [factorial decomposition](../../scripts/research/frontagent-minilm-optimization/effects.csv) assigns 35.77% of within-question variation in correctness to interactions. The largest two-way term was layer 4 with layer 6 at 5.98%. Final bias alone changed no correctness outcomes. The [output PCA](../../scripts/research/frontagent-minilm-optimization/pca.csv) linked the first operation-margin component primarily to layer 6 and the missing-data component to layer 4. These are within-bank associations over a balanced factorial, without independent-observation significance tests. [Dropping layer 6](../../scripts/research/frontagent-minilm-optimization/drop-one.csv) recovered nine regressions but surrendered nine earlier gains and broke eight other answers.

The [activation trace](../../scripts/research/frontagent-minilm-optimization/layers.csv) compares stock to the three prior attention edits before final rescaling. Projection overlap of the leading twelve directions was 100% in untouched layer 3, 95.2% in layer 4, 93.5% in layer 5 and 74.4% in layer 6. The reference-centered relative movement in layer 6 averaged 35.7% on regressions, 37.3% on fixes and 37.1% elsewhere. This gives no clear separation by movement magnitude.

## Two development iterations

The original banks have 340 questions per category across 1,360 cases. Only the 912 references determined the edit directions. The criterion penalized every stock hit lost and added another penalty for a failure on an example solved by both earlier models. Stock remained eligible. An unpenalized diagnostic comparison was frozen separately.

1. Screened nine configurations of quantized attention weights at layers 4, 5 and 6, each with six continuous final normalization gains. Best raw score was 944. Stock won the guarded comparison with 924 correct. The best edited guarded alternative got 928 correct, recovering all 15 prior losses while keeping two of 26 gains.
2. Halved the leading attention gains, interpolated the top two distinct vectors and searched near the strongest normalization settings. Across [89 total configurations](../../scripts/research/frontagent-minilm-optimization/search.csv), the guarded winner left all attention weights untouched and adjusted 384 final scale values at exponent 0.1875. It scored 927, fixed four stock errors and broke one. It recovered all 15 losses but retained none of the 26 prior gains. No tested edit recovering all 15 kept more than three of those 26 gains. The leading raw score improved to 946 with coefficients 0.7, 0.175 and 0.525 and a scale exponent of 1.0625. That graph recovered seven of the 15 losses and retained 21 gains, yet broke 32 stock hits overall.

Each attention configuration used a real CPU graph. Screened normalization variants reuse hidden states because the final affine transform follows every attention block and centering cancels its additive constant. Both previous endpoints reproduced all 1,360 choices and rankings. The serialized guarded graph with the original scoring path reproduced every screened development hit and miss. [Detailed development decisions](../../scripts/research/frontagent-minilm-optimization/decisions-dev.csv).

Even choosing a different setting per question with knowledge of the answers could only cover 254 singles, 236 compounds, 286 records and 237 missing-information items out of 340 each. All 89 missed 347 common cases. This bound applies to the measured grid and fixed selector only.

## Why the target remains open

Among 300 supported questions the guarded graph rejected 47 and chose the wrong operation on 77 more. It also made 35 unsupported guesses. Before the missing-information check the correct operation ranked first on 209/300 and in the top three on 282/300. Compound top-three coverage was only 88/100. A perfect missing-data detector with these rankings would still score only 309/400.

In a [post hoc diagnostic](../../scripts/research/frontagent-minilm-optimization/matched.py), each of 100 underspecified requests has a partner with the same domain and opening sentence after masking digits. The remaining wording changes what must be established. On the guarded model the missing-data score increased in 90 pairs. At 0.44 the model separated 52 pairs, answered both members of 35 and declined both members of 13. Only 38 pairs got both final decisions right. Even an oracle global cutoff on these scores could separate only 53. Stock separated 51 with 37 exact pairs. No threshold was retuned.

For example, the same museum inventory premise supports a corrected item count after an audit but does not give its value in credits. All five graphs chose subtraction for both requests. On the 400 questions all five graphs made the same wrong choice 136 times.

**Next experiment.** Keep the 89-setting screen as negative evidence for further scalar tuning. Compare the original selector against a goal-conditioned ranking model trained or derived only from verified reference pairs. Explicitly vary requested quantity, unit, supporting facts and operation order. Evaluate answerability separately from operation ranking and measure harmful overrides under partial example coverage. Keep the authorized source filter and the 95% per-category requirement. Use an entirely new qualification bank. Do not promote any edit based on this study.

## Execution

Local CPU only, one MiniLM session and one ONNX compute thread at a time. An early attempt hit the 2,304 MiB free-memory guard. The incomplete run was discarded. Resumed work used separate processes, with 2,386 MiB minimum sampled available RAM on completed encoder sweeps and 3,072 MiB on qualification. The guard samples system availability and does not measure total peak memory. The stock model checksum stayed unchanged. No credentials, production data, hosted end-to-end checks or generative decoder were involved.

The repository replay, five mutation subtests, paired diagnostic, Python static checks and fixture audit passed. The recursive pnpm check and build passed serially with a 1,664 MiB Node heap limit. The build reported the existing example Node version and Vite chunk warnings. The generated example bundle was returned to its verified pre-build Git content.
