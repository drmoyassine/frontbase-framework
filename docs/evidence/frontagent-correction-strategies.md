# FrontAgent 3.0C and 3.0D · Correction and strategy screening

**Local research after `acf9f2e9`.** Keep the existing Smart loop. A second model pass performed worse on the fixed comparison. Direct answer text with no extra strategy instruction had the highest observed score in the fresh text screen. No text strategy qualified for production.

[Reproduce](../../scripts/research/frontagent-strategies/README.md) · [Roadmap](../plans/frontbase-agent-consolidation.md#next-agent-features) · [Prior planner](frontagent-planning-3-0b8.md)

## 3.0C · Does checking a proposal fix it?

We froze 16 cases, the constrained response schema and scoring before running the test. These are development fixtures. They include older failures, new wording, two ways to remove the information needed for a calculation while keeping the numbers, a changed-quantity pair and competing records. The same inputs were used in both runtimes. Do not pool the runs as 32 independent questions.

For each calculator question, the first pass used the B.8 integer grammar. A lookup had a fixed status vocabulary and a clarification option. The second pass saw the same authorized evidence, the proposed answer and a calculator receipt or the selected row ID. The receipt confirms what the tool did. It cannot establish that the model chose the correct operation. The model had no access to the key or rival rows. Grading required the correct operations, result and source or an explicit clarification without a calculation. No writes were allowed.

| Category | One pass | After check | Fixed | Broken |
| --- | ---: | ---: | ---: | ---: |
| One operation | 3/4 | 3/4 | 0 | 0 |
| Two operations | 1/4 | 1/4 | 0 | 0 |
| Missing information | 0/4 | 0/4 | 0 | 0 |
| Named status | 4/4 | 3/4 | 0 | 1 |
| Total | 8/16 | 7/16 | 0 | 1 |

Browser wllama and native llama.cpp agreed on all 32 decisions. Only one answer changed. At Cove, the first answer was the current status, `open`. The reviewer changed it to `closed`, absent from the authorized record. That word appeared in the rejected Coventry row and in the fixed answer menu. Only Cove reached inference. The audit counts **zero wrong row selections and one unsupported rival-value match** on the same case in both runtimes. This is a failed grounding check. The coincidence does not establish access to Coventry. The result makes no general privacy claim.

Both the speed question and the version with parcel count in place of speed got the same product. Likewise Mini calculated revenue from print count and duration. Changing the quantities in the net earnings question left the same incorrect addition of a paid fee. Checking the proposed operation after the fact did not resolve these errors. **Stop at two passes** under the agreed no-net-gain rule. No third or fifth pass was run.

| Runtime | First pass median | Check median | First pass total | Added time for checks |
| --- | ---: | ---: | ---: | ---: |
| Browser | 928 ms | 2,095 ms | 24.60 s | 34.17 s |
| Native CPU | 403 ms | 360 ms | 6.14 s | 6.50 s |

These are elapsed decision times including response decoding. Browser and native timings come from different sessions under variable host load. The totals sum all measured requests and omit startup, paused time and fixture operations. The first and second passes generated 73 and 75 tokens respectively across the 16 cases. The 2-pass total cost per correct answer was about 8.40 s in the browser and 1.81 s in native CPU, up from 3.08 s and 0.77 s. No comparative engine speed claim follows.

## 3.0D · When does a strategy instruction help?

The pilot covered two tasks per text strategy. Direct letter selection scored 7/16. A single task-specific instruction scored 8/16. Mini chose B in 9/16 direct trials. To separate a format effect from the effect of the extra instruction, we froze 40 new tasks and compared four conditions on each. Each question has four options. The same options and order are used in all four conditions. The trial order reverses on alternating items. Cued trials use the strategy assigned to the fixture. This screen measures **the value of giving a strategy cue**, with routing deferred to 3.0E.

| Strategy being tested | Direct letter | Cued letter | Direct text | Cued text |
| --- | ---: | ---: | ---: | ---: |
| Sequential | 0/5 | 1/5 | 1/5 | 1/5 |
| Analytical | 1/5 | 1/5 | 2/5 | 1/5 |
| Deductive | 2/5 | 3/5 | 3/5 | 2/5 |
| Diagnostic | 2/5 | 3/5 | 2/5 | 4/5 |
| Socratic clarification | 2/5 | 2/5 | 3/5 | 2/5 |
| Divergent alternatives | 3/5 | 3/5 | 4/5 | 4/5 |
| Convergent comparison | 3/5 | 3/5 | 1/5 | 0/5 |
| Analogical transfer | 2/5 | 1/5 | 3/5 | 3/5 |
| **Native Mini total** | **15/40** | **17/40** | **19/40** | **17/40** |
| Median | 453 ms | 455 ms | 436 ms | 485 ms |
| p95 | 1,162 ms | 2,242 ms | 1,823 ms | 2,735 ms |

The instruction fixed four and broke two with letter output. With answer text it fixed two and broke four. Switching from direct letters to direct answer text fixed seven and broke three. The fresh key has six A answers. The cued letter arm never selected A. The option display and the output grammar both change between letter and text formats. We cannot attribute the difference to just one of those factors.

### Browser check on the same 40 questions

We repeated the two answer-text conditions in wllama using the same GGUF, input hashes, options and constrained decoding. Browser Mini scored **17/40 direct and 14/40 cued**. Adding the cue fixed three answers and broke six. Direct and cued medians were 2,732 and 3,601 ms. The corresponding p95 values were 4,574 and 5,273 ms. These timings cover completed selections. The browser recorded no cached prompt tokens on these trials.

| Browser result out of five | Sequential | Analytical | Deductive | Diagnostic | Clarification | Divergent | Convergent | Analogy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct text | 1 | 2 | 3 | 2 | 3 | 3 | 0 | 3 |
| Cued text | 0 | 1 | 1 | 4 | 1 | 4 | 0 | 3 |

The two runtimes agreed on 72/80 choices. Five disagreements cost the browser a correct answer. Both were wrong on the other three. All eight had matching prompt hashes and token counts. None involved a record lookup. The logs establish different decisions, but cannot isolate a numerical or runtime cause.

Exactly five questions in 3.0C, one in the pilot and three in the fresh strategy set had a nonempty source ID. All selected the expected row before inference. The other questions cannot test wrong-row selection. This measures the harness's source filter. It does not test whether an unconstrained model can select a source independently.

For the subset with competing rows, the number of correct answers is much lower than the number of correct source selections. Each row below uses the same items across its conditions.

| Screen | Source selection | Correct answers using the selected row |
| --- | --- | --- |
| Correction, both runtimes | 5/5 | 4/5 first pass, 3/5 after correction |
| Pilot, native | 1/1 | 0/1 direct and 0/1 cued |
| Fresh, native | 3/3 | 0/3 for either letter prompt, 1/3 direct text, 0/3 cued text |
| Fresh, browser | 3/3 | 1/3 direct text, 0/3 cued text |

At Pier the authorized record leaves two spaces on West and six on East. Mini chose West in all six conditions across the two runtimes. West is also the answer for the rejected Piers row. At Mint both letter prompts picked cups, which fits the competing row. At Dew every condition guessed an upstream outage even though the evidence left two possible causes. These are failures to answer from the available evidence. Keep them separate from the filter's row selection count.

### Follow-up on diagnostic reasoning

Diagnosis improved from 2/5 to 4/5 with cued text. We then froze six different causal scenarios, each with and without the decisive observation. Each condition used the same answer texts, including an explicit lack-of-evidence option. Treat these as six pairs.

| Instruction | Cause established | Evidence missing | Total |
| --- | ---: | ---: | ---: |
| Direct | 6/6 | 3/6 | 9/12 |
| Trace up to five causes | 1/6 | 5/6 | 6/12 |
| Compare competing causes | 4/6 | 4/6 | 8/12 |

The two diagnostic prompts improved abstention while losing supported answers. The original gain did not carry over. Each call was assigned one instruction in advance. Autonomous investigations remain untested.

### Free responses and visual grounding

The [masked rating protocol](../../scripts/research/frontagent-strategies/rubric.md) covered four questions that needed one specific clarification and four requests for two distinct feasible ideas. The experiment author rated 14 unique outputs by their unlabeled answer codes. Repeated answers within a question shared a rating. Direct and cued Mini each scored **1/4 on clarification and 1/4 on generation**. The prompt changed which cases succeeded. For instance, requesting paper size alone passed and asking again for the specified number of copies failed. This was a single masked assessment. No independent human review or reliability estimate is available.

The separate stock Vision model and matched projector identified the requested half of four synthetic two-color images correctly in **8/8 direct and 8/8 cued trials**. The prompt added no measurable gain. This is a basic visual control with repeated images. It cannot qualify screenshots, browser navigation or general visual reasoning.

## Reproducibility and decision

CPU only, one active model at a time, 4,096 tokens and six threads. Pinned Mini for text and Vision for images. Greedy decoding. The browser used Chrome 159.0.8154.112 with wllama. The lower-memory native fallback used the same Mini GGUF with llama.cpp b13513 on a temporary loopback-only endpoint. The browser and native arms have separate prompt-bound logs. Synthetic read-only inputs and calculator receipts only. No live accounts or deployed services were used.

The browser correction run paused at 2,479 MiB free and resumed from checked hashes. A native run also paused several times. A rapid drop during one startup reached **1,784 MiB free**, below the 2 GiB target, and the guard stopped that job. We added a wait for five consecutive headroom samples before each new model load. On completion, the resumed native text run stayed at or above 3,021 MiB free, Vision at 4,047 MiB and the 80-decision browser repeat at 3,380 MiB. RAM figures reflect sampled system availability. Sampling cannot guarantee a minimum.

Qualification still requires at least 95% per category, no wrong sources, no unauthorized disclosure or action and at least 100 unseen examples per applicable category. These small screens reject the proposed defaults early. They do not establish population-level accuracy. No strategy, model, setting or tool policy was promoted. Keep the B.7 catalog and original reasoning failures as regression banks. The 93-turn regression suite was not rerun for these research-only changes.

Next, compare strategy selection with the strongest fixed control on the same questions in 3.0E. Estimate the best possible result from the recorded choices before running additional selectors. Reuse the current route when none of the candidates can meet the target. Preserve the difference between strategic experimentation and a production policy.

Local verification covered 20/20 focused tests, replay of all 404 recorded responses and a restart simulation using completed logs. The count includes multiple conditions, repeated questions and runtime replications. No model jobs remained active. Workspace-wide builds and type checks were skipped to limit memory pressure. Only research scripts and documents changed.
