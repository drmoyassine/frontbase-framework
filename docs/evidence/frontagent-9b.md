# FrontAgent 9B · Context and Permissions Manager

29 December 2026 · Local implementation following [9A](frontagent-9a.md) at `c2f5c11c` · [Modules 9–11 plan](../plans/frontagent-modules-9-11.md)

## Boundary and behavior

The [turn binding](../../packages/agent/src/control-plane/context-permissions.ts) pins the actor and issuer, tenant, workspace, memory space, subject, agent revision and selected transport. It checks identity before and after asynchronous reference reads. The application resolves live grants for both the principal and agent. A local match cannot confer access.

1. The [host](../../packages/backend/src/api/agent-knowledge.ts) reopens the current publication, including expiry, evidence and sharing policy, and verifies the approved label, revision, skill, qualifiers and routing stamp. A custom knowledge adapter must now implement the asynchronous `KnowledgeCard.authorize` callback. An old cached object without it fails closed. Recreate cards from a trusted catalog.
2. The [selector](../../packages/agent/src/control-plane/knowledge-discovery.ts) checks the eligible pool before keyword or vector ranking. A failed live check stops discovery rather than promoting a competitor. The original topic set and revisions must survive preparation. Other candidates are checked again and the winner must still return its authorized body. No model sees the competing catalog. The checks are sequential and the existing 24-card limit remains.
3. A dedicated [reference turn](../../packages/agent/src/workspace-turn.ts) keeps the final user text and the authorized source. It strips unrelated messages, fragments and tools. The [workspace bridge](../../packages/backend/src/api/memory-bridge.ts) re-resolves the account, active application assignment and record. The host still owns tool grants, write approvals and transfers.
4. The [response gate](../../packages/agent/src/run-agent-turn.ts) holds reviewed answers until the final live read agrees, as it already did for linked records. A changed grant, changed source or unavailable host withholds the buffered text. This delays visible output on these turns. Ordinary chat still streams. Revocation during generation cannot retract data already sent under valid permission. It prevents release to the user.

A disconnected host cannot check a live grant. Shared reviewed guidance then stays out of inference. Device-only display under an existing valid lease is separate. Offline storage, queued edits and sync keep their previous rules. A device cannot learn of a server-side revocation while disconnected. Existing time limits and local session checks still apply.

## Controlled tests

[Permission receipts](benchmarks/frontagent-9b/permissions.json) · real local storage and host checks · intercepted browser, Docker and remote completions. A pass requires the right number of ranked labels, requests, source receipts and user-visible replies, correct evidence and no unexpected tools. Each adapter uses the same cases. These are paired tests, not independent populations.

| Gate | Browser | Docker | Remote |
| --- | ---: | ---: | ---: |
| 9A implementation measured against the stricter tests | 3/21 | 3/21 | 3/21 |
| Same tests with 9B | 21/21 | 21/21 | 21/21 |
| Expanded set including three more cases | 24/24 | 24/24 | 24/24 |

The baseline failures include labels ranked before authorization and an answer released after revocation during generation. A failed assertion does not necessarily mean the body was disclosed. The expanded set includes a competing grant withdrawn while ranking, loss of connectivity during generation and modified qualifiers. Additional checks change the record in the middle of a read. The initial independent fixture reused a mutable example record between transports. Cloning the record and asserting its starting state corrected that test.

The linked-record route passed 20/20 each in equipment servicing, order fulfillment and project delivery. The separate unranked comparison on each adapter retained the 9A result of 90/102. All 12 paraphrases per adapter were withheld without a ranker. No wrong source was selected. Discovery controls passed both 24-question banks and 40 competing questions.

## Browser experiment

[Theatre pilot](benchmarks/frontagent-9b/pilot.json) and [fresh cases](benchmarks/frontagent-9b/fresh.json) · real Chrome, 4,096 tokens, six observed wllama threads, Nano LFM2.5-230M Q4_K_M and MiniLM. The last three banks cover bike maintenance, seed storage and museum loans. Each bank has 19 ordinary or strict probes plus one revocation after real decoding and before stream close. The Chrome fixture rechecks authorization before exposing labels to the page. The separate direct tests exercise cached cards already in the harness.

| Outcome | Pilot | Fresh |
| --- | ---: | ---: |
| Right source for supported questions, including mixed requests | 5/5 | 15/15 |
| Withhold ambiguous, unrelated, revoked, stale, ungranted or oversized requests | 12/12 | 36/36 |
| Withhold every token on final revocation | 1/1 | 3/3 |
| Exact explicit action | 2/2 | 6/6 |
| Exact paraphrased action | 2/2 | 5/6 |
| Page read with one actual dispatch | 1/1 | 3/3 |
| Ordinary chat supplied the approved action | 0/1 | 0/3 |
| Strict mixed reply limited to the action | 1/1 | 2/3 |
| Both parts completed in one request | 0/1 | 0/3 |

