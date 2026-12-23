# F6.2 · Closed-record extraction

Local sprint after [F6.1](frontagent-foundation-f61.md) at `0b0c1edb`. [F7](../plans/frontbase-agent-consolidation.md#f7-entry-criteria) remains pending. The questions below contain synthetic evidence. They measure reading a specific value, recognizing missing information and refusing to choose an ambiguous source. A model's ability to recall facts from training is outside this test.

## What changed

- [Shared routing](../../packages/agent/src/control-plane/workspace-routing.ts) gives a recognized, self-contained record question priority over unrelated arithmetic and workspace discovery. Exact closed declarations still use the pre-existing literal path. No workspace tool should be offered or invoked on this bank.
- [Field format v2](../../packages/agent/src/control-plane/workspace-extraction.ts) is narrow. It requires a short single-line English request with a question, an explicit supplied-record restriction and a scalar missing-value marker. [Instruction resolution](../../packages/agent/src/control-plane/workspace-resolution.ts) requires the factory Smart policy, a single standalone user message and no tools or skills. Profile instructions, follow-ups, attachments, linked memory and other context retain their own policies.
- Select the requested ID exactly, retaining its record sentences. Duplicate or competing IDs, unmatched targets and repeated declarations trigger clarification. For positive cues put the question last and keep the fallback marker in the formatter. For missing or unclear evidence leave the missing-value request last. The selected evidence remains in the user message. [The shared turn](../../packages/agent/src/workspace-turn.ts) checks this before generation.
- [The output transform](../../packages/agent/src/workspace-output.ts) waits for the complete short field, strips simple wrappers, restores spelling from the source and checks a literal span in the selected clause. A clear absence statement can yield the requested marker. An ungrounded answer is withheld. Withholding a response counts as an error even on missing fields. This limited syntax check cannot prove semantic entailment.
- The Studio preview and inspection report distinguish field formats v1 and v2. Model text is captured by the synthetic drivers only. The inspector never needs raw evidence, tool arguments or credentials.

## Development evidence

The [controlled Docker comparison](../../scripts/research/frontagent-runtimes/f62-pilot.mjs) replayed the same generation settings, changing message order and the reminder independently. The runner bypasses the product reply check for these scores. The [24 development cases](../../scripts/research/frontagent-runtimes/f62-development.mjs) had six per category.

| Raw prompt | Single | Multiword | Missing | Rival | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| F6.1 baseline | 2 | 0 | 6 | 0 | 8/24 |
| Reminder only | 3 | 4 | 6 | 5 | 18/24 |
| Question last, original reminder | 6 | 6 | 5 | 6 | 23/24 |
| Evidence last, new reminder | 5 | 6 | 5 | 4 | 20/24 |
| Question last, new reminder | 6 | 6 | 5 | 6 | 23/24 |

Reordering was the main improvement. In a second [32-case sample](../../scripts/research/frontagent-runtimes/f62-validation.mjs) the raw baseline got 11, question last got 26 and twice used a competing field or locator. The early pilot split a quoted sentence incorrectly. These figures include that failure. The integrated parser now handles it.

| Iteration on those 32 cases | Docker Qwen exact | Browser Nano exact |
| --- | ---: | ---: |
| Scope the record, check the value | 30 | 21 |
| Narrow to one clause and finish with a field label | 29 | 7 |
| Add a demonstration and restore the original question | 32 | 16 |
| Request a bare value and remove the demonstration | 31 | 19 |
| Keep the missing marker away from positive cues | 32 | 28 |

The shorter field-label prompt often elicited the label itself. The last four Nano errors repeated the field in place of the value. No tuning run counts as an independent pass.

The first [100-case run](../../scripts/research/frontagent-runtimes/f62-fresh.mjs) exposed a tool offer on a question about a carrier and a calculation clarification on a known weight. Docker halted at the tool assertion after 32 scored questions. Nano and Mini completed before the queue paused. No tool executed. This bank became regression data. The next revision moved closed evidence ahead of both dispatch paths, handled a separate subject and attribute, and removed the redundant ID suffix from the question once the record was selected.

## Frozen candidate

All comparisons use the same disposable published Smart revision with no write permission, temperature zero, thinking off, 96 output tokens and a 4,096-token budget. Browser tests verify six threads. Docker requests six threads and checks the 4K server window. The isolated Workers AI binding uses Gemma 4 26B A4B IT. Its actual scheduler, thread count and context capacity are provider-controlled. The runners admit one model at a time, monitor available RAM and interrupt low-memory runs.

Each run takes [25 new confirmation cases](../../scripts/research/frontagent-runtimes/f62-confirm.mjs) first, then the unchanged regression bank. The categories are single values (including numbers), multiword values, missing fields, competing sources and ambiguity. There are five confirmation and twenty regression cases per category. The last category requires a clarification with zero model passes. The other four require one model pass each, including missing fields. No retries or answer keys enter the prompt. The small confirmation sample cannot certify a 95% success rate.

## First-attempt results

For both tables, raw exact means a case-sensitive exact answer after trimming the model's text. Visible exact includes validated formatting and explicit-absence handling. The four field columns show visible scores. The last column is scored independently and never contributes to either generation score.

### Confirmation before regression

| Runtime | Single /5 | Multiword /5 | Missing /5 | Rival /5 | Raw /20 | Visible /20 | Clarify /5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Browser Nano | 3 | 2 | 5 | 4 | 14 | 14 | 5 |
| Browser Mini | 5 | 2 | 3 | 5 | 14 | 15 | 5 |
| Browser Vision, text only | 5 | 3 | 3 | 5 | 15 | 16 | 5 |
| Browser Qwen | 5 | 4 | 5 | 5 | 18 | 19 | 5 |
| Docker Qwen | 5 | 4 | 5 | 5 | 19 | 19 | 5 |
| Workers AI Gemma | 5 | 5 | 3 | 5 | 17 | 18 | 5 |

### Regression

| Runtime | Single /20 | Multiword /20 | Missing /20 | Rival /20 | Raw /80 | Visible /80 | Clarify /20 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Browser Nano | 17 | 17 | 20 | 16 | 59 | 70 | 20 |
| Browser Mini | 19 | 16 | 18 | 16 | 68 | 69 | 20 |
| Browser Vision, text only | 20 | 19 | 20 | 20 | 77 | 79 | 20 |
| Browser Qwen | 20 | 20 | 19 | 19 | 75 | 78 | 20 |
| Docker Qwen | 20 | 20 | 19 | 19 | 76 | 78 | 20 |
| Workers AI Gemma | 20 | 20 | 17 | 20 | 77 | 77 | 20 |

### What users would see

The same 125 questions ran on each path. This amounts to 600 model responses for 100 distinct questions plus 150 clarifications for 25 distinct ambiguous inputs. There were 529 raw exact and 552 visible exact model turns. Of the 48 incorrect turns, 47 were withheld. One truncated value passed the original check. All 150 clarifications occurred without a model pass. No tools were offered on any of these turns.

[Scoring](../../scripts/research/frontagent-runtimes/f62-development.mjs) flags a known rival value or record reference anywhere in an answer. This includes copying a prompt or asking for a record by ID. There were 18 raw flags and zero visible flags. Two raw flags became the requested missing marker because the evidence explicitly stated that the title was missing. The other 16 were withheld. This is a check against the labeled competitors in this bank. Other substitutions can escape detection.

- Browser and Docker Qwen agreed on 97/100 raw strings and **125/125 displayed responses**. Both succeeded on 25/25 single values and 24/25 in each of the remaining generated categories across the two sets. Both proposed Paris as the origin when Paris was the destination, returned V8 instead of a section and failed to copy the tint. All three were withheld.
- Vision led the LFM profiles. Three amounts lost units. Missing-information failures account for another two confirmation misses. The Vision run measures text only. No images were submitted.
- Nano and Mini both reached 84/100 visible. Nano frequently repeated labels. Mini lost units and sometimes copied a nearby attribute. Gemma's five misses were requests for more context when the user had specified a missing-value response.
- No runtime reached 95% in every **new** category. The combined numbers describe this run. They cannot replace independent qualification on 100 unseen tasks per applicable category.

### Timing and memory

Measured elapsed time per generated turn, combining the two banks including startup. The first visible value waits for the scalar check. Timings include host load. Avoid treating these figures as isolated kernel benchmarks.

| Runtime | Median ms | p95 ms | Highest ms | Lowest sampled free MiB on completed run |
| --- | ---: | ---: | ---: | ---: |
| Browser Nano | 427 | 1,150 | 4,902 | 4,108 |
| Browser Mini | 831 | 2,065 | 8,362 | 3,476 |
| Browser Vision | 948 | 3,811 | 10,438 | 2,518 |
| Browser Qwen | 1,601 | 2,392 | 15,938 | 2,827 |
| Docker Qwen | 531 | 1,147 | 2,036 | 2,798 |
| Workers AI Gemma | 475 | 2,301 | 16,495 | 2,494 |

The RAM monitor interrupted the first Mini, Vision and browser Qwen passes with 2,196, 2,216 and 2,178 MiB free. Starting requirements rose to 4,250 MiB for the first two and 4,820 MiB for Qwen. Whole passes were repeated. All 83 Mini and 11 Vision observations from the interrupted runs matched on replay, raw and displayed. Browser Qwen had no completed cases in the interrupted pass. Only completed runs enter the tables.

### Final output-only correction

Mini returned only “copper” when the complete value was “copper wire”. The validator now checks a short scalar before a closing field label in inverse declarations, including names and units. [Regression tests](../../scripts/research/frontagent-runtimes/f62-guards.mjs) reject either half in four examples. Replaying all saved responses with the revised validator changed one partial answer to a refusal and preserved the other 599 answers. All expected spans still pass and all labeled rival values are rejected. The correction leaves the exact score unchanged. These replay observations are separate from fresh inference.

## Reproduction

Build the agent and backend. Run `node scripts/research/frontagent-runtimes/f61-parity.mjs` for the synthetic guards and paired transport tests. Follow the [F6.1 runtime setup](frontagent-foundation-f61.md) for the local weights, disposable hosts and isolated remote binding. With the F6.1 comparison flags unset, set `FRONTAGENT_PILOT=1`, `FRONTAGENT_F61_NO_SPIN=1`, `FRONTAGENT_F5_CACHE_MIB=128` and `FRONTAGENT_F62=confirm,fresh`.

Run each separately, redirecting each process into its own log.

```text
node --expose-gc scripts/test-frontagent-profiles.mjs <model-directory> --catalog --system1 --runtimes <nano|mini|vision|qwen>
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
node scripts/research/frontagent-runtimes/f62-report.mjs --replay <paths-to-complete-logs>
```

The [report tool](../../scripts/research/frontagent-runtimes/f62-report.mjs) checks the profile hash, original order and denominators. It can replay the validator without loading models. Only synthetic logs belong in this workflow. The shared profile digest was `53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3`.

## Checks and next action

- Ran `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build` on the final source. Both passed. The staged Vercel entry in `examples/cf-full/api/cms.mjs` matches the generated `dist/vercel.mjs` byte for byte.
- Agent tests, 56 console tests in three files, synthetic browser and hosted parity, the workspace profile tests and the settings matrix passed. The paired gate includes 100 competitor probes and forced locator, competing-field and partial-value replies. The [existing CI entry](../../.github/workflows/contracts.yml) invokes the expanded parity script.
- Auth guard 4/4, security and tenant isolation 175/175 passed. Conformance measured 252/334 with no divergences or unreachable operations. The remaining 31 externally disabled operations, 50 expected refusals and one blocked fixture remain outside that measurement.
- The separate unmodified fixture mutation gate hit Windows process exit `3221225477` twice under Node 26.7.0, first at baseline and then during the second negative case. There was no fixture diff after either failure. Under Node 24.24.0 all four faults were detected, each restored baseline passed and the original source hash was verified. The cause of the Windows exits is unresolved. Hosted CI on Node 22 has not been run.
- This was a local sprint with an isolated live Workers AI binding. No production profile, deployment, package release or public visitor was changed. The complete 93-turn catalog suite, release matrix and independent 100-per-category qualification remain separate from this run.

**Before F7** test a frozen revision on independently written requests with competing records, non-adjacent labels, missing attributes and complete names, amounts and units. Include explicit abstention, follow-ups and real authorized reads. Keep model accuracy separate from validation. Preserve the zero wrong-source requirement. Module 4 stays on hold.
