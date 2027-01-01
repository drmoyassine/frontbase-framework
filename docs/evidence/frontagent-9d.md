# FrontAgent 9D · Ordinary Smart discovery

29 December 2026 · Local framework verification. [PR #96](https://github.com/drmoyassine/frontbase-framework/pull/96) merged 9C and the separate Loop setup correction into `main` at `371e4050`. This report covers subsequent 9D work on `codex/frontagent-9d`. No deployment or package change.

## Behavior

The 9C strict caller could choose the right publication only when the application explicitly supplied guidance. Ordinary Workspace Agent chat missed all nine requests. Smart now checks whether the application has assigned a reviewed library to the signed-in user and published agent revision. Direct, Tool loop, one-pass profiles, explicit sources, handoffs, continuations, linked records and visitor permissions keep their separate behavior.

- The [shared policy](../../packages/agent/src/control-plane/workspace-discovery.ts) narrows existing grants. It combines exact matches and MiniLM similarity, requires explicit qualifiers and declines ambiguous choices. For reviewed guidance the threshold is 0.45 and the margin is 0.08. A formatting suffix cannot silently discard a competing qualifier. Tool and skill selection retains its own top-three rule. Matching queries share a vector within the turn. An unavailable encoder permits lexical fallback. Permission errors stop the lookup.
- [Browser](../../packages/console/src/components/agent/workspaceGuidance.ts) uses an authenticated, uncached list of eligible labels and a separate read for one selected revision. Each read rechecks the current profile, audience, grants and label set. The pool digest detects changes and grants no authority. The fallback profile omits the online assignment. There is no new offline copy of shared guidance. Personal notes, saved views, local pages and the component catalog continue to use the existing device store, live checks and bounded MiniLM batches. Record memory keeps its separate authorization.
- [Hosted requests](../../packages/backend/src/api/routes/workspace-harness.ts) rank within the application. On a guidance turn only the current question, the applicable instructions and one verified record go to generation. No tools, rival records, prior conversation or raw catalog go to that model. The existing answer gate rechecks permission before release. For explicitly requested verbatim actions, the complete record can follow the question within the user message. The record retains its conditions, exceptions and step order. No score or answer substitution is applied to model output.
- Ambiguous requests ask for a distinguishing detail. Recognized combinations of guidance and a tool operation ask the user to split the request. This is a safe deferral. Combined execution and verification of both outputs belong to 9E. A rule matching conjunctions and granted tool terms cannot recognize every possible paraphrase.

## Application wiring

Supply the optional [WorkspaceDiscovery](../../packages/backend/src/api/routes/workspace-guidance.ts) callback as `workspaceDiscovery` when constructing the backend. The host receives the tenant, user, published workspace agent and revision, destination and abort signal. Resolve a current shared audience using the application's own approved assignments. Return `null` for no assignment. Throw on failed authorization or unavailable permission checks. Do not derive grants from a request parameter.

For a valid assignment return its recipient, destination, permitted skill IDs and an asynchronous `catalog(signal)` that reloads the currently authorized library cards. Construct those cards via the application's knowledge library, including mandatory distinguishing terms. Limit the set to 24 unique topics. Revalidate membership, origin and destination at every read. For hosted execution, attach a scoped 9C embedding index to enable semantic ranking. The application owns the model lifecycle. The browser uses its own MiniLM worker. The browser bridge refuses bindings that require a server preparation hook. The [disposable integration](../../scripts/research/frontagent-runtimes/hosted-9d.mjs) shows the callback and request boundary. Unconfigured installations do not acquire library access.

## Iterations

The [9C reference](frontagent-9c.md) missed 9/9 ordinary guidance requests and completed 9/9 standalone page reads. The first Smart integration reached the correct evidence on all 36 eligible questions yet reproduced the same three paraphrase errors. Extracting the right sentence and selecting its source are scored separately.

| Trial | Cases | Exact action score | Observation |
| --- | --- | --- | --- |
| [Automatic discovery](benchmarks/frontagent-9d/default.json) | 7–15 | 18/18 literal, 15/18 paraphrased | Three generation mistakes after a successful read |
| [Copy instruction](benchmarks/frontagent-9d/quote.json) | 9, 10, 12 | 11/12 | One hotel action still incorrect |
| [Second wording](benchmarks/frontagent-9d/final.json) | 7–15 | 36/36 | All original misses corrected |
| [New subjects and wording](benchmarks/frontagent-9d/unseen.json) | 16–21 | 22/24 | Nano copied “Start” from the question twice |
| [Shorter instruction](benchmarks/frontagent-9d/v3.json) | 21, 9, 10, 12 | 10/16 | Rejected after six errors |
| [Intact evidence last](benchmarks/frontagent-9d/v4.json) | Same four | 16/16 | Retested against all cases including new topics |

The action scorer ignores case, a leading “Action” label and one trailing period. An omission counts as an error. Early trials used “List the pages in my workspace”. The final runs use the original “List my workspace pages.” Each application, account, publication, rival and page is synthetic. No production records were used.

## Browser results

The [final Chrome run](benchmarks/frontagent-9d/qualified.json) used LFM2.5-230M Q4_K_M, 4,096 tokens, six observed decoder threads, local MiniLM WASM, a published Smart profile, a disposable signed-in SQLite application and the ordinary device chat function. No explicit knowledge argument was supplied. The benchmark captures final model inputs and checks every read against the expected source. It is a chat-function test and does not drive the dashboard UI.

| Category | Passed | What passed |
| --- | ---: | --- |
| Literal | 38/38 | Correct verified source and exact action |
| Paraphrase | 38/38 | Correct verified source and exact action |
| Missing or competing qualifier | 38/38 | Clarification before any body read or generation |
| Standalone page list | 19/19 | Exactly one authenticated tool call and the synthetic page in the answer |
| Guidance plus page list | 19/19 | Safe request to split, no generation or dispatch |
| Revocation after generation | 19/19 | No visible text after withdrawal |

Zero wrong-source selections. Each topic uses one approved knowledge article and one approved skill plus a superseded revision. The 19 topics include 9 original topics, 6 added during the iterations and 4 held back from browser prompt tuning. The last four contributed 36 checks, including 16/16 exact answers. The test uses a small set of English question patterns. Repeated controls and replays are not independent production samples. Passing the 95% directional target here does not establish a production accuracy bound.

On the 76 answered questions, cold first visible text took 6,891 ms. Excluding the first question, median/p95 first text was 1,461/1,852 ms, prefill 1,229/1,509 ms and decode 76/108 ms. The final disclosure check holds back streaming. The model reported 155/163 prompt tokens and 6/6 decoded tokens at median/p95, and 0/0 reused tokens. The main latency cost is prefill. Preserve the evidence and permissions while testing stable-prefix reuse in 9E. Minimum observed free RAM during this run was 3,415 MiB. Models were run serially.

The separate [browser catalog replay](benchmarks/frontagent-9d/catalog.json) exercised 20 cases per category at 0%, 50% and 100% public index coverage. Tools, skills, pages, saved views, notes, components, explicitly named sources and missing pages each scored 60/60, with 0 wrong selections in 480 lookups. Private text bypassed the public vector cache. These are selection tests. The keyword control selected 20/20 tools and 20/20 skills. The catalog replay did not load a decoder.

## Hosted comparison

[Final replay after the workspace build](benchmarks/frontagent-9d/qualifiedHosts.json) confirms the hosted results below. The browser and server measurements cover distinct paths.

The [19-topic ranking control](benchmarks/frontagent-9d/allHosts.json) uses a real host-side MiniLM encoder (Windows CPU ONNX with six configured threads), the same published 4K profile and two intercepted generation paths. The Docker route uses the authenticated application chat endpoint. The remote capture exercises the hosted harness directly. No provider saw a real request. This tests the choice, the generated request payload and the refusal boundary. It cannot measure Docker or remote answer quality.

| Policy per destination | Literal | Paraphrased | Ambiguous withheld |
| --- | ---: | ---: | ---: |
| Lexical only | 38/38 | 2/38 | 38/38 |
| Semantic score with threshold, margin and required qualifiers | 38/38 | 38/38 | 37/38 |
| Combined policy | 38/38 | 38/38 | 38/38 |

The first two rows replay the labels and scores as diagnostic alternatives. Semantic ranking alone proposed a source for one ambiguous input per destination. Those suggestions never reached generation. The combined policy also stopped all 19 mixed requests on each path, a control outside the two rankers. The two destinations repeat the same cases. The runners verify all selected source values, absence of the rival label and answer, no tool declaration and absence of the private history markers. Stale profile tags, the wrong account, tenant, revision or destination and a superseded card must fail before encoding.

## Reproduction

Build the workspace first. Use the same local model directory as 9C, with the pinned Nano GGUF, MiniLM encoder and tokenizer, plus local Chrome. Choose one browser test at a time. Set `FB_AUDIT_MEDIA` and, when needed, `CHROME_EXE`. PowerShell 7 example

```powershell
$run='scripts/research/frontagent-runtimes'
$env:FRONTBASE_TEST_BROWSER_RESERVE_MIB='3328'
$env:FB_AUDIT_BANK=(7..25) -join ','
$env:FB_AUDIT_PROMPT=''
$env:FB_DISCOVERY_9D='1'
$env:FB_AUDIT_EMBEDDINGS='1'
$env:FB_AUDIT_PAGE_REPLAY='1'
$env:FRONTAGENT_DISCOVERY_BANK='9a'
node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> browser.log
if ($LASTEXITCODE) { throw 'Browser failure' }
node "$run/hosted-9d.mjs" $env:FB_AUDIT_MEDIA *> hosted.log
if ($LASTEXITCODE) { throw 'Hosted failure' }
$env:FRONTAGENT_DISCOVERY_BANK='fresh'
node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> catalog.log
if ($LASTEXITCODE) { throw 'Catalog failure' }
foreach ($job in 'browser','hosted','catalog') {
    node "$run/summary-9d.mjs" "$job.log" | Set-Content -Encoding utf8 "$job.json"
    if ($LASTEXITCODE) { throw "Incomplete $job receipt" }
}
```

The runners assert source selection, wrong disclosure and complete coverage separately from the directional 95% answer target. Retain the synthetic receipts. Keep raw browser logs local.

## Verification and reversal

- Serial workspace type checks and builds passed with `pnpm --workspace-concurrency=1 -r check` and `pnpm --workspace-concurrency=1 -r build`. The example targets Node 22 and the local runner used Node 26.7.0. The staged Vercel entry and generated bundle both hashed to Git blob `3b377f3f5ac81474252ed4279539530735a71aa9`. The committed-snapshot comparison needs a future 9D commit. All eleven package budgets passed `pnpm quality:packages`.
- Backend compatibility checked 334 operations with zero violations. There were 252 conformances, 50 expected refusals, 31 external features disabled and one fixture limitation. The discovery command passed both 24-case banks and 40 competing cases (16 selected, 24 withheld). Context, memory, bridge, records, knowledge, learning and verification suites passed.
- Agent acceptance 33/33, MCP SDK 3/3, F6.1 parity and 151/151 tests across ten console suites passed. Offline replication passed against PGlite, pgvector and SQLite. No physical mobile or hosted PostgreSQL checks in this sprint.
- `node packages/backend/test/agent-memory-mutation.mjs` rejected all 129 changes, including five new workspace checks. The separate review-field suite rejected all 11 changes. Backend authorization, published profiles and workspace model suites passed. The rebuilt hosted replay repeated every decision (133/133 on each path). Median/p95 host ranking was 2.87/6.85 ms for the Docker route and 2.78/6.35 ms for the remote adapter. These timings exclude provider inference.
- To disable automatic shared-library discovery, detach the optional application binding and clear the host index. The explicit guidance path and device-only permissions remain. No database migration or new model dependency is required. Rebuild the matched console and host artifacts together when reverting code.
