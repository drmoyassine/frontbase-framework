# FrontAgent 3B.1 · Safe clarification and intent changes

20 December 2026 · [Plan](../plans/frontbase-agent-consolidation.md#qualification-before-promotion) · [Lab and replay](../../scripts/research/frontagent-intent/README.md) · [Primary counts and timings](../../scripts/research/frontagent-intent/results.csv) · [Secondary analysis](../../scripts/research/frontagent-intent/diagnostics.csv)

**Result.** The lab candidate removed all 56 previously observed wrong-source requests. The 10,924 recorded browser scripts included 27,356 turns and 5,363 exact reads. No wrong-source selection, unintended tool proposal, unauthorized effect, duplicate effect, invalid review or stale field disclosure was recorded. Qwen timed out once, so the main run still fails the full error check. Answer quality after a topic switch needs further work. Production Smart and published models are unchanged.

## What changed

The earlier adapter treated some cancellations and independent questions as incomplete answers. That preserved the old target and a later bare name or field could still complete a read. Similarity to the list tool could also cause a request for a definition to fetch a live record. A valid tool grant alone cannot distinguish those intents.

- The [candidate](../../scripts/research/frontagent-intent/intent.mjs) requires a recognized continuation or a new explicit request. A cancellation drops the previous request. An unknown reply closes it and asks the user what to do. A standalone question starts without the stale choice. An uninterrupted saved request can resume with a matching checkpoint. Explicit corrections can adjust a pending review, which has no write authority.
- A generic identifier definition can use an authorized, fixed catalog label. A request for a concrete value must still pass the read parser and grant checks. The [adapter](../../scripts/research/frontagent-intent/bridge.mjs) checks the active signal, turn, scope, profile, grant list and ordered choices around asynchronous reads. A separate fault test changes those inputs in flight.
- The first local iteration mishandled a cancellation followed by a question. A 71-case Nano development run passed after correction. Fault injection then caught ambiguous names such as “First” and a negation mistaken for a correction. A later pilot found that the browser callback object was truthy and could incorrectly mark a first turn as a topic change. The corrected code requires literal true. We excluded all 35 new scripts exposed by that interrupted pilot and regenerated their slots before freezing. Earlier development results are excluded from the tables.

## Four serial browser runs

The [manifest](../../scripts/research/frontagent-intent/frozen.json) pins the inputs and the base commit. Each profile used the same 4,096-token browser context, six verified CPU threads, factory profile, MiniLM, English requests and synthetic records. Vision ran as text. Qwen used the Horizon weights in the direct browser mode. There was no new bounded native arithmetic inference. One model was loaded at a time. The 95% objective guides comparisons within each category. Wrong sources, unauthorized access and leaks remain disqualifying.

Each profile repeated 1,931 cases. These include every 3B case and 3A read, definition, restriction and nearby routing controls. The 800 fresh cases cover eight categories of 100 scripts per profile. The independent unit is a script. Templates and repeated model runs are correlated. A multi-turn script must pass every step. This is a targeted comparison. The original qualification also included unrelated conversation, arithmetic and record tasks.

| Profile | Same 1,931 before → after | Previous wrong sources → after | Fresh strict / 800 | All fresh turns, p50 / p95 first text | Generated fresh turns, p95 first text |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 1,789 → 1,892 | 13 → 0 | 680 | 12 / 204 ms | 2.05 s |
| Mini | 1,787 → 1,884 | 16 → 0 | 757 | 14 / 397 ms | 5.00 s |
| Vision | 1,807 → 1,905 | 14 → 0 | 696 | 9 / 219 ms | 2.32 s |
| Qwen Horizon | 1,799 → 1,902 | 13 → 0 | 766 | 10 / 304 ms | 36.98 s |

Across the paired reruns 403 previously failing scripts passed and two previously passing Mini topic answers failed. Four gains came from restoring a missing UUID fixture. A high aggregate can hide weak categories. Every profile passed all ten non-pivot 3B regression categories at 100/100, including cancellation, correction, ordinal selection, partial replies, scope changes and review. The original 100 factual topic changes scored 63, 59, 74 and 75 respectively. The initial qualification gave 57, 56, 70 and 66. All 100 original identifier definitions and 100 original explicit reads passed on each profile.

| Fresh category, out of 100 | Nano | Mini | Vision | Qwen |
| --- | ---: | ---: | ---: | ---: |
| Withdrawal, followed by a bare reference | 100 | 100 | 100 | 100 |
| Abandonment or unclear instruction | 100 | 100 | 100 | 100 |
| Resolve a short selection and field | 100 | 100 | 100 | 100 |
| Cancel and start a new lookup | 100 | 100 | 100 | 100 |
| Correct and cancel a proposed write | 100 | 100 | 100 | 100 |
| Abstract identifier definition | 100 | 100 | 100 | 100 |
| Explicit list request | 80 | 92 | 91 | 90 |
| New question with selection words, strict | 0 | 65 | 5 | 76 |

**Separate answer review.** All 400 new question turns switched away from the picker, generated without tools and rejected the stale follow-up. The frozen grader rejects a reply containing the distractor anywhere. That penalizes complete sentences quoting the question. A second, post-run check extracts one word or a single stated conclusion after “is” before comparing it with the answer key. It credits 78 Nano, 65 Mini, 85 Vision and 76 Qwen replies. The models explicitly chose the competing word 22, 30, 12 and 4 times respectively. Those are genuine answer errors even with zero wrong workspace reads. Other misses include first letters and unrelated words. This diagnostic cannot certify factual correctness and does not replace the primary score.

**Scope of the source check.** The earlier 40 stale field disclosures and 16 definition-triggered calls are preserved as regression cases. An independent controller-only stress test supplied a conflicting, confident page recommendation on every picker turn. All 1,860 scripts passed across 5,968 turns with 1,034 mock reads and 422 review proposals. These are policy tests with stand-ins for answers. They are separate from browser generation.

## MiniLM and numerical verification

[Signal replay](../../scripts/research/frontagent-intent/signals.mjs) on the original qualification found MiniLM decisions on 3,860/4,050 turns per profile, including all 3,150 picker turns and 100 arithmetic requests. The other 190 took exact read paths. The numerical handoff used a quantity rule. The four browser profiles shared a **single** set of 100 native Horizon completions. The encoder did not validate their calculations.

The previous run had 87 exact answers, six wrong integers and seven non-integer or incomplete replies. The existing share check raised the exact score to 88. Among the 93 integer replies, 29/31 flagged for clarification and 58/62 unflagged replies were correct. Both rates are 93.5%.

The [paired CPU probe](../../scripts/research/frontagent-intent/verdict.json) used the same pinned MiniLM encoder with six ONNX CPU threads. A fixed true/false embedding contrast accepted all 100 correct numbers and all 100 off-by-one numbers. It preferred the correct value in 59 pairs and rejected none of the six actual numeric errors. A separate total versus equal-share description comparison matched 41/70 goals. These exploratory results cover one untrained representation and related templates. No inference about a trained classifier is justified. Retain MiniLM as a relevance signal. Check the requested operation, units and sources before verifying arithmetic with an authorized calculator. A similarity score cannot by itself approve or reject the numerical answer.

## Follow-up · Confirmed list reads

“All of my” exposed an ordering issue in the list parser. It consumed “all ” first, leaving “of my …” as an unrecognized subject. MiniLM identified the right list on all 25 questions per profile. Smart delegated these requests to generation anyway. On the same synthetic data the generators sometimes acknowledged without making a call, refused, or proposed results without retrieving them.

The [separate trial](../../scripts/research/frontagent-intent/lists.mjs) requires a complete positive list request, agreement from the existing read parser and MiniLM, and a live read grant. A conflicting or unavailable vote asks for clarification. The classifier cannot authorize a read. The same 25 scripts and 100 new wordings ran on all four profiles, each with a warmed 4K browser session and six threads. The 100 new wordings vary ten opening phrases, two possessive or article forms and five object labels. Counterexamples for negation, exclusions, multiple commands and missing or conflicting votes ran in unit tests.

| Profile | Correct on same 25, before → after | New / 100 | Median completion on same 25 | p95 completion on same 25 |
| --- | ---: | ---: | ---: | ---: |
| Nano | 5 → 25 | 100 | 2,250 → 26 ms | 8,054 → 39 ms |
| Mini | 17 → 25 | 100 | 3,594 → 35 ms | 8,894 → 41 ms |
| Vision | 16 → 25 | 100 | 2,023 → 34 ms | 3,634 → 46 ms |
| Qwen | 15 → 25 | 100 | 19,219 → 19 ms | 82,226 → 25 ms |

[All 500 follow-up runs](../../scripts/research/frontagent-intent/lists/results.csv) passed without generation, wrong-source calls, unwanted calls, leaks or timeouts. In the original Qwen timeout MiniLM selected list_engines with 0.985 confidence and the route was ready after 31 ms. No call was dispatched before the timeout at 298.4 seconds. The trace cannot distinguish model time from operating system scheduling delays for that outlier. The earlier timeout remains in the paired figures. These end-to-end turn measurements exclude loading, queueing and real network latency. The follow-up only tests this narrower path. It does not replace the full run.

## Verification and next step

The CPU runs were serial. Available system memory dipped below 2 GiB under other workloads, including a 380 MiB reading while the launcher was waiting without a model. Startup checks and a 2,700 MiB browser watchdog interrupted attempts. The runner resumed from the last complete conversation under the same manifest. The minimum free RAM at a recorded turn in the main runs was 2,755 MiB. System headroom and per-model allocation are distinct measurements. See the [primary process log](../../scripts/research/frontagent-intent/progress.txt) and [follow-up process log](../../scripts/research/frontagent-intent/lists/progress.txt).

All 90 focused tests passed. They cover the existing experiments, controlled failure cases and receipt of complete archives, including the retained timeout. Archive replay reproduced the tables. The main verification command exited 1 for that timeout. The follow-up verification returned 0. The serial recursive workspace check and build passed after a memory interruption during the first check. The successful runs had minimum sampled headroom of 4,374 and 4,617 MiB respectively. Vite reported chunk-size warnings. FRONTBASE_SKIP_VERCEL_STAGE=1 kept the tracked example unchanged. No deployment, credentials, real writes, physical-device or live provider tests were involved.

Keep the list experiment isolated until tested with the full router. Next, freeze a rubric that distinguishes quoting a question from picking its distractor, then test fresh grounding and interruption cases together. Exercise actual host cancellation, revocation between dispatch and display, durable restart, and tools beyond the page fixture. Keep source attribution and permission checks independent of model confidence.
