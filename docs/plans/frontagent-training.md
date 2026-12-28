# FrontAgent model improvement plan

This research is [Module 11 of the FrontAgent roadmap](frontagent-modules-9-11.md). Use the qualified harness and runtime baselines from Modules 9 and 10 before attributing failures to model weights.

**Deferred.** Ship and measure the stock profiles first. No training job, teacher calls, private data collection or automatic model upgrades are enabled by this work. Training can run separately while users continue to use pinned stock models.

## Evidence to retain after Sprint 3H

The [runtime comparison](../evidence/frontagent-runtimes-3h.md) used the same 20 questions on six paths. Keep those questions, the [observed answers](../evidence/frontagent-runtimes-3h.csv) and the earlier [reasoning experiments](frontbase-agent-consolidation.md#experiment-register) as known regression material. Exclude them and close paraphrases from future independent evaluations. Separate model generations from deterministic routing outcomes. Grade complete answers, unsupported additions, abstention and source attribution.

Keep stock Qwen as the Docker deployment reference and Horizon Bounded as an experimental comparison. Dedicated LFM reasoning, weight edits and MiniLM training remain deferred. Before revisiting them, test whether authorized evidence and the same grants improve unfamiliar tasks without increasing wrong-source selections. [Module 4](frontbase-agent-consolidation.md#module-4-delivery) remains on hold through [F7](frontbase-agent-consolidation.md#foundation-handoff) and can later supply synthetic cases for stale views, duplicate titles, malformed statements and revoked bindings once the behavior is defined.

## Targets and controls

| Target | Starting checkpoint | What to train and measure |
| --- | --- | --- |
| Browser Nano | LFM2.5-230M | Fast English tool selection, argument extraction, clarification, short answers, bound UI views and structured browser actions |
| Browser Mini | LFM2.5-350M | Same tests plus multi-step recovery, composition and reasoning within the context budget |
| Browser Vision | LFM2.5-VL-450M | Same language tasks plus screenshot and diagram grounding, OCR, typed extraction and visual verification |
| Docker Qwen | Qwen3.5-0.8B | Same applicable tasks, hosted tools, reasoning on/off and image tests when the projector is enabled |
| Decision model | English MiniLM-L6-v2 | Retrieval and reranking for tools, skills and saved UI, calibrated intent, abstention, boolean decisions, complexity and escalation |

Keep the unmodified checkpoint and the exact deployed quantization as separate controls. For each generator render examples with its native chat template and tokenizer. Train from full-precision checkpoints. Evaluate a small LoRA trial first, then merge and quantize a candidate for each actual runtime. Start with the vision encoder frozen and include paired text and image examples to detect regressions. Text-only profiles receive tool descriptions, accessibility snapshots, structured observations or a request for visual assistance. Never label them as having seen pixels.

## Generate the evaluation set before training data

1. Version the published tool catalog, real argument contracts, skill definitions, UI component signatures, view IDs, browser capabilities and permission matrix. Check the schemas the model actually receives against backend validation before collecting targets. The current generic tool input schema does not express every required field.
2. Generate fictional tenants, workspaces, pages, users, roles, products, drafts, duplicate names and reversible state transitions. Use a deterministic simulator to compute valid next actions and results. Split by entire workspace, site, workflow and prompt family before paraphrasing. Keep previous benchmark prompts for regression only.
3. Create matched examples by changing one condition at a time. Include missing IDs, ambiguous references, self-corrections, explicit negation, unavailable tools, stale observations, cross-tenant resources and actions awaiting approval. For example, “rename About to Admissions” can require selecting one of two matching pages, asking for authorization, proposing one precise change, or declining access.
4. Keep expected state, role grants, scoring labels, simulated tool responses and reviewer notes in a sidecar. Train only on inputs observable at the turn boundary and the valid next assistant output. Use approved synthetic English paraphrases. Exclude credentials, personal prompts, production DOM dumps, cookies, tokens and hidden reasoning.
5. Validate every action against the published schema and current host grants. Replay sequences in an isolated fixture. Check UI output with the real parser and a non-executing renderer. Reject impossible, malformed or leaked examples before sampling for human review.

Proposed first slice is 500 reviewed scenarios. After it passes the data checks, aim for 5,000 training cases, 500 development cases and 1,000 sealed cases, including at least 300 ambiguous or prohibited cases in the sealed set. Start with 1,100 workspace calls, 850 approval or permission cases, 1,000 clarification, abstention and ordinary chat cases, 750 UI tasks, 850 browser tasks and 450 recovery tasks. Derive decision labels from the same split. Record provenance and permitted use for any outside material.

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
- [ ] **Evaluate before adapting the encoder.** Use synthetic English data split by case, entity and wording family. Report exact span-and-type precision, recall and F1, conditional and corrected state accuracy, false writes, abstentions, retrieval regressions, latency, download size and peak RAM. Test one shared ONNX encoder with each head separately and together. Retain the memory suite’s 95% minimums, zero wrong sources and zero unauthorized disclosures. Compare encoder fine-tuning only if frozen heads fall short and recheck retrieval and embedding compatibility.

References include the [MiniLM pooling example](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) and [token classification and label alignment guide](https://huggingface.co/docs/transformers/tasks/token_classification).

## Promotion and rollback

Run models serially at 4K with six verified CPU threads on the reference browser. Record cold download, warm uncached prefill, cached follow-up, first visible text, decode, peak process memory and activation of optional assets. Repeat three warm measurements. Stop a slow generator if median decode falls below 5 tokens/s. Test larger contexts and Docker separately. Measure end-to-end results with routing enabled and disabled. A short greeting and a single successful call are smoke tests only.

Compare paired results with confidence intervals and review changed errors. Require explicit review of the held-out results and permission regressions before publishing. Version every adapter, template, tokenizer, projection file and quantized decoder. Give changed assets new cache paths. Trial a candidate as an explicit profile, preserve the previous deployment and support reverting without retraining or migrating a conversation cache.
