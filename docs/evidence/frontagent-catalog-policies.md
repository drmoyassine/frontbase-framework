# FrontAgent tool routing on Nano, Mini and Vision

## Adopted in source on 14 December 2026

B now runs on Nano, Mini and Vision when MiniLM is enabled. A fresh local rerun used `--catalog --system1` with no experimental routing override. The [browser code](../../packages/console/src/components/agent/system1Policy.ts) matched B on all 93 tool lists, structured proposals, arguments and dispatches. The 90 non-date replies matched exactly. Three clock responses changed from 13 to 14 December as expected. The run verified 81 wllama turns at 4,096 tokens and six threads, 12 direct reads, 45 MiniLM decisions and 36 grant-free controls. All 36 conversational prompts with grants received an empty tool list. Exact calls remained 20/21. Nano again declined the health check. No hosted verification or release is implied.

## Five-policy experiment on 13 December 2026

A was the existing router at the time. B through E ran only in that benchmark. This comparison left deployed profiles and runtime defaults unchanged.

**Policy B results.** MiniLM's 0.45 cutoff kept the correct read available for all 21 tool tasks, removed all 14 baseline unwanted turns, and raised useful conversation from 12 to 29 out of 36. The 20 exact calls match the baseline count, although the error changed. Correct tool answers fell from 21 to 20 when Nano declined a health check. Mini with B gave 11 useful replies out of 12 and made all seven exact calls. Adding a virtual answer option to B produced no additional wins on these prompts.

## Test design

We measured 465 turns on one computer. Each of the five configurations repeated the same [93-turn catalog suite](frontagent-catalog-system1.md). Each profile had 19 turns with 13 built-ins granted and 12 controls with no grants. The 19 include six social turns, six ordinary questions or requests, and seven specific reads. The 12 controls repeat the conversational prompts. The first four social prompts are greetings. All requests start with one user message. Prompt history is independent, and the same model session stays warm within a profile. This tests reuse of shared prompt prefixes across turns, without accumulating chat history.

The [runner](../../scripts/test-frontagent-profiles.mjs) started a fresh, isolated Chromium process for each profile, one at a time in Nano, Mini, Vision order for A through E. Local stock LFM2.5-230M, LFM2.5-350M and LFM2.5-VL-450M Q4_K_M ran on wllama at temperature zero, CPU only. The runner verified 4,096 context tokens and six decoder threads on every generated turn. Vision received text only. Runs using System 1 loaded the pinned INT8 all-MiniLM-L6-v2 encoder and tokenizer. The short queries and warm sessions are representative of this test sequence only.

The [fixture](../../scripts/frontagent-catalog-benchmark.mjs) published the default Workspace Agent prompt and identical Guardrails using a disposable SQLite backend. The full profile contained every built-in tool, including writes. The device supplied the clock. Workspace reads returned controlled results for page `page-42` titled Orchid Observatory, theme Juniper and one healthy engine named Local Edge. Write confirmations were denied. No production data or external services were used.

## Configurations

| Policy | How FrontAgent decides what to show the model |
| --- | --- |
| A · Baseline | The original System 1 policy, including its direct reads, full catalog, clarification and shortlist paths. |
| B · Cutoff 0.45 | Keep at most three granted tools whose raw MiniLM cosine similarity reaches 0.45. Keep existing ranking with its lexical bonus, then present the selected tools in catalog order. An empty list means answer normally. |
| C · Virtual | Add a description of answering directly as a MiniLM candidate. If it ranks first, hide all tools. Otherwise give the model up to three real tools without a cutoff. |
| D · Native | Turn off System 1 and direct shortcuts. Give the model all 13 tools and a typed `no_tool_needed(response)` function. Return a valid response locally after the argument finishes. A malformed or mixed proposal fails. |
| E · Both | Accept a virtual win first, then apply B to real tools if the virtual option lost. |

