# FrontAgent F4 · Memory and context

Local verification on 21 December 2026, based on F3 `fa810125`. See the [foundation plan](../plans/frontbase-agent-consolidation.md#foundation-handoff) and [memory design](../plans/frontbase-memory.md). All records, identities and decisions were disposable. No live data, deployments, model changes or automatic promotions.

The FrontAgent maintainers own this checkpoint on `codex/frontagent-foundation-f4`. Candidate fingerprint `e6095f514147b6ba66a9f9b9607a76e6a39b4f8ff4683846c54f7eb5a760c150` pins the seven source and test files below, excluding generated assets. To reproduce it, sort their POSIX paths, hash each file after CRLF to LF normalization with SHA-256, then hash the concatenated UTF-8 lines `<lowercase hex>  <path>\n` with SHA-256.

- [Comparison](../../packages/agent/src/control-plane/learning.ts), [unit cases](../../packages/agent/test-learning.mjs) and [mutation tests](../../packages/backend/test/agent-memory-mutation.mjs)
- [Price matching](../../packages/console/src/components/agent/noteEvidence.ts) and [private index tests](../../packages/console/src/components/agent/privateNoteIndex.test.ts)
- [Discovery driver](../../scripts/frontagent-discovery.mjs) and [paired application outcomes](../../scripts/frontagent-reviewed-transfer.mjs)

## What changed

The [comparison helper](../../packages/agent/src/control-plane/learning.ts) previously accepted a supplied success label even when the accompanying observations disagreed. A 19/20 comparison still produced `review` after five separate mutations. These removed receipts, substituted another trial, broke a link, changed a verdict or introduced harm. All five now return `null`. [Regression tests](../../packages/agent/test-learning.mjs) also check repeated trials, duplicate receipts, time reversal, orphan outcomes and corrections. An authentic correction can reverse a recommendation in either direction.

This check verifies consistency. It cannot authenticate external evidence or discover a correction omitted from the snapshot. The host must still call `LearningRun.read()` under current permissions, verify its own receipts and require human approval. The comparison grants no access and never publishes.

## Context and recovery

- The seeded 4K allocator passed 1,000 scenarios including 200 protected overflows. Working-state checks covered 5,040 event permutations and 13,699 prefixes. The temporal suite covered 3,000 supported reads, 1,000 expiries and 1,000 conflicts.
- A real Nano browser at 4,096 tokens and six threads reduced a 2,941-token prompt to 1,758 with Smart and 302 with Custom. The 60% trigger and 75% input cap held. Protected overflow stopped with zero output. Retry reused 1,754 tokens. The long prefill took 41.08 seconds on this loaded machine. The retry took 145 ms of prefill. These are individual measurements.
- In the 100-exchange working-state replay, a new browser process reopened saved state after exchange 50. **25/25** value checks passed, **0/25** bare responses matched and no wrong values were returned. Labels were retained. This run tested corrections and restart. The separate pressure run tested compaction.
- PGlite to SQLite replication covered a lost acknowledgement followed by an edit, a lost vector acknowledgement, conflict choices, replay, paging and tombstones. A second disposable browser restored 64/64 MiniLM vectors with zero re-encodes, passed 24 online and 24 offline lookups and 12 arrival-order probes, re-encoded one changed note and kept 63 after deletion. Revocation during a read rejected it and locked access.

## Memory accuracy

The first development replay returned 53/56 supported sources and answers. MiniLM ranked the correct records first for two missed costs. The price filter rejected “pottery lessons” for “pottery class” at a cosine score of 0.76728 and “airfare” for “plane ticket” at 0.54508. In both cases the note was excluded before prefill. The [price check](../../packages/console/src/components/agent/noteEvidence.ts) now accepts direct, currency-bearing price statements with these equivalent nouns and the same complete subject. [New checks](../../packages/console/src/components/agent/privateNoteIndex.test.ts) give irrelevant supplies, modifiers and related fees higher scores than the right note. No score threshold or answer label changed.

The five 1,000-note replays began 25% indexed. Each used one Nano browser process at 4K and six threads with the notes-only extraction fixture, English questions and real MiniLM. Literal means the requested value was present on the correct source. It does not assess every word. Bank names are historical. The cases were previously available and do not constitute a new blind evaluation.

| Replay | Exact source | Supported literal | Unsupported withheld | Wrong sources or extra references | Median first visible text |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development | 55/56 | 55/56 | 56/56 | 0 | 646 ms |
| Acceptance | 40/40 | 40/40 | 40/40 | 0 | 655 ms |
| Transfer check | 24/24 | 24/24 | 24/24 | 0 | 699 ms |
| Independent | 24/24 | 24/24 | 24/24 | 0 | 650 ms |
| Blind | 48/48 | 47/48 | 25/25 | 0 | 703 ms |

The conflicting two-hour and six-hour kayak policies resulted in a request for clarification. This remains a miss against the original six-hour label. “10 days” for the microscope remains a miss against “ten days.” Both are included in the denominators. The spare keys, York, airport shuttle and projector returned the expected records and values. Every bank also passed the workspace page and style tool controls.

Two separate 64-note banks passed. With an empty index, 12/12 supported sources and literal answers and 12/12 abstentions were correct. With 16 entries encoded, these scores were 24/24 and 24/24. All seven banks met 95% separately and selected zero wrong or additional sources. A further 24 retrieval queries repeated across four 1,000-note states passed 96/96. Those states were empty, quarter full forwards, quarter full backwards and complete backwards. Repetition does not increase the count of distinct questions.

## Reviewed guidance compared with an earlier policy

[Paired test](../../scripts/frontagent-reviewed-transfer.mjs) using the [browser discovery runner](../../scripts/frontagent-discovery.mjs). Each arm used the same 60 new synthetic records. They came from three domains held out during pilot changes. Each domain used four question patterns, distinct record references, two possible field orders and five records without a preferred value. This is a narrow transfer test, not 60 independent instructions.

A reviewer approved two competing policies in sequence. The old policy prefers the legacy code. The corrected policy prefers a second field and falls back to the legacy value if it is absent. The application requirement was frozen independently of both model output and source selection. An obsolete policy is intentionally wrong whenever both fields are present. The 25% control score measures that policy mismatch.

| Fresh domain | Nano followed old / revised instruction | Old value correct | Revised value correct | Improved / regressed |
| --- | ---: | ---: | ---: | ---: |
| Warehouse collection | 20/20 · 20/20 | 5/20 | 20/20 | 15 / 0 |
| Stage admission | 20/20 · 20/20 | 5/20 | 20/20 | 15 / 0 |
| Document archiving | 20/20 · 20/20 | 5/20 | 20/20 | 15 / 0 |

- The first pilot asked Nano to return three digits. **0/12** revised outputs matched exactly. Some responses contained the right digits with prose or both codes. Shortening the prompt alone still gave 0/12. With an action request, Nano sometimes repeated a topic such as “Print release” or an incomplete verb. No rejected proposal was executed.
- The final pilot withheld record values from inference, requested the full action line and distinguished it from the condition. Both policies have the same syntax. Nano followed 12/12 in each arm. The fresh run was launched once after freezing the prompt. MiniLM and the harness selected the exact approved topic and revision on 120/120 runs. The query names the topic, so this does not establish a causal lift from embeddings. The largest measured prompt was 132 tokens.
- A fixture-only, read-only resolver accepts just the exact reviewed action. It checks fields on that one record and handles nulls. The test separately compares the returned value with an independent key. Each application decision and outcome receipt was replayed, with exactly two receipts left per trial. All three comparisons recommended human review. No promotion occurred.
- This demonstrates a benefit from a specific corrected policy with application verification. The model was neither trained nor given a new production tool. Free-form code extraction remains unreliable. The experiment does not qualify generated explanations, arbitrary procedures or production learning autonomy.

## Isolation and replay

The checks use local fixtures, temporary browser profiles and a loopback-only PostgreSQL 17 cluster with a separate disposable schema per run. `record-fields` exercises SQLite specifically. The other record, episode, intelligence, knowledge, learning, bridge and replication suites distinguish these checks.

| Test | Evidence |
| --- | --- |
| Ownership and sharing | Two permitted agents shared a record. Eleven invalid bindings and six unrelated partitions were rejected or returned no results. Personal data, partial reads and mid-request revocation were checked separately. |
| Corrected episodes | 24/24 exact source matches, 24/24 unsupported abstentions and 24/24 denied access checks on each of two runs, including gaps in event order on replay. |
| Information lifetime | Expired and future decisions, changed permissions, interrupted erasure, multiple cleanup pages, deleted references, superseded drafts and rollback after withdrawal. |
| Model boundary | Intercepted Browser, Docker and remote requests. Three permitted transfers, twelve blocked. Separate checks blocked three conflicts and an erased intelligence source before dispatch. Only the explicitly identified local browser runs used real model inference. |
| Published record profiles | 20/20 exact record bindings each in equipment servicing, fulfillment and project delivery. Caller-supplied IDs, rival records, previous versions and private conversation history stayed out. These check intercepted model inputs. |
| Application outcomes | All three application workflows exercised review, verified outcomes, corrections, revocation and authorized rollback. |

## Qualification boundary

- **Supported in the tested scope** — permission checks, deletion, corrections, context allocation, comparison integrity and offline replay on the local fixtures. Local browser memory checks used MiniLM and Nano. The two-profile browser vector test used SQLite on the host. PostgreSQL 17 passed the separate backend memory, record and sync checks.
- **Experimental** — the narrow English price paraphrases, exact recall fixture and reviewed action transfer. Free-form code generation failed the diagnostic. Do not promote policies on the strength of this fixture.
- **Deferred** — fresh live Docker, remote and visitor inference, physical devices, another PostgreSQL browser replay and hosted CI. No changes to live support claims. F5 should independently score end answers, including literal formatting and unsupported guesses, before F6 and F7.

Local checks passed for serial workspace check and build, package budgets, standalone exports, console pin, Vercel configuration, host and Worker smoke, SDK handoff, agent tests, 65 focused console tests and all 114 memory mutations. The Vercel example handler was regenerated by the workspace build. Contracts and generated clients matched. Security and auth checks passed, including 175/175 tenant isolation operations. Compatibility conformance measured 252/334, with 31 external-disabled, 50 expected refusals and one blocked fixture.

## Reproduction

Run from the repository root with built packages and local test weights. Use one process at a time, with sufficient free memory. `$models` contains `lfm230.gguf`, `mini.onnx` and `mini.tokenizer.json`. The ordinary backend checks default to SQLite. To repeat on PostgreSQL use only a disposable loopback `frontagent_test` database with `FRONTBASE_TEST_POSTGRES_URL`. Clear that variable before running browser generation.

```powershell
pnpm --dir packages/agent test
node packages/frontagent/test/offline-replication.mjs
foreach ($test in 'agent-memory','agent-episodes','agent-intelligence','agent-knowledge','agent-learning','record-connection','record-learning','memory-bridge','offline-sync') {
    node "packages/backend/test/$test.mjs"
    if ($LASTEXITCODE) { throw $test }
}
node packages/backend/test/agent-memory-mutation.mjs
$env:FRONTBASE_TEST_POSTGRES_URL = ''
$env:FB_SYNC_SIZE = '64'
$env:FB_SYNC_CHALLENGE = '1'
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --memory-notes --note-policy=scale-sync
node scripts/frontagent-context-4k.mjs $models
node scripts/frontagent-context-4k.mjs $models --continuity --modes=B --focus --workspace --gate --holdout
```

For lesson transfer, run `node --expose-gc scripts/frontagent-context-4k.mjs $models --discover --reviewed-transfer --pilot`. Use `--fresh` in place of `--pilot` for the held-out domains. The optional `--raw-codes` diagnostic asks Nano to perform the lookup itself and deliberately retains the same exact-code gate. A missed gate exits nonzero.

The memory regression uses the [1.1d local replay](frontagent-memory.md#sprint-11d) with 1,000 notes and 25% initial coverage.

```powershell
$env:FB_SIZES = '1000'
$env:FB_FILL = '25'
foreach ($set in 'transferCheck','acceptance','dev','independent','blind') {
    $env:FB_QUALITY = $set
    $env:FB_QUALITY_ORDER = if ($set -eq 'acceptance') { 'forward' } else { 'reverse' }
    node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --memory-notes --note-policy=scale-partial --memory-nano | Set-Content -Encoding utf8 "$set.log"
    if ($LASTEXITCODE) { throw $set }
    node scripts/report-frontagent-memory-evidence.mjs --require-95 "$set.log"
    if ($LASTEXITCODE) { throw $set }
}
```

For the two small sets, run `validation` and `holdout` with `FB_SIZES=64` and `FB_QUALITY_ORDER=forward`, setting `FB_FILL` to 25 and 0 respectively. For the repeated coverage check, set `FB_SIZES=1000`, `FB_QUALITY=focus`, `FB_SWEEP=1` and omit `--memory-nano`. Use a new shell before running other checks.
