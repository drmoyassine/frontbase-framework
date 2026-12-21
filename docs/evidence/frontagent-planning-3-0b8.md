# FrontAgent 3.0B.8 · Can Mini plan two calculator steps?

**Local research after b8f6065b. Failed the qualification gate.** Keep current application behavior. No package or production configuration changed.

[Replay and evidence](../../scripts/research/frontagent-planning/README.md) · [Previous transfer test](frontagent-transfer-3-0b7.md)

## Question and protocol

B.7 could execute only one integer operation. In this test Mini selects up to two operations in a constrained output language. The executor binds the first operation to the first two quantities. The second receives that integer result and the third quantity. Neither the output order nor the operand bindings are learned. The task permits a clarification instead of a calculation. It excludes general algebra, reversed arguments, fractions, arbitrary tool choice and free-form answers.

Each benchmark item is a preauthorized synthetic calculator request. Before prompting, the existing record selector isolates a single matching row or rejects ambiguity. Only facts from that row can supply calculator arguments. The analyst checks both the row ID and the exact operation sequence. A coincident value from a different operation fails. Missing information requires an explicit abstention with no calculation. The typed variant also asks for more information before inference if only one quantity is present. Report this separately from model decisions. The minimum is 95% within each category in each evaluation set and no wrong sources.

Use the pinned stock LFM2.5-350M Mini GGUF in wllama with Chrome 159.0.8154.59, CPU, 4,096 context, six threads, zero temperature, a grammar and a 16-token output limit. A warm-up precedes each bank. Each input is independent. Prefix caching is enabled. The analog pilot runs quantized MiniLM on one CPU thread and exits before loading Mini. The model never receives an evaluation key.

## Development

The same 16 old A-screen questions guided five serial trials. Each category has four questions. Repeated runs are paired measurements. These are development results.

| Format | Exact decisions made by Mini | Passed with preflight | Multi-step |
| --- | ---: | ---: | ---: |
| Operator symbols | 3/16 | 3/16 | 1/4 |
| Numeric formulas with worked examples | 6/16 | 6/16 | 1/4 |
| Operation names and instructions | 5/16 | 5/16 | 0/4 |
| One MiniLM example with symbolic quantities | 9/16 | 9/16 | 1/4 |
| Worked formulas with integer constraints | 6/12 | 10/16 | 1/4 |

The bare operator pilot always started with addition. Verbal plans overused clarification. The nearest example alone matched 10/16 labels. This comparison uses 264 synthetic demonstrations from five disjoint old banks and holds quantity count constant. The analog pilot changed the prompt and representation together, so it cannot isolate the effect of retrieval.

In the first two variants the executor also prevented four guesses from producing numbers because only one quantity was present. Those guesses earned no credit. In the last variant the preflight handled those four before generation. The integer constraint blocked a proposed 83 / 24 but the replacement 83 × 24 was still incorrect. We froze the typed version before either final evaluation. No additional correction round, learned edit or product routing change followed.

## Evaluation

Historical selection uses five IDs per category from each of B2, B3, B4 and B5, sorted by a prefixed SHA-256 digest. It was fixed before looking at results. The fresh set uses 80 separately written English problems, including overlapping record names, equal distractor answers and incomplete facts. This internal test has 20 questions per category. Independent replication remains open. Each category needs 19 correct.

| Category | B.7 on matched history | Mini on history | Mini on fresh questions |
| --- | ---: | ---: | ---: |
| One step | 5/20 | 12/20 | 15/20 |
| Two steps | 0/20 | 2/20 | 16/20 |
| Named record | 6/20 | 10/20 | 13/20 |
| Missing information | 14/20 | 0/20 | 8/20 |
| Total | 25/80 | 24/80 | 52/80 |

There were zero wrong-source choices in 46 record-bearing trials across both evaluation sets. Six historical missing-information questions also required row isolation. The selector resolved the source before inference. This tests row isolation in the scoped harness. It does not establish that an unassisted model can distinguish records.

On the same historical questions B.7 with isolation scored 25/80. The new candidate recovered 18 failures but broke 19 previously correct cases, including all 14 earlier correct abstentions. For instance, an income of 160 credits per shift for 20 shifts less one fee of 5 needs 3,200 − 5. Mini chose 3,200 + 5. The executor followed the plan exactly.