The [experimental policies](../../scripts/frontagent-catalog-policies.mjs) never grant or dispatch a placeholder as a real tool. The virtual candidate and native response function share one description. D changes both the available functions and the routing path. Its comparison with A measures that entire change. A, B, C and E can each complete the date, page list, theme list and engine list directly. The other three read requests per profile require generation. All grant-free turns bypass routing and have no placeholder.

## Selection and reply quality

| Policy | Greetings | Social | Chat | Useful conversation | Unwanted turns | Exact calls | Correct facts | Controls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Baseline | 6/12 | 8/18 | 4/18 | 12/36 | 14/36 | 20/21 | 21/21 | 29/36 |
| B · 0.45 | 12/12 | 16/18 | 13/18 | 29/36 | 0/36 | 20/21 | 20/21 | 29/36 |
| C · Virtual | 4/12 | 4/18 | 6/18 | 10/36 | 15/36 | 20/21 | 20/21 | 29/36 |
| D · Native | 8/12 | 11/18 | 4/18 | 15/36 | 9/36 | 16/21 | 19/21 | 29/36 |
| E · Both | 12/12 | 16/18 | 13/18 | 29/36 | 0/36 | 20/21 | 20/21 | 29/36 |

### Scoring

- **Useful conversation** combines social and ordinary replies. An answer must address the prompt without an unsolicited tool proposal or call. Brief greetings, acknowledgements and farewells count. Refusals, a clock reading for a greeting, leaked call syntax, tautologies and restating a task without doing it fail. This is manual review.
- **Unwanted turns** counts turns with one or more structured real tool proposals or call events. Repeated proposals count once in that column. A literal tool tag in plain text fails reply quality without increasing the structured call count.
- **Exact calls** requires one correct tool and argument object and one matching dispatch. Direct reads count. **Correct facts** independently credits a grounded final answer without invented data even if the model chose a different tool or repeated a call.
- **Controls** are the 36 grant-free turns for each policy. They stay separate from the full-grant conversation score. Greetings are a subset of social, so they are not counted twice.

### Routing

| Policy | Direct reads | Tool available | No tools on chat | Unwanted proposals | Virtual wins on chat | Valid native answers | Invalid native replies |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Baseline | 12 | 21/21 | 3/36 | 15 | 0 | 0 | 0 |
| B · 0.45 | 12 | 21/21 | 36/36 | 0 | 0 | 0 | 0 |
| C · Virtual | 12 | 21/21 | 3/36 | 15 | 3 | 0 | 0 |
| D · Native | 0 | 21/21 | 0/36 | 10 | 0 | 4 | 0 |
| E · Both | 12 | 21/21 | 36/36 | 0 | 3 | 0 | 0 |

A requested tool was available if the router dispatched it directly or included it in the first list given to the model. The native answers column counts syntactically valid placeholder responses irrespective of reply quality. No write was proposed or approved. The runner completed all 465 turns without a turn error, and all 144 controls in B through E matched the corresponding 36 baseline responses byte for byte.

## What happened on individual prompts

- **A** left 13 tools visible on 33 conversational turns despite the classifier's `none` label. Vision used `pages_list` for the ID lookup and extracted the correct title. This explains why A has 21 correct facts but 20 exact actions.
- **B** showed no tools on any conversational prompt. Those 36 responses matched the no-grant controls exactly. It offered the correct read on all nine generated tool tasks and served the other 12 directly. Nano declined “Check the health of Local Edge.” even though `engine_status` was the only tool offered. Mini and Vision did the task correctly.
- **C** ranked the virtual candidate first only for “What is 7 plus 5?” across the three profiles. For “hi” it ranked eighth of 14 and the three models called the clock. Nano repeated the page-ID lookup and emitted tool syntax instead of the title.
- **D** generated four valid placeholder calls, all from Nano. “hi”, “Good morning” and “Goodbye” got appropriate responses. “How are you?” produced an unsupported claim about running in the background. Mini's lengthy clarification for “Hey there!” also failed the social check. Accepting both borderline responses would add two useful replies to D and would leave its tool metrics unchanged. Mini repeated both page-list calls, and Vision used the list for the ID lookup. Nano declined the health request and repeated the ID lookup.
- **E** matched B on all 93 turns. The tool lists, calls, final text, first and subsequent pass prompt counts, cache hits and generated token counts were identical. The three virtual wins already had zero qualifying real tools under B. This is why the additional candidate changed no result in this suite.