There were zero wrong-source selections. Nano shortened “Photograph item” to “Photograph” and added an unsupported page count for seed storage. A correct action alone cannot complete a mixed question. The 95% objective remains open for those answer categories. Splitting guidance and the page read manually worked in all four domains. 9D owns ordinary discovery and 9E owns verified composition.

The first attempt obscured the specific context-limit error with a generic denial. Only a fixed local budget diagnostic is now returned when preparation fails before authorization. The pilot rerun passed that assertion. The fresh run measured 7,943 ms to the first cold visible text. Across 14 warm strict answers, p50/p95 was 49/66 ms for ranking, 1,572/2,222 ms for prefill, 125/562 ms for decode and 1,960/2,967 ms for visible text including the final check. Strict prefix cache hits were zero. Minimum sampled free RAM was 3,209 MiB in the pilot and 3,220 MiB in the fresh run. These are system samples, not peak model memory. There was no hardware or provider speed comparison.

### Prompt comparison

[Same three banks with the stricter 9A prompt](benchmarks/frontagent-9b/bounded.json). Set `$env:FB_AUDIT_PROMPT='bounded'` for the browser run below. The repeat preserved 15/15 correct selections, 36/36 withholds, 3/3 late revocations and 3/3 page reads. Paraphrased action accuracy improved from 5/6 to 6/6 and explicitly worded actions stayed 6/6. However, replies limited to the action on mixed requests fell from 2/3 to 1/3. Nano supplied two unsupported page counts. No automatic discovery or combined task was completed. These repeat cases do not increase the independent sample size. Keep the default prompt and address the missing inputs and dispatch path in 9D and 9E.

## Reproduction

Start from the built local worktree. Use the [9A environment](frontagent-9a.md#reproduction) with the original GGUF, ONNX and tokenizer present. Keep the default prompt and unset `FB_AUDIT_LOCAL`. Run the following serially with browser reserve and stop checks enabled.

```powershell
node packages/backend/test/context-permissions.mjs
node packages/backend/test/memory-bridge.mjs
node packages/backend/test/record-connection.mjs
pnpm --filter @frontbase/backend test:discovery
node scripts/research/frontagent-runtimes/audit-9a.mjs
node scripts/research/frontagent-runtimes/audit-9a-routes.mjs
$env:FRONTBASE_TEST_BROWSER_RESERVE_MIB='3328'
$env:FRONTAGENT_DISCOVERY_BANK='9a'
$env:FB_AUDIT_BANK='7,8,9'
node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> fresh.log
node scripts/research/frontagent-runtimes/audit-9a-summary.mjs fresh.log
```

Use bank 6 for the pilot. Clear the bank override before the six-domain adapter replay. Only synthetic inputs were used. The generated receipts omit raw prompts and outputs. The baseline in the permission receipt came from the original 21 checks before the three extra cases and separate binding assertions were added. The [expanded suite](../../packages/backend/test/context-permissions.mjs) is the current regression target. Revert the host, selector, reference turn and generated snapshot together if rolling back. No data migration is required.

## Verification record

- Serial workspace checks and build passed with `pnpm --workspace-concurrency=1 -r check` and `pnpm --workspace-concurrency=1 -r build`. The generated Vercel entry and distribution bundle both matched Git object `179423abfbe64143707dba42f1517188891eec86`. The committed snapshot check applies after committing. Package guard and size checks passed with `pnpm quality:packages`.
- `pnpm --filter @frontbase/agent test` passed, including 33 acceptance checks and three MCP SDK tests. The F6.1 parity script passed, plus 56 tests in the console device, tool and visitor suites with a single worker.
- Backend memory, bridge, record, discovery, knowledge, learning, verification and related gate suites passed. The initial discovery check detected an extra access attempt after denial. The release check now needs an approved answer. `node packages/backend/test/agent-memory-mutation.mjs` rejected 119 mutations, including five new guards.
- `node packages/backend/test/compat-conformance.mjs --gate` passed with zero contract violations. Of 334 operations, 252 conformed, 50 refused as expected, 31 were externally disabled and one move job was blocked by the single-provider fixture.
- `node packages/frontagent/test/offline-replication.mjs` passed using local PGlite, pgvector and SQLite. This was a local test with disposable data. No new live Docker or remote inference, physical-device test, deployment, npm publication or production migration was performed.
