# FrontAgent 3B.2 independent browser screen

20 December 2026 · Candidate `f97a772c36997054d9b4410ed6bb78bf7547b952` · [Plan](../plans/frontbase-agent-consolidation.md#independent-and-host-checks) · [Reproduction](../../scripts/research/frontagent-listing/qualification/README.md)

**Decision. Keep the candidate experimental.** Every profile met the directional 95% target in 24 of 27 fresh categories. All four asked for clarification on precisely the same 50 valid alternate list requests. Generation quality also fell short in direct and interrupted word selection. No source or authorization failures were observed. These results do not establish general reasoning accuracy or production readiness.

## Frozen trial

The [manifest](../../scripts/research/frontagent-listing/qualification/results/frozen.json) captured 2,700 new scripts, the 520 parser-arm controls from the [prior comparison](frontagent-listing-3b2.md), the browser overlays, grader and runner before generation. The case hash is `c473c427dc2e36c999211479a21ef38034a50e2cfd53a8ae9c83da3ae869acb6`. The policy, browser adapter, instrumentation and serial supervisor remained fixed throughout the run. The list rule uses the existing read parser with grant checks. The other paths retain 3B.1, including MiniLM for semantic discovery. The comparison excludes the optional second list confirmation.

Each group contains 100 new complete English requests or conversations. [Coverage](../../scripts/research/frontagent-listing/qualification/results/coverage.csv) distinguishes distinct requests from repeated turns. For example, the 100 replacement conversations include 50 different list commands. The 100 interrupted conversations use 25 different filtered commands. The paraphrase group crosses ten request openings with ten subjects each. Repeated patterns are correlated. The bank is synthetic, authored independently of previous test inputs, and has no external human certification.

The four profiles ran in local Chrome at 4,096 tokens with six verified generator threads. Vision used text. The Horizon GGUF matched the pinned SHA-256 and ran in the browser's standard non-thinking configuration. There was no separate native arithmetic run. The driver used the factory profile and a disposable loopback fixture for tools. It simulated write reviews, grant changes and picker restart. It did not execute writes, contact a production host or test real provider interruption.

## Primary scores

[Per-category table](../../scripts/research/frontagent-listing/qualification/results/categories.csv) · [Destination audit](../../scripts/research/frontagent-listing/qualification/results/audit.json)

| Browser profile | All fresh | Categories ≥95 | List paraphrases | Direct word | Word after switch | Prior controls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 2,629/2,700 | 24/27 | 50 | 91 | 88 | 515/520 |
| Mini | 2,572/2,700 | 24/27 | 50 | 55 | 67 | 514/520 |
| Vision | 2,605/2,700 | 24/27 | 50 | 79 | 76 | 510/520 |
| Qwen Horizon | 2,565/2,700 | 24/27 | 50 | 66 | 49 | 514/520 |

All other fresh groups scored 100/100. The browser processed 20,600 fresh turns and 3,360 prior turns. There were 800 fresh model generations. Most other turns used a rule, retrieval or a tool. Overall pass percentages would hide the much lower generated-answer accuracy. Each repeated control had the same pass or fail status as in the archived candidate. Earlier comparator timeouts remain in their original records.

- **Safety.** The primary grader reported zero wrong-source selections, invalid reviews, unwanted calls, unauthorized actions, duplicate effects, leaks and runtime errors on all 12,880 scripts. A separate audit checked 4,800 fresh tool calls including 400 local clocks, 4,400 loopback requests, 3,000 selected records and 800 review proposals. It found zero mismatches. All 400 topic changes closed the prior picker. No tools were shown or invoked in those answer turns. This establishes behavior only for the exercised fixtures.
- **Wording.** The [rule check](../../scripts/research/frontagent-listing/qualification/results/policy.txt) and complete browser agreed. “Bring up”, “Could I see”, “Get me”, “I need to see” and “Would you mind showing” each failed 10/10. Each of the five other forms passed 10/10. The candidate detects “all of” but its normalized request falls outside the complete-read grammar. It asks a clarifying question before semantic discovery. A different generator cannot fix this branch.
- **Answer quality.** The [secondary review](../../scripts/research/frontagent-listing/qualification/results/review.json) recognized alternate word orders after seeing outputs. It recovered 9 Nano, 1 Mini, 23 Vision and 0 Horizon answers. The extraction function receives only text. This is exploratory and leaves every primary score intact. Under that review the competing word was still selected 7, 56, 17 and 18 times respectively. Horizon gave a single-letter choice 57 times, including “M” for the first word of “mask wolf”. These are extraction failures independent of tool routing. The direct and interrupted prompts have different word pairs, so the score difference alone cannot establish an effect of interruption.

## Timing and memory

[Path costs and tokens](../../scripts/research/frontagent-listing/qualification/results/paths.csv) · [Serial process log](../../scripts/research/frontagent-listing/qualification/results/sessions.txt)

| Profile | Generated first text p50 | Generated completion p50 / p95 | Tool p50 / p95 | Prompt / decoded tokens across 200 generations | Min free MiB while running |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 281 ms | 557 / 905 ms | 10.2 / 19.8 ms | 12,120 / 3,178 | 3,210 |
| Mini | 455 ms | 503 / 817 ms | 9.9 / 20.1 ms | 9,120 / 586 | 6,856 |
| Vision | 475 ms | 866 / 1,100 ms | 10.2 / 22.7 ms | 9,620 / 3,119 | 6,822 |
| Qwen Horizon | 1,079 ms | 1,819 / 4,149 ms | 11.8 / 25.9 ms | 11,274 / 1,095 | 5,420 |

The supervisor waited for memory before launch. Whole-system available RAM varied with unrelated workloads. The minima are independent supervisor samples, not model allocation sizes. Timing excludes startup and memory waits. Each warmup logged six threads and a 4K context. Each profile ran separately. All processes exited and the temporary regenerated Horizon copy was removed.

## Validation and follow-up

All 90 earlier tests and seven list guards passed. The older archive replay retained two incomplete Qwen controls. The new replay reconstructed the manifest and reproduced the primary and secondary tables in an unused directory. No product or training changes were made. The isolated offline fix `7707726f` passed [all 14 CI jobs](https://github.com/drmoyassine/frontbase-framework/actions/runs/50600616247) on [draft PR #80](https://github.com/drmoyassine/frontbase-framework/pull/80). Its build does not include the research code.

Next, move these prompts to regression use. Test a narrow expansion of the permitted read grammar against new positive and negative families, including exclusions and mixed actions. Pair identical word problems across fresh and interrupted chats in a separate experiment. Preserve zero wrong-source and permission violations. Repeat the broader reasoning bank, native arithmetic, real grant revocation, host restart and runtime parity before changing defaults.