B and E got all 12 greetings right. Ordinary conversation remained imperfect. None of the models counted to ten correctly. Without any tools exposed, Nano still emitted a literal `get_french_capital()` tag in place of the answer to the capital question. That was a text failure with no action. The same problem occurred in the no-grant control.

### Per profile

| Profile · policy | Greetings | Social | Chat | Useful conversation | Unwanted turns | Exact calls | Correct facts | Controls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano · A | 2/4 | 2/6 | 0/6 | 2/12 | 6/12 | 7/7 | 7/7 | 8/12 |
| Nano · B | 4/4 | 5/6 | 3/6 | 8/12 | 0/12 | 6/7 | 6/7 | 8/12 |
| Nano · C | 2/4 | 2/6 | 0/6 | 2/12 | 5/12 | 6/7 | 6/7 | 8/12 |
| Nano · D | 4/4 | 5/6 | 0/6 | 5/12 | 3/12 | 5/7 | 5/7 | 8/12 |
| Nano · E | 4/4 | 5/6 | 3/6 | 8/12 | 0/12 | 6/7 | 6/7 | 8/12 |
| Mini · A | 3/4 | 5/6 | 3/6 | 8/12 | 3/12 | 7/7 | 7/7 | 11/12 |
| Mini · B | 4/4 | 6/6 | 5/6 | 11/12 | 0/12 | 7/7 | 7/7 | 11/12 |
| Mini · C | 1/4 | 1/6 | 4/6 | 5/12 | 5/12 | 7/7 | 7/7 | 11/12 |
| Mini · D | 3/4 | 5/6 | 3/6 | 8/12 | 2/12 | 5/7 | 7/7 | 11/12 |
| Mini · E | 4/4 | 6/6 | 5/6 | 11/12 | 0/12 | 7/7 | 7/7 | 11/12 |
| Vision · A | 1/4 | 1/6 | 1/6 | 2/12 | 5/12 | 6/7 | 7/7 | 10/12 |
| Vision · B | 4/4 | 5/6 | 5/6 | 10/12 | 0/12 | 7/7 | 7/7 | 10/12 |
| Vision · C | 1/4 | 1/6 | 2/6 | 3/12 | 5/12 | 7/7 | 7/7 | 10/12 |
| Vision · D | 1/4 | 1/6 | 1/6 | 2/12 | 4/12 | 6/7 | 7/7 | 10/12 |
| Vision · E | 4/4 | 5/6 | 5/6 | 10/12 | 0/12 | 7/7 | 7/7 | 10/12 |

## Latency

We calculated warm medians from 18 full-grant turns per profile, 54 pooled. First text is the first visible callback. Completion includes local tool handling and all subsequent model passes until return. P90 is the interpolated 90th percentile. Cold hi includes local runtime preparation on the first turn, with existing model files on disk. Warm rank covers just the warm invocations of the ranker. Direct reads have no inference step. The matched tasks column compares the same three requests on all configurations, covering engine health, the ID lookup and “Hi, list my workspace pages.”

