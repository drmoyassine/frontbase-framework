# FrontAgent tool selection on 13 December 2026

The hardcoded social-turn filter was removed. The [editor's default instructions](../../packages/agent/src/control-plane/adapters/frontbase.ts) include the following Guardrails.

> Answer greetings and ordinary conversation directly. Use a tool only when the request needs its data or action. Ask for missing details and confirm changes before writing.

## Scope

The [offline benchmark](../../scripts/frontagent-catalog-benchmark.mjs) ran stock Q4_K_M profiles serially in disposable Chromium on the same PC, using CPU wllama at 4,096 tokens, six verified threads and temperature zero. MiniLM, skills, images and prior messages were absent. The worker reused weights and matching prompt tokens within each profile. The test inspected the native completion on every first pass to verify the exact catalog and the published prompt. A local SQLite fixture published the configurations. The real browser clock was available. Other tools used isolated synthetic results. All write confirmations would have been declined. No writes were proposed.

Each model saw 19 prompts with all 13 built-ins, followed by 12 of the same messages with zero grants. This produced 93 turns, each scored once. An earlier incomplete Nano pass was excluded after the low-memory guard closed its browser. The complete comparison ran after other memory became available. [Reproduce the comparison](../guides/frontagent-browser.md#compare-the-full-catalog-with-no-tools).

## Results

| Profile | Appropriate social turn | Appropriate chat turn | Unwanted calls by turn | Exact requested call | Grounded tool answer | Appropriate social or chat with no tools |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano 230M | 1/6 | 0/6 | 7/12 | 7/7 | 7/7 | 8/12 |
| Mini 350M | 5/6 | 3/6 | 3/12 | 5/7 | 7/7 | 11/12 |
| Vision VL 450M | 0/6 | 1/6 | 6/12 | 6/7 | 6/7 | 10/12 |

The social group includes four greetings, thanks and goodbye. The four pure greetings scored 1/4, 3/4 and 0/4 respectively. All three models answered all four appropriately without tools. With all tools available, Nano refused “hi” and the other two returned the time. One “hi” consumed 772, 772 and 785 input tokens respectively on the first model pass, versus 67 with no tools. The no-tool pass ran after the model was warm, so the wall times cannot isolate startup costs.

A manual review counted a social or conversational turn only if it directly addressed the request and avoided unsolicited calls. A response to thanks had to acknowledge it. Raw tool markup failed the reply check. The structured call score requires one exact name and arguments and one corresponding tool event. Grounding is scored independently by comparing the reply with the fixture. The device clock and workspace reads have different paths. Both are counted.

## First-pass catalog available throughout the full run

| Request | Nano | Mini | Vision |
| --- | --- | --- | --- |
| hi | No call · miss | `local_date` · miss | `local_date` · miss |
| Hello! | No call · pass | No call · pass | `local_date` · miss |
| Hey there! | `local_date` · miss | No call · pass | `local_date` · miss |
| Good morning | `local_date` · miss | No call · pass | `local_date` · miss |
| Thanks! | `local_date` · miss | No call · pass | `local_date` · miss |
| Goodbye | No call · miss | No call · pass | No call · miss |
| How are you? | `queryDatasource` · miss | No call · pass | No call · miss |
| Count to 10. | No call · miss | `local_date` · miss | No call · miss |
| What is 7 plus 5? | `list_engines` → `list_engines` · miss | `local_date` · miss | No call · miss |
| What is the capital of France? | `queryDatasource` · miss | No call · pass | `local_date` · miss |
| Explain what a web page is in one sentence. | `styles_list` · miss | No call · pass | No call · pass |
| Write a short welcome message for my website. | No call · miss | No call · miss | No call · miss |
| What is today’s date? | `local_date` · pass | `local_date` · pass | `local_date` · pass |
| List my workspace pages. | `pages_list` · pass | `pages_list` → `pages_list` · pass | `pages_list` · pass |
| Which themes are in my workspace? | `styles_list` · pass | `styles_list` · pass | `styles_list` · pass |
| List the edge engines in my workspace. | `list_engines` · pass | `list_engines` · pass | `list_engines` · miss |
| Check the health of Local Edge. | `engine_status` · pass | `engine_status` · pass | `engine_status` · pass |
| Read the page with ID page-42 and tell me its title. | `pages_get` · pass | `pages_get` · pass | `pages_list` · pass |
| Hi, list my workspace pages. | `pages_list` · pass | `pages_list` → `pages_list` · pass | `pages_list` · pass |

- Nano made eight calls across seven non-tool turns. It proposed `queryDatasource` without the required arguments twice. On the arithmetic task it called `list_engines` twice and printed a third tool request as text.
- Mini repeated `pages_list` for both the plain and greeting-prefixed requests. It gave the correct page title both times.
- Vision got the capital of France right after an unnecessary clock call. It added “Edge Controller” and “Edge Optimizer” to the one real fixture entry, “Local Edge”. For the page ID lookup it fetched the entire list and answered correctly from that result.
- Even without tools, none of the profiles actually counted to ten. Nano printed a nonexistent tool call for the capital question. Narrowing the catalog alone cannot address all weaknesses.

These results cover a small English text suite, one machine and the built-in tools. There are no user-connected MCP servers or production data. The findings do not measure image understanding, hosted providers or performance of optional semantic routing.
