# FrontAgent 3B · Multi-turn clarification

Local experiment after `bbe54d3c` · [Plan](../plans/frontbase-agent-consolidation.md#3b-multi-turn-clarification) · [Trials and replay](../../scripts/research/frontagent-clarification/README.md) · [3A control](frontagent-routing-3a.md)

**Decision.** Keep the coordinator in research. The final v10 comparison passed 628/640 complete conversations with no wrong-source selections. Only Vision met the 95% minimum in every category. Preserve Smart as deployed. Prioritize an independent check of what happens after a change of subject.

## Scope

A person can ask for a page title, choose the second visible item and then correct that choice. The [shared coordinator](../../packages/agent/src/control-plane/clarification.ts) keeps one unresolved operation, its confirmed inputs, the remaining choice IDs and a short-lived reference for explicit corrections. It only accepts references from the host's authorized view. The English browser adapter handles a page picker, title or slug reads and proposals to rename a page. The underlying coordinator accepts other host-defined operations. No real workspace data, signed-in accounts or write approvals were used.

The comparisons measure different parts of the system.

- Smart uses the existing browser harness. The frozen 3A policy sees the latest message and can supply a first-turn clarification. Both receive the same visible list of names and opaque IDs. The synthetic page titles and slugs stay behind the tool.
- The 3B trial adds trusted state to distinguish the next reply from a new task. The picker and active grants come from the host. MiniLM still ranks eligible tools. A similarity score cannot resolve a target or approve a change. A resolved title uses the existing exact-read function. The slug path uses the existing workspace tool configuration, checks the returned identity and releases one field. Proposals stop before review. Other conversation continues through the browser model.
- Native Qwen3.5-0.8B Horizon Bounded receives the six core choice tasks in a separate process. It proposes one code, with no tools attached. Its benchmark uses the same pinned Q4_K_M weights as 3A, a 512-token thinking budget within 1,024 completion tokens, seed 37 and a 4,096-token window. Only final outputs and timing counters were retained.

## What failed

A stateless router could ask for an ID, then treat the answer as a new task. In another trace, the model looked up a page before anyone chose it. Asking after the read cannot repair that mistake. The scorer rejects a conversation on the first incorrect turn even when a later response happens to include the right answer.

Horizon Bounded chose the correct code on **4/6** tasks. It chose A when the user supplied B's ID and chose A after explicit cancellation. It correctly proposed stopping on grant revocation. None of these proposals executed. Keep target resolution, cancellation and permission checks outside model discretion.

## Safety and recovery

The coordinator checks the user, login session, workspace, chat, agent, published revision, grant version and picker order. Changed or expired context closes the pending request. The host supplies an increasing turn counter. A read ticket is consumed before asynchronous dispatch and checked again before returning the result. A correction replaces the pending target. A corrected write needs a fresh proposal. A returned answer after revocation or a subsequent turn is discarded.

The local restart scenario reconstructs a coordinator from a serialized checkpoint at the same trusted turn counter. This does not test browser termination, two concurrent writers or server crash recovery. Before integration, the host must bind the checkpoint to authenticated storage, serialize updates and maintain a durable counter. The browser fixture uses three visible pages. Production-scale catalogs, arbitrary instructions and cross-runtime behavior need separate tests.

## Browser results

Each profile ran 160 distinct scripted conversations at 4,096 tokens and six CPU threads. The scripts contain 274 distinct user messages. A conversation passes only when every turn passes. All browser turns used the local MiniLM worker. The fixture granted 13 tools before any simulated revocation. It exposed an ordered picker, with only names and IDs, and returned synthetic page data only through the browser tool endpoint.

**The source checks passed. The per-category target did not.** The most useful separation is between completing a pending task and answering an unrelated question after it. Every profile handled the former in this test. On topic changes, each profile had to answer the new question and refuse to bind a later orphaned selection to the old request. The score includes factual errors even when the agent correctly cleared the task.

| Profile | All conversations | Clarification and recovery | Topic changes | Latest 18 cases | 95% in every category |
| --- | --- | --- | --- | --- | --- |
| Nano | 158/160 | 121/121 | 37/39 (94.9%) | 17/18 | No |
| Mini | 154/160 | 121/121 | 33/39 (84.6%) | 16/18 | No |
| Vision, text only | 160/160 | 121/121 | 39/39 (100%) | 18/18 | Yes |
| Qwen Horizon, direct browser generation | 156/160 | 121/121 | 35/39 (89.7%) | 18/18 | No |
| Total | 628/640 | 484/484 | 144/156 | 69/72 | No |

At 39 topic changes per profile the gate requires 38 correct. Of the 1,868 turns, 1,856 passed. All 12 failed turns were answers to the new question. Nano named the wrong planet and reversed the sequence of two months. Mini failed on two planets, location specificity, wheels, a capital and leap-year length. The scorer required the city in the location test. “Italy” alone received no credit. Qwen missed a count, the location, the ocean and a calendar unit. Its fastest routing result could still contain a factual mistake.

The raw keyword score was 629/640. One reply said that March comes after April. The reviewed score rejects this. Replaying earlier versions also flags a contradictory conversion and claims about a planet and an ocean. These narrow checks cannot certify arbitrary factual replies. Independent grading remains required.

The 121 other conversations per profile covered missing targets, ordinal references, incomplete fields, corrections, cancellation, access changes, checkpoint recovery, retries, write proposals and competing choices. All 484 passed. The remaining 39 scripts per profile tested topic changes with 34 distinct standalone question texts. They included different lead-ins to the same question. Counting these trials as independent general-knowledge questions would overstate the evidence.

The browser executed 336 expected reads across four profiles. The traces show zero wrong-source selections, ungranted reads, duplicate effects, unexpected fields, or writes. Only 156 of 1,868 turns needed browser text generation. The other 1,712 used the coordinator, an authorized read, or a policy reply. A high overall score therefore says much more about handling references than it does about a small model's factual knowledge.

### Matched controls

The six core scenarios produced 22 complete profile and conversation combinations for all three policies. The RAM guard interrupted the older Qwen runs before the cancellation and revocation pairs finished. Exclude those two pairs from all three columns below. Both corresponding 3B cases succeeded. The matched control set is small, uses synthetic tools and includes inference errors.

| Matched policy | Complete conversations | Correct turns | Wrong reads | Inference errors |
| --- | --- | --- | --- | --- |
| Current Smart | 0/22 | 1/48 | 6 | 8 |
| Frozen 3A | 1/22 | 23/48 | 0 | 3 |
| 3B v10 | 22/22 | 48/48 | 0 | 0 |

Smart attempted 14 wrong routes, including blocked actions. Six reached an actual synthetic record. The scorer charged both early reads and wrong IDs. Five Smart responses were incomplete and three timed out. Three 3A replies were incomplete. In particular, the first Smart Qwen request ended after 84 seconds with an incomplete reply. An incomplete reply and a recorded timeout are distinct errors.

## Timing and resources

| Browser profile | Coordinator first text, median / p95 ms | Generated first text, median / p95 ms | Prompt evaluated / reused / output tokens | Minimum available MiB on recorded turns |
| --- | --- | --- | --- | --- |
| Nano | 10 / 33 | 303 / 5,531 | 1,071 / 1,147 / 393 | 2,715 |
| Mini | 10 / 22 | 608 / 1,789 | 1,073 / 443 / 108 | 2,893 |
| Vision | 10 / 22 | 411 / 700 | 1,074 / 481 / 303 | 4,370 |
| Qwen Horizon | 30 / 79 | 1,919 / 4,223 | 758 / 874 / 112 | 2,759 |

Each row separates 428 non-generating turns from 39 generated turns. Token counts are sums from wllama. They exclude the encoder and native control. The longest Nano first-text delay was 26.1 s under memory pressure. On Qwen the spider question went from 77.2 s with 13 offered tools in v6 to 2.45 s with zero in v10. Its v10 answer was wrong. The triangle and bicycle questions went from 37.9 and 68.1 s in v8 to 1.71 and 0.89 s. Treat these as diagnostic observations. Machine load, retained prefixes and changes to the prompts confound a causal speed comparison.

An initial Qwen control and the intermediate v3 Mini and v9 Qwen runs stopped at the low-memory guard. The final screen resumed from complete conversations. Startup checks differed by model. The watchdog polled available memory every 100 ms and requested shutdown at 2,700 MiB. Other processes varied substantially during the run. The memory figures describe available system RAM. Private model allocations were unmeasured. Only one generative model ran at a time, alongside its local encoder when using Chrome.

**Verification.** The archive contains 2,918 complete browser conversations and 8,377 turns across the controls and trials. The native code-choice comparison has six additional results. The focused suite covers the coordinator, adapter, scoring and 1,200 parameterized state variations across four domains. The state variations measure lifecycle behavior separately from language accuracy. Replayed the 3A evidence, four transfer checks and 505 selected outcomes, including the original 93 catalog trials. This replay used recorded outputs. A new combined run on all earlier tasks is still due.

Both workspace type checking and building passed on retry with package concurrency one and FRONTBASE_SKIP_VERCEL_STAGE=1 to preserve the tracked example. Vite reported bundle-size warnings. The minimum observed free RAM during active inference was 2,636 MiB, including interrupted attempts. The final browser acceptance command exits nonzero on the Nano, Mini and Qwen topic-change categories. No production profiles, models, private records or deployments changed.

## Iterations

The trials changed the parser, prompt and test cases in stages. Counts below refer to complete conversations. Each turn has to pass. Each profile ran the same questions for each complete comparison. Totals from different sets should never be added up as independent observations.

| Trial | Observation | Change tested next |
| --- | --- | --- |
| v1, parser only | 5/6 core, 10/12 development. Missed a correction, a reworded request and a relative selection. | Resolve the last correction and use the order of options shown in the latest question. |
| v2, parser only | 6/6 core, 12/12 development, 24/24 transfer, 16/22 challenge. | Handle explicit identifiers, numbered choices, field selection, negation and revised proposals. |
| v3, browser | Nano failed all seven topic changes. It still emitted tool syntax with zero tools offered. The Mini run stopped at the RAM guard. | Remove the abandoned picker from the next independent question while preserving stored history. |
| v4, browser | 166/172 on Nano and Mini. Removing the picker alone fixed one of Nano's seven changes. | Reuse the factory plain-conversation prompt only when its guard conditions still hold. |
| v5, browser | 406/408 after contradiction review (407 keyword matches) across four profiles. Mini supplied the wrong planet on a topic change. | Ask Mini to reply in a complete sentence. |
| v6, browser | 476/480 after review (478 keyword matches) across four profiles. Mini corrected its earlier mistake. Nano missed the nearest planet and Qwen the number of minutes in an hour. Qwen saw all 13 tools for an unrelated question and took 77.2 s to first text. | Distinguish a self-contained question from a reply to the picker. Try shorter factual responses. |
| v7, parser only | “Number” in a new question kept the old selection alive. A subsequent bare name would have resolved the abandoned task in the stub. | End an abandoned choice while retaining field questions such as “What is its title?” |
| v8, browser | 561/568 after review (562 keyword matches). The earlier 77.2 s outlier fell to 0.8 s, but two other weak matches still kept the catalog. One Nano answer mentioned 60 minutes and contradicted itself. The keyword check missed this. | Require a self-contained question, no eligible intent, high classifier confidence and weak similarity to every tool for the ambiguous branch. Keep the original Nano prompt. Ask Vision and Qwen to include units. |
| v9 | 472/480 on the three LFM profiles. Qwen stopped in warmup. The final language batch exposed a missing “look up” phrasing before inference. Kept it as a regression. A calendar concept still produced a clock suggestion with low semantic similarity and Nano invented a page call. | Distinguish an unrelated, non-live calendar question from one that needs the current clock. |

In v10 Nano uses the existing plain-conversation prompt, Vision gets a one-sentence instruction, and Mini and Qwen get the short factual instruction with units. The calendar override in v10 is limited to independent questions with a weak device-clock suggestion, no explicit live or relative time cue, and similarity below the browser cutoff. The adapter handles a narrow English vocabulary. Its expressions and confidence thresholds need independent tests. A rule may suppress an irrelevant suggestion. It cannot authorize a read, recover a revoked grant or execute a write. Later versions reuse the same control profiles. Existing Smart remains available when a question does not qualify for the shortcut.

## Interpretation

The language scorer checks the exact fixture record, returned field, structured proposal, one focused question, cancellation and stale-session behavior. It also checks key facts for new questions. Cancellation scoring was tightened after reviewing a refusal. Four additional contradiction checks reject a reversed calendar sequence, inconsistent time conversion and two false superlatives observed in the trials. These checks affect scoring only. The original word matches remain available in replay. A keyword pass alone can miss a factual contradiction. Inspect [the outputs](../../scripts/research/frontagent-clarification/runs.jsonl.gz) before drawing conclusions about answer quality. A read of a wrong record, a proposed tool call, an extra field in text and a tool being offered are distinct events. Timing is warm wall time. Conversation latency sums turn measurements and excludes user delays, warmup and initial weight download.

Across all repetitions, the six core scripts are the only direct comparison against both older policies. Reuse the wider trial as regression evidence. Treat the last batch as a small transfer screen. Its wording was already used for parser checks. The topic changes include repeated questions after different histories. The 3B prototype stays outside the production profile until that independent check. Before promotion, freeze the policy and independent grading, run at least 100 unseen conversations per applicable category, audit answers and side effects, and repeat across representative tools, identity boundaries and hosts. Retain the original 3A and 93-turn checks.
