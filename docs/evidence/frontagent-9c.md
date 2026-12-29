# FrontAgent 9C · Shared embedding and permission checks

29 December 2026 · Local experiment on `codex/frontagent-9a`, based on [9B](frontagent-9b.md) at `7075dcea`. No deployment, release or default profile change.

## What changed

- [The shared index](../../packages/agent/src/control-plane/embeddings.ts) takes an ordered batch of authorized descriptions and a query. The adapter returns vectors in batch order. The index validates shape, finite values and magnitude, normalizes vectors and calculates cosine scores. Only a complete batch can replace the cached label vectors. A missing encoder reports `unavailable`, malformed output reports `invalid` and a genuine low score remains a measured value. Both missing cases retain the existing exact-match rules with fresh authorization.
- Use one index per trusted host or browser session. The cache holds one pool of up to 24 label vectors in RAM. Hashed keys cover actor and issuer, tenant, workspace, scope, case or audience, agent revision, inference destination, label, topic, published revision, grant stamp, encoder revision and dimensions. The turn binds one query and its vector until the caller drops the turn. New turns always encode the query again. Concurrent use of the same turn is rejected. Separate turns can evict one another's cache entries.
- [Discovery](../../packages/agent/src/control-plane/knowledge-discovery.ts) still validates the complete eligible pool before access to the encoder. The first failure test exposed a stale cache after a thrown permission lookup. The fix clears on lookup failure, denial and changed authorization, and snapshots approved text before asynchronous hashing. Tests also cover a changed encoder or recipient while encoding, stale rivals and revocation before releasing an answer. No change to the 0.45 cutoff, 0.08 margin or required qualifiers. The legacy caller-provided ranker has priority.
- [Browser](../../packages/console/src/components/agent/miniLM.ts) uses the existing private MiniLM WASM worker for explicit eligible guidance. No new download, storage table or network service. A scope change cancels the turn. An unavailable worker allows the guarded fallback. Idle disposal clears the cache.
- [Native CPU adapter](../../packages/agent/src/control-plane/minilm.ts) accepts a host-provided ONNX runtime, tokenizer and pinned assets. It verifies both SHA-256 digests before loading, serializes CPU work and exposes `close()`. Both variants use the same tokenizer files, untruncated 128-token limit, 384 dimensions and normalized pooling. The host can supply `knowledge.embeddings = createEmbeddingIndex(adapter)` to the existing harness. Keep the instance on the trusted host, recheck permissions each turn and call `clear()` on scope changes. Only eligible evidence enters the generation request. Model bindings and embeddings stay on the host.

## Experiment design

Synthetic signed-in profiles were published in temporary SQLite with two competing labels and a superseded revision. Chrome used real LFM2.5-230M Q4_K_M at 4,096 tokens and six observed decoder threads. Its MiniLM worker uses one WASM thread. The two hosted paths ran native MiniLM on Windows with six configured CPU threads in ONNX Runtime Node 1.27.0 and one inter-op thread. Both used a 4K profile and intercepted generation requests with simulated SSE completions. The Docker daemon was unavailable. No container generation, external model calls, hosted timings or deployment claims are supported by this test.

The [initial replay](benchmarks/frontagent-9c/initial-replay.json) covers 9B topics 7–9. The [initial new set](benchmarks/frontagent-9c/initial-fresh.json) covers topics 10–13. After the cache and failure fixes, topics 14–15 were added before evaluating a test-only prompt variant. These are small synthetic banks with repeated question patterns. Their scores describe the measured cases only. Topic and case counts are not independent users.

## Selection and answers

[Native CPU](benchmarks/frontagent-9c/native.json) · [Chrome default](benchmarks/frontagent-9c/default.json) · [Chrome copy trial](benchmarks/frontagent-9c/copy.json)

