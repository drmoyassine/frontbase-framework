# FrontAgent Module 3.0A · Nano reasoning experiments

19 December 2026 · Local research after the [2K.5 qualification](frontagent-offline-2k5.md) in `e6fc56d6`. These are disposable browser experiments. None of these policies is a new product default.

The [follow-up comparison](frontagent-selection-3-0a.md) tests MiniLM with Nano and Mini, quantity checks and fresh cases. Results here record the earlier protocol.

## Question and controls

Can a small model solve short, English arithmetic tasks more reliably by planning, checking an answer or choosing a calculator operation? Can MiniLM route the work, asking Nano only when two options are close? The [plan](../plans/frontbase-agent-consolidation.md#next-agent-features) requires at least 95% per scored bank and zero wrong sources. This screen cannot qualify a release.

- [Inputs and prompts](../../scripts/frontagent-reasoning-cases.mjs) cover single operations (A), dependent operations (B), competing synthetic records (C) and insufficient data (D). Four per category for development and twelve per category on the subsequent set. The second set uses new wordings and quantities within the same operation families. No business accounts, privileged tools or private data.
- [Runner](../../scripts/frontagent-reasoning.mjs) uses the actual wllama session in a cross-origin isolated Chrome 159.0.8154.59 tab, Windows, Core i7-1165G7. Nano LFM2.5-230M Q4_K_M, SHA-256 `7bbd90384d3deffe4c646ec9643b212802d32d4ce417c90a1ec9282100650062`, CPU only, greedy, verified 4,096 tokens and six threads on every call. These short tasks do not fill the context. Prompt-only baselines isolate the model from the production Smart router.
- One warm-up excluded per launch. Rotating order, no shared prompt cache across trials. A corrective pass may reuse its own prefix. Stop at 2,220 MiB free, sampled every 250 ms while testing. Private memory figures are snapshots of the test browser process tree. They exclude unrelated Chrome profiles and are not peak system RSS.
- Score exact integer and requested source ID together. Missing data requires an explicit UNKNOWN. No credit for an absent answer, missing ID or an incidental intermediate number. The initial parser accepts an unambiguous last line, optional FINAL label and restricted unit. An additional diagnostic recognizes explicit terminal results in equations, boxed notation and short prose. It cannot grade reasoning quality, and it never changes strict scores. Raw drafts and self-assessments are not retained.
- E0 direct. E1 conventional step-by-step. E2 short draft. E3 least-to-most. E4 the supplied Plan–Do–Check–Act prompt including its five-round instruction. E5 compact PDCA. Each is one generation with a common answer contract and 256-token ceiling. E4 does not guarantee five completed cycles. E6 uses a calculator plan, structural checks and at most one correction on failure. E7 uses the same initial call and calculator without correction. No expected label enters a model prompt or the verifier.
- The [calculator](../../scripts/frontagent-reasoning-tool.mjs) admits bounded integer arithmetic via the existing [FrontAgent primitive](../../packages/console/src/components/agent/system1Requests.ts). No generated code runs. The checker can detect syntax, invalid inputs, unsupported division, operand omissions and row mismatches. It cannot generally establish that the operation expresses the user's intent.

## Iterations on the same 16 questions

A four-case instrumentation pilot was excluded. Initial trials used a format example containing 42. Nano emitted that number on 8 direct and 12 compact PDCA answers. No correct label was 42. The next trial removed that example and switched calculator input from free expressions to explicit multiple choice. Many replies were sentences. In the third run, the decoder restricted E0 to a number or UNKNOWN and E6/E7 to one valid menu key. A separate forced-token probe passed. E1–E5 kept the revised prompts. The diagnostic in that replay recovered several answers despite formatting failures.

| Arm | Initial strict | Revised strict | Third strict | Third including explicit diagnostic | Third median prefill / decode, ms | Third elapsed p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| E0 Direct | 0 | 0 | 0 | 0 | 517 / 34 | 559 / 943 |
| E1 Step by step | 1 | 0 | 0 | 6 | 691 / 2,051 | 2,670 / 4,243 |
| E2 Short draft | 0 | 0 | 0 | 3 | 686 / 346 | 1,074 / 1,808 |
| E3 Least-to-most | 0 | 0 | 0 | 5 | 816 / 2,355 | 3,231 / 4,996 |
| E4 Original PDCA | 0 | 0 | 0 | 0 | 2,424 / 2,356 | 4,831 / 7,749 |
| E5 Compact PDCA | 0 | 0 | 0 | 4 | 969 / 1,213 | 2,344 / 6,090 |
| E6 Checked calculator | 0 | 0 | 0 | 0 | 1,173 / 40 | 1,208 / 1,840 |
| E7 Calculator only | 0 | 0 | 0 | 0 | 1,203 / 29 | 1,237 / 1,961 |

Counts are out of 16 each. The third E0/E6/E7 rows include output constraints. This is a comparison of protocols, not an estimate of each model's unrestricted mathematical ability. E4 produced no parseable terminal answer in these runs. Its XML closing tags alone can prevent extraction. None of those failures establishes that every computation within its output was wrong. E3 produced four explicit correct results on the four single operations. It still failed the strict contract. On 16 observations the nearest-rank p95 is the slowest trial. Elapsed time includes any correction, ending at validation. A failed trial has no usable answer.

### Calculator and MiniLM

Instead of asking Nano for a letter, constrain it directly to a permitted arithmetic expression or UNKNOWN. Generate expressions from visible quantities in their original order without using labels. This finite calculator vocabulary is a scaffold. The test does not cover arbitrary mathematics. E7 reached 8/16, E6 reached 10/16. Four retries repaired two misses and broke no correct answer. E7 proposed two rival rows. E6 corrected those row selections by the final attempt. A correct row does not guarantee correct arithmetic.

The [MiniLM experiment](../../scripts/frontagent-reasoning-semantic.mjs) uses the existing single-thread ONNX worker and 26 English descriptions for 13 operation types including insufficient information. Reuse the 384-dimensional prototypes in RAM and discard the encoder before Nano. Score each operation by its best cosine match. Only the transparent named-row and integer filters operate before selection. A keyword control uses the same descriptions and filters. The hybrid asks Nano to choose between two expressions when the raw similarity gap is below 0.05. The gap is a test parameter, not a probability. MiniLM ranks operations. The calculator computes answers.

On the 16 screening questions, keyword, MiniLM and hybrid each scored 11/16. The correct answer appeared among MiniLM's top two on 14/16. Nano intervened on seven, repairing two and breaking two. The four incomplete cases had only one valid option after filtering. These passes do not measure learned abstention.

## Fresh comparison

The 48 further questions were frozen before measuring the selectors. The same published browser model file and calculator served all arms. Prompt-only failures were screened out, except for constrained direct output as a negative control. Each column has 12 cases. Median and p95 refer to warm elapsed milliseconds for the evaluated operation, including failures. For the MiniLM hybrid, add measured query ranking time to the optional warm Nano call. This is a staged routing cost, not an end-to-end chat latency.

| Approach | Single | Dependent | Record | Missing | Correct | p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| E0 · Constrained direct | 0 | 0 | 0 | 0 | 0/48 | 507 / 763 |
| E7 · Expression, one pass | 4 | 2 | 3 | 4 | 13/48 | 695 / 958 |
| E6 · Expression, check and repair | 4 | 2 | 7 | 7 | 20/48 | 809 / 1,289 |
| Keyword overlap with filters | 3 | 3 | 6 | 4 | 16/48 | Unmeasured |
| Nano with filters | 4 | 2 | 5 | 7 | 18/48 | 664 / 1,057 |
| MiniLM with filters | 5 | 5 | 6 | 4 | 20/48 | 13 / 17 |
| MiniLM with conditional Nano | 8 | 4 | 7 | 4 | 23/48 | 602 / 910 |
| Best available inside MiniLM’s top two | 10 | 9 | 10 | 4 | 33/48 | Retrospective coverage |

- **Independent checks helped in narrow ways.** All 48 initial E6 results matched E7. E6 tried 14 corrections, fixed seven and spoiled none. Four fixes came from matching the right source name. Three came from withholding a calculation when a single input was insufficient. No single-operation or dependent calculation became correct. Median E6 prefill and decode were 625 and 138 ms per case, versus 548 and 125 ms for E7. E6 reused 904 prefix tokens across its retries. E6 used 3,443 new input and 346 output tokens in total, versus 3,018 and 273 for E7.
- **A structural check is insufficient.** Over all 64 questions, enumerating the expression menu showed 158 of 208 incorrect mathematical choices on the intended source passed these checks. All 64 rival-row expressions failed validation. These are probes of the verifier, not additional model answers. The gate fails on an incorrect source even if later repaired. E7 and E0 each selected six wrong rows. E6 initially selected six wrong rows and ended with zero. The four prefiltered selectors never offered the competing row and made zero wrong-source selections. This tested synthetic row identity, not access control in a deployed app.
- **MiniLM contributes a shortlist.** Hybrid called Nano 30 times, fixed six MiniLM errors and introduced three. MiniLM and the hybrid only passed the four missing-data cases where filtering already forced UNKNOWN. Neither recognized the eight other underdetermined questions. In 15/48 cases the correct option was outside MiniLM’s top two. Better tie-breaking alone cannot achieve the target. Rerankers need to consider whether the available quantities actually answer the question.
- **Cost.** MiniLM cold preparation including 26 descriptions took 1,051 ms. The Nano warm-up after releasing the encoder took 2,780 ms. Private memory snapshots were 392 MiB after ranking, 874 MiB after warm-up and 862 MiB at completion. Measured warm work per correct answer, charging for failures too, was 32 ms for MiniLM and 943 ms for the hybrid. Excludes model startup, browser launch, UI and network costs. The lowest sampled free memory was 4,807 MiB on the fresh comparison, 4,078 MiB across the five measured runs and 2,611 MiB including the excluded pilot.
- **Decision.** No policy meets the minimum. Keep E6's independent evidence checks as an experimental control. Before the 3.0B token sweep, test an explicit answer renderer, unit compatibility, missing facts with plausible numbers, operator relationships and an option to ask for clarification. Compare early filtering with retry against the same cases. Retain 3.0A as regression evidence. Freeze new cases before retesting. No runtime, model, release, training or permission changes.

## Reproduction

Build the agent package first. Use Node 22.18 or later with TypeScript stripping for the test, a Chrome executable in `CHROME_EXE` and the approved local model directory containing `lfm230.gguf`, `mini.onnx` and `mini.tokenizer.json`. No weights are included here. Run sequentially from the repository root.

```powershell
node scripts/frontagent-reasoning.test.mjs
$models = $env:FRONTAGENT_EXPERIMENT_MODELS
$runner = 'scripts/frontagent-context-4k.mjs'
node $runner $models --reasoning | Out-File -Encoding utf8 first.log
node $runner $models --reasoning --revised | Out-File -Encoding utf8 revised.log
node $runner $models --reasoning --bounded | Out-File -Encoding utf8 bounded.log
node $runner $models --reasoning --semantic | Out-File -Encoding utf8 semantic.log
node $runner $models --reasoning --semantic --fresh | Out-File -Encoding utf8 fresh.log
node scripts/report-frontagent-reasoning.mjs first.log revised.log bounded.log semantic.log fresh.log
```

The [report](../../scripts/report-frontagent-reasoning.mjs) checks coverage, paired calculator outcomes, source IDs and counters. The case digest covers the question bank, expected outputs and active prompts. The first run originally hashed the whole case file instead of the active prompts. The summary now includes a separate diagnostic. The Nano control with matching filters was added before the fresh run. Do not pool development reruns as independent samples. The [calculator checks](../../scripts/frontagent-reasoning.test.mjs) verify coverage and rejection cases without calling a model.
