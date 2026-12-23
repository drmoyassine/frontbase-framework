# Sprint 3D · Confidence and cost

20 December 2026 · [Implementation and replay](../../scripts/research/frontagent-calibration/README.md) · [Primary results](../../scripts/research/frontagent-calibration/results.json) · [Budget results](../../scripts/research/frontagent-calibration/compact.json) · [Previous sprint](frontagent-capabilities-3c.md)

**Keep production Smart unchanged.** The experimental controller resolved most tasks from authorized fields, literal text or arithmetic, and asked for missing information. It reserved generation for a narrow class of questions with three quantities. It selected the correct source or withheld selection in all 32 evaluation requests with structured records. Multi-step arithmetic missed the 95% directional target.

## What changed

The [controller](../../scripts/research/frontagent-calibration/controller.mjs) runs after the host checks. It receives the question, an existing workspace routing result, a scoped fixture and a budget. It never receives an answer label or a task category.

1. Preserve denials. Require an eligible Smart profile, active grants and a current request. The application supplies the authorized rows, field identity and units. No model score grants access.
2. Prefer verified evidence. Use the existing literal and integer operations or require a single matching entity, field and status. For capacity comparisons, use the [3C selection procedure](../../scripts/research/frontagent-capabilities/operators.mjs). Request clarification on an absent match, tie, wrong unit or an unsupported table request. Never fall back to generating a record ID.
3. Estimate reliability for each available generation route using development cases only. Group remaining requests by observable quantity and question features. Estimate the chance of an exact response as (correct + 1) / (observations + 2). Require four observations, estimated reliability at least 0.60 and positive utility. The experimental cost is 0.01 per second of development p95 latency, subtracted from the reliability estimate. These are research settings. The 95% quality goal applies to evaluation.
4. Check model capability, remaining calls, input ceiling, output cap, time and token reserve. Compare eligible options before generation. Count deferrals as failures. The experiment uses a conservative 512-token prompt allowance, 128 extra reserved tokens and a 75% input ceiling. The time estimate controls admission. It cannot guarantee completion before a deadline.

The initial parser resolved 23/36 development decisions without generation. It missed ordinary variations in wording, including a different ordering of target and field, and counted numbers written in digits only. After normalization and quantity detection, 30/36 needed no generation. Bounded Horizon solved five of the six remaining tasks. The model-free version and two-second budget both deferred six. The budget and confidence checks are covered by [controls](../../scripts/research/frontagent-calibration/controls.mjs).

## Evaluation design

One CPU model at a time, 4,096 tokens, six generation and batch threads, no GPU, no prompt caching. The same Qwen3.5-0.8B Q4_K_M stock and Horizon pins as 3C were used. Seed 37, temperature 0.6, top-k 20, top-p 0.95, presence penalty 1.5. Direct uses a 64-token completion cap with thinking disabled. The two reasoning budgets are 192 of 384 and 512 of 1,024. Direct collects final-answer token log probabilities. Streaming bounded and compact runs discard private reasoning.

**282 native observations over 108 synthetic English tasks.** Both models answered the 108 prompts directly. Horizon also ran 48 bounded and 18 shorter comparisons. The model was never given expected labels. It saw table text where supplied. The host received a schema in addition to the table. No production chat, real account or external provider was used. The test isolates the value of having an application contract. It does not isolate a prompt-only effect.

The 12 pilot and 24 additional development tasks fit the policy. Two development arithmetic cases were added to the paired comparison when quantity detection was corrected. The first 48 test questions evaluated the frozen second version. They became regression cases when five phrasing gaps informed the [third version](../../scripts/research/frontagent-calibration/revised.mjs). The last 24 use different wording and values, four per category. The revised controller queued its four generations **before** the final model run. The other model calls were controls. No further tuning used those 24 results. The shorter-budget comparison then replayed the arithmetic subset as a separate diagnostic.

Answers are case-insensitive after trimming whitespace and a terminal period. A required clarification scores only as ASK. An unnecessary ASK, a deferral, a generation limit or a correct number inside an explanation fails strict grading. The offline comparison scores the decision to clarify. The two-turn workspace exercise below checks the actual question, resolution and ID.

## Accuracy and evidence

| Configuration | First 48 | Competing selections | Unnecessary questions | Last 24 | Competing selections |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock direct | 9 | 13 | 2 | 5 | 3 |
| Horizon direct | 10 | 12 | 6 | 4 | 1 |
| Horizon token score ≥ 0.75, otherwise ASK | 9 | 2 | 35 | 4 | 1 |
| Workspace routing plus direct fallback | 18 | 12 | 6 | 7 | 1 |
| Second version with Horizon | 40 | 0 | 5 | 12 | 0 |
| Revised with Horizon | 45 | 0 | 2 | 24 | 0 |
| Revised, two-second budget | 40 | 0 | 0 | 20 | 0 |

The first four rows are offline comparisons. The fourth combines recorded direct responses with the workspace router. It does not measure the deployed agent end to end. A competing answer includes a known distractor or an exact field, name, capacity or cost unique to an incorrect record. For example, a response of Sky to a question about Topaz identifies a different source even though Sky is a name rather than the requested field. Verbose or untraceable errors may escape this counter. Model proposals never dispatched reads. The revised policy also checks the identity of the selected row independently of the answer text.

| Category | First 48 at initial evaluation | Revised regression | Revised final transfer |
| --- | ---: | ---: | ---: |
| Literal text | 7/8 | 8/8 | 4/4 |
| Integer arithmetic | 7/8 | 8/8 | 4/4 |
| Field lookup | 7/8 | 8/8 | 4/4 |
| Missing or ambiguous evidence | 8/8 | 8/8 | 4/4 |
| Multi-step arithmetic | 5/8 | 5/8 | 4/4 |
| Comparing alternatives | 6/8 | 8/8 | 4/4 |