| Source decision | Chrome | Docker request path | Remote request path |
| --- | ---: | ---: | ---: |
| Explicit label | 18/18 | 30/30 | 30/30 |
| Paraphrase | 18/18 | 30/30 | 30/30 |
| Knowledge side of a mixed request | 9/9 | 15/15 | 15/15 |
| Ambiguous input withheld | 18/18 | 30/30 | 30/30 |
| Unrelated input withheld | 18/18 | 30/30 | 30/30 |
| Revoked, late withdrawal, tenant, destination, superseded, duplicate, disabled skill or insufficient budget | 9/9 each | 15/15 each | 15/15 each |
| All strict decisions | 153/153 | 255/255 | 255/255 |

All 153 matched decisions agreed, including revision and subject selection checks at the harness. The maximum absolute difference between recorded cosine scores was 0.0067. No wrong-source selections, competing answer leaks or unexpected dispatches were observed. In each browser run, nine additional revocations after generation blocked every answer before display. The [9B no-ranker comparison](benchmarks/frontagent-9b/permissions.json) withheld all 12 paraphrases in the original six topics per destination. The native encoder recovered those 12/12 in each hosted path.

| Real Nano response | Default | Copy instruction |
| --- | ---: | ---: |
| Explicit action reproduced | 18/18 | 18/18 |
| Paraphrased action reproduced | 15/18 | 18/18 |
| Separate authorized page read | 9/9 | 9/9 |
| Ordinary chat answered from reviewed guidance | 0/9 | 0/9 |
| Mixed request returned just the action | 3/9 | 1/9 |
| Mixed request completed both tasks | 0/9 | 0/9 |

The action scorer ignores a leading “Action”, a final period and case. All three paraphrase failures had the right evidence in the model input. Nano omitted “item” from “Photograph item”, substituted “Check-in” for “Confirm reservation” and substituted “Send” for “Review invoice”. The diagnostic copy instruction corrected these. Both prompts answered 4/4 paraphrases on topics 14–15, so these holdouts do not establish a general improvement.

Keep the default profile. Mixed questions on the strict path never offered a page tool. The default generated unsupported page details on six of nine mixed questions and the copy trial on eight of nine. The source checks say nothing about the correctness of that extra text. Supplying the requests separately worked in 9/9 pairs per run. The 95% target is met for the measured selection categories. Ordinary discovery belongs to 9D and verified mixed answers to 9E. Keep the exact-copy instruction as a candidate for narrowly scoped extraction only.

## Latency, cache reuse and memory

- All 15 active input hashes on replay topics 7–9 matched 9B. Excluding the first active request, Chrome ranking p50/p95 changed from 49/66 ms in 9B to 17.9/39.9 ms in the final default run. This is a local comparison at different times. The other work on the machine was uncontrolled.
- On the nine-topic default browser run the first strict request took 905 ms to rank and 5,747 ms to first visible answer. On the remaining 44 active requests, p50/p95 in ms was 18/37 ranking, 1,061/1,415 prefill, 86/309 decode and 1,311/1,725 to first visible text. The 9B disclosure gate holds text until final verification. KV cache reuse was 0/0 tokens at p50/p95. Median input increased from 127 to 157 tokens in the copy trial and median time to first visible text increased to 1,563 ms.
- Across 108 default browser ranking calls, 153 label vectors were reused and 162 texts encoded, including 108 queries. A replay of all descriptions without caching would encode 315 texts. With both label vectors cached, ranking p50/p95 was 16.1/20.0 ms. Native CPU load was 230 ms. Native ranking with both labels cached took 2.55/4.88 ms for Docker-bound and 3.02/5.58 ms for remote-bound requests. These exclude generation.
- The [matched lifecycle](../../scripts/research/frontagent-runtimes/lifecycle-9c.mjs) used both real implementations. Starting with a cold index and a loaded encoder, the eight probes requested 2, 1, 0, 1, 2, 3, 1 and 1 vectors respectively. The probes cover the initial query and label, partial fill, reordered candidates within a turn, another turn, label edit, regrant, unavailable overlong text and recovery. The overlong request returned no score and the following browser request needed 621 ms to restart the worker. All three paths passed.
- The lowest sampled free RAM in these final runs was 3,663 MiB with Chrome, 3,996 MiB in the prompt trial and 4,564 MiB on the host. Peak sampled native process RSS was 327 MiB. Browser process-tree peak RSS and operating-system thread scheduling were not measured. No external model service or paid compute was used.

