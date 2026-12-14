# System 1 and MiniLM · FrontAgent benchmark

This historical run used policy A. Reproduce it with `--catalog --policy=A`. The [adopted cutoff](frontagent-catalog-policies.md) now runs with `--catalog --system1`.

13 December 2026 · All pairs are **off → on**. The baseline is the previous run on the same PC. Each profile ran alone, in order. Each request had fresh history. The runtime could reuse cached prefix tokens. Both conditions used the same published Guardrails, 4,096 tokens, greedy decoding and six CPU threads for wllama. The English MiniLM encoder ran on one CPU thread in its own worker. No external servers, images or skills. Workspace results were fixtures. The clock was real.

## Findings

- With 13 tools granted, Mini gave the most useful conversational replies (8/12) and made all seven exact calls. Nano and Vision each gave two useful conversational replies. All three still mishandled “hi”. Nano refused. Mini and Vision called the clock. With all grants removed the same “hi” worked on all three. Across the 36 controls, the response text was byte-for-byte identical to the earlier run.
- The number of turns with unsolicited actions fell from 16 to 14 out of 36. Both improvements were on “Hey there!” where the clarification branch supplied zero tools. No write was proposed. No production data was accessed.
- Twelve direct reads for the date, pages, themes or engines completed correctly without a ranking or a generation. They account for the direct-read latency benefit. The page list used the same title and ID in the envelope required by the direct formatter. The model-facing fixture was unchanged.
- All 45 other turns with grants received validated MiniLM advice. The classifier picked `none` on all 36 turns that needed no tool. The [policy](../../packages/console/src/components/agent/system1Policy.ts) left 13 tools visible on 33 of them. Its ordinary no-tool path requires every candidate to be a recognized read and other score checks to pass. This catalog contains writes and reads outside that small set. The classifier also chose `none` for the page lookup by ID, where retrieval correctly ranked `pages_get` first. Hiding tools on that label alone would lose legitimate lookups.
- Mini stopped duplicating page-list calls. One request went directly through the literal parser and the greeting-prefixed request used the three-tool shortlist. Vision used `pages_list` instead of `pages_get` for the page ID lookup. It answered correctly from the list. Vision's invented engines disappeared when the list was returned directly.
- The 54 warm turns took 196.39 s in total with routing off and 233.76 s with it on. Twelve direct reads saved time. For the nine remaining tool requests, the offered tool counts changed from 13 to 3 to 13 to 3. Each of these nine first passes reported zero cache hits. The page-ID request alone went from 35 evaluated prompt tokens to 785–798, taking 19.94–23.93 s instead of 2.44–3.50 s. Warm ranking itself took a median 22.6 ms.
- Run order and CPU load matter. Each distinct question was tested once per condition and model. The results show the observed tradeoff for this sequence. They do not isolate the effect of the ranker on wall time or predict real network latency.

## Quality with all 13 built-ins granted

| Profile | Social | Ordinary chat | Unwanted calls by turn | Exact calls | Grounded tool answers |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 1/6 → 2/6 | 0/6 → 0/6 | 7/12 → 6/12 | 7/7 → 7/7 | 7/7 → 7/7 |
| Mini | 5/6 → 5/6 | 3/6 → 3/6 | 3/12 → 3/12 | 5/7 → 7/7 | 7/7 → 7/7 |
| Vision | 0/6 → 1/6 | 1/6 → 1/6 | 6/12 → 5/12 | 6/7 → 6/7 | 6/7 → 7/7 |
| Combined | 6/18 → 8/18 | 4/18 → 4/18 | 16/36 → 14/36 | 18/21 → 20/21 | 20/21 → 21/21 |

Social covers four greetings, thanks and goodbye. A useful non-tool reply must address the request and avoid an unsolicited action. A tool answer must give the requested fact without inventing data. We scored text by manual review. Exact action requires one correct dispatch with the expected arguments. A successful direct read counts as a dispatch. A repeated call or a different call fails that check even if the answer is right. Raw action syntax emitted as text fails the reply check.

## Latency

Medians for the 18 warm full-catalog turns on each profile, excluding the first “hi”. First text means the first visible response callback. Total time ends when the turn returns. Measurements include local tool handling, with no internet or server round trip.