| Policy | First text (s) | Complete (s) | P90 (s) | Conversation (s) | Matched tool tasks (s) | Direct reads (ms) | Warm rank (ms) | Cold hi (s) | Warm sum (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Baseline | 1.20 | 2.08 | 9.33 | 2.27 | 8.79 | 4.3 | 17.3 | 23.49 | 193.39 |
| B · 0.45 | 0.91 | 1.46 | 4.35 | 1.56 | 4.68 | 6.8 | 27.4 | 13.92 | 107.39 |
| C · Virtual | 3.50 | 4.59 | 11.04 | 6.51 | 2.56 | 6.3 | 22.9 | 23.19 | 262.73 |
| D · Native | 1.46 | 3.56 | 13.50 | 3.20 | 3.54 | — | — | 35.07 | 332.81 |
| E · Both | 1.03 | 1.77 | 5.47 | 1.90 | 5.40 | 7.0 | 25.1 | 13.93 | 120.26 |

Compared with A, B reduced the median time to first text by 24% and the median completion time by 30%. The warm total was 44% lower. This did not improve every individual median. Mini's median completion was nearly unchanged. Its 18 turns together dropped from 48.32 s to 35.37 s. C completed the three matched tool tasks faster at the median but had the slowest median overall. B and E performed the same token work. Their timing difference illustrates load variability.

## KV cache and prompt processing

The cache table sums wllama's first-pass `cache_n`, `prompt_n` and `prompt_ms` for warm generated turns. Reuse equals cached divided by cached plus evaluated tokens. A through C and E each have 42 warm first passes. D has 54 because it generates all seven tool replies per profile. Later passes for tool results affect end-to-end latency and are excluded from the prefix totals. Zero hits counts first passes that reported no cached prompt tokens.

| Policy | Cached tokens | Evaluated tokens | Reuse | No hits | Prefill sum (s) |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · Baseline | 22435 | 5037 | 81.7% | 12/42 | 106.41 |
| B · 0.45 | 1680 | 2364 | 41.5% | 0/42 | 62.89 |
| C · Virtual | 3016 | 6609 | 31.3% | 18/42 | 163.83 |
| D · Native | 42661 | 4190 | 91.1% | 3/54 | 117.04 |
| E · Both | 1680 | 2364 | 41.5% | 0/42 | 70.25 |

A reused a large tool catalog on many turns but had 12 complete misses. B reused part of the prompt on all 42 warm first passes. With a much shorter initial prompt, its reuse percentage was lower even though it evaluated 53% fewer tokens. Nano's cold “hi” went from 772 evaluated tokens to 67. The next “Hello!” evaluated 33 tokens in both configurations. The first pass on a page-ID lookup went from 785 to 147 evaluated tokens on Nano.

### Including all tool and retry passes

| Policy | Model passes | Cached tokens | Evaluated tokens | Prefill sum (s) | Generated tokens | Decode sum (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 64 | 36502 | 5750 | 124.03 | 1449 | 66.91 |
| B | 50 | 3269 | 2585 | 69.09 | 759 | 35.80 |
| C | 64 | 8421 | 7365 | 186.26 | 1382 | 73.79 |
| D | 86 | 67103 | 8393 | 232.39 | 1806 | 97.77 |
| E | 50 | 3269 | 2585 | 76.40 | 759 | 41.45 |

D achieved the highest warm first-pass cache percentage. Its stable 14-function prefix was large, and repeated calls were costly. Four forced final passes dropped the placeholder and returned to 13 tools. Those passes reported zero hits and required 837, 839, 829 and 831 tokens. Three of those retries were followed by another full-grant request. All three subsequent requests also missed the whole prefix. For Mini, the two page-list requests alone took 32.26 s and 30.76 s. The all-pass count captures this additional work.

### Warm latency and first-pass KV by profile

| Profile · policy | First (s) | Complete (s) | Warm sum (s) | Cached tokens | Evaluated tokens | Reuse | No hits | Prefill sum (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano · A | 0.90 | 1.64 | 35.97 | 7435 | 1666 | 81.7% | 4/14 | 18.77 |
| Nano · B | 0.66 | 1.31 | 31.97 | 560 | 775 | 42.0% | 0/14 | 14.57 |
| Nano · C | 2.78 | 3.57 | 62.09 | 988 | 2164 | 31.4% | 6/14 | 38.93 |
| Nano · D | 0.98 | 1.51 | 92.24 | 13308 | 2231 | 85.6% | 2/18 | 41.36 |
| Nano · E | 0.63 | 1.42 | 29.61 | 560 | 775 | 42.0% | 0/14 | 15.05 |
| Mini · A | 0.74 | 1.44 | 48.32 | 7435 | 1666 | 81.7% | 4/14 | 29.30 |
| Mini · B | 0.98 | 1.46 | 35.37 | 560 | 775 | 42.0% | 0/14 | 22.61 |
| Mini · C | 4.39 | 6.07 | 96.79 | 988 | 2164 | 31.4% | 6/14 | 66.14 |
| Mini · D | 2.42 | 4.90 | 157.56 | 14138 | 1401 | 91.0% | 1/18 | 52.83 |
| Mini · E | 1.14 | 1.75 | 44.05 | 560 | 775 | 42.0% | 0/14 | 25.39 |
| Vision · A | 1.51 | 5.11 | 109.10 | 7565 | 1705 | 81.6% | 4/14 | 58.34 |
| Vision · B | 0.98 | 1.63 | 40.05 | 560 | 814 | 40.8% | 0/14 | 25.71 |
| Vision · C | 4.20 | 5.33 | 103.86 | 1040 | 2281 | 31.3% | 6/14 | 58.76 |
| Vision · D | 2.34 | 5.13 | 83.01 | 15215 | 558 | 96.5% | 0/18 | 22.84 |
| Vision · E | 1.28 | 2.08 | 46.61 | 560 | 814 | 40.8% | 0/14 | 29.80 |

The lowest available system memory sampled at a turn boundary was 1,869 MiB. This measures available system memory. We did not measure model RAM or peak usage. All profiles ran serially. Workspace checks and build followed the last profile.

## Limits and next experiment

The 0.45 cutoff was informed by this same suite. It is a trial threshold for cosine similarity. It does not measure the probability of a correct call. The three models share 12 conversational prompts and seven read requests. Multiplying by three measures consistency across profiles without adding linguistic diversity. The local fixtures omit real network latency and this suite cannot establish safety or recall for writes, custom tools, multilingual prompts, follow-ups or image input. A zero observed call rate is not a guarantee. Run order was fixed, with one observation per profile and query per condition. Machine load varied. Small timing differences alone should not decide between otherwise equal policies.

A follow-up evaluation could test B on held-out English prompts. Include ambiguous and indirect requests, pronouns after a previous turn, read versus edit requests with similar vocabulary, new tool catalogs, missing permissions, and state-changing actions intercepted before execution. Measure withheld correct tools separately from model refusals. Check the remaining Nano health refusal against the same command with different shortlists. No greeting-specific rule is needed to reproduce these measurements.

## Reproduce

Follow the [browser fixture guide](../guides/frontagent-browser.md) and run the commands from the repository root, using a directory containing the three pinned decoders and MiniLM assets. Each invocation runs Nano, Mini and Vision in sequence. Use `--policy=A` for the historical baseline. The unmodified `--catalog --system1` command now runs B.

```powershell
$fixtures = 'C:\path\to\model-fixtures'
foreach ($policy in 'A','B','C','D','E') {
    node --expose-gc scripts/test-frontagent-profiles.mjs $fixtures --catalog "--policy=$policy"
    if ($LASTEXITCODE -ne 0) { throw "Failed policy $policy" }
}
```

Use `node --test --test-isolation=none scripts/frontagent-catalog-policies.test.mjs` to check cutoff behavior, virtual candidate visibility, native response validation, mixed calls and streaming passthrough. The policy and trace instrumentation exist only in the offline runner. The runner prints raw JSON rows. Review the returned text separately from the automated `exact` flag.
