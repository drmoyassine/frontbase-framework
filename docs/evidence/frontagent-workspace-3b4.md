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

## Live checks at `12dc2e7e`

[PR #81](https://github.com/drmoyassine/frontbase-framework/pull/81) reconciled the 3B.4 changes with recovery, record localization and the other main-branch work. [All 13 PR checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/50625508390) and the [post-merge contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/50626829800) passed. The Git trees of the CI head `4bb2bff9` and merge `12dc2e7e` were identical.

### Production surfaces

| Target | Revision evidence | Checks |
| --- | --- | --- |
| Study in USA | Worker `1c224cb4-24fb-43c1-bfe3-63e49bc54580` | 23 bindings preserved. Published page and workspace shell passed. |
| Frontbase Cloud | Worker `2b04e89f-1e8d-45e1-8e4e-7e19bcdf45bd` | 17 bindings preserved. Root redirect and both admin shells passed. |
| VPS | EasyPanel pulled the #81 merge from main | Six healthy services including FrontAgent. |

Both Workers used the CI Worker (SHA-256 `7e719b98cfe3c8383f9069750120ae4a6fb361bd1347c33c9189326209fdad1a`). The additional cloud console was built from that tree. Each Worker passed zero-traffic checks before promotion and live checks afterward. All three sites served matching workspace JavaScript and offline manifest bytes, reported setup complete and returned HTTP 401 for anonymous workspace chat.

### Live providers in isolated workspaces

The [SQLite fixture](../../scripts/research/frontagent-workspace/workspace.mjs) used production migrations, 20 synthetic pages (seed 6), the published default prompt, actual page routes and a test principal. The chat endpoint received `harness: true`, the local-edge binding identifier and the current provider model. All 75 compiled agent and workspace-route JavaScript files matched the CI archive after line-ending normalization. Authentication on the three production dashboards remains a separate boundary. No private production records or profiles were used.

The local Docker test used stock Qwen3.5-0.8B Q4_K_M on llama-server, 4,096 tokens, six threads, a 2,304 MiB container limit and a read-only model mount. The remote test used the live Workers AI binding with `@cf/google/gemma-4-26b-a4b-it`. Runs were serial. No service was provisioned on the VPS for this test.

Each binding passed the same ten routing and continuation checks with **zero model calls**. List pages, request a slug, reject a different owner, accept the original owner's option 1 (`reed-ledger`), reject replay, request another slug, reject after a role change, extract the second word of “Ink Cedar Linen” (`Cedar`), request a slug without a list and reject the continuation after reducing the profile to `pages_list`. All four rejected requests per binding returned 409. No wrong-source selection was observed.

The three remaining requests reached each real provider. The table lists streamed text deltas and elapsed time through the final event. It describes one run per provider, with the Docker copy retry shown. Timing includes transport and orchestration.

| Prompt | Docker Qwen | Workers AI Gemma |
| --- | --- | --- |
| Repeat only “Blue Lantern Silver River” | 18 deltas, 3.92 s. Added a preamble. On the initial attempt it refused and invented a franchise explanation. | 5 deltas, 1.41 s. Returned the four words with a period. |
| Explain a URL slug and its location | 30 deltas, 2.70 s. Incorrectly located it in the page title. | 32 deltas, 1.62 s. Located it in the URL. |
| Write a heading containing “workshops” | 16 deltas, 2.11 s. Used singular “Workshop” in the heading. | 4 deltas, 0.82 s. Returned “Weekly Workshops”. |

Transport, authorization and answer quality have separate outcomes. A simple substring check would have accepted the incorrect Qwen explanation and the plural in the introductory text. Inspect the answer itself when evaluating short formatting tasks. This sample does not establish a per-category accuracy rate.

## Remaining qualification

The 95% per-category target is directional. Keep zero unauthorized disclosures, wrong-source selections, duplicate effects and wrong approvals as blocking requirements. Expand the natural-language bank, test actual account revocation and session recovery through signed-in clients, and retain the raw generation errors. Do not infer general reasoning accuracy from a targeted operation.