## Reproduce locally

Use the existing workspace with dependencies and built packages, a local Chrome executable and the pinned Nano and MiniLM files from the 9A/9B profile tests. Run one job at a time. The host runner uses the workspace's LiteParse ONNX installation and console tokenizer, with no new dependency. Set `FB_AUDIT_MEDIA` to the local directory containing `model_int8.onnx`, `tokenizer.json` and the existing browser weights. Set `CHROME_EXE` as needed. The native receipt records the encoder and tokenizer hashes in `encoderRevision`. The summary retains the published profile and per-turn input hashes.

```powershell
$env:FB_AUDIT_BANK='0,1,2,3,4,5,7,8,9,10,11,12,13,14,15'
$env:FB_AUDIT_PROMPT=''
$run='scripts/research/frontagent-runtimes'
node "$run/native-9c.mjs" $env:FB_AUDIT_MEDIA *> host.log
if ($LASTEXITCODE) { throw 'Native trial failed' }
$receipt=((Select-String -Path host.log -Pattern '^9C receipt ').Line.Substring(11) | ConvertFrom-Json -AsHashtable)
$profile=((Select-String -Path host.log -Pattern '^\{"revision":2,"digest":').Line | ConvertFrom-Json -AsHashtable)
$receipt.encoderRevision=$receipt.revision
foreach ($k in $profile.Keys) { $receipt[$k]=$profile[$k] }
$receipt | ConvertTo-Json -Depth 10 -Compress | Set-Content -Encoding utf8 native.json

$env:FRONTBASE_TEST_BROWSER_RESERVE_MIB='3328'
$env:FRONTAGENT_DISCOVERY_BANK='9a'
$env:FB_AUDIT_EMBEDDINGS='1'
$env:FB_AUDIT_BANK='7,8,9,10,11,12,13,14,15'
foreach ($mode in 'default','copy') {
    $env:FB_AUDIT_PROMPT=$mode
    node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> "$mode.log"
    if ($LASTEXITCODE) { throw "Browser trial failed for $mode" }
    node "$run/audit-9a-summary.mjs" "$mode.log" | Set-Content -Encoding utf8 "$mode.json"
}
node "$run/compare-9c.mjs" native.json default.json copy.json
```

The comparison also runs on the three saved JSON files without Chrome or models. Follow-up scripts should clear the experiment variables. The logs are local test output. Only measurements and synthetic identifiers are included here.

## Regression and rollback

- `pnpm --workspace-concurrency=1 -r check` and `pnpm --workspace-concurrency=1 -r build` passed. The tracked Vercel entry and generated distribution shared Git blob `273a0f845421d9120e6f0bd6e5a82a020c3fb7ca`. Package checks and size budgets passed with `pnpm quality:packages`. The committed-snapshot gate runs against HEAD after commit.
- `pnpm --filter @frontbase/backend test:discovery` passed, including the legacy and embedding permission paths (24 cases per destination per path), cache lifecycle and two 24/24 discovery banks. The competing guidance suite required 16 correct selections and 24 withholds. Zero wrong sources. Backend memory, bridge, records, knowledge, learning and verification suites passed.
- `node packages/backend/test/agent-memory-mutation.mjs` rejected 124/124 mutations, including five new cache guards. `node packages/backend/test/compat-conformance.mjs --gate` had zero violations in 334 operations, with 252 conformance passes, 50 expected refusals, 31 external features disabled and one fixture limitation.
- Agent acceptance 33/33, MCP SDK 3/3, F6.1 parity, six console suites (107/107) and local offline replication passed. The latter used PGlite, pgvector and SQLite. No physical device, hosted PostgreSQL or live provider qualification in this sprint.
- To roll back, detach the optional host index and close its adapter, restore the 9B browser ranking path and regenerate the matching package artifacts. No database migration, model replacement or change to saved profiles is needed. Keep all 9B permission checks.
