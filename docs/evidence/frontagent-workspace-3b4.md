# 3B.4 · Shared workspace routing and interruption study

Local work on `codex/visitor-proof-evidence` from `27034d55`, 20 December 2026. [Run the tests](../../scripts/research/frontagent-workspace/README.md) · [Scores](../../scripts/research/frontagent-workspace/results.json) · [Generator replies](../../scripts/research/frontagent-workspace/replies.jsonl) · [Product results](../../scripts/research/frontagent-workspace/product.json)

## What changed

The [common router](../../packages/agent/src/control-plane/workspace-routing.ts) handles simple transformations, exact source reads, missing details, competing intents, restricted tools and multi-quantity routing. It calls the [clarification coordinator](../../packages/agent/src/control-plane/clarification.ts) for named, numbered or partial selections, corrections and cancellation. A new independent question releases the old picker. Smart retains MiniLM for browser discovery and the existing provider fallback for requests outside this narrow policy. No greeting filter or automatic server escalation was introduced.

[Browser](../../packages/console/src/components/agent/workspaceDialogue.ts) and [hosted](../../packages/backend/src/api/routes/workspace-harness.ts) entry points use the same policy on the published default workspace prompt with compatible Smart settings. Direct, explicit tool loops, previews, custom prompts, skills, linked evidence, handoffs and restricted offline paths keep their own behavior. The normal profile, tool budget and permission checks still apply. Hosted models without tool support keep their normal path. Scope is Workspace Agent. Visitor chat and external callers without this workspace contract were not converted to a page picker.

- Only the first ten visible rows of an authorized page list can be selected by name or position. Direct ID requests still require an explicit ID and a granted tool. The result ID must match. A page too large for the tool response now yields complete bounded metadata marked as truncated.
- Browser state lives in the chat and clears on edit, regeneration, restore or reset. The hosted [continuation](../../packages/backend/src/api/routes/workspace-continuation.ts) is single use and expires after five minutes. At most eight encrypted entries are held per principal. The handle stays outside the transcript and KV stores ciphertext and a digest. Expired ciphertext is discarded on access or replacement. This is logical expiry, without a background cleanup job.
- A corrected proposal needs a new interactive approval. Changing the user, workspace, published revision or binding invalidates the continuation. Concurrency checks consume a handle at most once. Real identity-provider rotation and live service failover remain untested.

## Results and iterations

The first 2,000-case routing replay found 68/100 missing-detail decisions and 0/100 corrected review sequences. The correction preserved the draft without reusing approval. A separate hosted failure showed that listing pages after an initial request dropped the requested field. The next selection fell through to generation and could overflow 4K. Only an empty, unapproved request can now carry its field across a new list.

The final replay passed all 20 categories at 100/100. This is a regression measurement on known cases. Direct and complex cases check dispatch, not answer accuracy. The 12 earlier listing categories also passed at 100/100 with zero wrong-source calls. The hosted integration also checked eight categories of ten real page sequences, deferred lists on both transports, changed grants, wrong returned IDs, simultaneous submissions, a large layout and one reviewed change to a disposable page. See [host tests](../../scripts/research/frontagent-workspace/integration.mjs) and [HTTP checks](../../packages/backend/test/workspace-agent-profiles.mjs).

### What the generators did

Two small Nano pilots each crossed two prompt styles with both conversation states on eight inputs. In the first, the standard instructions got 7/8 in each state and the brief prompt got 2/8. A more explicit copying instruction reached 5/8 on the second set against 7/8 standard. These pilots are separate from the final comparison.

In the final comparison, the browser ran MiniLM and one wllama profile at a time with 4,096 tokens, six CPU threads, temperature zero, up to 48 output tokens and no prefix reuse. Vision handled text. Qwen Horizon used direct answers. Each profile saw 20 title questions and 20 slash questions in both chat states and under both prompts. The alternate prompt was the prior short-fact instruction for Nano, Mini and Qwen, and the previous one-sentence instruction for Vision. Each interrupted question followed an actual page list and a request for a slug with no selected target. The fresh question went to generation without the old picker text. No tools were offered during word generation.