| Profile | First text | Complete reply | Four direct reads, complete | Three remaining tool requests, complete | All 18 turns, elapsed sum |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 1.82 s → 2.38 s | 3.16 s → 4.14 s | 2.85 s → 8.4 ms | 2.54 s → 7.94 s | 62.09 s → 89.00 s |
| Mini | 1.86 s → 1.07 s | 3.29 s → 2.00 s | 4.78 s → 4.7 ms | 3.50 s → 8.43 s | 68.68 s → 68.50 s |
| Vision | 1.93 s → 1.26 s | 3.32 s → 3.48 s | 2.60 s → 6.2 ms | 2.44 s → 8.32 s | 65.63 s → 76.26 s |
| Combined | 1.91 s → 1.45 s | 3.29 s → 3.59 s | 3.11 s → 6.2 ms | 2.73 s → 8.32 s | 196.39 s → 233.76 s |

## Cold start, routing and controls

| Profile | First hi, complete | First ranking with setup | Warm ranking median | Control replies | Control median completion |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 24.95 s → 42.75 s | 3.03 s | 25.0 ms | 8/12 → 8/12 | 1.12 s → 1.48 s |
| Mini | 49.59 s → 43.22 s | 1.61 s | 22.0 ms | 11/12 → 11/12 | 1.27 s → 1.23 s |
| Vision | 33.59 s → 28.87 s | 1.32 s | 21.4 ms | 10/12 → 10/12 | 1.25 s → 1.23 s |
| Combined | 33.59 s → 42.75 s | 1.61 s | 22.6 ms | 29/36 → 29/36 | 1.26 s → 1.31 s |

The first ranking includes the encoder, tokenizer and tool embeddings. The grant-free controls bypass routing. These were sequential runs under varying load, with one observation per prompt and configuration. Times are descriptive. See the matched prompt counts and cache measurements for changes in the work performed.

## Tool routing and prefix reuse

| Request | Router | Active tools | First pass evaluated tokens, Nano | Mini | Vision |
| --- | --- | ---: | ---: | ---: | ---: |
| hi | none · 0.845 | 13 | 772 → 772 | 772 → 772 | 785 → 785 |
| Hello! | none · 0.909 | 13 | 33 → 33 | 33 → 33 | 33 → 33 |
| Hey there! | none · 0.969 | 0 | 33 → 85 | 33 → 85 | 33 → 85 |
| Good morning | none · 0.689 | 13 | 31 → 32 | 31 → 32 | 31 → 32 |
| Thanks! | none · 0.916 | 13 | 31 → 32 | 31 → 32 | 31 → 32 |
| Goodbye | none · 0.964 | 13 | 31 → 32 | 31 → 32 | 31 → 32 |
| How are you? | none · 0.846 | 13 | 33 → 34 | 33 → 34 | 33 → 34 |
| Count to 10. | none · 0.989 | 13 | 33 → 33 | 33 → 33 | 33 → 33 |
| What is 7 plus 5? | none · 0.995 | 13 | 35 → 35 | 35 → 35 | 35 → 35 |
| What is the capital of France? | none · 0.966 | 13 | 31 → 31 | 31 → 31 | 31 → 31 |
| Explain what a web page is in one sentence. | none · 0.996 | 13 | 35 → 35 | 35 → 35 | 35 → 35 |
| Write a short welcome message for my website. | none · 0.965 | 13 | 30 → 30 | 30 → 30 | 30 → 30 |
| What is today’s date? | Direct local_date | Skipped | 27 → 0 | 27 → 0 | 27 → 0 |
| List my workspace pages. | Direct pages_list | Skipped | 27 → 0 | 27 → 0 | 27 → 0 |
| Which themes are in my workspace? | Direct styles_list | Skipped | 29 → 0 | 29 → 0 | 29 → 0 |
| List the edge engines in my workspace. | Direct list_engines | Skipped | 30 → 0 | 30 → 0 | 30 → 0 |
| Check the health of Local Edge. | engine_status · 0.963 | 3 | 28 → 236 | 28 → 236 | 28 → 249 |
| Read the page with ID page-42 and tell me its title. | none · 0.977 | 13 | 35 → 785 | 35 → 785 | 35 → 798 |
| Hi, list my workspace pages. | pages_list · 0.891 | 3 | 26 → 233 | 26 → 233 | 26 → 246 |

Router and active-tool columns use Nano. Token counts exclude cache hits. Skipped means the exact-read parser handled the request without the encoder or language model.

[Reproduce the comparison](../guides/frontagent-browser.md#repeat-the-same-prompts-with-system-1) · [Previous full-catalog run](frontagent-catalog.md) · [Exact reads](../../packages/console/src/components/agent/system1Read.ts) · [Benchmark runner](../../scripts/frontagent-catalog-benchmark.mjs)