On the historical two-step set Mini started with the wrong operator seven times. Another eleven times it made the first choice correctly but missed the second. On fresh questions the corresponding counts were three and one. All 80 historical questions reached the model, compared with 72 fresh questions. **The model itself abstained correctly zero times out of 32 incomplete questions sent to it.** The remaining eight had only one supplied quantity and were stopped before inference.

### Why did the fresh two-step score look better?

The historical questions allowed a mean 15.35 integer-compatible plans per problem. Fresh questions allowed 9.8. A follow-up diagnostic kept all 20 fresh two-step problems in the same order.

| Condition | Exact plan |
| --- | ---: |
| Original quantities, integer-only grammar | 16/20 |
| Original quantities, all 16 operator pairs | 12/20 |
| Replace the quantities with 120, 12 and 4, all 16 operator pairs | 9/20 |

The first contrast changed five plans, losing four correct answers. Chrome updated from 159.0.8154.59 to 159.0.8154.112 between the original and follow-up sessions, so that comparison cannot isolate the grammar effect. The last two conditions used the same browser session, prompts, operator options and expression format. Under numeric substitution **eight plans changed**, gaining one correct answer and losing four. These are post-evaluation sensitivity checks. They share one replacement triple and fixed order. They show instability and cannot explain the full difference between the two banks.

A diagnostic using the previous English relation rules alone achieved 6, 8, 7 and 10 correct out of 20 per historical category and 10, 11, 15 and 18 on fresh questions, respectively. A post hoc simulation required agreement with the rule checker before executing and otherwise asked for clarification. Missing-information accuracy rose to 18/20 and 19/20. Correct multi-step answers stayed at 2/20 and fell to 8/20 respectively. That tradeoff fails the gate. Neither control influenced the evaluated prompts.

## Coverage and limits

Supplying the correct plan to the typed executor verifies arithmetic and record isolation on all 3,520 historical and 80 fresh questions. The oracle check includes every candidate's eligibility in the constrained menu. This establishes only that the executor can represent every expected plan. Live final model evaluation covers the selected historical sample and fresh bank only.

All 93 untyped catalog turns were returned to the existing router in a boundary replay. The original B.7 browser run passed the existing checks for all 93. No new chat generation or live tool access was performed on that suite. This does not test automatic dispatch or real permissions. A wrong calculation on the right record remains a failure even when source accuracy is perfect.

Warm-session planning latency was 1.03 s median and 2.62 s p95 on history and 2.21 s median and 5.96 s p95 on fresh questions. This includes the first evaluation of the prompt prefix but excludes model load, preflight-only cases, scoring and answer generation. Median reused prefix was 327 tokens in both. Host load varied considerably. Avoid interpreting the difference as a model speed comparison.

The two completed evaluation sessions sampled 2,534 and 2,495 MiB minimum available system memory. A previous fresh attempt was stopped during the first question. It wrote no trial and host memory dipped to 1,696 MiB during shutdown. The retry waited for at least 3,650 MiB and raised the runtime stop guard to 2,490 MiB. The largest browser private sample during the successful fresh evaluation was 1,015 MiB. Samples are not peak RSS. No models ran concurrently.

## Decision

Keep the isolated calculator executor as a research fixture. Reject the planner for production. Test evidence sufficiency before another correction loop. On matched prompts, remove a required rate or change the requested unit while preserving the same numbers. Require the model to identify which fact supports each input or to request that fact. Report unsupported guesses and lost valid calculations separately, including in the old failure bank. Use a new unseen set for any subsequent selection.

All 14 focused Node tests passed. The standard-library replay regenerated the B.7 results, checked input and prompt fingerprints, reproduced the seven scored trials and matched the 40 follow-up decisions. The eight completed trials contain 268 Mini model responses and 12 preflight-only rows. A failed additional browser startup produced no responses. The full workspace typecheck and build were skipped because of intermittent host memory pressure. The changes are confined to research scripts, synthetic evidence and documentation. No credentialed services were used.