| Profile | Standard title | Alternate title | Standard slash | Alternate slash |
| --- | ---: | ---: | ---: | ---: |
| Nano | 20/20 | 2/20 | 10/20 | 7/20 |
| Mini | 12/20 | 11/20 | 11/20 | 10/20 |
| Vision | 20/20 | 20/20 | 11/20 | 11/20 |
| Qwen Horizon | 14/20 | 17/20 | 16/20 | 16/20 |

Each cell is the result in **each** chat state. All 320 matched pairs returned identical text. Standard prompts scored 228/320 across states, alternate prompts 188/320. The usual prompt therefore stays in place for general replies. This isolates a wording effect under the new reset behavior. It cannot establish equivalence with arbitrary retained history. In 132/640 trials the model returned the opposing word from the same input. These remain real answer errors even though no other page or tool was selected.

### What the integrated product did

The [bounded word operation](../../packages/agent/src/control-plane/workspace-requests.ts) copies a requested word from an explicit literal or one side of an unambiguous separator. It never interprets a page ID as its text. An [additional generated bank](../../scripts/research/frontagent-workspace/transforms.mjs) tested 100 positions, 100 delimiter cases and 100 unsupported requests that must not use this shortcut. All passed. The unsupported cases check abstention by the shortcut, not correctness of a subsequent generated answer.

| Product profile | Selected slugs | Ordinal titles | Explicit title words | Delimiter words | Median slug read |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 10/10 | 10/10 | 40/40 | 40/40 | 9.2 ms |
| Mini | 10/10 | 10/10 | 40/40 | 40/40 | 10.6 ms |
| Vision | 10/10 | 10/10 | 40/40 | 40/40 | 7.4 ms |
| Stock Qwen | 10/10 | 10/10 | 40/40 | 40/40 | 7.2 ms |

Each product run loaded a real model, streamed a warm-up and verified the active settings. The scored operations completed before generation. The 320 literal checks reuse the forty inputs in two states across four profiles. The 80 reads used actual migrated SQLite data and published tool routes with disposable identities. No wrong-source requests were observed. Timings are local browser-to-fixture latencies. Neither live Docker nor external provider latency was measured.

The Qwen Horizon comparison hit the memory guard at 2,671 MiB available. It resumed after 79 completed generation trials with the same prompt manifest. The final product run used stock Qwen and never loaded Horizon. The temporary copy was removed. Nothing was released or deployed.

## Verification on the research branch

- Serial `pnpm -r check` and `pnpm -r build` passed. The example bundle generated by the build was returned to its verified pre-build contents.
- The console Agent suite passed 326/326 across 32 files with one worker and 30-second test and hook timeouts. Two editor cases exceeded five seconds in the first run. Repository timeouts are unchanged.
- Workspace profiles, model transports and 56 research regressions passed. The earlier 3B.3 phrasing test used its prepared bridge fixture.
- Strict API conformance with behavior, diagnostics and effects passed. Four fixture mutations, five workspace page mutations and 110 memory access mutations were rejected with passing baselines.
- All 11 local npm archives passed the existing size budgets. Backend used 2,481,309 of 2,482,624 compressed bytes. Recheck the 1,315-byte margin after integrating with main.
- No credentials or live providers were used. No production workspace was modified. The local research base and the PR #80 merge differ by 27 and 11 commits respectively. Offline files and documentation overlap.

## Remaining qualification

The 95% per-category target is directional. Keep zero unauthorized disclosures, wrong-source selections, duplicate effects and wrong approvals as blocking requirements. Check fresh, unscripted workspace tasks, real Docker and remote inference, live role changes and settings preserved through a release-branch integration. Carry raw word-selection errors into the next evaluation. Do not infer general reasoning accuracy from a targeted operation.