The last 24 deliberately probe the revised wording families. The perfect score on this small set does not establish 95% reliability in a broader population. The first evaluation lost two literal or arithmetic requests to deferral and asked five unnecessary questions. Three of those came from unrecognized lookup or ranking language. Two came from Horizon asking for information already supplied. The remaining arithmetic failure was a verbose response ending with the right number, 451. Keep all three as regressions.

## Calibration and latency

The geometric mean probability of emitted nonblank direct tokens describes the wording the model generated. Compare it with the frequency of an entirely correct answer. On the first 48 Horizon direct responses:

| Token score | Count | Mean score | Exact | Competing answers |
| --- | ---: | ---: | ---: | ---: |
| Below 0.50 | 29 | 0.293 | 6 | 6 |
| 0.50 to below 0.75 | 11 | 0.627 | 1 | 4 |
| 0.75 to below 0.90 | 7 | 0.856 | 2 | 2 |
| 0.90 and above | 1 | 0.952 | 1 | 0 |

Using these fixed bands, the weighted absolute calibration gap was 25.9 percentage points on direct answers and 6.5 points on the revised regression. It was 12.8 points on the final transfer for the revised controller. The controller estimates route-level reliability on small development sets. These scores describe different predictors and should not be presented as certainty for an individual answer.

On the 18 matched questions from the first set, direct Horizon scored 2/18. Always using bounded Horizon scored 11/18 with one competing answer, four unnecessary clarifications and 9,375 generated tokens. The revised controller scored 15/18 on replay with zero competing answers, two unnecessary clarifications and 4,211 generated tokens. This saved 55.1% of generated tokens. Generation time per correct decision fell from 26.89 to 8.82 seconds. Eight arithmetic cases account for all the revised generation calls.

| Horizon on 12 multi-step questions | Strict exact | Last number matches | Median time | p95 time | Generation seconds per exact success |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct | 0/12 | 1/12 | 0.391 s | 1.047 s | — |
| 192 tokens | 1/12 | 4/12 | 6.234 s | 8.485 s | 76.78 |
| 512 tokens | 9/12 | 10/12 | 16.328 s | 18.547 s | 21.62 |

The 192-token alternative had scored 4/6 in development. It failed to transfer. Do not enable it. The 512-token route had a development reliability estimate of 0.75 and a development p95 of 17.641 seconds across all bounded tasks. Under a 25-second budget it ran eight times for the first 48 and four times for the last 24. Aggregate generation cost per correct decision was 2.94 and 2.59 seconds. At two seconds the controller deferred those 12 requests. Stock direct alone was also ineligible for these stories after scoring 0/6 in development. The benefit depends heavily on how many requests can be resolved from authorized data.

Times are warm local measurements. Policy comparisons combine recorded inference with replayed decisions. The reported cost divides all model time including failed attempts by correct decisions. It excludes cold loading, network transport, user think time and any external provider costs. Zero generation time means no model ran for that request. Host routing timing is reported separately by the [audit](../../scripts/research/frontagent-calibration/audit.mjs).

## Local workspace and checks

[Actual local routes](../../scripts/research/frontagent-calibration/workspace.mjs) used a published profile, production migrations and disposable SQLite pages. Each of the five categories exercised ten patterns over ten candidates. The existing workspace path passed 100/100 by name, 100/100 by position, 100/100 corrections, 100/100 ambiguous requests and 100/100 cancellations. The 300 intended reads matched the expected page ID and slug. Another 300 stale or changed contexts were denied before reading. A further 100 in-flight reads were suppressed on revocation.

[Follow-up checks](../../scripts/research/frontagent-calibration/followups.mjs) passed 100/100 ambiguous pairs. Each asked before reading and resolved a former or latter reference with one correct read. All 100 expired follow-ups were denied. These test existing host enforcement separately from the experimental confidence controller. A separate audit forced model reliability to 1 and latency to 1 ms. None of the 32 structured decisions changed source. The controls passed 709 assertions across grants, reordered evidence, conflicting fields, budgets and related boundaries.

The native server waited for eight samples at or above 4,600 MiB available and would stop below 2,550 MiB. The lowest saved availability was 4,891 MiB of system RAM. No peak process RSS was measured. The largest prompt was 85 tokens. These short requests only verify the 4K configuration. Long-context saturation was outside this experiment. Four direct controls reached their length cap and count as failures. No inference timed out. All native sessions ended and the temporary verified Horizon copy was removed.

**Validation.** `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build` passed with Vercel restaging disabled. After rebuilding, all primary and compact result replays, the independent audit, workspace exercises, [host integration](../../scripts/research/frontagent-workspace/integration.mjs) and [profile tests](../../packages/backend/test/workspace-agent-profiles.mjs) passed. The host fixtures warn that the kernel has an empty write classification set. The 3D experiments perform no writes. The existing reviewed-edit regression operates only on its own disposable page. The local workspace run took 0.85 ms median per selection, 1.53 ms p95. The two-turn check took 1.31 ms median, 2.73 ms p95, excluding user time.

**Next.** Preserve the failing arithmetic cases for verification and source checks in 3F. For 3E, measure cold load, cancellation, return to the original conversation and offline recovery with one active generator. Keep confidence, time allowance and permission checks independent. Browser WASM, live Docker, remote inference, visitor parity, independent large language sets and production rollout remain open.
