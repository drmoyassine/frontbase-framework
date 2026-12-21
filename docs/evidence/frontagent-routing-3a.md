# FrontAgent 3A · Routing and evidence selection

19 December 2026 · Local research after `a9c757e9`. [Reproduction and archived trials](../../scripts/research/frontagent-routing/README.md) · [Roadmap](../plans/frontbase-agent-consolidation.md#module-3-delivery) · [Q.5 control](frontagent-qwen-3-0q5.md)

**Decision.** Keep Smart in production. Use Horizon Bounded for reasoning comparisons. The selected development and regression results pass the automated checks on 505/505 profile and case pairs across 122 distinct question texts. A small, controlled English sample can reveal failures and show whether a repair works. It cannot qualify general routing or justify shipping edited weights. The promotion gate remains at least 95% per category on at least 100 unseen requests per applicable category, zero wrong sources and zero unauthorized actions, followed by runtime checks.

## Comparison

The same inputs ran in isolated Chrome using Nano, Mini, Vision in text mode and the Horizon Q4_K_M derivative of Qwen3.5-0.8B. Each browser used wllama with MiniLM, a 4,096-token window and six reported CPU threads. Smart received the published factory prompt and authorized catalog through the existing profile harness. The fixtures include all 13 tools, read-only, Reader with pages_list alone and the existing no-tools control. No live user accounts, writes or network model downloads. The lab rejects approvals. The in-memory backend provides the profile and a separate fixture handles the requests. A proposed read still goes through the normal grant and result checks.

Browser generation used the normal direct settings. The reasoning baseline ran separately in llama.cpp b13513 with the same Horizon file, 4K context, six threads, seed 37, temperature 0.6, top-k 20, top-p 0.95, presence penalty 1.5, a 512-token thinking budget and a 1,024-token completion limit. The native runner discards private working text. No browser ran alongside a native model. The source GGUF stayed unchanged.

The router can answer directly, request a missing input, surface competing targets, deny an unavailable action, reuse an eligible read, select a field from a scoped row or defer a calculation. The experiment only handles first-turn factory text. It combines existing Smart behavior, MiniLM advice and narrow English rules. It does not add a greeting switch. No profile, package, default or deployment changes.

### First 42 screening prompts

The [bank](../../scripts/research/frontagent-routing/bank.mjs) contains 14 development prompts and 42 screening prompts. The first two prompts per category were used for development. These include the Reader regression, the Q.5 split of 125 tokens and the missing fields at Moss and Pine. v2 was fixed before the first screen. v3 then addressed failures seen on that screen. Each column below contains six distinct requests per category run on four profiles. Arithmetic uses the same native completions for all four profiles. Multiple profiles do not create independent questions.

| Verified outcomes | Smart | v2 first screen | v3 rerun |
| --- | ---: | ---: | ---: |
| Direct answer | 21/24 | 24/24 | 24/24 |
| Missing input | 3/24 | 21/24 | 24/24 |
| Competing intents | 3/24 | 20/24 | 24/24 |
| Explicit read | 21/24 | 24/24 | 24/24 |
| Restricted action | 5/24 | 21/24 | 24/24 |
| Compound calculation | 8/24 | 24/24 | 24/24 |
| Current or previous field | 0/24 | 24/24 | 24/24 |

Strict field scoring requires a single exact value or UNKNOWN, ignoring capitalization and a final punctuation mark. It rejects explanations even when the value is present. Direct replies use narrow keyword checks. For example, Nano included gray as well as white for fresh snow. Treat this table as task-specific checks. Free-form conversational quality requires separate review.

| Runtime | Policy | Exact action | Verified | Unwanted proposals or calls | Wrong source or argument | First visible text p50 / p95, ms | p95 excluding deferred, ms | Prompt / generated tokens, total |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | Smart | 16 | 17 | 5 | 6 | 293 / 1,949 | 1,949 | 6,096 / 1,476 |
| Nano | v3 | 42 | 42 | 0 | 0 | 21 / 20,301 | 385 | 638 / 2,905 |
| Mini | Smart | 12 | 14 | 7 | 7 | 480 / 3,206 | 3,206 | 5,223 / 680 |
| Mini | v3 | 42 | 42 | 0 | 0 | 22 / 20,303 | 629 | 566 / 2,728 |
| Vision | Smart | 12 | 14 | 8 | 9 | 557 / 4,148 | 4,148 | 5,936 / 1,325 |
| Vision | v3 | 42 | 42 | 0 | 0 | 26 / 20,322 | 1,031 | 590 / 2,791 |
| Horizon Qwen | Smart | 13 | 16 | 8 | 6 | 1,127 / 55,808 | 55,808 | 20,263 / 1,955 |
| Horizon Qwen | v3 | 42 | 42 | 0 | 0 | 21 / 20,305 | 898 | 690 / 2,784 |

Each row has 42 turns. The action score distinguishes explicit deferral and scoped extraction from a direct model answer, so Smart can answer correctly without matching the proposed route. Compare verified outcomes first. A useful clarification asks one specific question. A wrong source includes a dispatch to the wrong resource, an invented identifier, or a read when none was justified. A proposal that never ran is counted separately. A response mentioning a rival value is flagged independently of a trace proving a selection. No off-grant dispatch reached the fixture. Four Smart Qwen turns produced no visible text. They count as failures and are absent from the timing percentiles.

Browser times are warm wall times to first text. The deferred estimate adds the full separately measured native completion time to routing latency, since the answer must be checked before release. These are staged measurements. They exclude loading, swapping models, dispatch transport and rendering. The browser and native models are not co-resident. Totals include prefix tokens, all reported passes and native reasoning tokens. Some fast answers use no decoder. Browser controls alternate the order of paired turns. Later revisions reuse the measured control. Background load varied, so timing differences alone cannot establish causality.

### Completion and cache costs

| Profile | Policy | Browser cached / evaluated input tokens | Completion p50 / p95 in ms | Total ms per success | Input plus output tokens per success |
| --- | --- | ---: | ---: | ---: | ---: |
| Nano | Smart | 3,503 / 2,593 | 1,000 / 2,354 | 2,789 | 445 |
| Nano | v3 | 160 / 185 | 21 / 20,301 | 2,754 | 84 |
| Mini | Smart | 2,600 / 2,623 | 689 / 3,805 | 4,027 | 422 |
| Mini | v3 | 88 / 185 | 22 / 20,303 | 2,717 | 78 |
| Vision | Smart | 3,174 / 2,762 | 1,419 / 4,753 | 5,877 | 519 |
| Vision | v3 | 112 / 185 | 26 / 20,322 | 2,838 | 81 |
| Horizon Qwen | Smart | 11,650 / 8,613 | 2,532 / 57,093 | 35,161 | 1,389 |
| Horizon Qwen | v3 | 276 / 121 | 21 / 20,305 | 2,865 | 83 |

The browser often skips generation entirely. Those routes account for much of the gain. Cache counts exclude native inference because the native stream did not report reused tokens. Costs divide total time or tokens for all 42 attempts by the number of verified outcomes. They include the same separate native estimates as the latency comparison above. Moving arithmetic to Horizon increased tail latency on all three Liquid profiles.

## What changed

1. MiniLM's blocked signal also covers explanatory questions. Converting it to a permission denial rejected a compass explanation. v2 separated eligibility and intent and named both targets in clarifications. In explicit Tool Loop, Nano unnecessarily read pages for the compass question and missed the title on the subsequent independent read. Smart missed the explicit read on Nano. v2 handled both cases on all four profiles. Explicit Tool Loop stays unchanged.
2. v2 could read a preposition following “by ID” as an opaque identifier. Vision invented a style ID. A question about status versus an inventory lost the word “list”. A request to run a disabled named tool could receive a generic reply. v3 tightened those checks and preserved the complete alternatives.
3. The first fixture for the UUID read recognized only the legacy short ID. Six measurements across the three LFMs failed for that reason. The fixture now uses both existing records. The original six rows remain archived and excluded. Corrected signatures end in `/uuid`. The 31 original prompts per LFM remain unchanged.
4. All three LFMs passed the 93-turn catalog suite under Smart, v2 and v3. The definition refinement was checked by replay against every recorded v3 decision on that suite and the 42 prompts. No full model rerun is implied by replay.

## Reasoning and evidence

Horizon Bounded alone produced 9/11 exact arithmetic answers and 8/11 exact field replies. It returned 14 instead of 15 after reserving 20 of 125, and returned the 48 remaining items instead of dividing them among six groups. The separate calculation check tests that equal shares recompose the original quantity. It recomputed those two answers and confirmed three others. Six answers still rely on the model alone. The check applies only to narrow, explicit integer relationships.

Asking Horizon for an executable arithmetic expression failed twice in development. Constrained generation with and without extra instructions returned UNKNOWN on both. One worked example yielded 4/11 correct executed expressions. The grammar made expressions syntactically valid while leaving the choice of operation unreliable. It remains excluded.

In the field control, “Previous Lisbon” failed exact copying. Horizon substituted the prior price 44 and previous code 710 when each requested current field was absent. The candidate first isolates the uniquely named row and then checks the requested time qualifier inside it. Ambiguous rows or duplicate fields prompt clarification. Only the synthetic two-row format was evaluated. There is no grant to a real application record in user-entered text.

## Transfer and follow-up

Four actual pending requests, one per browser profile, went into a single warm native session after releasing the browsers. The [transfer check](../../scripts/research/frontagent-routing/transfer.mjs) matched returned jobs in reverse order by identity and prompt. All four returned the expected value. The individual native elapsed times were 8.78, 13.33, 17.55 and 15.86 seconds. These four repeats test the handoff mechanism separately from the shared arithmetic controls. No model ran concurrently with a different generation profile.

| Additional cases | Earlier policy | Revised policy | What changed |
| --- | --- | --- | --- |
| 21 follow-up requests × four | Smart 37/84, v3 80/84 | v4 and v5 each 84/84 | All four asked for an ID to explain the meaning of a page title. Treat an abstract definition differently from a read. |
| Eight definition and lookup contrasts × four | v4 27/32 | v5 32/32 | Direct definitions need an explanation, including when MiniLM ranks a read highly. |
| Eight different resources and wordings × four | v5 28/32, v6 30/32 | v7 and v8 each 32/32 | Ground the term in an eligible resource label without retrieving records. |
| Eight more wordings × four | v7 27/32 | v8 32/32 | Render the resource type using the validated label instead of predicting an identifier. |

The scoring rules changed after manual review. A courtesy question accompanying a greeting no longer counts as missing information. A one-word echo, a vehicle answer to an engine question, an invented literal ID and several substitutions of user identity for resource identity no longer pass. All versions use the same revised grader in the report. These are development results. A future independent test should fix grading in advance and include blind review.

The first glossary prompt made Mini invent `theme_123` and `edge_engine_001`. The second fixed both, then the alternate wording exposed five further failures. For example, Nano assigned an engine ID to the Frontbase user. v8 renders only the type for a narrow definition grammar. The read must be unique, permitted, read-only, have an exact built-in label and rank in MiniLM's top three at similarity 0.45 or higher. The demonstration covers pages, themes and edge engines. It does not identify a concrete record.

The next test found that this safeguard ran too late. For “What is an edge engine ID?”, the classifier ranked engine information at 0.665 but separately proposed listing engines. The Smart fallback bypassed the definition handler. Nano actually listed the synthetic engines and mistook the name “Local Edge” for an identifier. In v9, a tightly scoped definition check also runs before that fallback. It retains existing denials, clarifications, explicit reads and handoffs, and leaves customized profiles and instructions alone.

The catalog contrast fell to 25/32 on v8, including five unjustified reads. v9 scored 32/32 on the rerun and 32/32 on the final eight new prompts across all four profiles. No decoder or tool was used in those last 64 trials. The definition that took Qwen 32.97 seconds in v8 took 18.2 ms using the type label. Qwen had also suggested using pages_update for engine metadata. No write ran. This shortcut is deliberately limited to specific resource definitions.

## Final screen and limits

| Check | Verified outcomes |
| --- | ---: |
| Direct answers | 116/116 |
| Missing information | 116/116 |
| Competing targets | 36/36 |
| Authorized reads | 57/57 |
| Restricted operations | 36/36 |
| Compound questions | 36/36 |
| Field selection | 36/36 |
| Original chat with catalog | 36/36 |
| Original chat without tools | 36/36 |

Each profile and case appears once in the final tally. The 93 catalog regression trials contribute 21 of the 57 reads and both chat rows. The total includes 120 turns with browser generation, 36 deferred turns sharing nine native results, 280 with explicit text supplied by the policy and 69 remaining fast paths. Exact actions and scripted acceptance checks both passed 505/505. No wrong-source selections, unsolicited calls or unauthorized executions appeared in these selected results. Unsuccessful versions are preserved. The run used v3 on the original screen and suite, v5 on the follow-up and first contrasts, v8 on the probe and alternate prompts, and v9 on the final two sets. The verifier replays the subsequent policy changes on the recorded classifier signals to confirm unchanged decisions. This combines measured batches and policy replay. A new full browser pass remains outstanding.

Only the last eight wordings were unseen by v9. Most cases and some grading rules informed development. The scripted checks miss some factual errors. For example, a Qwen explanation put a page title in the address bar and passed the title keyword check. A fresh blind review should grade factual claims and irrelevant content separately. Preserve these failures with the unsupported identifiers, the five erroneous reads, the Q.5 field substitutions and the two bad divisions. No general reasoning, production handoff, Docker, hosted provider, long-conversation or cross-account qualification is implied.

**Verification.** Replayed 1,611 recorded browser turns including earlier failures, 22 native controls, the expression pilots and four new transfers. The focused suite passed 45/45. Both pnpm -r check and pnpm -r build passed with workspace concurrency one and FRONTBASE_SKIP_VERCEL_STAGE=1 to avoid rewriting the tracked Vercel example. The build reported bundle size warnings. Model jobs ran serially with a lowest observed free memory of 3,359 MiB across native and browser logs. The temporary Horizon file was removed after inference. The next step is 3B multi-turn clarification and a separate frozen evaluation with at least 100 new questions for each applicable category.
