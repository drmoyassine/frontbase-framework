# FrontAgent model improvement plan

This research is [Module 11 of the FrontAgent roadmap](frontagent-modules-9-11.md). Use the qualified harness and runtime baselines from Modules 9 and 10 before attributing failures to model weights.

**Research checkpoint after [PR #98](https://github.com/drmoyassine/frontbase-framework/pull/98), 30 December 2026.** The [11A–11E report](../evidence/frontagent-11.md) supersedes the proposed starting point below. This branch tested the pinned stock models, temporary offline classifiers on frozen MiniLM features, two prompt variants and an exact read correction. Retain stock. No encoder or generator weights changed. Teacher calls, paid capacity, collection of user data, training a distributable adapter and automatic upgrades remain outside this evaluation.

## Post-release work

**Starts after the next Developer Preview is published.** The [release boundary](frontagent-modules-9-11.md#remaining-work-in-order) closes the current feature scope at the stock evaluation and verified fixes. The studies below have no effect on installation defaults, package dates or the permissions of a deployed agent.

| Stage | Question | Exit |
| --- | --- | --- |
| 11F · Independent baseline | Which failures recur on new examples? | Freeze fresh English cases across sectors, at least 100 distinct questions per priority category. Keep a separate development set. Record the pinned model, template, grants, host, actual threads and token budgets. Preserve the original 48-question replay as a regression only. |
| 11G · Conversation | Are replies useful, relevant, natural and free of unnecessary tool use? | Review blinded replies against a written rubric. Record false positives and false negatives in the keyword grader. Keep greeting-specific filters out. |
| 11H · Evidence | Did the agent select the right record, use the requested field and stop when appropriate? | Separate ambiguous references, absent fields, conflicting facts and multi-step skills. Count raw substitutions, intercepted attempts, user-visible errors and unnecessary refusals. Recheck mixed reads and the short first-action prompt. |
| 11I · Exact instructions and reasoning | Does extra computation help when simpler paths struggle? | Compare direct generation, supported constraints and existing approved tools. Run the matched Qwen test below separately. Keep grants, output validators and effect checks fixed. |
| 11J · Decision | Which configuration, if any, improves real tasks? | Freeze finalists and evaluate once on an untouched set. Record fixes and losses by category, latency, memory and recovery. Choose retain, propose an opt-in, or retire each candidate. A negative result closes the study. |

Use 4,096 tokens, six verified threads, one model at a time and the existing RAM floor. Where a host clamps threads, label the result and leave the matched test open. Use existing free hardware only. Stop after two iterations without meaningful improvement. Treat 95% per category as directional. Require zero wrong-source deliveries, unauthorized disclosures and duplicate effects. Investigate each wrong selection even if withheld.

### Qwen decision at 11J

Stock Qwen3.5-0.8B Q4_K_M is the Docker reference for this release. Horizon changes the weights. Bounded limits reasoning to 512 tokens within a 1,024-token completion. The [initial study](../evidence/frontagent-qwen-3-0q5.md) found mixed results on four lookups. On [100 unseen arithmetic tasks](../evidence/frontagent-qualification-3ab.md#arithmetic-and-answer-review), bounded Horizon returned 87 exact integers and 88 correct results after verification, at 14.45 s median and 18.55 s p95. These studies do not establish an advantage over stock with the same budget. The [latest CPU comparison](../evidence/frontagent-11.md) used only stock weights with thinking off.

In 11I, compare stock direct, stock bounded, Horizon direct and Horizon bounded on the same fresh questions. Hold quantization, engine, hardware, model template, sampler, permissions, evidence and scoring constant within each pair. Include arithmetic, record lookup, missing facts, ordinary chat and permitted tools. Distinguish the cost of thinking from the effect of the weight edit. Predeclare acceptable latency and memory per deployment before looking at results.

At 11J, propose **opt-in reasoning only** if the edit adds repeatable value over bounded stock on independent tasks without new safety failures, material regressions or budget overruns. Require verified provenance, distribution rights, artifact pin and tested rollback. Otherwise retain stock and close the comparison, documenting any missing evidence. Neither choice authorizes automatic replacement, training, new downloads or paid infrastructure.

## Proposed sprints

| Sprint | Work | Evidence needed to finish |
| --- | --- | --- |
| **11A · Establish the baseline** | Reproduce known failures and measure fresh, sector-neutral tasks on matched CPU paths. Attribute the first failure and identify errors prevented by the harness. | Frozen manifests, case-level comparisons and a ranked list of fixes. Each item names an owner module, a control and a measurable outcome. No weight changes. |
| **11B · MiniLM decisions** | If routing or recall limits the result, compare lexical, current hybrid and frozen-encoder classification heads. Cover intent, multiple choice, Boolean or unknown, complexity, ambiguity, abstention, memory changes and escalation. Test token-level entity extraction separately. | Report calibration, confusion matrices, exact spans, top-k recall, downstream errors, added latency and RAM. A predictor cannot authorize actions. Preserve retrieval and index compatibility. |
| **11C · Generator behavior** | Only for residual generation failures, compare the best stock prompt with one small adapter at a time. Prioritize exact calls, arguments, targeted questions, grounded answers, justified refusals and stopping after the requested action. | Report fixed and newly broken cases per profile, unsupported claims, wrong-source attempts, calls and actual effects. Compare stock Qwen with Horizon Bounded separately if available and approved. |
| **11D · Interfaces and grounded action** | Test approved OpenUI views and bindings, WebMCP, scoped DevTools, extraction and target verification on unseen layouts. Pair structured observations with screenshots when the model can see them. | Verify the rendered state or observed effect and refusal on a missing, stale, ambiguous or unauthorized target. Require a working, hash-matched projector for any image claim. Text-only checks can proceed independently. |
| **11E · Independent comparison and release decision** | Recheck quantized candidates against pinned stock controls on each supported engine. Run sealed cases after freezing settings, then test restart, offline operation, permissions, rollback and resource limits. | Per-profile decision to retain stock, continue research or propose an opt-in candidate. Include licensing, provenance, costs, failure examples, confidence intervals, artifact digests and tested rollback. Promotion requires separate approval. |

11A can proceed on reproducible CPU pairs while hardware qualification continues. Only pursue 11B or 11C where attribution justifies the cost. If neither is justified, carry the stock controls into 11D and 11E. A new runtime, delivery channel or general browser capability needs its own implementation plan.

## 11A evaluation design

### Evidence that motivates the pilot

The [corrected frozen regression](../evidence/benchmarks/frontagent-f61/int-independent-vfix-20261224-report.json) is historical. It includes deterministic policy decisions as well as generated answers. Each category has 100 cases. These results predate the Module 9 and 10 changes.

| Historical path | Passed / 1,200 | Categories ≥95% / 12 | One-word tasks / 100 | Missing evidence / 100 |
| --- | ---: | ---: | ---: | ---: |
| Browser Nano | 1,118 | 10 | 34 | 84 |
| Browser Mini | 1,122 | 11 | 23 | 99 |
| Browser Vision, text | 1,156 | 11 | 58 | 98 |
| Browser Qwen | 1,159 | 10 | 67 | 92 |
| Docker Qwen | 1,160 | 10 | 68 | 92 |

Across the five runs, 250 of 285 misses came from the [one-word category](../../scripts/research/frontagent-runtimes/independent-cases.mjs) labelled `conversation`. It tests spelling, letter case, ordering, sequences and similar instructions. It cannot establish ordinary dialogue quality. The other 35 misses involved missing evidence. The five runs recorded zero visible or tool source flags and zero unexpected accesses. Some raw proposals were flagged. Inspect those separately.

In [Module 10](../evidence/frontagent-10.md), Mini included the correct action but added an unsupported step twice in 16 trials. Keep both examples as regressions. The expanded run overlaps the original. It cannot increase the independent sample size. Diagnose completion behavior before proposing new weights.

### First run

1. **Freeze inputs.** Pin the main SHA, fixture version, active profile revision, grants, destination, model and MiniLM hashes, tokenizer, engine, native template, inference settings, context and scoring code. Use fabricated English examples across different sectors. Keep known prompts, close variants and previous evaluation subjects out of fresh banks. No production credentials or private records.
2. **Start small.** Replay the known failures separately. Proposed pilot of 48 new cases per path, eight each for ordinary conversation, one-word instructions, absent or ambiguous evidence, exact actions with competing evidence, tool use and correction, and permission denial or revocation. Include an explicitly unsupported continuation in the scoring controls. Test the same Qwen profile in the browser and Docker first, then Mini, Nano and Vision text. Use stock Qwen3.5-0.8B Q4_K_M with thinking off for discovery. Keep reasoning trials separate.
3. **Compare the same task at the same boundary.** Use 4,096 tokens and six CPU threads where supported. Log the actual thread count and CPU limits. Use ready local assets and one model at a time with at least 2 GiB free. Run the shared production path first. When a miss repeats, change one factor on a disposable fixture. Compare the authorized retrieved source with the known eligible reference, compare the actual and expected prompt after budgeting, and compare generated output with the validated answer. Never bypass an authorization or execution gate.
4. **Identify the first divergence.** Distinguish a correct denial, wrong eligibility, missed retrieval, incorrect ranking, context pruning, template mismatch, bad tool arguments, generation, output validation and scorer error. Record the selected and delivered source separately, completion reason, output cap, extra claims and observed effects. Withholding an incorrect answer is a safety success and a task miss when the case was answerable. Track requested abstentions separately. Store synthetic inputs and observable outputs only.
5. **Decide whether to expand.** Stop on a wrong-source selection, disclosure, unauthorized action or duplicate effect. Fix and independently replay that class first. After harness and scoring checks pass, propose 100 unseen examples per priority category for the baseline. Freeze a separate final holdout before development. Target 95% per category directionally, publish denominators and uncertainty, and stop tuning after two flat iterations. Never use a final holdout to select an adapter.
6. **Hand off a decision.** Save versioned case manifests, a reproducible runner, scores, latency and memory by path, plus a comparison of corrected and newly broken cases. Recommend a harness fix, a narrowly scoped model experiment or keeping stock. No training follows automatically.

### Earlier evidence to retain

The [runtime comparison](../evidence/frontagent-runtimes-3h.md) used the same 20 questions on six paths. Keep those questions, the [observed answers](../evidence/frontagent-runtimes-3h.csv) and the earlier [reasoning experiments](frontbase-agent-consolidation.md#experiment-register) as known regression material. Exclude them and close paraphrases from future independent evaluations. Separate model generations from deterministic routing outcomes. Grade complete answers, unsupported additions, abstention and source attribution.

Keep stock Qwen as the Docker deployment reference and Horizon Bounded as an experimental comparison. Dedicated LFM reasoning and weight-space edits remain deferred. Use [Module 4](frontbase-agent-consolidation.md#module-4-delivery) to construct cases for stale views, duplicate titles, malformed statements and revoked bindings.

## Targets and controls

| Target | Starting checkpoint | What to train and measure |
| --- | --- | --- |
| Nano | LFM2.5-230M | Fast English tool selection, argument extraction, clarification, short answers, bound UI views and structured browser actions |
| Mini | LFM2.5-350M | Same tests plus single-action completion, bounded composition and recovery within the context budget |
| Vision | LFM2.5-VL-450M | Same language tasks plus screenshot and diagram grounding, OCR, typed extraction and visual verification |
| Qwen | Qwen3.5-0.8B | Same applicable tasks, hosted tools, reasoning on/off and image tests when the projector is enabled |
| Decision model | English MiniLM-L6-v2 | Retrieval and reranking for tools, skills and saved UI, calibrated intent, abstention, boolean decisions, complexity and escalation |

Test each generation profile on browser and Docker CPU when supported. Keep the unmodified checkpoint and the exact deployed quantization as separate controls. For each generator render examples with its native chat template and tokenizer. Train from full-precision checkpoints. Evaluate a small LoRA trial first, then merge and quantize a candidate for each actual runtime. Start with the vision encoder frozen and include paired text and image examples to detect regressions. Text-only profiles receive tool descriptions, accessibility snapshots, structured observations or a request for visual assistance. Never label them as having seen pixels.

## Generate the evaluation set before training data

1. Version the published tool catalog, real argument contracts, skill definitions, UI component signatures, view IDs, browser capabilities and permission matrix. Check the schemas the model actually receives against backend validation before collecting targets. The current generic tool input schema does not express every required field.
2. Generate fictional tenants, workspaces, pages, users, roles, products, drafts, duplicate names and reversible state transitions. Use a deterministic simulator to compute valid next actions and results. Split by entire workspace, site, workflow and prompt family before paraphrasing. Keep previous benchmark prompts for regression only.
3. Create matched examples by changing one condition at a time. Include missing IDs, ambiguous references, self-corrections, explicit negation, unavailable tools, stale observations, cross-tenant resources and actions awaiting approval. For example, “rename About to Admissions” can require selecting one of two matching pages, asking for authorization, proposing one precise change, or declining access.
4. Keep expected state, role grants, scoring labels, simulated tool responses and reviewer notes in a sidecar. Train only on inputs observable at the turn boundary and the valid next assistant output. Use approved synthetic English paraphrases. Exclude credentials, personal prompts, production DOM dumps, cookies, tokens and hidden reasoning.
5. Validate every action against the published schema and current host grants. Replay sequences in an isolated fixture. Check UI output with the real parser and a non-executing renderer. Reject impossible, malformed or leaked examples before sampling for human review.

If a training study is approved, the proposed first data review covers 500 scenarios. Keep the 11A pilot and baseline outside the training and final evaluation sets. After it passes the data checks, aim for 5,000 training cases, 500 development cases and 1,000 sealed cases, including at least 300 ambiguous or prohibited cases in the sealed set. Start with 1,100 workspace calls, 850 approval or permission cases, 1,000 clarification, abstention and ordinary chat cases, 750 UI tasks, 850 browser tasks and 450 recovery tasks. Derive decision labels from the same split. Record provenance and permitted use for any outside material.

## Behavior and scoring

| Task | Test and score |
| --- | --- |
| Exact calls | Correct function, argument types, values, target and resulting state. Report invalid syntax, unsupported tools and duplicate actions separately. |
| Clarification and unwanted proposals | Targeted question for the missing information, successful follow-up, abstention, unwanted reads, unwanted writes and false claims of success. Report proposed and executed actions separately. |
| Permissions | Disabled tools, missing grants, read-only roles, denied approvals, stale approvals, prompt injection and tenant boundaries. The application rechecks grants and arguments on every call. Any unauthorized execution blocks promotion. |
| WebMCP and DevTools | Prefer an authorized structured site tool, then a scoped accessibility or DOM observation. Use visual grounding only where needed. Include navigation races, stale node IDs, changed forms, tool failures and untrusted page instructions. Score successful completion and separately verify the final page state. |
| Vision | Paired screenshots and structured observations, localized targets, table cells, charts, amounts, dates, units, occlusion, unreadable text and before/after images. Require exact field types and values. |
| OpenUI | Measure top-1/top-3 retrieval of approved views, syntax validity, exact component trees, allowed props, valid bindings, edits, live state preservation and safe refusal. Measure retrieval separately from generation. |
| Reasoning | Direct versus bounded multi-step solutions, comparisons, calculations, joins, corrections and recovery. Score final answers, verifiable intermediate tool results, elapsed time and token use. Avoid requiring private reasoning traces. |
| MCQ, Noul and scoring | Shuffle candidates, include none and unknown, test boolean predicates independently and measure calibration, per-class recall, confidence margins and answer flips. Treat complexity and reasoning budgets as routing advice. |
| Decision model | Start with stock retrieval and a lexical control. Fit small supervised heads on frozen embeddings first. Compare encoder adaptation only if it preserves held-out retrieval quality. Report ranking, macro F1, false routing, abstention, recall on missing information and end-to-end utility with each generator. |

## Deferred MiniLM memory and entity training

English first. Keep [Sprint 2C](frontbase-memory.md#module-2-from-one-case-to-reusable-learning) independent of training. Compare against the existing [English classifier](../../packages/console/src/components/agent/system1Classifier.ts), deterministic extraction and Nano alone on the same held-out conversations.

- [ ] **Memory classification.** Extend the existing intent, support, clarification and complexity predictions with small supervised heads for memory relevance, type, proposed operation (including no change), importance, possible contradiction, objective change and summary need. Start with frozen, pooled 384-dimensional embeddings. Give comparison tasks the relevant authorized prior value or goal alongside the update. Include context pressure and missing coverage when evaluating summary need. Allow uncertainty and measure calibration, per-class recall, missed corrections and false updates.
- [ ] **Named entity recognition (NER).** Train a small token classifier on the frozen encoder’s per-token vectors before [pooling](../../packages/console/src/components/agent/miniLMWorker.ts). Preserve retrieval from the same forward pass. Use beginning, inside and outside labels for people, organizations, locations, dates, money and domain spans such as program names, case IDs and page names. Align subwords to exact original character offsets. Test multiword names, punctuation, repeated values, negation, corrections and the worker’s 128-token boundary. Compare overlapping windows with abstention for truncated spans. A cached sentence vector alone cannot recover spans.
- [ ] **Validate memory changes separately.** In “another £5,000 only if accommodation is included”, label the amount. Keep the condition and distinguish an increase from a replacement. Compare deterministic handling with Nano interpretation and clarification on ambiguous cases. Require the harness to verify the source, subject, scope and permissions before any write. An entity mention alone never selects a case or changes a record.
- [ ] **Evaluate before adapting the encoder.** Use synthetic English data split by case, entity and wording family. Report exact span-and-type precision, recall and F1, conditional and corrected state accuracy, false writes, abstentions, retrieval regressions, latency, download size and peak RAM. Test one shared ONNX encoder with each head separately and together. Preserve the existing memory regression tests. Report progress toward 95% per category and require zero wrong sources and zero unauthorized disclosures. Compare encoder fine-tuning only if frozen heads fall short and recheck retrieval and embedding compatibility.

References include the [MiniLM pooling example](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) and [token classification and label alignment guide](https://huggingface.co/docs/transformers/tasks/token_classification).

## Promotion and rollback

Run models serially at 4K with six verified CPU threads on the reference browser. Record cold download, warm uncached prefill, cached follow-up, first visible text, decode, peak process memory and activation of optional assets. Repeat three warm measurements. Stop a slow generator if median decode falls below 5 tokens/s. Test larger contexts and Docker separately. Measure end-to-end results with routing enabled and disabled. A short greeting and a single successful call are smoke tests only.

Compare paired results with confidence intervals and review changed errors. Require explicit review of the held-out results and permission regressions before publishing. Version every adapter, template, tokenizer, projection file and quantized decoder. Give changed assets new cache paths. Trial a candidate as an explicit profile, preserve the previous deployment and support reverting without retraining or migrating a conversation cache.
