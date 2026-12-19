# Frontbase Memory experiments

### Sprint 1.1a · 16 December 2026

**Decision. Keep the default browser policy.** The candidate improved direct and admissions matches. It missed every paraphrase in the second domain and increased retrieval time. The new policy stays available only to experiments. The next change should measure indexed retrieval and abstention separately before tuning a new cutoff.

### Paired results

| Metric | Current policy | Candidate |
| --- | ---: | ---: |
| Direct matches, both domains | 30/32 | 32/32 |
| Admissions paraphrases, targets first | 2/10 | 5/10 |
| Admissions paraphrases, targets last | 0/10 | 5/10 |
| Other domain paraphrases, targets first | 1/6 | 0/6 |
| Other domain paraphrases, targets last | 0/6 | 0/6 |
| Any note returned for unanswerable questions, lower is better | 9/32 | 8/32 |
| Warm median retrieval | 566.5 ms | 705 ms |
| Warm p95 retrieval | 4,522 ms | 5,878 ms |

Each policy ran 96 lookups in disposable Chromium using the local single-thread MiniLM worker, real PGlite and a simulated sync service. Each of two banks contains 64 notes. The second bank covers workplace and technical questions. The same 48 distinct questions ran twice with target notes first and last. The negatives are related questions without a direct answer. A returned note measures possible unnecessary context, not a wrong generated answer. Success requires the intended note among the two returned by automatic discovery.

The baseline used 24 notes and 0.45. The candidate removed generated numbering from lexical and semantic matching, scored up to 64 notes in spare batch capacity and applied 0.52 only to automatic note matches. Competing private sources still reserve up to 24 slots each in a single batch of 80. No private vector persistence was added. The two browser runs tested combined configurations before the candidate was put behind a benchmark option. They cannot attribute changes to individual factors. Use the intermediate variants below for that comparison.

Each policy was timed once on the same machine, serially, without builds running. The timer includes local reads, ranking and revalidation and excludes model startup, generation and initial data creation. Some reads were slow, especially after writes to the second bank. Collect multiple randomized runs and isolate database, encoder and revalidation time before drawing causal speed conclusions. A fixed 64-note scan does not solve large-catalog selection.

### Why did the second domain fail?

In a separate Node diagnostic, the same MiniLM ranker compared only the six workplace notes, using their text without generated labels or distractors. All six paraphrases ranked the right note first. Their top scores ranged from 0.382 to 0.485, below the experimental 0.52 cutoff. Two unanswerable questions scored over 0.60. For instance, “Database snapshots are archived in Dublin” scored 0.399 for “Where do I keep backups?” and 0.610 for “How long do we retain database snapshots?” The location answers only the first question.

This small control isolates a limitation of absolute similarity. It does not reproduce the 64-note browser ranking. Sprint 1.1b should measure whether a useful note entered the candidate set, whether it survived selection, and whether the agent used it correctly or asked for missing information. Recheck those decisions with fresh unseen questions. Keep tool routing thresholds independent.

### Reproduction

Build the workspace first. Supply the directory containing the pinned mini.onnx and mini.tokenizer.json assets. Run from the repository root. No decoder download is needed for the note suite.

```sh
node --expose-gc scripts/test-frontagent-profiles.mjs <models> --catalog --system1 --memory-notes
node --expose-gc scripts/test-frontagent-profiles.mjs <models> --catalog --system1 --memory-notes --note-policy=content
node --expose-gc scripts/test-frontagent-profiles.mjs <models> --catalog --system1 --memory-notes --note-policy=coverage
node --expose-gc scripts/test-frontagent-profiles.mjs <models> --catalog --system1 --memory-notes --note-policy=candidate
node scripts/test-frontagent-memory-history.mjs
```

The four steps change the input text, then the candidate count, then the threshold. The command prints per-case NOTE_RESULTS. Do not count missing encoder results as abstentions. Run the decoder separately with the existing [profile harness](frontagent-studio.md#module-1-discovery).

### Short-context control

A deterministic 100-exchange replay uses the built text compactor with a 4,096-token configuration and 1,024 reserved. The current implementation estimates text cost in bytes. No generation is involved. The original transcript stays intact.

| Completed exchanges | Goal | Case ID | Corrected budget |
| ---: | --- | --- | --- |
| 5 | Present | Present | Not stated yet |
| 25 | Missing | Missing | Not stated yet |
| 50 | Missing | Missing | Present |
| 75 | Missing | Missing | Missing |
| 100 | Missing | Missing | Missing |

Sprint 2C must restore all applicable evidence across these checkpoints and after a restart. The optional `--require-continuity` flag makes missing evidence a failure. It is expected to fail with today's compactor. The [sprint plan](../plans/frontbase-agent-consolidation.md#memory-sprints) also requires a separate real-model test of correct use.

### Local verification

The default browser policy ran separately with real Nano generation, MiniLM, PGlite, synthetic workspace data and simulated sync. Reproduce with `node --expose-gc scripts/test-frontagent-profiles.mjs <models> --catalog --system1 --discovery nano`. All 27 cases that invoked the decoder reported a 4,096-token window and six threads. Four other cases completed without generation.

- Across 31 cases the default matched 6 of 7 requested tool calls and attempted no unwanted calls on 12 social and chat turns. All 12 controls passed. The Local Edge health check missed its tool. The earlier baseline had the same totals.
- The 14 warm generated turns with the catalog enabled had a median 2.06 seconds to first text, 237 ms first-pass prefill and 60.9 tokens per second first-pass decode. Minimum observed free system memory was 4,171 MiB. Process memory was not measured.
- Notes, saved pages, saved views, components and a skill were found. Revoked and forgotten entries returned no matches. This run checks existing discovery behavior. Testing the candidate with generated answers remains open.
- Workspace checks and build ran serially. The final console type check, console staging and artifact validation, 11 package size checks, 251 tests in 30 files, and PGlite/pgvector to SQLite offline replication passed. Node 26.7.0 produced an engine warning for the Cloudflare example targeting Node 22. No live deployment, cross-device run or hosted inference was part of this sprint.

### Sprint 1.1b · 16 December 2026

**Decision. Retain the index and selection experiments for further trials. Keep the existing browser defaults.** The candidate found more paraphrases and had lower median latency on the scaling suite. It still injected irrelevant notes on six of eight unanswerable questions in a new set with related records. Nano also sometimes ignored correct notes. Do not promote the rules, change tool routing or enable private vector synchronization based on this run.

#### What changed

The experimental [note index](../../packages/console/src/components/agent/privateNoteIndex.ts) uses a WeakMap per open store. It retains content digests tied to the encoder and tokenizer and up to 1,024 normalized 384-dimensional vectors. It never writes private vectors into the public catalog table. Raw vector storage for 1,000 notes is 1.46 MiB, excluding keys, temporary allocations and model memory. A turn encodes up to 16 missing notes. Explicit preparation fills the remainder in batches. Preparation is not scheduled on normal chat. An empty store, changed text, removed entries, page exit and scope revocation invalidate reuse. Each lookup still reads the current authorized note list, removes stale vectors and checks the selected text again before returning it.

The query combines up to eight nearest and eight lexical candidates, including explicit record codes. The hybrid selector uses similarity, the gap between neighbors, English evidence checks and a maximum of two references. It falls back to lexical retrieval if the encoder cannot advise. The English checks are heuristics. A number alone does not establish price and the presence of a case number does not prove the note contains its status. The current model prompt can only see the first 120 characters of a note.

#### Development checks at 24 notes

| Configuration | Direct / 20 | Paraphrase / 20 | Unwanted / 20 ↓ | Median ms |
| --- | ---: | ---: | ---: | ---: |
| Current | 19 | 5 | 7 | 510.3 |
| Content index, 0.45 | 20 | 11 | 13 | 369.1 |
| Index with margin and field checks, first pass | 19 | 14 | 8 | 362.5 |
| Revised field checks | 20 | 15 | 3 | 367.7 |

Early runs stopped at 24. Two fixture assumptions were corrected. A related record could occupy the second slot without duplicating content. An edited note could rank below another note for the old generic query. The checks now count only the duplicate pair, verify vector reuse and query the edited value before and after deletion. The revised hybrid run required at least 19 direct hits and 10 paraphrases, no more than seven unwanted retrievals, no re-encoding on warm turns and passing mutation checks before scaling. These are development checks, not production acceptance criteria.

#### Paired scale results

| Notes | Policy | Target in pool / 40 | Direct / 20 | Paraphrase / 20 | Unwanted / 20 ↓ | Median / p95 ms | First text ms | Browser MiB |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | Current | 40 | 19 | 5 | 7 | 510 / 682 | 1,031 | 1,447 |
| 24 | Hybrid | 40 | 20 | 15 | 3 | 368 / 504 | 860 | 1,408 |
| 64 | Current | 23 | 19 | 2 | 8 | 494 / 614 | 935 | 1,426 |
| 64 | Hybrid | 40 | 20 | 15 | 3 | 369 / 525 | 756 | 1,409 |
| 1,000 | Current | 23 | 19 | 2 | 7 | 501 / 777 | 1,072 | 1,439 |
| 1,000 | Hybrid | 40 | 20 | 15 | 3 | 414 / 723 | 813 | 1,450 |

The same 60 questions ran against each size, once per policy. Twenty targets sorted after unrelated inventory notes. The larger banks increase scan cost and order pressure without adding difficult semantic neighbors. The current pool is the preselected batch of up to 24. The hybrid pool is the union after scoring indexed content. A hit requires the target among the final two notes. Unwanted counts any note returned when the requested information is absent.

Local disposable Chromium ran PGlite with encrypted synthetic records and a simulated sync service. A single MiniLM worker ran serially with Nano as the only decoder, at 4,096 tokens and six compute threads. Retrieval excludes initialization and preparation. First text is the median of six warm Nano prompts after a greeting, including retrieval. The default puts references last and the full candidate puts them first, so first text changes include both effects. The test profile had no tools. The RAM column measures Windows private committed bytes for the disposable browser process tree after generation, not peak RSS. Minimum observed free system memory was 3,707 MiB across the two scale runs. There was a 1,500 MiB abort threshold. No repeated-run speed or RAM advantage is established.

#### Cold index and incremental preparation

The initial sweep grew the bank in place. Growing from 64 to 1,000 encoded 16 additional notes on the first turn and took another 32.94 seconds for 920 notes across 58 repeated lookups. The subsequent preparation change uses one authorized snapshot for all batches. In the following separate check MiniLM was warm, the index was empty at each size and Nano was unloaded.

| Notes | Current first lookup ms | Hybrid first lookup ms | Additional vectors | One-snapshot preparation ms | Hybrid lookup after preparation ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 975 | 708 | 8 | 335 | 377 |
| 64 | 421 | 312 | 48 | 661 | 554 |
| 1,000 | 625 | 426 | 984 | 6,674 | 436 |

Both policies missed “Where do I keep backups?” on every first lookup. After preparation the hybrid returned the correct location in all three cases. Each cell here is one probe. The two preparation runs have different starting states. Preparation time must be accounted for even when taken off the reply path. The full warm sweep preceded the preparation refactor. The cold probe and focused tests cover the refactored path.

#### Separate challenge and actual replies

A new 24-record bank paired eight targets with 16 related records, including similar case codes, different vehicle colors and related events. Both policies returned 8/8 direct and 7/8 paraphrased targets. Unwanted context fell from 8/8 to 6/8. For instance, the blue shuttle interval was retrieved as fare evidence. The candidate also treated the owner of ZX-301 as evidence of status. This set must now be treated as development data.

Holding hybrid retrieval fixed, score a reply when it actually states the expected fact. An initial disclaimer followed by the correct answer counts. Raw tool syntax and refusals do not count. These are manually checked single runs with fixed prompt order.

| Placement | Eight new paraphrases | Four development questions |
| --- | ---: | ---: |
| Notes after question | 2/8 | 0/4 |
| Notes before question | 5/8 | 2/4 |
| Notes before with extra system guidance | 3/8 | 1/4 |

The extra guidance elicited two raw tool-like strings on the budget questions. No action was executed. Even with notes first, Nano missed the backup location and the annual spending limit. Prioritize separating a requested attribute from a related topic and verifying that a small decoder uses valid evidence. Do another unseen evaluation before adopting a default. The full list read and final recheck also dominate many warm lookups. Optimize those without dropping revalidation.

#### Reproduce 1.1b

Build first. Use the same local fixture directory as the profile suite with mini.onnx, mini.tokenizer.json and lfm230.gguf. Run the commands one at a time from the repository root in PowerShell. The first script builds the isolated fixture before launching the browser. Use a fresh process per policy. The Windows process sample is skipped on other platforms.

```powershell
$fixture = '<models>'
$run = @('--expose-gc','scripts/test-frontagent-profiles.mjs',$fixture,'--catalog','--system1','--memory-notes')
node @run --note-policy=scale-baseline --memory-nano
$env:FRONTBASE_MEMORY_SMOKE = '1'
$env:FRONTBASE_NOTES_FIRST = '1'
node @run --note-policy=scale-index --memory-nano
node @run --note-policy=scale-hybrid --memory-nano
Remove-Item Env:FRONTBASE_MEMORY_SMOKE
node @run --note-policy=scale-hybrid --memory-nano
Remove-Item Env:FRONTBASE_NOTES_FIRST
node @run --note-policy=scale-validate --memory-nano
node @run --note-policy=scale-cold
```

The 24-note smoke flag limits development sweeps. The validation and cold modes use fixed sets. SCALE, PROBE and COLD lines contain per-case results. Only synthetic inputs belong in these logs.

#### Verification

Serial workspace checks and build passed, along with console staging and pin validation, all 11 archive size checks, 259 tests in 31 files, PGlite/pgvector to SQLite replication, and the local host smoke suite. The 34 focused tests are included in the broader count. Unit tests cover separate store instances, cancellation, invalidation during encoding, deletions, edits, duplicate vectors, the batch and retention limits, literal IDs and lexical fallback. No production identities or credentialed deployments were used. The 100-exchange diagnostic still loses the goal and case ID by exchange 25. Durable task continuity remains in 2C.

### Sprint 1.1b follow-up

**Decision. Keep the browser defaults and defer 1.1c.** First lookup improved substantially on sparse synthetic records. A prepared index can still hide a correct answer and Nano can miss a fact even when it is the only note in the prompt. Synchronizing vectors would replicate the index without addressing either problem.

#### Design

- Compare against the last **experimental hybrid** in 1.1b. The earlier section separately measured the deployed baseline. No change to the deployed selector, tool catalog, note storage, sync or permission model.
- Use five new English banks of eight supported and eight unsupported questions each. Each bank starts with eight target notes, eight related competitors and eight other notes. Only the sparse bank grows to 64 and 1,000 by adding inventory descriptions. The 1,000 notes do not represent 1,000 independent questions or 1,000 equally competitive records.
- Run one disposable local Chromium fixture at a time, with real MiniLM, real PGlite and simulated sync. Drop the note index before each **cold** supported question. MiniLM is already loaded. Encode at most 16 new notes per lookup. For **warm** retrieval, clear once, explicitly prepare every eligible note and require zero new note encodings. Score the intended key in the top two. It ranked first on every successful supported lookup. For unsupported questions, score withholding all references, independently of what the decoder says.
- Test actual replies at 24 notes with LFM2.5-230M Q4_K_M, wllama, six verified threads, 4,096 tokens, no prior messages and no enabled tools. Run two separate full-catalog controls for pages and styles after each generation configuration. No decoder ran in the 64/1,000 sweeps. These runs measure text recall in a workspace fixture, not task completion on live data.
- Review the reply for the expected fact. A refusal, wrong field or raw tool syntax is a miss. Review unsupported answers for invented specifics or false attribution. A generic disclaimer can avoid a false claim and still be unhelpful. The log reporter checks literal matches, tool isolation and lost hits, leaving interpretation to the reviewer.

#### Short iterations

1. **Pilot.** Previous hybrid retrieval found 8/8, but Nano got 7/8 and borrowed a day ferry's $14 fare for both a night ferry and a theater. Check the requested field within the visible 120-character excerpt, prefer coverage of the same subject, and break cold lexical ties with field cues. For note-only prompts quote one excerpt as untrusted data before the question. Both brief and extraction wording yielded 8/8 supported answers. Only the eight answerable questions went through Nano in the revised pilot.
2. **Separate check.** Compare the previous policy and prompt together with the revised pair. Correct answers increased from 5 to 7. Unsupported factual claims fell from three to one. The old prompt also produced one irrelevant date and a raw tool string without execution. The miss shared by both was “How do I get to work?” versus “My usual commute is by tram.” The revised policy still assigned the expense reviewer to invoices.
3. **Role transfer.** Hold brief prompting fixed and require the role and subject in one affirmative sentence for attribution. This blocked two false assignments (customer orders and the yellow scooter), while retaining all four supported names. Replaying the check bank no longer supplied an invoice reviewer. This is a regression check on seen questions. Nano declined to give the clinic closing time despite receiving the correct time. The word “rent” also caused a duration question to be classified as monetary.
4. **Mixed questions.** Give the question form priority over money words. All eight targets reached the model, including the kayak duration. Brief prompting still missed the payment desk and fee deadline. The selector also admitted desk D8 and an included quantity as prices. The final replay required an explicit monetary cue or an amount immediately tied to a price label. It asked Nano to answer using only the quoted fact. All eight supported excerpts stayed the same and all eight answers were correct. No unsupported question received a note or an invented price, but the reply about badge cost gave a generic definition. Median first text on the eight supported questions was 2,200 ms for hybrid, 1,976 ms for brief and 2,164 ms on the replay. Total context on those eight extraction turns ranged from 101 to 116 tokens, including reused tokens and generated text. This set is now development data.

| Bank and configuration | Cold hits | Warm hits | Withheld when unsupported | Correct replies when supported |
| --- | ---: | ---: | ---: | ---: |
| Pilot, hybrid | 8 | 8 | 4 | 7 |
| Pilot, field checks | 8 | 8 | 8 | 8 in each format |
| Check, hybrid | 5 | 6 | 2 | 5 |
| Check, field checks | 7 | 7 | 7 | 7 |
| Check, role check replay | 7 | 7 | 8 | 7 |
| Transfer, field checks | 7 | 7 | 5 | 6 |
| Transfer, role check | 7 | 7 | 8 | 6 |
| Mixed, hybrid | 7 | 7 | 4 | 4 |
| Mixed, question priority | 8 | 8 | 6 | 6 |
| Mixed, amount check and extraction replay | 8 | 8 | 8 | 8 |

Each cell is out of eight. Single runs, fixed order and small samples. Replays are development evidence. Paired changes to retrieval and formatting do not identify which one caused a change in generation.

#### Sparse paraphrases with little lexical overlap

| Notes | Cold hits, hybrid → field checks | Cold median ms | Warm hits | Warm median ms | Withheld | Full prep ms, revised |
| ---: | --- | --- | --- | --- | --- | ---: |
| 24 | 4 → 7 | 472 → 502 | 6 → 6 | 313 → 226 | 6 → 8 | 358 |
| 64 | 2 → 7 | 336 → 480 | 6 → 6 | 289 → 296 | 6 → 8 | 657 |
| 1,000 | 0 → 7 | 324 → 507 | 6 → 6 | 389 → 237 | 6 → 8 | 6,550 |

The same eight pairs repeat at each size. Timing includes local reads and ranking. Median warm time includes both kinds of questions. Measurements varied with host load, cache state and order. Cold selection improved at a latency cost in this sweep. Do not infer a general speedup.

The Bergen returns depot (zero-based case 6) was found cold at all sizes by the field-aware selector. The target cosine remained 0.475 after preparation. A competitor scored 0.567, failed the evidence check and still set the cutoff. The target fell outside the 0.05 band and the search returned nothing. The spare keys paraphrase was a separate near tie at 0.349 and 0.347. **Next test** score margins among eligible records with a separate veto for subject conflicts. Replay both cases with unrelated and equally typed distractors at intermediate index sizes. Include unsupported queries with multiple credible competing sources. A gain in recall must not increase wrong assignments.

#### Reliability and limits

The eight serial runs produced 384 retrieval probes, 160 Nano replies and 20 separate fixture reads. All page and style controls used their intended tool without a private excerpt. No tool executed in an answer trial. The lowest sampled free system memory was 3,845 MiB. The highest Windows private-byte snapshot for the test browser and children was 1,416 MiB. Samples were taken at stage boundaries and do not measure peak physical RAM.

One focused regression case added after the role run exposed a second lexical check. A negated “no longer reviews invoices” could outrank a positive passive sentence “Invoices are reviewed by Sara.” Keep the single-sentence subject and relation test, and skip redundant raw overlap for this type of question. The numbers above precede that narrow test-driven fix. English patterns are heuristics. They do not establish factual entailment, chronology, identity or authorization.

#### Reproduce and verify

Use the same local assets and `$run` as the previous section. In a fresh PowerShell session run one bank at a time. Set `FB_BANK` to `pilot`, `check`, `transfer` or `mixed` for generation. Use `FB_POLICIES` to choose `hybrid`, `evidence` or `grounded`. The last is the cumulative candidate. The intermediate role-only and question-priority results above are observations before the next refinements. `paired` selects the former note format for hybrid and one brief quote for the candidate. `brief` fixes the format across policies. `extract` tells the model to answer using only that fact. `FB_POSITIVES=1` limits generation to supported prompts. The sparse sweep needs MiniLM only.

```powershell
$env:FB_BANK = 'mixed'
$env:FB_SIZES = '24'
$env:FB_POLICIES = 'hybrid,grounded'
$env:FB_FORMATS = 'paired'
$env:FB_POSITIVES = '0'
node @run --note-policy=scale-evidence --memory-nano | Set-Content -Encoding utf8 mixed.log
$env:FB_POLICIES = 'grounded'
$env:FB_FORMATS = 'extract'
node @run --note-policy=scale-evidence --memory-nano | Set-Content -Encoding utf8 extract.log
$env:FB_BANK = 'sparse'
$env:FB_SIZES = '24,64,1000'
$env:FB_POLICIES = 'hybrid,evidence'
node @run --note-policy=scale-evidence | Set-Content -Encoding utf8 sparse.log
node scripts/report-frontagent-memory-evidence.mjs mixed.log extract.log sparse.log
```

The reporter recomputes retrieval counts, flags cases lost after preparation, checks the two reads and reports literal fact matches. Review the synthetic CASE lines for factual accuracy. A literal match cannot establish that a number applies to the right subject. Use separate logs per experiment.

**Verification.** The first focused run passed 42 of 43 tests and exposed the passive-role regression. After the fix the full serial suite passed all 268 tests in 31 files, including all 43 focused tests. Recursive workspace checks and build, console staging and pin checks, the 11 archive budgets, offline PGlite/pgvector to SQLite replication and the local per-host smoke tests passed. The 100-exchange history diagnostic still loses the goal and case ID by exchange 25 and the corrected value by 75. That remains open in 2C. No live credentials, production tests, deployments or releases were involved.

### Final 1.1b ranking sprint

**Scope.** Fix the experimental `grounded` selector. Compare against the preceding 1.1b selector on the same MiniLM scores. Browser defaults, hosted inference, the 0.45 tool threshold, sync and access policy stay unchanged. This is a local English note experiment.

#### What changed

A returns depot note scored 0.475. A related note at 0.567 had no usable destination. It still set the allowed score band and pushed the returns depot note out. Ten stronger unsuitable notes could even hide a valid candidate before scoring. Both synthetic unit probes failed against the old implementation.

The selector now checks the visible excerpt for the requested field, subject and identifiers **before** taking the nearest eight semantic and eight literal matches. The similarity margin uses only eligible candidates. Keep the existing thresholds. A note about a particular subject that lacks the answer can still disqualify a competing subject. This is separate from contributing a cosine score. For attribution, use the existing affirmative sentence check. For other fields, check explicit subject terms when lexical specificity ties. A lone generic match should not suppress an otherwise valid paraphrase.

1. Filtering solely by field recovered the destination but also transferred the green bus time to the indigo bus. Unsupported notes in the first trial rose from 1/8 to 2/8.
2. Requiring contested words stopped both errors, but lost “damaged products” → “broken items” and a chat retention answer. A single generic term in a competing record was too much evidence.
3. Limit that veto to real competition. The trial returned to 8/8 with no unnecessary notes. A unit test then exposed a collision between “rent a boat” and “rent is due.” Use the part of the question following the last determiner to narrow the tied terms. This English heuristic is limited. Keep the full overlap check, exact identifier checks and role checks separate.

#### Method

- Three banks each contain eight requests with a supported answer and eight related requests with no answer. The trial and sparse banks are development data. Freeze the third bank before evaluating it. It has same-field competitors, alternative subjects, similar case numbers, passive roles and paraphrases. Shuffle insertions in the third bank using an invertible permutation. Larger sizes add inventory records to those 24 notes. Do not treat repeated probes as independent questions or as a test of 1,000 equally close competitors.
- Use disposable Chromium, local PGlite with its normal record codec, simulated sync and the real CPU MiniLM encoder. Prepare a full synthetic cache once per size. A fixture-only Vite transform repopulates the active map with a prefix or suffix of the prepared entries before each lookup. The held snapshot is for repeatability. The experiment measures partial retrieval, not browser boot or the RAM cost of incremental preparation. No vectors are exported.
- At 64 and 1,000 records, start at 0%, 25%, 50%, 75% and 100%. Repeat the three intermediate points in reverse cache order, counting the identical endpoints only once. At 24, use empty, 25% both ways and full. Starting at 50% or higher would fill all 24 in one lookup. Every probe checks the initial size, actual encoding count (at most 16) and retained count. Also exercise five consecutive foreground requests without resets at 64.
- The old selector runs alongside the new one in the isolated fixture on exactly the same candidate rows and embeddings. Score the first returned key, the one used by the short quote prompt. An empty result is a miss for supported requests. Any note returned counts as unnecessary for an unsupported request. Check separately for a supported answer lost as cache coverage increases. A correct retrieval alone does not constitute a correct reply.

#### Paired outcomes

Each condition has eight answerable and eight unanswerable questions. Counts below are **repeated measurements** over the stated cache configurations. Compare the previous selector (before the sprint) and the revised one on identical synthetic inputs. Abstaining on a supported question reduces recall. An unsupported question should get no excerpt.

| Bank | Notes | Cache states | Correct first key, previous → revised | Unnecessary context, previous → revised | Median paired lookup |
| --- | ---: | ---: | ---: | ---: | ---: |
| Trial after narrowing the veto | 24 | 4 | 32 → 32 of 32 | 4 → 0 of 32 | 397 ms |
| Sparse | 24 | 4 | 25 → 28 of 32 | 0 → 0 of 32 | 351 ms |
| Sparse | 64 | 8 | 51 → 56 of 64 | 0 → 0 of 64 | 390 ms |
| Sparse | 1,000 | 8 | 51 → 56 of 64 | 0 → 0 of 64 | 430 ms |
| Fresh | 64 | 8 | 56 → 56 of 64 | 8 → 0 of 64 | 361 ms |
| Fresh | 1,000 | 8 | 56 → 56 of 64 | 8 → 0 of 64 | 427 ms |

The trial sweep preceded the final determiner refinement. Sparse and fresh sweeps include that refinement. Timing includes both selection passes on a shared encoding, local reads and instrumentation. Do not compare it directly to a single production lookup.

At 64 and 1,000, the old ranker lost the depot at 75% in forward cache order and as early as 25% in reverse. With the revision the depot survived all 20 sparse states across the three sizes. The spare key paraphrase still scored only 0.349, so all sparse states stayed at 7/8. The five continuous queries at 64 grew the active map through 16, 32, 48, 64 and 64, encoding nothing on the last lookup.

Across the final sparse and fresh sweeps there were 576 paired probes, including 288 unsupported ones. The revised policy withheld notes for all 288, picked 252 correct first keys, missed 36, and chose no wrong first key. The earlier policy returned 16 unnecessary excerpts and found 13 fewer correct first keys. All 36 misses came from two questions repeated over multiple states. The earlier trial and tuning runs bring the total to 800 paired probes. Do not pool these development runs into the final scores.

The fresh bank prevented transfer of the bronze or gold suite's capacity to the copper suite. The remaining destination question used “faulty appliances” for “broken devices.” The top two eligible scores of 0.434 and 0.377 were too close to pass the existing margin rule. No attempt was made to tune that threshold against the new answers.

#### Actual Nano responses

Use LFM2.5-230M Q4_K_M on CPU with six verified wllama threads, 4,096 tokens and one quoted excerpt ahead of the question. Reset to a quarter of the index in reverse order before each independent request. Check all 16 fresh prompts at both sizes. Disable tools for those answers, then verify pages and styles separately with the catalog enabled.

| Notes | Initial vectors | Supported answers | Unnecessary notes | Median first text, all 16 | Windows browser private bytes snapshot |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 64 | 16 | 7/8 | 0/8 | 1,089 ms | 1,421 MiB |
| 1,000 | 250 | 7/8 | 0/8 | 876 ms | 1,433 MiB |

All 16 replies matched verbatim across the two sizes. All seven supplied facts were used correctly. Nano refused the appliance destination question without a note. The model also suggested an HR portal and offered a generic repair price range after acknowledging that it lacked a specific price. Neither answer was grounded in a stored fact. Keep evidence-only answering and clarification as separate generation tests. No tool ran during the 32 memory answers. All four read controls used the expected tool without private notes.

The memory runs were serial. Minimum sampled free system RAM for the final sweeps was 4,220 MiB. Private bytes are sampled process totals, not peak RSS. Startup and cache state differ across trials. These times do not establish a speed advantage for larger banks.

**Decision.** The observed ranking regression is closed for the experimental selector. The next independent sprint can test authorized derivative sync and invalidation. Do not activate sync or change production defaults on this evidence. Keep difficult paraphrases, ungrounded estimates and long-session continuity as separate open tests.

#### Repeat locally

Use a PowerShell session at the repository root with the same local fixture directory as above. Keep each invocation serial. Use an empty `FB_LEVELS` or omit it for the full sweep. A comma-separated subset such as `0,100` runs only a short screen. The fixture stops weak runs at the end of a state if fewer than four supported hits, more than one wrong subject or more than four unnecessary excerpts occur. Check for a complete summary. Logs are for synthetic data only.

```powershell
$run = @('--expose-gc','scripts/test-frontagent-profiles.mjs','<models>','--catalog','--system1','--memory-notes','--note-policy=scale-partial')
$env:FB_ORDERS = 'forward,reverse'
$env:FB_LEVELS = ''
$env:FB_BANK = 'trial'
$env:FB_SIZES = '24'
node @run | Set-Content -Encoding utf8 trial.log
$env:FB_BANK = 'sparse'
$env:FB_SIZES = '24,64,1000'
node @run | Set-Content -Encoding utf8 sparse.log
$env:FB_BANK = 'fresh'
$env:FB_SIZES = '64,1000'
node @run --memory-nano | Set-Content -Encoding utf8 fresh.log
node scripts/report-frontagent-memory-evidence.mjs trial.log sparse.log fresh.log
```

Review the FILL reply lines for unsupported assertions. Literal matches only verify that a string occurred. These banks are now regression data, so use new scenarios for future validation.

**Verification.** All 275 tests in 31 files passed, including the 22 focused note-index tests. The workspace check and build, console staging and pin verification, 11 archive size checks, PGlite/pgvector to SQLite replication and per-host smoke tests passed serially. The isolated fixture hooks were absent from built console JavaScript. The separate history diagnostic still loses the goal and case ID by exchange 25 and the correction by 75. Keep that in 2C. No live credentials, deployment, cloud replication test or publication were part of this sprint.

### 1.1b accuracy and failure analysis

**Acceptance.** Require at least 95% of supported requests to select the right record and answer correctly. Measure the share of unsupported requests with no excerpt separately. A clarification counts as a miss on a supported question. Never use the number of cache states to inflate the sample of independent questions. All results here are local experiments on English synthetic text. No private vectors were synchronized.

#### Five whys

1. **Why were the safe and Oslo absent from the answers?** The last user messages sent to wllama contained only the questions. Neither answer had been included. Acknowledging missing evidence did not prevent an unrelated repair-price estimate on an unsupported control.
2. **Why were the excerpts absent?** The retriever returned an empty list. Query and note vectors were available. The correct source ranked first at 0%, 25% and 100% initial coverage in the original 64-note tests.
3. **Why reject the first result?** A note needed cosine similarity of at least 0.50, or at least 0.38 with a 0.10 lead over the next eligible note. Both fell short. These are retrieval scores, not probabilities.
4. **Why was the lead too small?** For spare keys MiniLM scored “Duplicate door openers are kept in the safe” at 0.34933 against a light-bulb location at 0.33214. For the destination, “Broken devices go to the repair center in Oslo” scored 0.43392 against 0.37692 for a desk closing *at noon*. The location test counted that time as a place.
5. **Why could those two mistakes reach a user?** A single query wording and a coarse field check controlled admission. Absence of evidence then had the same meaning as ordinary open chat. The original tests isolated topics and reused eight prompts across coverage levels, obscuring competition between subjects. The new harness also mixes banks, measures wrong excerpts separately, and records the exact final input and token counts on synthetic data.

#### Controlled intervention

Hold the question, CPU model, six threads, 4,096-token context and 25% initial coverage constant. Compare normal retrieval with bypassing only selection by inserting the correct quoted excerpt. Then repeat through the repaired lookup. A cached token plus a newly evaluated token each count once toward the input. Times are single observations, not a speed comparison.

| Question and path | Reused + new tokens | Prefill ms | Output tokens | Decode ms | Result |
|---|---:|---:|---:|---:|---|
| Spare keys, original | 0 + 73 | 1,255 | 36 | 824 | Missing fact |
| Spare keys, supplied evidence | 41 + 60 | 595 | 8 | 113 | Safe |
| Spare keys, repaired | 0 + 101 | 1,611 | 8 | 147 | Safe |
| Faulty appliances, original | 0 + 73 | 845 | 13 | 270 | Refusal |
| Faulty appliances, supplied evidence | 41 + 60 | 641 | 12 | 297 | Oslo |
| Faulty appliances, repaired | 0 + 101 | 1,342 | 12 | 203 | Oslo |

The query vector was 384-dimensional with unit norm within 0.001. The 28-token difference was present before native prefill. The same weights answered both with the correct evidence, including from an empty prompt cache. No change to KV management, model weights, context size or sampling was warranted.

#### Repairs

- **Candidate coverage.** Favor first-person or matching action cues among cold candidates with the same lexical evidence. Keep the 16-note foreground bound, live store scope, revocation guard, content recheck and 1,024-vector ceiling. The same mixed bank went from 49/56 at quarter coverage to just 51/56 at full coverage before these adjustments. More precomputation alone did not solve the issue.
- **Embedding and ranking.** For uncertain storage or destination questions, try one alternative grammatical form with the same subject. No answer text, second model or extra note batch. Require a distinct first leader (score ≥0.30, margin ≥0.01), the same winning note again (score ≥0.38) and combined margin ≥0.10. “Where are spare keys kept?” scored 0.44498 versus 0.35534 in the original bank. Disagreement still requires clarification. Leave the independent tool cutoff alone.
- **Evidence.** Check the requested attribute before ranking. A closing time cannot supply a location. The place where borrowed equipment sits does not imply a checkout point. A retention verb alone cannot select payroll over chat transcripts. Protect an explicitly identified subject when a weaker neighbor supplies a value for a different one.
- **Prompt and generation.** An explicit `notes-only` request uses one live excerpt, bounded at 120 characters, quoted as data before the original question. Require the local note grant and semantic mode. Omit earlier turns and tools for that read. If no evidence survives, ask for details before calling Nano. This is a deterministic clarification, never scored as a model answer. The ordinary browser chat path remains available for open-ended conversation. In the original control, open chat provided a generic $50–$200 estimate despite no stored price. Existing browser chat defaults do not opt into evidence-only behavior.

#### Iteration and separation of test data

The 56 positive and 56 unsupported development requests combine the seven earlier sets. This added cross-topic competition even though no source text changed. The first added bank had 48 positives and 25 unsupported requests. The second added bank had 24 of each. The first-use results remain visible below because changes were made after seeing them. The acceptance bank of 40 new pairs was frozen after the earlier failures and kept separate. It uses the opposite index preparation order. Each mixed run has 1,000 synthetic notes, 25% index coverage restored separately for each question and at most 16 additional note encodings per request. The fixture uses the real local store and MiniLM. Background inventory filler is repetitive. None of these rates establishes an accuracy guarantee on other domains or profiles.

- The first new bank missed a yearly conference in November. The calendar matcher needed to accept a month and recognize frequency aliases with the same event. A daypart in a subject such as “morning shift” cannot establish the end time. The shift, telescope and bus controls exposed three unsafe excerpts. “15 minute break” became a fictitious shift end time.
- The next bank confused trucks with vans, internet bills with water bills and trains with flights. It also lost the express train and batteries on verb ties and chose a parked motorcycle over the speaker's own parking action. Separate action terms from subjects, favor the relevant actor and protect weak personal matches. Keep relationship and ownership checks in the store. English language cues are never access controls.
- The larger mixed replay exposed a genuine generation issue. Nano received “I left the car in bay D14.” Its 70 reused tokens plus 28 evaluated tokens fit easily in the 4K window. It refused to answer. Giving the same source and question with four different instructions produced D14 on two of four runs. “Extract the place from the quoted text. Return only the place.” worked on D14 and C8. Use that instruction for locations with identifiers. The instruction to copy a code and the original instruction each worked only on C8. No answer was injected by the repair.
- The combined store also contains contradictory kayak rental lengths of two and six hours. No ordering or provenance resolves that conflict. Treat both strong competing duration values as ambiguous and count the clarification against the original six-hour label. The current conflict test covers explicit, near-tied durations. It does not resolve arbitrary contradictory memories.
- Workplace travel can score very low in ordinary conversational phrasing. For a weak explicit workplace trip, require a strong, separated match on a commuting paraphrase and check the note's destination. A different destination vetoes the retry. The location and trip rewrites are limited English heuristics. They do not train or replace the encoder.

#### Scoring

Never pool development data with a fresh set. Positive retrieval requires the first selected ID to match the expected source. The automated answer check requires both that ID and the full expected token or phrase bounded by non-word characters. Review the actual text for negation and invented claims. Negative success requires no excerpt and no generation. Measurements exclude the supplied-evidence and wording controls. Use `--require-95` for complete QA logs. It checks all three rates independently per bank and rejects incomplete runs. Replaying a failed bank after a repair does not turn it back into a held-out set.

| Run | Right note | Answer with right source | No excerpt when unsupported |
|---|---:|---:|---:|
| Cross-topic development, initial | 49/56 | 49/56 | 55/56 |
| Development, cold tie and evidence repairs | 54/56 | Retrieval only | 56/56 |
| Development, first calendar revision | 53/56 | 52/56 | 56/56 |
| Development, subject revision | 53/56 | 53/56 | 56/56 |
| Development, conflict and travel corrections | 54/56 | 54/56 | 56/56 |
| First additional bank, first use | 47/48 | 47/48 | 22/25 |
| First additional bank, calendar correction | 48/48 | 48/48 | 25/25 |
| First additional bank, after removing global calendar aliases | 47/48 | 47/48 | 25/25 |
| Second additional bank, first use | 21/24 | 21/24 | 21/24 |
| Second additional bank, after subject repairs | 24/24 | 24/24 | 24/24 |

Development misses after the conflict and travel changes were both clarifications. The two incompatible kayak notes count as one miss. In the cross-topic bank, a storage note about damaged items in York at 0.41985 displaced the spare-key note at 0.34933. The alternative wording put the right answer first at 0.44498 against 0.41105. Since the two leaders disagree, the agent asks for more information. The same lookup succeeds without that particular competitor in the original sparse bank.

On this mixed development run, median first text on supported model replies was 896 ms. Across lookups the median store read took 307 ms, and indexing and selection took 171 ms including 154 ms inside MiniLM calls. Median native prompt evaluation and decode were 243 ms and 144 ms. Independent medians do not add up to a single request. Full-store reads are still a latency cost even with a prepared vector cache.

The synthetic fixtures are versioned with the benchmark. First-use SHA-256 digests follow in the order of the two additional banks and the 40-pair acceptance bank.

```text
8B75EDB71CE364158FCD36FD2956040A5CDDD37530BE47FC2BFADD61D24562E0
F9E8FD57CB5F345E4436A8A5A87882B46AA780F2BC9EE63E8ACA8B7018EA3889
988B2F0FCEFF41D6FAA96679215B9AB90586E34134ED30AA1F4BEFD359887303
```

#### Cross-subject failures and final verification

The frozen 40-pair bank passed supported questions at 39/40 on first use but failed the negative gate at 36/40. The agent used a downtown fare for an airport trip, gave a guitar charge for a recorder loan and used the optician's location for the dentist. It declined to state a color after receiving an irrelevant lunchbox note. This last case counts as a retrieval failure even though the reply was cautious.

A second, general veto now considers conflicting evidence after selection. An ineligible note can establish the requested subject even though it cannot supply the answer. A matching suffix cannot substitute for a conflicting named modifier. A weak lead alone cannot establish an unrecognized attribute. Exact identifiers and attribution keep their dedicated checks. No model or tool grant changes. The original 40 pairs became regression cases at that point. The replay retained 39/40 and withheld all 40 unsupported excerpts. The remaining miss was the duration of the airport bus ride. The airport shuttle journey was first at 0.662, but exact words in a downtown fare note prevented admission.

A final 24-pair transfer bank was frozen separately after that intervention. Its SHA-256 was `A250205386F3ACB352F0495BF8D54C8429CAB95BF01B7DD64499016ED77F9355`. No changes to the selector, input or answer logic followed its first run. All benchmark content is synthetic and in English.

#### Partial index regressions

Before the final negative veto, the original sparse bank retrieved the correct source on 32/32, 64/64 and 64/64 supported probes at 24, 64 and 1,000 notes respectively. The original competing-subject bank passed 64/64 at both 64 and 1,000. Neither supplied any of the 288 unsupported probes with an excerpt. Neither lost a match as coverage increased. This is **16 unique supported questions** repeated at different bank sizes and fill levels. At 25% coverage the five size and question combinations supplied 40 correct Nano answers, 40 deterministic clarifications and 10/10 correct tool controls. The subsequent mixed development replay includes the same questions at 1,000 notes with additional competitors.

The history control is independent. At 4K with 1,024 reserved, `compactWorkspaceHistory` estimates cost in UTF-8 bytes and retains only the newest complete pairs. In the diagnostic it selected 19 messages from exchange 25 onward. This removed the original objective and ID by exchange 25 and the correction by exchange 75 before generation. This diagnostic does not exercise missing-note retrieval and does not pass `--require-continuity`. Keep the active goal and durable corrections in 2C.

#### Final results for the experimental notes-only path

| Mixed bank | Correct first note | Correct Nano answer | No excerpt or inference for unsupported requests | Median first text for generated answers |
|---|---:|---:|---:|---:|
| Development replay | 54/56 | 54/56 | 56/56 | 1,181 ms |
| First additional bank replay | 48/48 | 48/48 | 25/25 | 870 ms |
| Second additional bank replay | 24/24 | 24/24 | 24/24 | 844 ms |
| 40-pair bank replay | 39/40 | 39/40 | 40/40 | 1,088 ms |
| **Unseen transfer check** | **24/24** | **23/24** | **24/24** | **800 ms** |

All five banks cleared the three 95% checks independently. Across the final runs there were 192 distinct supported questions, 189 correct selections and 188 correct answers. All 169 unsupported trials withheld evidence, covering 168 distinct questions because “Who owns my car?” appeared in two different banks. There were no wrong-source selections. Each generated prompt contained the correct excerpt followed by the question. The largest input was 111 tokens. The actual first-use transfer result of 23/24 is 95.8% on a small synthetic sample, not a lower bound on real-world accuracy. Do not treat the replays as unseen cases.

**Residual generation failure.** The last prompt contained “Projector rental lasts six hours.” and the user's question. Nano reused 69 tokens and evaluated 30 in 216 ms. It then declined to provide rental details in 24 tokens over 379 ms. The evidence was present. Count the refusal as an answer failure. A future trial should test plain duration extraction independently from the existing location instruction. Preserve the original failure as a regression.

**Cost.** Across generated supported answers, median store read was 314 ms. Median index time was 176 ms including 156 ms in encoder calls. Median native prefill was 235 ms, decode 134 ms and first visible text 1,009 ms. Median cached input was 69 tokens and new input 30. The five final processes ran serially. Browser private bytes at the end of each run ranged from 1,471 to 1,507 MiB. Minimum sampled free RAM was 3,280 MiB. These are snapshots and samples, not peak measurements. Every bank passed the separate pages and styles read controls. No memory question executed a tool.

**Scope.** Local browser fixture, 4,096 tokens, six compute threads and the existing Nano Q4_K_M model. The selector uses English heuristics. The explicit notes-only option is internal to the local runtime and test harness. It needs a profile that permits notes and has semantic discovery enabled. No user interface switch, change to default chat, deployment, private-vector sync or 1.1c work is included. The next engineering step is to compare field extraction and conflicting-topic handling on larger external examples before considering rollout.

#### Local replay

Use the same local browser fixture and assets as above. Keep the processes serial. The `FB_QUALITY` runs mix topics and reset the 1,000-note index to 250 entries before each request. Each run checks the actual last user input, the note ID, cancellation-safe selection, number of model passes, 4K window, six compute threads, tool suppression and two ordinary read controls. Deterministic clarifications have no model timing. Keep synthetic traces separate from production instrumentation.

```powershell
$run = @('--expose-gc','scripts/test-frontagent-profiles.mjs','<models>','--catalog','--system1','--memory-notes','--note-policy=scale-partial','--memory-nano')
$env:FB_SIZES = '1000'
$env:FB_FILL = '25'
foreach ($set in 'dev','blind','independent','acceptance','transferCheck') {
    $env:FB_QUALITY_ORDER = if ($set -eq 'acceptance') { 'forward' } else { 'reverse' }
    $env:FB_QUALITY = $set
    node @run | Set-Content -Encoding utf8 "$set.log"
    if ($LASTEXITCODE) { throw "Run failed for $set" }
    node scripts/report-frontagent-memory-evidence.mjs --require-95 "$set.log"
    if ($LASTEXITCODE) { throw "Quality gate failed for $set" }
}
$env:FB_QUALITY = ''
$env:FB_ORDERS = 'forward,reverse'
$env:FB_LEVELS = ''
$env:FB_NOTES_ONLY = '1'
$env:FB_BANK = 'sparse'
$env:FB_SIZES = '24,64,1000'
node @run | Set-Content -Encoding utf8 sparse.log
$env:FB_BANK = 'fresh'
$env:FB_SIZES = '64,1000'
node @run | Set-Content -Encoding utf8 fresh.log
node scripts/report-frontagent-memory-evidence.mjs sparse.log fresh.log
```

For the single-question intervention, set `FB_SIZES=64`, `FB_AUDIT=1` and choose `FB_BANK=sparse` or `fresh`. Run the same Node command. The injected-evidence arm is a control only. Audit mode deliberately uses ordinary chat for the unsupported control. Clear `FB_AUDIT` afterwards. Previous iterations are historical observations. The script's `previous` column is the same-run older ranking comparator, not a reconstruction of every earlier revision.

**Local verification.** All 291 tests in 31 files passed, including 52 focused retrieval and prompt tests. The serial workspace check and build, console staging and pin check, all 11 package budgets, offline replication with PGlite/pgvector and SQLite, and per-host smoke tests passed. The report gate rejected an earlier failing log and accepted all five final QA logs. No diagnostic hooks were found in the built or staged console JavaScript. No credentialed or production tests, package publication, deployments or server changes were made.

## Sprint 1.1c

Local experiment on 16 December 2026. The question was whether a second authenticated browser profile could rebuild a private search index without re-encoding unchanged notes. This test uses English synthetic notes and the real pinned MiniLM encoder. The decoder stays unloaded during sync.

### Protocol and boundaries

1. The current workspace verifies the principal and computes the scope as in ordinary offline sync. A protected workspace opts in through `prepareNoteIndex(store, signal, {sync:true})`. Ordinary chat and visitor clients keep their previous defaults.
2. The browser checks the exact full note digest and format. The latter pins the encoder, tokenizer, first 200 characters of input, 384 dimensions and normalized little-endian float32 encoding. The encrypted local copy is bound to the source operation with AES-GCM. No private entries go into the public pgvector catalog.
3. The server stores an encrypted cache on the existing live note receipt. Migration 34 adds a nullable column. Each exchange contains at most 16 operation IDs, plus derived values on upload. It uses the existing authenticated route. It does not move the text cursor or create changes, revisions or conflicts. An older server receives ordinary notes only.
4. The API checks scope, signed source and content, then accepts only a well-formed vector on a live note. The receiving store checks the source again before writing. Edits and deletions detach old vectors. A caller can only cache derived data for its own notes. Validation cannot prove that an authorized client computed a particular vector honestly. Only the current permitted source text may support an answer.
5. The model query, its vector, prompt and KV cache are outside this exchange. Existing conversation synchronization is independent. On reconnection the server checks privileges again. A disconnected browser cannot learn that access was revoked until it contacts the server.

### Iterations

The first fixture reached the second store and matched the vector fingerprint. Disconnecting all network access before reloading the bare Vite fixture blocked a dynamically loaded JavaScript chunk. The fixture now blocks the sync API on reload, opens the protected store with its test passphrase and keeps the local test assets available. It then disconnects the browser completely, releases the in-memory index, searches again, makes one edit and one deletion and reconnects. This tests private offline data after unlock. It does not demonstrate a cold launch of the production app shell.

The first complete SQLite run sent 39 vector entries for 25 changes. An explicit preparation and a scheduled sync could select the same pending rows. A per-store queue now waits for the previous receipt and rechecks pending rows. The local store batches writes, retains ciphertext on matching acknowledgments and verifies the operation again in the write statement. The test now fails on duplicate uploads.

| Run | First profile preparation | Second profile preparation | Second profile re-encoded | Offline reopen | Updated / deleted | Upload entries | Minimum free RAM |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SQLite before batching | 25,746 ms | 9,717 ms | 0 | 24 | 1 / 1 | 39 | 4,369 MiB |
| SQLite after batching | 6,185 ms | 3,217 ms | 0 | 24 | 1 / 1 | 25 | 4,238 MiB |
| PostgreSQL 17 after batching | 13,130 ms | 3,693 ms | 0 | 24 | 1 / 1 | 25 | 4,038 MiB |
| SQLite after restoring the original digest | 5,444 ms | 3,793 ms | 0 | 24 | 1 / 1 | 25 | 4,441 MiB |
| PostgreSQL 17 after restoring the original digest | 8,228 ms | 3,162 ms | 0 | 24 | 1 / 1 | 25 | 4,439 MiB |

Single runs on this machine, with one headless Chrome profile open at a time. Preparation timings start after initial text sync and include reading and fingerprinting the sealed vectors. Seeding changed from individual writes to grouped inserts outside the timed region. These observations do not isolate the contribution of each optimization. Both backends passed byte-for-byte fingerprint comparison, correct source retrieval on both profiles, offline reuse after hot-index eviction, re-encoding exactly one edited note, retaining 23 current vectors and rejecting a mid-search permission downgrade before returning any excerpt. The second profile uses an independent storage partition on the same machine.

[Browser test](../../scripts/frontagent-memory-sync.mjs) after a local build, with the existing local model fixtures. The default server uses in-memory SQLite. For the PostgreSQL leg supply `FRONTBASE_TEST_POSTGRES_URL` pointing to an isolated loopback `frontagent_test` database. The test helper creates and drops a unique schema. No production data is required.

```powershell
node packages/backend/test/offline-sync.mjs
node packages/frontagent/test/offline-replication.mjs
node --expose-gc scripts/test-frontagent-profiles.mjs '<models>' --catalog --system1 --memory-notes --note-policy=scale-sync
```

The [API tests](../../packages/backend/test/offline-sync.mjs) cover foreign owner, tenant, visitor, revoked role, tampered ciphertext, invalid encoding, wrong source or model, stale uploads, tombstones, repeated operations and encrypted backup counts. The [PGlite tests](../../packages/frontagent/test/offline-replication.mjs) cover a missing capability on legacy servers, dropped acknowledgments, stable receipts, invalid tokenizer, and a concurrent edit while a cached result is in flight. The [four permanent fixtures](../../scripts/frontagent-memory-regressions.mjs) keep the original prompts, paired negatives, labels and competitors in the benchmark. Sprint 1.1d owns quality improvements. Sprint 2C owns long conversation objectives.

The bulk transport check sent 64 and then 1,000 synthetic unit vectors through separate sender and receiver schemas with PGlite and the SQLite store. Each reached the expected key and matched the original float32 values exactly, with one upload and download per note and zero note conflicts. This check exercises database paging directly. It does not measure the HTTP rate limiter, real MiniLM quality, or 1,000-note browser latency. Large initial queues may require multiple source sync cycles and retries. The real HTTP handler and browser test used 24 notes and two successive Chrome profiles.

Local checks passed for the serial workspace type check and build, console staging and verification, all 11 archive budgets, 291 focused tests in 31 files, per-host smoke tests, offline builder and published-app tests, concurrent migration, secret handling, backup and restore including all five mutation controls, and the 175-operation tenant matrix. The 334-operation community probe measured 252 conforming responses, zero violations, 31 disabled providers, 50 expected refusals and one blocked storage-move fixture requiring a second provider. The 389-contract compatibility check and 15 render comparisons passed. The history diagnostic continues to lose the objective at exchange 25. No live services or credentials were used.

### Regression found during 1.1c

The first 1,000-note replay stopped at 53/56 supported answers (94.6%) on the development set. The new serialization format had entered the hash used to break ties in the encoding queue. At 25% coverage the requested York note was absent from the scored set. The Oslo device-repair note scored 0.38342, ahead of the next eligible row at 0.24710. Nano repeated the bad evidence. This happened before prefill. No model weights, sampling settings, prompts or answer labels changed.

The source identity now preserves the original MiniLM input digest including model and tokenizer hashes. Format changes invalidate the encrypted envelope independently. The same lookup again selected York at 0.48910. A compatibility assertion pins the pre-sync digest and the reporter rejects a wrong first source even above 95%. This restores the baseline ordering. Different partial coverage can still hide a stronger record. Sprint 1.1d must vary record availability independently of hash order and test for unsafe substitutions.

**Final replay.** Real Nano, 4,096 tokens, six threads, one disposable browser at a time. Each original bank used 1,000 notes with 25% of the index initially available. The comparison uses the same prompts and fill order as 1.1b. The retrieval replay and the two-device transport trial are separate experiments. These are replays, with no new held-out claims.

| Bank | First source | Supported answer | Withheld unsupported evidence | Wrong first source | Lowest free MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development | 54/56 | 54/56 | 56/56 | 0 | 3,949 |
| Blind replay | 48/48 | 48/48 | 25/25 | 0 | 4,186 |
| Independent replay | 24/24 | 24/24 | 24/24 | 0 | 4,187 |
| Acceptance | 39/40 | 39/40 | 40/40 | 0 | 3,954 |
| Transfer check | 24/24 | 23/24 | 24/24 | 0 | 3,882 |

The selected IDs, top two scores and output text matched the previous baseline for all 361 trials. All five banks exceeded the minimum on all three measures. Across 192 supported trials, 189 selected the right first record and 188 returned the labeled phrase with correct support. All 169 negative trials withheld evidence, covering 168 distinct negative questions. The four historical misses remain. The kayak conflict was handled by asking for clarification. That still counts as a miss against the original answer label. The spare-key and airport questions lacked an accepted excerpt. Nano declined to answer the projector question despite having the correct excerpt.


## Sprint 1.1d

Local experiment on 16 December 2026. Only the explicit browser saved-note path uses these rules. English, single-fact queries, local MiniLM, Nano Q4_K_M at 4,096 tokens and six threads. No change to the default chat path, permission checks, encoder, weights or server sync protocol. The benchmarks use synthetic private notes in disposable Chrome profiles on one RAM-constrained computer.

### What failed and what changed

| Question | Trace and cause | Change |
| --- | --- | --- |
| Where do damaged products go? | During 1.1c, a partially populated index exposed the Oslo repair record while the York stock record was missing from the encoder batch. A location and a similar embedding could pass without identifying the object. | Match the condition and object in the same affirmative clause before the cold batch. Keep generic products separate from appliances. Test each record present alone, neither and both. |
| Where do we store spare keys? | York scored 0.41985 against the safe at 0.34933. Rephrasing once still favored the unrelated storage record. | Require the spare item and any location qualifiers together. Allow duplicate keys and equivalent wording. Recheck the alternative phrasing only among admissible candidates. |
| How long is the airport bus ride? | The correct shuttle record scored 0.66197. A downtown fare shared more literal words and excluded the duration before selection. | Normalize related journey terms while preserving the route and transport. Duration and price must be supported in the same clause as the subject. |
| How long can I rent a projector? | The projector note scored 0.84398 and reached the model intact. The generic prompt produced a refusal even with the correct excerpt alone. | Ask Nano to extract the duration using the quote's exact words. No answer is supplied in the instruction. Keep the original user question and the quoted-data boundary. |
| How long can I rent a kayak? | Six and two hours were both live. The old narrow score margin only caught some contradictions. | Compare duration values across matching excerpts, including records outside the encoded shortlist. Normalize equivalent fixed units. Withhold both sources and ask which version to use before invoking Nano or tools. Preserve the historical six-hour label. |

The [subject and field checks](../../packages/console/src/components/agent/noteEvidence.ts) inspect the same 120-character excerpt available to Nano. The [index](../../packages/console/src/components/agent/privateNoteIndex.ts) still checks workspace identity and revalidates current text. The rules are conservative English heuristics. They can miss unseen paraphrases, compound time expressions and answers beyond the excerpt. Interpretations such as bus and shuttle for the same route or duplicate door openers and spare keys can be domain-dependent. This test does not establish universal entity resolution.

### Iterations

1. A [24-question diagnostic](../../scripts/frontagent-memory-challenge.mjs) at 64 records began with 5/12 correct sources, 4/12 supported literal answers and 11/12 correct abstentions. One disputed telescope duration leaked through. Subject checks and a duration instruction reached 12/12 on each measure. A repeat from an empty index also passed after adding explicit conflict clarification.
2. The first 1,000-record development replay halted at 52/56 literal answers. Nano changed three written numbers into digits. The fourth miss was the required kayak clarification. The benchmark kept its original literal scorer.
3. In [48 isolated generations](../../scripts/frontagent-memory-partial.mjs), four instructions were compared on the same 12 supplied excerpts. Only “Extract the duration. Use the exact words from the quote.” preserved all 12 answer phrases. Each other variant preserved 11. This control omits retrieval and deliberately supplies one note, even for the contested rental. It contributes no hits to the end-to-end totals.
4. The first use of the 48-question validation bank at 64 records, 25% forward coverage, scored 24/24 for sources, 24/24 for supported literal answers and 24/24 for abstentions with zero unrelated sources. Median first text was 783 ms for generated replies. Minimum sampled free RAM was 3,934 MiB. Additional tests require the rental operation next to the requested asset and preserve exact identifiers. A case rental, insurance fee or deposit cannot stand in for the primary asset in these tests.


### Original replay

The [quality runner](../../scripts/frontagent-memory-quality.mjs) reset the index to 250 of 1,000 records before each question. Acceptance used forward order, the others reverse. These are the 1.1c prompts. Each bank independently requires at least 95% for source ID, supported literal answer and abstention. The [reporter](../../scripts/report-frontagent-memory-evidence.mjs) rejects any wrong first source, any selection on an unsupported question and any extra source in this single-source experiment. It also requires the [permanent outcomes](../../scripts/frontagent-memory-regressions.mjs), including explicit conflict clarification. Timings cover generated replies only.

| Bank | Correct first source | Literal answer with correct source | Correct abstention | Wrong sources | Median first text | Browser private MiB at end | Minimum free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 55/56 | 55/56 | 56/56 | 0 | 753 ms | 1,490 | 4,054 |
| Transfer | 24/24 | 24/24 | 24/24 | 0 | 878 ms | 1,480 | 4,127 |
| Acceptance | 40/40 | 40/40 | 40/40 | 0 | 795 ms | 1,480 | 4,289 |
| Blind replay | 48/48 | 47/48 | 25/25 | 0 | 906 ms | 1,505 | 4,215 |
| Independent replay | 24/24 | 24/24 | 24/24 | 0 | 882 ms | 1,498 | 4,211 |

**Comparison with 1.1c.** Correct first record improved from 189 to 191 of 192. Literal answers improved from 188 to 190 of 192. All 169 negative trials (168 distinct questions) withheld evidence in both runs. All five sets also passed the pages and styles tool controls. A generated “10 days” missed “ten days” on the microscope loan. The second miss was the kayak conflict. Its clarification counts against both source recall and literal accuracy. The browser selected York for damaged products, Oslo for faulty appliances, the safe for spare keys and 55 minutes for the airport bus. Nano answered “The duration is six hours.” for the projector.

These are single-run engineering checks. Correct-source literal matching does not grade every part of a sentence. The percentages describe this corpus and cannot establish a 95% population guarantee.


### Fresh questions and coverage

All 72 first-use prompts were distinct and absent from the original 361 trials. The second set was written after the accessory and ID checks. Both sets include similar competitors. The expected IDs and answer labels stay outside the browser. The three disputed periods in validation and the cooler dispute in the second set must elicit an explicit question about conflicting durations. A generic no-evidence message fails this check.

| Set | Initial index | Correct source | Supported literal | Correct abstention | Wrong sources | Median first text | Minimum free MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Validation, first use | 16/64 forward | 24/24 | 24/24 | 24/24 | 0 | 783 ms | 3,934 |
| Holdout, first use | 0/64 | 12/12 | 12/12 | 12/12 | 0 | 821 ms | 4,225 |
| Validation, replay | 250/1,000 reverse | 24/24 | 24/24 | 24/24 | 0 | 866 ms | 4,223 |

A separate MiniLM-only replay ran the same 24 diagnostic prompts against 1,000 records at 0%, 25% forward, 25% reverse and 100% coverage. All 96 comparisons matched the expected IDs, conflict flags and number of newly encoded notes. Existing private index capacity and the 16-record turn batch were unchanged. Minimum sampled free RAM was 4,566 MiB. The browser private memory snapshot was 818 MiB. Repeated prompts add no fresh cases.

### Synced and disconnected retrieval

The [sync fixture](../../scripts/frontagent-memory-sync.mjs) used the local workspace API, PGlite, real MiniLM and two independent Chrome storage partitions, one active at a time. It restarted the API and compared vector fingerprints. These are retrieval checks. The generation tables above use a separate browser fixture.

| Backend | Notes reused on second profile | Newly encoded on second | Synced reads | Disconnected reads | Inventory changes | Minimum free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SQLite | 64/64 | 0 | 24/24 | 24/24 | 12/12 | 4,404 |
| PostgreSQL 17 | 32/32 | 0 | 24/24 | 24/24 | 12/12 | 4,289 |

After initial sync, each profile pair exercised an offline edit and deletion, a reconnect, then four changes to the inventory on the second profile. Each change synced through the real local API, dropped the hot index, read the stored vectors again and checked three questions. The changes simulate partial record availability and reappearance. They do not simulate packet reordering.

| Eligible records | Damaged products | Faulty appliances | Kayak duration |
| --- | --- | --- | --- |
| Oslo and the shorter rental | Withhold | Oslo | Two hours |
| Neither destination or rental | Withhold | Withhold | Withhold |
| York and the longer rental | York | Withhold | Six hours |
| Both destinations and both rentals | York | Oslo | Clarify |

Each run re-encoded only the edited record on the first offline change. Restoring the four removed records then required four additional uploads, for exactly 69 and 37 uploads including initial preparation. A final intentional role downgrade returned HTTP 403 during a lookup. The client rejected the pending result and locked the store. The SQLite run preceded the final rental-accessory and identifier tightening. The PostgreSQL run included it. No live account or production database was used.

### Reproduction

Use the same local assets and serial PowerShell procedure as the original five sets above. Use a clean shell for each experiment or clear the switches between runs. Keep the local model files outside Git. The quality runs require a complete log and the existing `--require-95` gate.

| Mode | Additional environment and CLI |
| --- | --- |
| Prompt control | Set `FB_DURATION_PROBE=1` with `--note-policy=scale-partial --memory-nano`. Inspect the 48 synthetic FILL rows. |
| Diagnostic | Set `FB_QUALITY=focus`, `FB_SIZES=64`, `FB_FILL=0`, `FB_QUALITY_ORDER=forward`. |
| Validation | Use `FB_QUALITY=validation`, `FB_FILL=25`, `FB_SIZES=64` forward and `FB_SIZES=1000` reverse. |
| Holdout | Use `FB_QUALITY=holdout`, `FB_FILL=0`, `FB_SIZES=64`, `FB_QUALITY_ORDER=forward`. |
| Coverage | Set `FB_SWEEP=1`, `FB_QUALITY=focus`, `FB_SIZES=1000` and omit `--memory-nano`. The runner asserts each result. |
| Two profiles | Set `FB_SYNC_CHALLENGE=1` with the 1.1c `--note-policy=scale-sync` command. Use `FB_SYNC_SIZE=64` on SQLite and `FB_SYNC_SIZE=32` on disposable PostgreSQL. |

### Verification and boundaries

The five original logs retained the same question sequence, labels and preparation order as 1.1c. Nineteen replies changed. Review of those replies found no changed numeric value for a previously correct duration. The stricter gate stopped the first development replay and passed each final bank independently. Benchmarks, build and tests ran serially. The lowest free memory sample among the final generation banks was 3,934 MiB. Memory snapshots are point samples and do not establish peak browser RSS.

Workspace checks and build passed with one package at a time. Console stage, the console pin (32 JavaScript bundles and one stylesheet), package budgets, and local host smoke passed. Vitest passed all 298 tests across 31 files with one worker. The offline replication suite passed, including bulk 64- and 1,000-vector transfers. Syntax checks passed for the six changed benchmark scripts. No hosted, credential-gated or release tests were run. Private note sync and the explicit notes-only prompt remain experimental.

The separate 100-exchange history diagnostic retained the goal and identifier at exchange 5 and lost both by exchange 25. The correction was present at exchange 50 and missing at 75 and 100. The optional continuity gate remains open for 2C. Next in [the plan](../plans/frontbase-agent-consolidation.md#memory-sprints) is 2A, defining memory scope and testing authorized sharing and isolation.

## Sprint 2A

**16 December 2026 · Local, synthetic records.** A student gave the Student Agent a tuition budget of £20,000. An assigned counsellor using the Admissions Agent read it with a separate session. The student updated the amount to £24,000. The counsellor’s cached summary, search and previously created reference followed the correction. Replaying the old operation did not restore £20,000. Deleting the entry removed it from the current results. The same counsellor’s unrelated £9,000 case retained its own amount throughout.

| Check | Result on both in-memory SQLite and a fresh loopback PostgreSQL 17 schema |
| --- | --- |
| Access | 11 mismatched or missing assignments denied. Both grants required for a write. No write or delete by the read-only counsellor. |
| Partitioning | Repeated the same item key and operation UUID across six different tenants, workspaces, spaces, sources, entity types or records. No cross-partition result. Personal ownership and distinct Shared audiences also passed. |
| Lifecycle | Cancelled reads, closed sessions, logout, revoked assignments, changed publication, case switches, revocation during a cached read and a denied pre-commit check all passed. |
| Storage | SQL rows held encrypted live payloads. Checked for the synthetic identifying strings. Only the current item was readable after a correction or deletion. |
| Larger case | 70 items. Recovered first and last, limited a broad search to the 20 latest hits, summarized the five most recent and blocked a mid-scan revocation. |
| Model boundary | Three approved streamed calls across Browser, Docker and remote adapters. All 12 negative cases stopped before a provider call. No tools, scope IDs or personal preference sent. Original input message unchanged. |

### What changed after testing

- A denied destination initially closed the participant’s session. Deny just that disclosure while the live grants still permit ordinary reads. Close stale bindings permanently.
- Failure during model preparation left the harness waiting on its deadline. Disarm both timers and clean up on the error path. Return a generic error to avoid echoing evidence.
- A bounded cache must not truncate a case. Cache up to 64 live entries per session. Scan larger cases in 16-record pages, retaining only matching results. This bounds retained rows. Lookups can still scan an entire large case.
- The first transport test distinguished browser from server only. In an added negative control, the test transport received a fourth call when a Docker-approved turn was redirected to a remote transport. Derive the destination independently from the selected provider and reject mismatched, missing, preview, handoff and unpublished targets. The rerun made only the three approved calls.

### Reproduction and limits

After building the workspace, run `pnpm --filter @frontbase/backend test:agent-memory` and `pnpm --filter @frontbase/backend test:agent-memory-mutation`. The first uses SQLite unless `FRONTBASE_TEST_POSTGRES_URL` points at the disposable local `frontagent_test` database on 127.0.0.1. The database helper creates and drops a unique test schema. All 15 isolated mutations had to fail an assertion. The existing backend mutation harness also rejected all 24 weakened controls.

The host resolved synthetic assignments. Real harness requests used intercepted model transports. This gate measures the identity and evidence crossing the boundary, with no generation accuracy claim. No model weights, live customer accounts, external inference or production deployment were used. The [adapter contract](../plans/frontbase-memory.md#sprint-2a-application-contract) details the limits of pre-commit checks. Memory management screens, offline case replication and end-to-end cross-runtime tests remain open for 2H and 2I.

### Verification record

Checks ran sequentially with one workspace package or Vitest worker at a time. The lowest observed free memory at sampled build checkpoints was 3,511 MiB. Samples do not establish peak process memory.

- Recursive checks and build passed. Console staging and pin verification passed for 32 scripts and one stylesheet. All 11 archive budgets and the local host smoke suite passed.
- Agent acceptance passed 33 checks and the MCP suite passed three. The focused agent and offline builder suites passed 298 tests across 31 files. The React test output included an `act` warning.
- Workspace model, profile, cross-application persona, offline API and replication suites passed. Bulk vector tests exercised 64 and 1,000 records. API conformance measured 252 of 334 responses with zero violations. The remaining 82 were 31 external integrations disabled, 50 expected refusals and one blocked fixture.
- The 100-exchange diagnostic ran without its future continuity assertion. The active prompt still lost the original goal and exact ID by exchange 25. It contained the updated budget at exchange 50 and lost it by 75. Keep the 2C gate open.
- Both temporary PostgreSQL instances stopped and their fixture directories were removed. No credential-gated tests, publication or hosted rollout. Next implement the 2B budget planner before changing long-session summarization.

## Sprint 2B

16 December 2026 · Local Smart and Custom allocation in the existing workspace harness. No production rollout.

### What a turn does

- Recalculate before inference, including follow-ups after tools. Keep the stored transcript unchanged. Use the smaller runtime and profile limits. Start early compaction at 2,458 of 4,096 tokens and target 1,843 when feasible. Limit input to 3,072 or the space left after applicable output, reasoning and tool reserves, whichever is smaller. An 800-token reply, 500 extra reasoning tokens and 600 for tools leave 2,196. Disabling early compaction retains the hard limit.
- Keep the current request, instructions, images, required references and selected schemas intact. Pair tool calls and responses by ID. Keep the entire current exchange. Reject oversized or incomplete protected input. Pass untrusted references as quoted user data. The selected plan contains counts and indexes, with no prompt body.
- Settings → Context allocation uses Smart by default. Custom sets targets in tokens or percentages, occupied floors, maxima, priority, borrowing and retention order. The planner can accept core memory and working state from the host. It does not extract or persist task records. That belongs to 2C.
- wllama tokenizes text. The plain Nano estimate uses five wrapper tokens per message plus four for the lead-in. Other framing, images (1,024 each), tool serialization and hosted UTF-8 byte counts are estimates. The hard limit applies to the planner count. A provider with different tokenization needs independent verification. Docker Compose passes the same `FRONTAGENT_CONTEXT` to the host and model.

### Iteration

1. The initial conservative estimate counted 1,806 tokens for a 1,394-token Nano prompt. Calibrating plain text against the pinned template gave 29/29 for the short request, 302/302 for capped history and 1,758/1,758 for Smart. The original 32-exchange fixture priced at 2,941. A 3,400-token required request stopped before generation.
2. A 1,999-token static prefix plus the request occupied the entire 45% target. The first Smart planner dropped the supplied working record and lost all four answers. Smart now gives compact working state room above the soft target, inside the hard ceiling. It attempts the latest exchange when no complete record covers it. Protected evidence is mandatory even with a long prefix. A missing or oversized record cannot declare history redundant.
3. A selected `working` fragment with `coversHistory: true` allows Smart to omit optional prior exchanges under pressure. This requires a trusted host that has verified completeness for the task. Never take the flag from generated prose or untrusted references. Keep raw history when necessary and retain the archive in all modes.

### Per-turn refresh experiment

Run from the worktree with the console dependencies, built agent and pinned `lfm230.gguf` in the fixture directory. Set `CHROME_EXE` to local Chrome. Each command runs in sequence, using one CPU-only wllama Nano session, 4,096 context, six threads and greedy decoding. The runner checks free memory before launch and between cases and closes Chrome on exit.

```sh
node scripts/frontagent-context-4k.mjs <fixture-directory>
node scripts/frontagent-context-4k.mjs <fixture-directory> --refresh
node scripts/frontagent-context-4k.mjs <fixture-directory> --refresh --held-out
```

The two synthetic cases use the same four question forms with different IDs, corrected budgets, corrected cities and programs. The primed instructions contain synthetic dense reference data to exercise 1,500 and 1,999 system tokens within the editor's character limit. The prior conversation starts with the record and 21 intervening exchanges. The script replays identical history for every strategy. A deterministic merge applies verified updates to typed fields before the question. The rewrite arm asks Nano to regenerate the whole JSON record from its previous summary plus changes on every turn, including unchanged turns. It receives no privileged correction after a mistake. This is cheaper than replaying a full archive. The test does not measure extraction from arbitrary chat.

Across the two final runs, 80 replies plus 16 extra summary passes. Medians below pool both cases, with eight answers for each prefix length per strategy. First text includes context assembly and any rewrite. Inputs count the final answer pass. Cold priming ran separately in 19.8–36.1 s for 1,500 and 34.7–56.7 s for 1,999 tokens.

| Strategy | Value present | Exact value only | Median first text, 1,500 | Median first text, 1,999 | Pooled median first text |
| --- | ---: | ---: | ---: | ---: | ---: |
| Smart with history alone | 8/16 | 5/16 | 6.85 s | 2.07 s | 2.55 s |
| Smart with refreshed fields and recent exchanges | 16/16 | 5/16 | 8.98 s | 3.60 s | 5.55 s |
| Smart with verified complete fields | 16/16 | 5/16 | 1.41 s | 1.57 s | 1.44 s |
| Custom, same fields, recent max 0, working min 150 and max 220 | 16/16 | 5/16 | 1.74 s | 1.83 s | 1.83 s |
| Custom, full summary rewritten by Nano each turn | 15/16 | 5/16 | 7.29 s | 6.51 s | 6.51 s |

**Recommendation.** Refresh state on each turn from verified changes. Keep instructions stable. Aim for roughly 1,500–2,000 tokens of total active input when useful, with smaller inputs for simple turns. Leave space for the latest request and state. A 1,999-token system prompt already brought the median complete-record input to 2,075 tokens. This fits but takes longer to prime. Use the most recent relevant exchanges if state is incomplete. Defer a generated summary until needed and reconcile it with verified fields before use.

The historical prompt lost ID and program across both records. The rewritten summary retained the obsolete 19,000 after the budget changed to 24,000 on one 1,999-token case. The answer repeated the stale value. The verified state supplied 51–52 tokens of reference data, including formatting. Its median cached/input counts were 1,515/1,576 and 2,014/2,075 respectively. The largest final answer input was 2,133 tokens. Warm timings varied across runs. Shorter retained history with the longer prefix can reduce warm prefill work.

A value counts when it appears as a separate word ignoring case. Exact format allows trailing punctuation. Extra prose was common. These are repeated synthetic questions, not independent accuracy trials or a replacement for the 1.1d gates. The verified and equivalent Custom arms supplied the same text for these tasks. Small time differences between them can reflect execution order, cache state and machine load. No universal optimum follows from these samples.

### Local verification and remaining limits

- `pnpm -r --workspace-concurrency=1 check` and `build` passed. Targeted TypeScript diagnostics for changed browser and SDK files were clean. The staged console matched 32 scripts and one stylesheet. All 11 package size checks passed. Local host smoke included the Compose binding at 2K, 4K and 8K.
- `pnpm --filter @frontbase/agent test` passed 33 acceptance checks, three MCP tests and the budget suite. Of 1,000 seeded 4K scenarios, 800 fit and 200 correctly rejected oversized protected content. The harness kept an intact 1,150-character result, refused a 3,300-character result before a second request and blocked a 12,001-character payload from both the model and the UI. Fixtures also exercised parallel calls, missing IDs, required evidence, image estimates and reasoning reserves.
- 299 tests across 32 agent and offline UI files passed with an existing React `act` warning. The profile suite round-tripped a Custom draft through publication and rollback. Workspace model, persona, offline sync and replication tests passed. API conformance measured 252/334 responses with zero violations. Of the others, 31 integrations were disabled, 50 were expected refusals and one fixture was blocked. Backend and memory mutation suites detected all 24 and 15 changes respectively.
- Final serialized 4K smoke streamed London with Smart and Custom, without changing stored messages. Repeating identical Smart input reused 1,754 of 1,758 tokens, reducing prefill from 22.925 s to 0.091 s. An identical retry is a best case. Minimum sampled free RAM across the two final refresh runs and smoke was 3,341 MiB. This measures machine headroom rather than per-process memory. All test sessions exited.
- `node scripts/test-frontagent-memory-history.mjs` ran as a diagnostic. Without supplied state, the compatibility path lost the original objective by exchange 25. Exact ID retention was intermittent and the corrected budget was missing by exchange 75. The future `--require-continuity` criterion remains open. Next implement 2C persistence, verified corrections and restart tests.
- This was local validation of the planner, browser inference and hosted contracts. Hosted model transports were fixtures. No live Docker inference, credential-gated providers, production changes, publication or release qualification.

## Sprint 2C

16 December 2026. Local CPU benchmark in [frontagent-continuity.mjs](../../scripts/frontagent-continuity.mjs). [Working state](../../packages/agent/src/control-plane/working-state.ts) is a partial view of one conversation. Each field identifies its source by index within the saved transcript revision. When selecting context, rebuild from the allowed turns so an old snapshot cannot reinstate edited text. Scope grants remain a separate host decision.

### Six controlled comparisons

One headless Chrome profile at a time. Nano LFM2.5-230M Q4_K_M via wllama, 4,096 tokens and six verified threads. The runner checks effective context, native thread count, planned input and actual input on every model pass. It checks free memory between turns. No live identities, secrets or network models. PGlite stored encrypted conversation revisions. The test closed the session, database and whole Chrome process immediately after exchange 50. It relaunched the same disposable profile with the same test key, compared the stored record with the pre-close bytes after JSON serialization and rebuilt the working state before probing. All six configurations restored the same conversation they saved. An inaccurate summary also survives a successful restore.

Each configuration uses the same 100 scripted user turns and fixed assistant acknowledgments. The scored probes are real Nano generations that never enter the next prompt. Each checkpoint at 5, 25, 50, 75 and 100 asks for the objective, case reference, annual limit, outstanding action and status. A hypothetical limit at 18 must have no effect. The active budget changes from GBP 20,000 to 24,000 just before the restart, then to 25,000 at 84. A conditional exception at 78 is superseded at 84. The open-condition check itself is a separate automated assertion. The base and alternative banks have different identifiers, amounts and wording. Each bank requires at least 24/25 correct with zero superseded or hypothetical values. These counts measure repeated value recall, not 25 independent tasks or general language accuracy.

| Configuration | Correct / 25 | Median first text | Median input / cached tokens | Update passes | Total update time |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · Last eight exchanges | 4 | 627 ms | 198 / 165 | 0 | 4.04 s |
| B · Explicit fields plus last exchange | 21 | 581 ms | 119 / 87 | 0 | 4.09 s |
| C · Nano acknowledgement and field in one pass | 2 | 593 ms | 72 / 40 | 100 | 113.90 s |
| D · MiniLM top two user messages plus C | 16 | 1,588 ms | 104 / 0 | 100 | 113.12 s |
| E · MiniLM ordering, explicit fields and conditional quote | 20 | 2,400 ms | 141 / 0 | 4 | 23.42 s |
| F · Nano rewrites its own record every exchange | 3 | 623 ms | 146 / 114 | 100 | 232.44 s |

First text includes probe retrieval and prefill. Update time totals state maintenance, including checkpoint storage and any update generation, separately from probes and browser relaunch. These are local wall clocks on a shared machine. A common transcript and shadow projection support restart assertions in every arm. Only the fields, selected evidence or summary permitted by that arm reach the answer model. The small probes stay well below 4K. The separate long-input regression exercises real allocator pressure.

- A lost the original task as soon as it fell outside the window. B kept the goal at all checkpoints, yet Nano answered with a recent action four times. E made the same mistake at all five checkpoints. E tests a specific extractive trigger when a free-text note leaves the window.
- Neither C nor D produced an update satisfying the strict field contract on any of 16 explicit changes. This measures that joint output format. It does not rule out every constrained decoder. D still retrieved the original user text. The first D implementation mistakenly indexed accepted changes only. Its 2/25 is excluded. The corrected run independently embedded every user turn and verified a ranking at every probe. Seven replies contained an obsolete field value and one used the hypothetical 30,000. At exchange 100 the old 24,000 statement outranked the 25,000 update.
- F dropped the ID in the first five turns, then carried a stale submitted status through three later checkpoints. The 52-token rewrite cap, model and prompt are part of this result.
- Correct means the full target occurs at word boundaries, ignoring punctuation and case, without another checkpoint value for that field. A hypothetical amount also fails. Extra prose can still contain unsupported material. None of the six initial arms reliably returned a bare value. The proposed route to production requires the separate ordinary-prompt comparison below.

### Iterations

Narrowing a direct lookup to one field and any dependent condition improved B to 25/25 and 24/25 (520 and 345 ms median first text) under the extraction instructions. Nano missed the final arrival step. Repeating the test with the actual starter system prompt exposed a much larger problem. The initial substring count was 22/25. Two apparent matches were refusals that repeated a target word. Excluding them gives 20/25 on the first bank. This stricter refusal rule leaves all six baseline scores unchanged. The alternative scored 0/25, repeatedly refusing access to the user's own information even with a supported value in context. These failed runs are retained as controls.

Using the user's own term for each field and adding a copy instruction still gave 20/25 and 0/25. Four short formatting pilots on the alternative bank scored 4/5, 0/5, 3/5 and 4/5. A fifth format, explicitly requesting a verbatim transcription of a single supplied record, scored 5/5 and advanced to the full runs. The system prompt, original transcript, routing query and permission checks remain unchanged. The allocator substitutes a neutral request only in the model input for an unambiguous, single-field read after selecting the record. It charges the actual substitute to the available context.

The next run recovered all 75 requested values across the two banks and a new equipment case. Manual review found eight second paragraphs, including one invented claim about low inventory. Counting every extra paragraph as a failure gives 22/25, 22/25 and 23/25. The final acceptance gate requires one copied value or field line on these probes. It rejects refusals, extra lines, conflicting amounts and invented continuations. The Nano browser path now adds a line stop only to a single-line field read without tools. It preserves existing stop sequences and leaves multiline conditions intact.

The equipment case switches from inspection to installation at exchange 68. It changes the limit twice and changes the outstanding action. It was held out until the verbatim request had been chosen. Its extra paragraph informed the later stop rule, so the final rerun is a regression run.

### Reproduction

Build the workspace and console offline assets. Supply a local model directory containing the pinned `lfm230.gguf`, `mini.onnx` and `mini.tokenizer.json` files. Set `CHROME_EXE` to the installed Chrome executable if needed. Run these commands one at a time.

```sh
node scripts/frontagent-context-4k.mjs "$MODELS" --continuity --modes=ABECDF
node scripts/frontagent-context-4k.mjs "$MODELS" --continuity --modes=B --focus --workspace --gate
node scripts/frontagent-context-4k.mjs "$MODELS" --continuity --modes=B --focus --workspace --gate --fresh
node scripts/frontagent-context-4k.mjs "$MODELS" --continuity --modes=B --focus --workspace --gate --holdout
node scripts/test-frontagent-memory-history.mjs
node packages/agent/test-working-state.mjs
```

The last two commands test the original 100-exchange UUID regression and synthetic case changes, source edits, transcript preservation, conditional limits, profile limits, small section ceilings and browser/hosted prompt construction. Fifty competing cases exercise both paths above the 60% compaction trigger and stay within the 75% hard ceiling.

### Final results with the starter system prompt

| Bank | Correct single-line answers | After restart at 50 | At 100 | Median first text | Median input / cached | First text after restart | Update time for 100 turns |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Admissions | 25/25 | 5/5 | 5/5 | 881 ms | 115 / 83 | 4.73 s | 4.29 s |
| Alternative wording | 25/25 | 5/5 | 5/5 | 888 ms | 114 / 85 | 4.49 s | 2.94 s |
| Equipment | 25/25 | 5/5 | 5/5 | 1,328 ms | 114 / 85 | 9.63 s | 4.60 s |

Each bank clears the 95% minimum independently. All 75 final responses copied the correct field with its label, sometimes in quotes. No second paragraph, old amount, hypothetical amount or wrong case. The median across all probes was 967 ms to first visible text. Native prompt reuse was 5,799/8,582 tokens (67.6%). The first probe after each restart reused zero KV tokens. The timing starts when the probe is submitted, after the browser and database have reopened. No inference pass was needed to maintain the working record. Minimum sampled system headroom was 2,432 MiB, measured across the final three runs. Host load varied. The stop rule cannot be credited with a speedup.

### Verification and limits

- Serial workspace type checks and build passed, including the rebuilt control-plane exports. The initial check used stale declaration files. Console staging, pinned asset checks, all 11 archive budgets, agent tests including 1,000 seeded allocation cases, 302 browser tests in 32 files, history, role, persona, model, host smoke, offline sync and replication tests passed.
- Backend conformance measured 252/334 with zero violations, 31 external-disabled cases, 50 expected refusals and one blocked fixture. All 15 memory access mutations and 24 core security mutations were detected. The broader backend mutation command stopped intentionally at the next suite's initial auth-form baseline. Its aggregate result is incomplete.
- Synthetic, English, explicit updates and single-field lookup probes only. The runner used the real local wllama session, context allocator and encrypted store with fixed acknowledgments and scripted checkpoint writes. It did not exercise arbitrary conversation, open-ended summarization, concurrent devices, a live hosted model or the full chat UI. Hosted checks use fixtures. No deployment, publication or credential-dependent tests. Next validate idempotent event ingestion and episode boundaries in Sprint 2D.

## Sprint 2D

Local experiment on 16 December 2026. Two separate paths preserve the boundary between what a person said and what an application verified.

### What is captured

- Workspace chat checkpoints a question before streaming, the page identifier after a successful reviewed edit and a completed answer. Each revision has the original message IDs. A derived private episode index links the current fields and reviewed edits to the corresponding user messages. A new case, goal change, reset, interrupted exchange or eight-turn limit starts a new group. If the 120 KiB snapshot budget is tight the transcript takes precedence over the working summary and index. Existing records remain readable.
- Visitor chat with saving enabled uses one question ID across pending and answered revisions. A pending question survives in storage but cannot be replayed as an answer. Saving preferences and separation between local and hosted history still apply. Neither chat sends partial text to the archive or converts private messages into shared observations.
- A [trusted host adapter](../../packages/backend/src/api/agent-episodes.ts) accepts bounded user, assistant, application, tool and finish events under the existing live memory assignments. The host must supply the stable task, operation ID, time, sequence, outcome and any structured field. A case, agent or destination supplied by a model is never sufficient. Each task has an independent keyed partition. Original records remain encrypted and inspectable by assigned users. Exact retries acknowledge the stored operation. A reused position or changed payload conflicts.
- The [episode projection](../../packages/agent/src/control-plane/episodes.ts) orders up to 256 observations by **sequence**, even when timestamps disagree. It retains the 16 latest distinct fields with source ID, actor binding, time and kind. A missing sequence suppresses all projected claims. A broken link invalidates the projection but preserves the original observation. A revision change during paging invalidates the read. No model call or embedding update is required to maintain an episode.
- Successful assistant replies close exchanges only. A failed receipt removes an older claim for that field. A cancelled exchange cannot be silently repaired by a finish event. It requires an explicit retry linked to the failed request. A later observation reopens a closed task. The adapter never executes a receipt.

### Iterations

The initial projection lost the cancelled exchange on premature closure. A second test exposed a task that could close with only two finish signals. Keep the failed request inspectable and require actual work plus an explicit final host confirmation. A write initially decrypted an old sync page on every append. The final path reuses the validated encrypted insert, grant recheck and operation receipt directly.

A pilot using a new model conversation per probe stopped on the free-memory guard after five responses. All five copied the field and value in quotes. The pilot had checked bare values only. The revised runner uses a single model slot with prompt reuse disabled and a fresh prompt for every independent question. Its six pilot fields passed the Sprint 2C single-field rule. Report bare copies separately. Do not pool pilots with the scored runs.

### Evidence and answers

[Fixture and gates](../../packages/backend/test/episode-cases.mjs) and [Nano runner](../../scripts/frontagent-episodes.mjs). Each bank has 24 distinct corrections across six fields and three sources. One bank uses normal arrival. The other delivers completion first, leaves a gap, fills the gap and retries each operation. A competing task uses the same source ID. Assistant text repeats an obsolete value. The first city correction pits York against Oslo. The host uses the parsed question to read a field reference. Only its selected text and label, the default workspace prompt and the question reach the browser. Gold values and source IDs stay in the scoring process.

| Measure | Ordered | Reordered and retried |
| --- | ---: | ---: |
| Correct value, origin, author and source ID | 24/24 | 24/24 |
| Wrong or additional sources | 0 | 0 |
| Missing field withheld | 24/24 | 24/24 |
| Wrong recipient and blocked destination withheld | 24/24 each | 24/24 each |
| Withheld during the gap | No gap | 24/24 |
| Supported Nano replies | 24/24 | 24/24 |
| Stale or neighboring substitutions | 0 | 0 |
| Bare values without labels | 0/24 | 0/24 |
| Median first text | 2.351 s | 2.879 s |
| Largest measured input | 117 tokens | 117 tokens |

The same source, gap and permission checks passed independently on in-memory SQLite and temporary loopback PostgreSQL 17. These are repetitions of the same cases. Only the SQLite run fed Nano. One 64-observation reverse-order capture and subsequent projection measured 215 ms and 55 ms on SQLite, 5,376 ms and 752 ms on PostgreSQL. The latter includes local driver and connection overhead. These samples under varying load cannot establish a speedup or a production service target. The Node process reported 92 and 101 MiB RSS respectively, excluding the database server and browser.

CPU-only LFM2.5-230M, Chrome, wllama, 4,096-token window, six threads, one model, no simultaneous builds. Minimum free memory sampled during the final browser benchmark was 1,708 MiB. The test requires 95% in **each** bank and zero incorrect sources. An exact value or its exact field line can have enclosing quotes. Extra claims fail. The unavailable-field checks stop at the adapter before inference. They measure enforced withholding, not a model's ability to decline an unsupported question.

### Verification

- Checked every arrival order of a seven-event comparison in the pure projection. All 5,040 permutations and 13,699 distinct ordered prefixes preserved source identity and withheld premature closure. The lost-acknowledgment test on PGlite and SQLite now sends a pending question followed by the completed exchange under the same key. One logical record survives at version two.
- Serial workspace checks and build passed. Targeted browser type diagnostics were zero. All 322 browser tests in 34 files passed, including incomplete streams, cancelled and failed responses, write review, pending visitor storage and the offline builder. The agent tests passed, including 1,000 seeded context allocations. The history, workspace profile, model, persona, offline sync, replication and local host checks passed. Console staging, pinned assets and all 11 package budgets passed.
- Backend conformance recorded 252 of 334 operations with zero violations, 31 external-disabled operations, 50 expected refusals and one blocked fixture. All 22 memory access mutations were detected, including seven new episode checks. The aggregate unrelated backend mutation suites and credential-dependent remote tests were not run.
- All jobs ran serially. One sample during the console build showed only 491 MiB free, separately from the browser benchmark. A subsequent SQLite rerun took 64 ms to append 64 observations and 17 ms to project them. The difference reinforces the need to treat these local timings as load-dependent.

### Reproduction and limits

Run after the workspace build with the pinned local Nano weights. Use a temporary loopback database for the optional PostgreSQL run. The fixture refuses a remote PostgreSQL URL.

```sh
node packages/agent/test-working-state.mjs
node packages/backend/test/agent-episodes.mjs
node packages/backend/test/agent-memory-mutation.mjs
node packages/frontagent/test/offline-replication.mjs
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes --pilot
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes
```

These are scripted English field reads. The browser experiment combines the real assigned SQLite reference with the real Nano session and allocator. It does not establish general semantic retrieval accuracy, automatic interpretation of arbitrary tool results, live cross-device case enrollment or a production chat integration for case references. Revisable intelligence and erasure are scope for 2E. No public API, deployment or model training.

## Sprint 2E

Local verification on 16 December 2026. The [profile contract](../plans/frontbase-memory.md#6-delivery-and-evidence) distinguishes preferences, facts, decisions and goals. The application explicitly selects which assigned tasks and typed fields form the profile. This work leaves existing saved notes, private conversations and live deployments alone.

### What the tests measure

The [resolver](../../packages/agent/src/control-plane/intelligence.ts) reconstructs the timelines from permitted interaction records. The [encrypted adapter](../../packages/backend/src/api/agent-episodes.ts) revalidates each read, withholds claims if a task has a sequence gap or changes mid-read, and selects the exact value for inference. No extra model pass updates the profile.

The [two frozen synthetic banks](../../packages/backend/test/intelligence-cases.mjs) each cover 12 current and 12 dated single-field questions about cities, budgets, case IDs, next steps, programs and goals. The second bank uses fresh values, reverses delivery, omits then repairs an event and replays operations. Each trial also contains an unconfirmed proposal, a late older record and a different value for the other time period. The harness checks the selected task, source ID, kind and text against independent expectations. It then introduces contradictory evidence, checks that no field value is supplied, and checks a disallowed model destination.

Both banks ran on in-memory SQLite and a disposable loopback PostgreSQL 17 cluster. These are the same test cases on two databases. Only SQLite fed the browser. A separate six-question pilot passed before scoring. The [browser runner](../../scripts/frontagent-episodes.mjs) sends the question, the default workspace prompt and the approved field to a real CPU-only Nano session. The expected source and value stay in the scoring process. Fail a bank below 95% per accuracy measure or on any wrong source, substitution or unauthorized release.

| Measure | Ordered | Reordered with retries |
| --- | ---: | ---: |
| Correct source and value, each database | 24/24 | 24/24 |
| Wrong source | 0 | 0 |
| Conflicts withheld | 24/24 | 24/24 |
| Blocked destinations withheld | 24/24 | 24/24 |
| Supported Nano answers | 24/24 | 24/24 |
| Stale or neighboring substitutions | 0 | 0 |
| Bare values without the label | 0/24 | 0/24 |
| Median first visible text | 1.340 s | 1.776 s |
| Maximum measured model input | 117 tokens | 117 tokens |

Nano ran in Chrome using wllama, 4,096 tokens and six threads. One model slot, fresh input per question, no prompt reuse or concurrent build. Minimum sampled free memory during this run was 2,584 MiB. As in 2D, the answer gate accepts the exact value or a single exact field line, optionally quoted. All 48 replies included the label. First-text timing starts after retrieval. Withholding is enforced by the host before inference. The measurements do not include a model trying to resolve an undocumented discrepancy on its own.

### Failures found and fixed

1. A simultaneous correction in another task won through lexical task ordering. The resolver now uses sequence only for events from the same task at the same effective instant. Independent disagreeing sources produce a conflict. A later correction can replace both. Reversed arrival, validity boundaries, expiry and failed receipts are covered by the [pure checks](../../packages/agent/test-intelligence.mjs). Another 1,000 seeded timelines passed 3,000 supported lookups, 1,000 expiry and 1,000 conflict checks.
2. A direct 2D reference still returned an expired offer that the new profile had withheld. Dated episode references now also require a valid matching source. A newer future receipt cannot make that value current. The original receipt is still available for authorized inspection until erased.
3. The first destination mutation accidentally changed a function signature as well as its call. The mutation now affects just the call. Only a failed behavioral assertion counts as detection.

### Scope and recovery

The [adapter checks](../../packages/backend/test/agent-intelligence.mjs) cover live assignment changes, conflicting CRM evidence, delayed corrections, revocation, profile refresh, historical lookups, recovery after interruption, and reopening storage. Forgetting a field retires it across the enrolled tasks. A simulated connection loss after a retirement receipt hid every affected value on the next read. A retry finished replacing the 18 tagged bodies across two pages. Prior ciphertext and embedding columns were cleared. Replaying a stale receipt did not restore anything. Other fields remained available.

Erasure applies to tagged fields in the enrolled tasks. Independent messages, copies in free text, external systems, backups and already-delivered model output require their own lifecycle controls. An application wishing to collect a retired field again must enroll a fresh task set. This sprint adds no chat-wide mining, public endpoint or production account binding. Only the registered host can identify the full set of tasks and attest to events. An omitted task could hide a conflict, so model or request input must never supply the plan.

The [intercepted transport checks](../../packages/backend/test/agent-memory.mjs) ran the existing browser, Docker and remote harness paths with the new references. Three requests carried only the permitted field. Three conflicts and a subsequent historical read after erasure were blocked before model dispatch. No hosted provider, account, production DB or live browser visitor was contacted.

### Reproduce

Build the workspace and set `CHROME_EXE` and the pinned `MODEL_DIR` first. The optional PostgreSQL fixture requires a disposable loopback test database named `frontagent_test`. Without `FRONTBASE_TEST_POSTGRES_URL` the backend tests use in-memory SQLite.

```sh
node packages/agent/test-intelligence.mjs
node packages/backend/test/agent-intelligence.mjs
node packages/backend/test/intelligence-gates.mjs
node packages/backend/test/agent-memory.mjs
node packages/backend/test/agent-memory-mutation.mjs
node scripts/frontagent-context-4k.mjs "$MODEL_DIR" --episodes --intelligence --pilot
node scripts/frontagent-context-4k.mjs "$MODEL_DIR" --episodes --intelligence
```

### Verification

- Workspace type checks and build passed serially. The console assets, all eleven package budgets, agent tests, 26 targeted browser tests in four files, profile, persona, history, offline sync, PGlite replication, host smoke and episode regression checks passed. The build reported a Vite large-chunk warning and a Node version warning for the example. Local Node was 26.7.0 and the example declares 22.x.
- Backend conformance recorded 252 measured operations out of 334 with zero violations, 31 external integrations disabled, 50 expected refusals and one blocked fixture. All 31 relevant memory mutations failed the intended behavioral checks. Other backend mutation suites and live provider tests were outside this run.
- One memory test flagged the three-letter string GBP inside a serialized row. The original in-memory database had exited, so its exact bytes could not be recovered. A separate synthetic run reproduced a match in authenticated base64 ciphertext on the 16th encryption of text containing no such string. The revised test checks plaintext metadata, canonical encoding, authenticated decryption, receipt binding, current data and purged bodies. It rejects plaintext, fake ciphertext and operation substitution. The first revision had a duplicate test variable, fixed before the three successful reruns with fresh keys and the final mutation pass.
- These results cover typed, authorized profiles. The encrypted log is scanned again for each read. No latency target for full profiles on production databases was measured.

These scripted English checks cover a small registered vocabulary and explicit dates. They do not establish general language understanding, implicit extraction, performance on LongMemEval itself or live multi-device parity. The next sprint is 2F, reviewed knowledge and skill proposals.

## Sprint 2F.1

Local verification on 16 December 2026. The [contract](../plans/frontbase-memory.md#6-delivery-and-evidence) covers private drafts only. No new routes, schema migrations, shared library, automatic publication or changes to live agent behavior.

### Scope and method

- The [matcher](../../packages/agent/src/control-plane/proposals.ts) uses registered outcome codes and the current 2E evidence. Each independent task needs a host-confirmed closure, matching observations and an approved outcome mapping. A [private adapter](../../packages/backend/src/api/agent-proposals.ts) rechecks the assignment, active evidence and receipt revisions on read and save. One encrypted snapshot holds at most 16 proposals per basis. Superseded versions of that snapshot use the existing log cleanup. Stale bases are withheld. Historical encrypted drafts may still exist and require a separate retention policy.
- [Lifecycle checks](../../packages/backend/test/agent-proposals.mjs) include different workspaces, cases, users and agent revisions, duplicate operations, opposing positions, concurrent append, connection reopen, mutation of returned values, assignment revocation, correction, erasure and expiry. Drafts are absent from memory search, summary and get. Procedure steps cannot set tool grants. Manual and agent text are unverified. The author marks opposing positions explicitly.
- A six-case synthetic pilot preceded two [24-case banks](../../packages/backend/test/proposal-cases.mjs) with distinct next-step labels. The first uses ordinary ingestion and the second reverses delivery and retries. Both contain competing observations, a delayed older value, an unconfirmed proposal, an unrelated field and an assistant distractor. Negative cases reuse identifiers in another task with a mismatched condition, unresolved conflict, unknown code or expired result. The tests check both the selected source and the mapped suggestion, withholding for gaps and negative cases, and denial of a remote destination.
- The [Nano runner](../../scripts/frontagent-episodes.mjs) only sees the independently authorized synthetic next step and a short question. It checks the literal value or exact field line, permitting enclosing quotes and terminal punctuation. It submits a correct answer as a one-step agent draft, reopens it and checks the saved step and evidence binding. The scorer runs outside the model. This tests short extraction and draft persistence. It provides no evidence of independent rule discovery, open-ended reasoning or improvement on future tasks.

### Iterations

1. A future-dated completion initially admitted an otherwise eligible proposal. Validate both the closure time and the actual observation time, including a future event with an earlier effective date.
2. A direct call to the pure matcher could combine one task's condition with another task's result. The backend already separated task reads. The matcher now rejects mixed, unregistered and duplicate sources independently. [1,000 seeded histories](../../packages/agent/test-proposals.mjs) checked selection, conflict and missing conditions.
3. Multiple tasks can disagree. The sheet now binds each task to its specific suggestion, deduplicates matching advice and identifies opposing evidence. The regression reuses identical event IDs across different tasks. A source changed during a draft read is withheld.
4. The first mutation of the completion gate failed through a null dereference. A direct eligibility assertion now catches the change. The first timed PostgreSQL run cleared the lifecycle suite and first bank, then hit the local 180-second runner limit. The rerun used an increased test timeout with unchanged acceptance criteria.

### Results

Each bank requires at least 95% separately for source, supported result and abstention. Any wrong source, substitution or unauthorized transfer fails the run. Database runs repeat the same examples, and only SQLite feeds the real browser. Do not add the denominators across adapters.

| Measure | First | Reordered |
|---|---:|---:|
| Source IDs and registered suggestion, SQLite | 24/24 | 24/24 |
| Source IDs and registered suggestion, PostgreSQL 17 | 24/24 | 24/24 |
| Unsupported cases withheld, each adapter | 24/24 | 24/24 |
| Remote reads denied, each adapter | 24/24 | 24/24 |
| Nano supported replies and saved draft checks | 24/24 | 24/24 |
| Wrong sources or substitutions | 0 | 0 |
| Median time to first visible text | 1,646 ms | 1,220 ms |
| Largest input | 114 tokens | 115 tokens |

Chrome, CPU-only Nano, 4,096-token context, six verified threads. One model and no simultaneous builds. The final browser run sampled a minimum of 2,511 MiB free. This is available system memory and does not measure the model's private allocation. The wider serial build and check sequence separately dipped to 425 MiB free.

Workspace checks and build ran serially. The agent suite, 2D and 2E banks, 43 memory access mutations, console staging, 11 package budgets and local host smoke passed. Backend conformance measured 252 of 334 operations with zero violations, 31 external-disabled operations, 50 expected refusals and one blocked fixture. No live provider, deployment, public install, full unrelated mutation suite or credential-gated tests ran.

The [manual offline fixture](../../packages/frontagent/test/offline-replication.mjs) initially counted 1,016 requests for 1,000 vectors under load. Delaying the sender 1.1 seconds after enabling vectors reproduced 16 downloads before the first upload. An automatic continuation left over from the paged source sync overlapped manual preparation. The fixture now cancels each scheduled continuation and checks zero sender downloads. The delayed 1,000-vector run and ordinary 64- and 1,000-vector runs passed the exact upload and download counts. Production scheduling is unchanged.

### Reproduction

Use the local workspace build and pinned model. Leave `FRONTBASE_TEST_POSTGRES_URL` unset for SQLite. To exercise PostgreSQL, run the two backend proposal scripts again with the temporary loopback database described in [the fixture](../../packages/backend/test/offline-database.mjs). Clear that setting before the browser run.

```sh
node packages/agent/test-proposals.mjs
node packages/backend/test/agent-proposals.mjs
node packages/backend/test/proposal-gates.mjs
node packages/backend/test/agent-memory-mutation.mjs
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes --proposals --pilot
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes --proposals
```

Next test redaction, explicit review, restricted audiences, retention and rollback before making any guidance available beyond its private author binding.

## Sprint 2F.2

16 December 2026, local host adapter only. This tests how a private [proposal](#sprint-2f1) becomes available to a restricted audience. There is no automatic change to chat, search, tool execution, production or model weights.

### Scope and source checks

- The [contract](../../packages/agent/src/control-plane/knowledge.ts) and [review adapter](../../packages/backend/src/api/agent-knowledge.ts) operate on an explicit nomination by a trusted host. A reviewer needs shared write access and the separate source review assignment for the same human and agent. A signed preview ticket binds one proposal, one suggestion, the evidence and the exact wording to that reviewer, audience and journal version. A separate publish command must reference an approval. The recipient can request only the active cleared revision for an allowed destination.
- The [redactor](../../packages/backend/src/api/knowledge-redaction.ts) starts from registered content and matches the scrubbed result against the complete application clearance list. It handles explicit private terms and common contacts. It cannot classify arbitrary sensitive text. The host must keep the clearance list and nominations trustworthy. A manual or model suggestion can prompt review, but its private prose never becomes a publishable body.
- The [lifecycle tests](../../packages/backend/test/agent-knowledge.mjs) cover approval, rejection, concurrent writes, retries, permissions, conflicting verified evidence, changed sources, restricted destinations, correct rollback and withdrawal. Retain the approval deadline on rollback. Hide expired entries immediately and prune journal references on maintenance or a later write. Author discard retires the entire private draft snapshot by version. The test checks superseded ciphertext removal and refusal to republish the affected revision. Scheduled cleanup, database backup retention and a review UI remain outside this adapter.
- Six pilot cases preceded [two distinct sets](../../packages/backend/test/knowledge-cases.mjs) of 24 synthetic English cases, half knowledge and half ordered procedures. One uses ordinary ingestion, the other reversed delivery. Every case includes an older observation, an out-of-order competitor and an unverified proposal. Verify task, completion, source ID, draft, suggestion, the full cleared projection and absence before publication. After publication rotate through author revocation, removed clearance, another audience and a missing private term. Count any incorrect source, unauthorized disclosure or substitution as a failure.
- The [browser benchmark](../../scripts/frontagent-episodes.mjs) runs CPU-only Nano in Chrome at 4,096 tokens and six verified threads. The only task data sent to the model is one SQLite-authorized instruction, either the guidance or the first procedure step. The separate scorer accepts an exact value or exact field line with optional quotes and terminal punctuation. This measures faithful short extraction. It does not measure unassisted retrieval, autonomous review, procedure execution or long conversation quality.

### Iterations

1. Replacing the source policy during an authorized read initially returned stale wording. Re-resolve the policy, original author and grants after reading the evidence. Corrected an omitted test helper import and repeated the invalidation checks.
2. A reviewer could preview a sibling proposal if given its ID. Require the host nomination to match source, basis, draft and suggestion. Suppress sibling identifiers, bind the original author throughout and check both recipient grants for each model destination.
3. Added competing outcomes for a matched rule and opposing stances. A suggestion for another task cannot substitute for the task that actually supported the draft. Even an independently cleared wording change requires new approval.
4. History inspection could return a revision whose access was revoked during the next lookup. Recheck all included grants and deadlines before returning a history, and include the source reference and active revision only in the authorized reviewer view. Added a mutation test that removes that last permission check.

### Results

The minimum is 95% for each set with zero wrong sources and zero unauthorized disclosures. The data sets repeat across adapters. Do not add the adapter denominators. The browser test is separate from the approval workflow.

| Measure | First | Reordered |
|---|---:|---:|
| Exact source / published projection, SQLite | 24/24 | 24/24 |
| Exact source / published projection, PostgreSQL 17 | 24/24 | 24/24 |
| Disallowed after a policy change, each adapter | 24/24 | 24/24 |
| Nano exact field value, including labelled answers | 24/24 | 24/24 |
| Nano bare text only | 0/24 | 0/24 |
| Wrong source selections or substitutions | 0 | 0 |
| Median first visible text | 1,119 ms | 1,014 ms |
| Largest input | 114 tokens | 115 tokens |

The six-case pilot also passed with zero substitutions. The first full Nano run scored 24/24 in both sets with zero substitutions and median first visible text at 1,373 and 2,081 ms. The table shows the rerun after the final history check and workspace build. The elapsed times reflect current machine load. They do not establish a speed improvement. The rerun sampled at least 4,778 MiB free. This measures available system memory. Model and database runs were serial, without concurrent builds.

The agent suite, proposal regressions, 58 memory mutation checks, offline replication through 1,000 vectors, serial workspace checks and build, console staging, all 11 archive limits and local host smoke passed. The serial build and checks sampled as low as 1,446 MiB free. The backend conformance gate measured 252 of 334 operations with zero violations. The others were 31 externally disabled operations, 50 expected refusals and one blocked fixture. No live provider, public install, deployment, unrelated mutation suites or credential-gated integrations ran.

### Reproduction

Use a local workspace build and Node with SQLite support. The backend scripts default to temporary SQLite. Repeat the first two scripts with a loopback PostgreSQL test database as required by the [fixture](../../packages/backend/test/offline-database.mjs). Unset `FRONTBASE_TEST_POSTGRES_URL` for the other checks.

```sh
node packages/backend/test/agent-knowledge.mjs
node packages/backend/test/knowledge-gates.mjs
node packages/backend/test/agent-memory-mutation.mjs
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes --knowledge --pilot
node scripts/frontagent-context-4k.mjs <directory-containing-lfm230.gguf> --episodes --knowledge
```

Next, verify discovery and invalidation in Sprint 2F.3. Carry revision attribution into the shared harness, recheck grants on reuse and measure context cost.

## Sprint 2F.3

Local verification, 16 December 2026. See [the host contract](../plans/frontbase-memory.md#6-delivery-and-evidence). This is an explicitly bound, read-only guidance turn. No automatic enrollment of workspaces or visitors, production rollout, new HTTP endpoint, autonomous procedure execution or proof of improved outcomes.

### What changed

- The [publication adapter](../../packages/backend/src/api/agent-knowledge.ts) creates a scoped card for a live revision. A card carries the cleared applicability label and an opaque revision check. Only the trusted host can bind it to a recipient, destination and, for procedures, an existing skill. Neither raw evidence nor the full guidance is sent to the ranker.
- [Discovery](../../packages/agent/src/control-plane/knowledge-discovery.ts) considers up to 24 eligible cards. It tries a unique explicit label and otherwise uses local similarity with a 0.45 minimum and a 0.08 lead. Reject tied or invalid rankings. Require the distinguishing term for parallel labels. A host can require specific qualifiers independently of visible competitors. The [MiniLM adapter](../../packages/console/src/components/agent/miniLM.ts) uses the ephemeral private worker path. This feature creates no new persistent vector index.
- The [shared turn](../../packages/agent/src/workspace-turn.ts) prepares just the current question and one complete reference. The [model boundary](../../packages/agent/src/run-agent-turn.ts) verifies the live publication again after allocation. Private content is outside the system message. No tools or untrusted prior transcript accompany a guidance lookup. An over-budget reference blocks dispatch. The host receives a count-only preparation diagnostic plus topic, revision, kind and optional skill ID. This is not a verified outcome.
- The [device session](../../packages/console/src/components/agent/deviceInference.ts) and [hosted workspace route](../../packages/backend/src/api/routes/workspace-harness.ts) intersect procedures with published skill grants. The host supplies live catalog bindings. A Docker or remote host without a ranker retains explicit label lookup. End-user enrollment and a durable review interface remain separate tasks.

### Test design and iterations

A six-question pilot preceded [two independent 24-topic English sets](../../packages/backend/test/discovery-cases.mjs). Each contains 12 approved facts and 12 approved procedures. Check the original task and observation during publication, then match the requested topic, active revision, received guidance and subsequent steps. The second set reverses both event ingestion and catalog order. No scoring key is given to the model. The database-only runs use literal topic questions with intercepted model transports. The [browser run](../../scripts/frontagent-discovery.mjs) passes the same underlying catalogs, including paraphrased questions, through MiniLM and the real CPU-only Nano runtime. A test adapter passes the shared harness request into local Chrome and returns the generated text through a simulated stream. The test measures generation and content, not production streaming latency.

1. The test initially passed the short ID instead of the pinned browser model name. Fixing the fixture exposed an actual selection miss. “Vendor bill” scored 0.444 for “Supplier invoice” with trailing output-format instructions and 0.528 after excluding that formatting from ranking. Preserve the complete user question for generation. Do not lower the 0.45 threshold.
2. A conditions-first rendering could return the context label. Putting the action first helped. Omitting its field label gave four bare correct pilot replies and two failures. Keep the action label. The previous field-line criterion accepts only the exact value or a single exact `Action: <value>` line after trivial quote and punctuation normalization. Record bare answers separately.
3. The first larger run stopped at 22 questions. All 22 sources were correct, but twice Nano returned the second step. Number later steps explicitly. Rerun both sets. The second step, any additional text or a partial match earns no credit.
4. A harder [routing test](../../packages/backend/test/discovery-cases.mjs) initially picked the wrong campus in four of 30 cases. It guessed when the question omitted the city or named a third city. Require the distinguishing token and test named qualifiers even with no visible rival. Add ten independent year cases. For all 40, score an exact authorized choice or the required abstention. An incorrect source fails the entire suite.
5. Two mutations originally searched for outdated compiled expressions. Correct the targets and explicitly flag a mutation that does not apply. Do not award credit for setup or import failure.

### Results

The minimum is 95% on each set with zero wrong-source selections. The two databases exercise the same cases. Do not add their denominators. A single label or a simple question is not a test of general business reasoning.

| Measure | First | Reordered |
|---|---:|---:|
| SQLite exact topic, revision and guidance with literal queries | 24/24 | 24/24 |
| PostgreSQL 17 same checks | 24/24 | 24/24 |
| Literal matching on the browser questions, including paraphrases | 19/24 | 19/24 |
| With MiniLM on those same questions | 24/24 | 24/24 |
| Correct Nano action lines | 24/24 | 24/24 |
| Bare values without a label | 0/24 | 0/24 |
| Wrong source or cross-topic substitution | 0 | 0 |
| Median ranking time | 173 ms | 174 ms |
| Median first visible model text after ranking and preparation | 1,037 ms | 1,035 ms |
| Median / peak added text tokens | 30 / 33 | 30 / 32 |
| Median / peak complete prompt tokens | 128 / 132 | 128 / 131 |

The same prepared cards were used for literal and MiniLM-assisted selection on identical browser questions. Literal misses were abstentions. Browser weights were already local. CPU-only Nano ran at 4,096 tokens with six verified threads and prompt reuse off. Count the difference between tokenizing the full user message and tokenizing the original question in the same loaded wllama tokenizer. The harness's separate conservative UTF-8 allocation estimate for the fragment averaged 108 units and reached 126. Timings measure individual stages, not end-to-end latency from a click, and include no network latency to a production database.

- The final competing-label challenge, with and without MiniLM, selected all 16 explicit targets, withheld all 24 ambiguous or unsupported questions and chose zero incorrect sources. This is narrow coverage of parallel English labels. It does not guarantee correct entity recognition or exception reasoning on arbitrary text.
- [Lifecycle tests](../../packages/backend/test/agent-discovery.mjs) use browser, Docker and remote request paths with synthetic streaming transports. Eight accepted requests and 35 refused before any provider call on each database. They exercise profile intersections, different accounts, expired access, revocation during ranking, policy and revision changes, withdrawal, rollback, over-budget refusal and attribution. They do not invoke a live Docker model or remote provider.
- Passed 277 agent UI tests across 30 files, agent and prior memory/proposal regressions, 69 memory mutations and offline replication through 1,000 vectors. Passed serial workspace checks and build, console staging, 11 package limits and local host smoke tests. Backend conformance measured 252 of 334 operations with zero violations, 31 external-disabled operations, 50 expected refusals and one blocked fixture.
- One model generation session at a time, with no concurrent builds. Minimum sampled free system memory in the final Nano run was 4,698 MiB. The broader serial run reached 3,223 MiB free. These are system availability samples, not private model memory. No deployment, public install, live credentials or unrelated mutation suites.

### Reproduction

Build the workspace first. The first two tests use SQLite by default. Repeat them with the isolated loopback PostgreSQL [fixture](../../packages/backend/test/offline-database.mjs), then unset `FRONTBASE_TEST_POSTGRES_URL`. The Chrome runs require the pinned `lfm230.gguf`, `mini.onnx` and `mini.tokenizer.json` in the model directory.

```sh
node packages/backend/test/agent-discovery.mjs
node packages/backend/test/discovery-gates.mjs
node packages/backend/test/agent-memory-mutation.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent --pool=threads --maxWorkers=1 --no-file-parallelism
node scripts/frontagent-context-4k.mjs <model-directory> --discover --pilot
node scripts/frontagent-context-4k.mjs <model-directory> --discover --challenge
node scripts/frontagent-context-4k.mjs <model-directory> --discover
```

Next, Sprint 2G should distinguish prepared revisions from actually applied guidance, record verified outcomes and corrections, and compare against a frozen baseline on unseen tasks.

## Sprint 2G

Local verification on 17 December 2026, following the 2F.3 commit `1eb58b5f`. The [learning contract](../../packages/agent/src/control-plane/learning.ts) and [host journal](../../packages/backend/src/api/agent-learning.ts) distinguish selection, actual application and observed result. See the [host example](../plans/frontbase-memory.md#6-delivery-and-evidence).

### What the benchmark measures

The [fixture](../../packages/backend/test/learning-cases.mjs) fixes expected decisions independently of the calculator. Each annual budget is a synthetic, single-currency task. The original rule considers advertised tuition only. The candidate considers net tuition, confirmed scholarships, housing, tuition-only requests and missing costs. Free housing overrides the quoted rent. A scholarship cannot offset more than tuition. If tuition alone exceeds the limit, a missing rent does not prevent a rejection.

A six-case pilot preceded two separate sets of 24 tasks. For each task, present identical amounts and wording to each revision. Reverse catalog order and replay source events in a different order in the second set. A scholarship deadline competes with the budget topic. Require the correct source and revision before any model request. Keep the verifier and expected answer out of the prompt. Accept only a complete matching action, optionally with the exact Action label and trailing period. A partial or unknown action does not reach the calculator.

[The browser adapter](../../scripts/frontagent-discovery.mjs) runs real MiniLM and Nano on CPU with the local 4,096-token profile, six threads, prompt reuse off and one generation session at a time. The harness supplies the actual messages to wllama. The adapter returns generated text through a simulated stream. A host calculator performs the action on a synthetic offer, then a separate fixture compares its decision with the answer key. This measures the combination of retrieval, model action selection and deterministic application logic. It does not establish independent arithmetic, arbitrary tool use, or production accuracy. All questions explicitly name the annual budget topic, so this is not a new paraphrase benchmark.

### Iterations and counterexamples

- The first model pilot selected the right revision 12/12 times. Three answers shortened “Check tuition” to “Action: Check”. Strict matching rejected them. The paired result was incomplete even though the candidate itself returned six complete actions.
- Label the case fields and request the full Action line. Keep the scoring rule. Now 12/12 action lines matched. Correct decisions increased from 2/6 to 6/6. Freeze this format for the two fresh sets.
- A third pilot policy ignored awards and fell from 6/6 to 4/6. The two new exclusions led to a rollback recommendation. The simulated reviewer restored revision 2 as a new revision. The remedy suggested subtracting confirmed awards. This negative control is excluded from the candidate benchmark.
- [Lifecycle tests](../../packages/backend/test/agent-learning.mjs) injected a correction during a read. The first implementation returned an obsolete success. Checking for newer records after verification invalidated that read. The next read saw the correction. The test also covers stale parents, changed verifier evidence, a lost acknowledgement, a changed scope, revoked access, private draft creation and late outcomes after a different revision becomes active.

### Results

| Measure | First 24 | Second 24 as originally labelled | Same second 24 after audit |
| --- | ---: | ---: | ---: |
| Tuition-only rule | 12/24 | 9/24 | 10/24 |
| Revised rule | 24/24 | 23/24 | 24/24 |
| Correct topic and revision, both rules | 48/48 | 48/48 | 48/48 |
| Exact actions, both rules | 48/48 | 48/48 | 48/48 |
| Wrong sources / unknown pairs | 0 / 0 | 0 / 0 | 0 / 0 |
| Previously correct decisions lost | 0 | 0 | 0 |
| Unaffordable offers recommended, original → revised | 4 → 0 | 3 → 0 | 3 → 0 |
| Median ranking time | 88 ms | 71 ms | 77 ms |
| Median first visible model text after ranking and preparation | 3,641 ms | 1,722 ms | 1,977 ms |
| Median extra user-message tokens | 22 | 22 | 22 |
| Median / peak prompt size | 146 / 147 | 146 / 147 | 146 / 147 |

**Label correction.** In the second set, case 13 was initially marked affordable. Tuition of 16,600 less an award of 3,500 plus rent of 3,600 totals 16,700, exceeding the 15,700 cap. Both rules correctly excluded it. The first-use score for the candidate remains 23/24 (95.8%). The same prompts and decisions scored 24/24 on a separate replay with that one label corrected. Keep both labels and check the original threshold as well. The fixture now independently audits expected decisions against available housing allowances before running. A repeated task counts once.

On the audited cases, the candidate included 23/23 eligible offers, excluded 19/19 unaffordable offers and asked for missing details 6/6 times. The original rule included 10/23 eligible offers, excluded 12/19 unaffordable offers and asked for missing details 0/6 times. No other topic was used. All scoring and attribution thresholds apply separately per set. For an unsupported query, use the separate 2F.3 abstention checks.

The timing samples measure individual local stages. They exclude database preparation, verification and the later outcome. Available system memory reached 2,027 MiB during the first full Chrome job and 5,379 MiB during the corrected replay. These are sampled free system memory figures, not process RSS. Builds and model sessions were serialized. A six-thread browser test does not measure production hosting costs.

### Verification and limits

- [SQLite and loopback PostgreSQL 17](../../packages/backend/test/offline-database.mjs) ran the same lifecycle, pilot, rollback and paired decisions. The database-only tests intercept generation with the approved action. They validate persistence and routing. They are repeats of the same questions and contribute no additional independent model trials.
- The lifecycle suite tests a matching failure-linked observation in a completed task, a retry and a later observation with identical text and a different ID. Only the first authorized observation could support that private draft. The [threshold tests](../../packages/agent/test-learning.mjs) require an improvement, a complete comparison and at least 95%. A newly wrong decision still triggers rollback even at 19/20.
- All 84 memory access mutations were rejected, including 15 new checks. The prior competing-label challenge still chose 16 explicit matches and withheld all 24 missing or ambiguous targets. The previous discovery lifecycle allowed eight requests and blocked 35 before dispatch. All 277 console agent tests with a command-only 15 s timeout, the agent suite, memory regressions and PGlite replication tests through 1,000 vectors passed. The offline tests cover existing replication, not offline synchronization of this journal.
- Backend conformance measured 252 of 334 operations with zero violations. The other 82 were 31 disabled external integrations, 50 expected refusals and one blocked fixture. No credentials, production systems or live remote or Docker model calls were used.
- Two default-timeout console runs each passed 276/277. The existing legacy prompt editor test stopped at 5.49 s and 5.23 s against a 5 s limit. Its assertions passed at 5.43 s with a command-only 15 s timeout. No test defaults or editor assertions changed. The suite also logs React act warnings.
- Serial workspace type checks and build, console staging, 11 package size limits and local host smoke checks passed. The backend archive was 2,461,750 bytes compressed against a 2,482,624-byte budget. The example declares Node 22.x. This machine used Node 26.7.0 and pnpm 10.15.1.
- The application supplies signed-in assignments, an immutable evidence resolver and the identifiers to reopen a run. The private log remains encrypted in the existing store. Access ends on revocation or expiry. Physical cleanup and backups are still host responsibilities. Revalidate changed evidence and affected private drafts before any approval. The optional hook adds database work on the request path, especially with a short-lived PostgreSQL connection per query. No automatic enrollment, remote API exposure, new tool rights, training, release or production rollout.

### Reproduction

Build the workspace and run each command separately. The CPU tests use the local pinned files from [2F.3](#sprint-2f3). For a database replay, rerun the backend learning tests with `FRONTBASE_TEST_POSTGRES_URL` pointing to the isolated loopback fixture and unset it before browser tests.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
pnpm --filter @frontbase/agent test
pnpm --filter @frontbase/console exec vitest run src/components/agent --pool=threads --maxWorkers=1 --no-file-parallelism --testTimeout=15000
node packages/backend/test/agent-learning.mjs
node packages/backend/test/learning-gates.mjs
node packages/backend/test/agent-memory-mutation.mjs
node packages/backend/test/compat-conformance.mjs --gate
node packages/frontagent/test/offline-replication.mjs
node scripts/frontagent-context-4k.mjs <model-directory> --discover --learn --pilot
node scripts/frontagent-context-4k.mjs <model-directory> --discover --learn
node scripts/frontagent-context-4k.mjs <model-directory> --discover --learn --replay
```

## Sprint 2G.1

On 17 December 2026 the local host verification adapter extended the [2G journal](#sprint-2g) at `15b8d399`. The [integration guide](../plans/frontbase-memory.md#6-delivery-and-evidence) describes the host responsibilities. This sprint adds no service, automatic enrollment, deployment, credentialed test, fine-tuning or release.

### Scope and experiment

The host chooses the action source and a versioned rule per effect. Null evidence leaves the outcome unresolved. Corrections replace one tip of a chain. A late result can resolve an overdue check. A changed immutable record invalidates the read, even if the revised record would still produce the same verdict. An independent feedback rule cannot produce a learning trace. A proposal still needs the matching private episode, source and review.

- The [case sets](../../packages/backend/test/verification-cases.mjs) cover a readback, delayed confirmation and a case reopened after feedback. Each set has 20 prelabelled outcomes, four guidance entries and five prompt wordings. Success means the correct action and source were selected and the verifier returned the correct state, including failure, harm, pending and overdue. Each set needs at least 19/20 and **zero** wrong-source selections. A missing model answer gets no credit.
- The first browser pilot selected the correct source, then repeated the condition after the action. A first attempt put a stop phrase outside the completion settings and had no effect. Passing it to the decoder suppressed the condition but still allowed a second paragraph. A host-requested single-line response stopped at the first newline. The pilot then passed 6/6. The single-line mode is explicit for machine-readable decisions without tools. Ordinary chat settings and the exact-match check stayed intact.
- The fresh routing set uses twelve new topics, twelve new action phrases and five new prompt wordings. It shuffles all three domains into each catalog and replays the same labelled outcomes in reverse order. This measures routing and extraction under a larger catalog. The repeated outcomes do not increase the number of independent evidence scenarios.
- Browser measurements use local CPU Nano Q4_K_M and MiniLM, a 4,096-token window, six verified compute threads, no prompt reuse and one browser at a time. The question names the topic. The model's job is to return a single exact approved action. The host supplies simulated application evidence only after acceptance. Results apply to this constrained task. Free-form decisions and business impact need separate evaluation.

### Measurements

| Browser run | Exact actions and expected outcomes | Wrong source | Rejected cross-action events | Median first text | Median MiniLM | Peak prompt tokens |
|---|---:|---:|---:|---:|---:|---:|
| Document | 20/20 | 0 | 20 | 1,538 ms | 58 ms | 122 |
| Delivery | 20/20 | 0 | 20 | 1,318 ms | 52 ms | 124 |
| Support | 20/20 | 0 | 20 | 995 ms | 44 ms | 126 |
| Fresh document | 20/20 | 0 | 20 | 2,669 ms | 183 ms | 127 |
| Fresh delivery | 20/20 | 0 | 20 | 2,547 ms | 192 ms | 123 |
| Fresh support | 19/20 | 0 | 19 | 2,502 ms | 173 ms | 127 |

Nano refused fresh support case 3 after correct source selection. No application or observation was recorded for that request. Keep it as a miss. The 95% minimum is met exactly on that set. The first run sampled 4,019 MiB minimum available RAM and the fresh run 1,774 MiB. The latter dipped below the between-request threshold during inference. Performance on this machine varied with concurrent workloads.

### Other checks

- Local SQLite and PostgreSQL 17 each completed all three original 20-case sets with no wrong source. SQLite also completed the three fresh sets with no misses. These tests rotate browser, Docker and remote harness destinations with fixed responses. Live hosted providers remain a separate check.
- Both stores passed [isolation with matching identifiers](../../packages/backend/test/verification-workspaces.mjs), [real SQL readback and late correction](../../packages/backend/test/verification-adapters.mjs) and [lifecycle checks](../../packages/backend/test/agent-verification.mjs). Two workspaces could store opposite outcomes under matching IDs. An interrupted multi-effect write resumed from the same action. A revoked grant during a read blocked commit. Duplicate and forged notifications could not supply proof.
- PGlite replay retained unacknowledged references, omitted client verdicts and never sent the queue through ordinary sync. The application must connect an authenticated transport. No automatic background workers were installed.
- All 99 access mutations were rejected. Earlier memory, discovery and learning tests passed. Conformance measured 252 of 334 operations with 31 external operations disabled, 50 expected refusals and one blocked fixture. Workspace checks and builds, console staging, agent tests, 278 console tests with a command-only 15 second timeout, 11 package budgets and local host smoke checks passed. The example targets Node 22. This run used Node 26.7.0.

### Reproduction

Build the workspace first. Repeat the first command with the isolated loopback test URL from 2G for PostgreSQL, then unset it. Run each command separately.

```sh
pnpm --filter @frontbase/backend test:agent-verification
node packages/backend/test/verification-gates.mjs --fresh
node packages/backend/test/agent-memory-mutation.mjs
node packages/frontagent/test/offline-replication.mjs
node scripts/frontagent-context-4k.mjs <model-directory> --discover --verify --pilot
node scripts/frontagent-context-4k.mjs <model-directory> --discover --verify
node scripts/frontagent-context-4k.mjs <model-directory> --discover --verify --fresh
```

## Sprint 2H

The existing editor exposes three presets. See [integration and access rules](../plans/frontbase-memory.md#sprint-2h-and-2i-integration). A preset contains no user ID or credentials. An assignment stays with its application. Turning off capture suppresses manual note creation and edits. A session-only chat skips saving new conversations. This is separate from note synchronization and does not delete existing conversations. The Loop controls for retaining objectives and shortening history apply to personal conversations. Linked lookups explicitly show the single-question limit.

[Memory Explorer](../../packages/console/src/components/agent/MemoryExplorer.tsx) identifies current statements and their originating messages, corrected values and conversation segments. The linked reviewer path can display revision metadata without copying evidence into a trace. The browser Test panel reports section costs, required input, omissions, the first 32 fragment decisions and prefix reuse from native timing counters when available. The tests reject text injected into diagnostic fields. These are model-input measurements. The panel does not record raw prompts, private excerpts or tool payloads in this trace. Hosted providers do not promise equivalent tokenizer or cache metrics.

[Editor cases](../../packages/console/src/components/agent/MemorySettings.test.tsx) exercise the scope switch, capture settings, corrections and trace boundaries. [Saved profiles](../../packages/backend/test/memory-bridge.mjs) are checked against the live published revision. A preset with no application binding must be unavailable. There is no default shared corpus. A production editor walkthrough, a hosted token inspector and a retention-period editor are outstanding.

## Sprint 2I

The [host fixture](../../packages/backend/test/memory-bridge.mjs) exercises a real SQLite or PostgreSQL database, synthetic authenticated principals, an application-selected record and the Frontbase API. It also captures the final model input for browser, Docker and remote recipients through the real harness. Model functions are test doubles in this fixture. Recipient, agent revision, source, destination, record, device generation and sender are checked again after binding. It tests deletion, the authenticated single-reference endpoint and the published access policy. No live provider or production record participates. The CPU runs in 2J exercise the model runtimes separately.

[Replication tests](../../packages/frontagent/test/offline-replication.mjs) use PGlite and AES-GCM with a private device key, two device identities and a SQLite host. Edits are encrypted drafts. They hide the old value locally and never authorize a response. Tests cover a lost receipt, duplicate replay, another device changing the base version, explicit conflict discard, deletion, sign-out and permission loss. Signed offline access lasts up to 15 minutes. Offline revocation takes effect on reconnect or local expiry. A local expiry must not by itself delete unsent work. A renewal under the same identity can retry it after checking current grants. A fresh permit cannot read the previous permit's cached body. Changing account, agent revision, record or device generation cannot deliver the old edits.

To reproduce, build all packages and run each command separately. Use an isolated test database with the existing PostgreSQL fixture if repeating the host checks with `FRONTBASE_TEST_POSTGRES_URL`. The tests do not provision a hosted model or a production account.

```sh
pnpm --filter @frontbase/console exec vitest run src/components/agent --maxWorkers=1 --no-file-parallelism --testTimeout=15000
node packages/backend/test/memory-bridge.mjs
node packages/frontagent/test/offline-replication.mjs
node packages/backend/test/agent-memory-mutation.mjs
```

## Sprint 2J CPU context measurements

Local Windows CPU run on 17 December 2026. Headless Chrome ran the workspace wllama session. Docker Desktop ran the existing local FrontAgent image `69f9b91b29fb` (llama.cpp b13024) with its server entry point, a single slot, six CPU threads, no GPU layers, a 2,304 MiB limit and one read-only GGUF mount. Docker LFM loads are experiments. The standard Docker launcher still selects Qwen. The [catalog](../../packages/agent/src/browser-models.ts) pins LFM2.5-230M, LFM2.5-350M, LFM2.5-VL-450M and Qwen3.5-0.8B Q4_K_M. Only text was used. The vision projector, image input, concurrent sessions, network transfers and remote inference are outside this matrix.

All 32 model, engine and window combinations initialized. The client checked the context and thread settings and the native timing fields. Chrome reports its worker count. Docker reports its effective slot size and the harness checks the server thread argument. The guard sampled available physical RAM and ended work on low memory. Reported MiB are the minimum **available system memory** for that model during measurement. These are neither process RSS nor GPU usage. One model was active at a time. No concurrent builds.

**First pass.** Each row shows 4K, 8K, 16K and 32K in that order. Warm p95 is the slowest of five follow-ups per setting. The first request includes model initialization and is excluded from warm results. Short replies contain only a few tokens, so their decode rates do not predict sustained generation. The active field follows the background. The stress prompt deliberately repeats one word to reach approximately 58% of each window. A check mark means an exact match, a cross includes formatting errors and a cutoff means the request exceeded 45 seconds. A cold pass also requires first text in 15 seconds. Only Docker Mini and Docker Qwen at 4K passed the initial stress input and all five subsequent turns in time.

| Runtime | Model | Exact short replies | Warm p95 ms | Fresh stress input seconds | Short median tok/s | Median reused tokens | Free MiB |
|---|---|---|---|---|---|---|---|
| Chrome | nano | 20/20 | 227 / 339 / 253 / 337 | 37.05 × / cutoff / cutoff / cutoff | 86.95 | 159 | 4819 |
| Chrome | mini | 20/20 | 506 / 471 / 425 / 417 | cutoff / cutoff / cutoff / cutoff | 62.61 | 159 | 4522 |
| Chrome | vision | 20/20 | 729 / 764 / 404 / 507 | cutoff / cutoff / cutoff / cutoff | 57.07 | 159 | 4466 |
| Chrome | qwen | 20/20 | 1455 / 1512 / 1600 / 1907 | cutoff / cutoff / cutoff / cutoff | 20.13 | 163 | 3382 |
| Docker | nano | 12/20 | 42 / 60 / 58 / 58 | 2.87 × / 10.38 × / 27.7 × / cutoff | 213.6 | 156 | 4443 |
| Docker | mini | 20/20 | 88 / 520 / 71 / 86 | 6.57 ✓ / 16.18 × / 41.05 × / cutoff | 129.32 | 159 | 4098 |
| Docker | vision | 20/20 | 184 / 137 / 67 / 73 | 9.59 × / 15.49 × / 38.51 × / cutoff | 133.36 | 159 | 4244 |
| Docker | qwen | 20/20 | 327 / 513 / 430 / 347 | 13.74 ✓ / 30.12 ✓ / cutoff / cutoff | 43.8 | 163 | 3283 |

**Second pass.** At a configured 32K, replace the repeated token with varying sequences of short words and step input from 128 tokens until first text exceeds 15 seconds or no text is produced. The 15-second limit and warm p95 of five seconds with at least five decoded tokens per second were [declared before measurement](../plans/frontbase-agent-consolidation.md#memory-sprints). A single prompt per depth gives a screening range only. The rightmost columns cover a different test, twenty corrections projected from task facts using the working-state parser into 40 input tokens for Liquid and 45 for Qwen. This isolates the benefit of narrowing. It does not include the full Workspace Agent prompt. All 160 of those compact requests returned the correct identifier.

| Runtime | Model | Last contiguous exact step within 15 s | First failure after that step | Compact p95 ms | Median decode tok/s | Free MiB |
|---|---|---|---|---|---|---|
| Chrome | Nano | None | 128 returned 5 | 470 | 72.05 | 3922 |
| Chrome | Mini | 768 in 11.93 s | 1024 truncated the ID | 713 | 58.97 | 3835 |
| Chrome | Vision | 512 in 8.27 s | 768 truncated the ID | 595 | 65.16 | 3842 |
| Chrome | Qwen | 384 in 12.10 s | 512 took 15.39 s | 1290 | 19.41 | 2742 |
| Docker | Nano | None | 128 missed strict format or value | 83 | 178.85 | 4317 |
| Docker | Mini | 768 in 1.79 s | 1024 truncated the ID | 154 | 130.37 | 4177 |
| Docker | Vision | 512 in 2.13 s | 768 missed the ID | 131 | 130.50 | 4029 |
| Docker | Qwen | 2048 in 12.30 s | 3072 took 18.10 s | 345 | 43.03 | 3060 |

The Docker Mini probe at 6144 produced no text after 20.06 s and cannot supply a first-text or credible decode rate. Docker Mini recovered at 1536 after the 1024 failure. Docker Vision recovered at 1024 through 2048. Report the first failure because reliability was non-monotonic. Repeated or shuffled word strings are artificial and can trigger copying. The results show no basis for advertising a full 32K interactive prompt. Keep 4K as a starting window and target a much smaller active input for low latency. Neither the 60% compaction threshold nor the 75% hard ceiling implies that a prompt near that ceiling is interactive.


### Reproducing the CPU matrix

Use a clean shell and local files from the pinned catalog. Set `CHROME_EXE` to a compatible installation. The model directory should contain `lfm230.gguf`, `lfm350.gguf`, `vl.gguf`, `qwen.gguf` and `mini.onnx` and `mini.tokenizer.json` for discovery. Override the last GGUF name with `FB_QWEN_FILE` if needed. Set `FB_SERVER_IMAGE` to a prebuilt local FrontAgent image with /app/llama-server. The [capacity harness](../../scripts/frontagent-capacity.mjs) binds an ephemeral localhost port and removes each CPU test container. It verifies file lengths, context size and thread settings. Run one command at a time.

```sh
node scripts/frontagent-context-4k.mjs <models> --capacity
node scripts/frontagent-capacity.mjs <models> --docker
node scripts/frontagent-context-4k.mjs <models> --discover --compare --bare
node scripts/frontagent-context-4k.mjs <models> --discover --compare
```

Repeat the first two commands in separate configurations.

- For the word-sequence screen set `FB_WINDOWS=32768` and `FB_STEPS=1`.
- For the corrected record matrix unset both variables and set `FB_LOOKUPS=1`. The default is 20 trials per cell. A second error or a stale value stops the cell. This logs failed cells independently of process exit. Inspect each result and any interruptions or skipped cells.
- For increasing active inputs set `FB_LOOKUPS=1`, `FB_WINDOWS=32768` and `FB_ACTIVE=1`. This rotates the start of the prefix between steps and uses a separate set of identifiers. Each configuration runs with fresh sessions. There is no cross-model inference concurrency.
- For a control set `FB_LEGACY=1` to omit model identity during field projection. `FB_OFFSET` selects an alternate identifier range. The repeated inputs in each test are paired comparisons, not independent observations.

### Restored conversations with the workspace prompt

The first 4K run passed all six LFM cells. It stopped Qwen after two refusals in Chrome and two refusals in five Docker requests. The allocator retained the right evidence. Qwen objected to looking through conversation history or copied the instruction line. Changing only the record heading still produced copying. Replacing the transcription request with a question about the quoted value solved both Qwen cells, but Nano began answering with a new “Value” label and Mini occasionally dropped digits. The final [allocator](../../packages/agent/src/control-plane/context-budget.ts) retains the explicit Liquid copy request and shortens Nano's record heading, uses the shorter question for the Qwen3.5-0.8B identifiers and retains the same data-only boundary, required evidence and attached conditions. The browser and server pass the model ID separately from user text. No wider template or policy change.

A serialized transcript contained 296, 588, 1,174 or 2,344 messages, an original reference, a user correction and a misleading assistant response. The harness restored those messages in memory, ran `workingTurn` and `fitChatContext` and asserted the absence of the former reference before inference. This measures reconstructed input. It bypasses UI, conversation storage size limits and network transport. Six CPU threads, temperature zero, no tools or images, single-line format and 12 output tokens. Strict identifier equality after stripping wrapping quotes, a final period or “reference:” only. Any other label, prose, wrong value or refusal fails. A stale ID is a separate veto.

In order of 4K, 8K, 16K and 32K. Each entry in the correct column is out of 20. Warm first text excludes initialization. Input at the model was 100 tokens for Nano, 114 for Mini and Vision and 104 for Qwen. Zero stale responses in 640 calls. These are 20 questions repeated across configurations, with the same field type. The longest first request including initialization was 10.60 seconds. A zero in the prefix column is the reported count with missing counts treated as zero.

| Runtime | Model | Correct per window | Warm p95 ms | Median decode range tok/s | Median cached tokens | Minimum free MiB |
|---|---|---|---|---|---|---|
| browser | nano | 20 / 20 / 20 / 20 | 356 / 479 / 320 / 331 | 68.86–72.32 | 68 / 68 / 68 / 68 | 4096 |
| browser | mini | 20 / 20 / 20 / 20 | 792 / 584 / 518 / 692 | 50.53–52.25 | 82 / 82 / 82 / 82 | 3989 |
| browser | vision | 20 / 20 / 20 / 20 | 739 / 733 / 519 / 826 | 39.09–52.56 | 82 / 82 / 82 / 82 | 3981 |
| browser | qwen | 20 / 20 / 20 / 20 | 2524 / 1849 / 2989 / 2266 | 20.66–21.7 | 54 / 54 / 54 / 54 | 3301 |
| docker | nano | 20 / 20 / 20 / 20 | 147 / 155 / 170 / 187 | 138.5–146.03 | 0 / 0 / 0 / 0 | 4631 |
| docker | mini | 20 / 20 / 20 / 20 | 340 / 304 / 543 / 326 | 91.04–108.72 | 0 / 0 / 0 / 0 | 4447 |
| docker | vision | 20 / 20 / 20 / 20 | 292 / 335 / 304 / 330 | 104.97–106.4 | 0 / 0 / 0 / 0 | 4495 |
| docker | qwen | 20 / 20 / 20 / 20 | 393 / 380 / 737 / 504 | 43.67–45.11 | 54 / 54 / 54 / 54 | 3621 |

### Increasing active input

The configured context was 32K for this follow-up. Added rotating paragraphs of general workspace background to the system prompt, retained the current correction at the end of the request and measured actual input from the model. Each step used the same 20 fresh identifiers, disjoint from the short-window matrix. The first call after rotating the prefix measures fresh input with weights loaded. It had zero reported prefix reuse at every step. The other 19 measure the benefit of caching. Stop on the first failing step. The aggregate scores count only the steps shown in the passing column. No further calls on a step that already missed latency. These are tested points. The largest passing point need not be the maximum possible input between steps.

Nano's initial wording gave 0/2 at 234 tokens on each engine. The assistant either refused or added a preamble. Replacing the duplicate lead-in with a 14-token shorter record heading while preserving the data boundary and copy request passed all six Chrome depths and ten Docker depths. This ablation changed the projected message after allocation for measurement. The same wording now runs before allocation in the shared code. The original, fresh and holdout 4K Nano continuity tests then passed 25/25 each. They each restart the browser after exchange 50 and reach 100 exchanges. All 75 values matched the source with no wrong values. They kept labels, so zero were byte-for-byte bare values. Rerun `--continuity --modes=B --focus --workspace --gate` in a clean environment and repeat with `--fresh` and `--holdout`.

Metrics after the correct count apply to the largest passing step. p95 means first visible text for the warm calls. Reuse and decode are warm medians.

| Engine | Model | Passing active input tokens | Correct | Fresh ms | Warm p95 ms | Reuse | tok/s | First stop |
|---|---|---|---|---|---|---|---|---|
| browser | nano | 220, 339, 458, 577, 815, 1053 | 120/120 | 11407 | 512 | 1021 | 55.23 | 1529 in 18.15 s |
| browser | mini | 234, 353, 472, 591, 829 | 100/100 | 13048 | 947 | 797 | 42.51 | 1067 in 17.35 s |
| browser | vision | 234, 353, 472, 591, 829 | 100/100 | 12698 | 1188 | 797 | 41.8 | 1067 in 18.11 s |
| browser | qwen | 224, 343, 462 | 60/60 | 13975 | 1794 | 412 | 19.9 | 581 in 17.61 s |
| docker | nano | 220, 339, 458, 577, 815, 1053, 1529, 2005, 2957, 3909 | 200/200 | 7106 | 1266 | 3393 | 80.79 | Allocator stopped next input |
| docker | mini | 234, 353, 472, 591, 829, 1067, 1543, 2019, 2971, 3923 | 198/200 | 10608 | 2353 | 3407 | 64.53 | Allocator stopped next input |
| docker | vision | 234, 353, 472, 591, 829, 1067, 1543, 2019, 2971, 3923 | 200/200 | 10642 | 2443 | 3407 | 61.53 | Allocator stopped next input |
| docker | qwen | 224, 343, 462, 581, 819, 1057, 1533, 2009 | 160/160 | 11349 | 1388 | 1959 | 33.47 | 2961 in 18.62 s |

Across 57 passing steps, 1,138 of 1,140 outputs matched. Docker Mini added an unsupported condition to reference 1713 at 1,067 and 2,019 tokens. Both steps scored exactly 19/20, and both errors are retained. No output selected the stale reference. The other profiles reached at least 19/20 on each passing step. The smallest sampled headroom across the active tests was 2,473 MiB. The higher Liquid Docker step stopped in the allocator before inference. A conservative byte estimate of the required system text exceeded the planner's reserve for input. No model error or limit should be inferred at that step. Using a trusted model tokenizer on the hosted path merits a separate test.

These numbers apply to a short authorized record ending a known prompt with substantial prefix reuse. They do not measure recall from the middle of an unstructured transcript. The repeated-word screen and the structured workload give different results. A larger configured context is useful for optional headroom. Apply the smaller measured targets when interactive latency matters, and measure representative tasks again before enabling any automatic increase. No change to the default context, Docker model, sharing or enrollment.

### Memory strategies with generation held constant

[Comparison harness](../../scripts/frontagent-memory-comparison.mjs), Nano 4K, six CPU threads and MiniLM when ranking is needed. Each column reports the original bank, another 24 workflows and a holdout with incomplete topic queries. Each bank contains 24 supported and 24 unsupported questions. A correct answer requires the intended topic and the complete action. A selection on a negative, the wrong topic or an answer from another entry counts against the wrong-source gate. The measured response times include ranking, context construction and model execution when called. No memory deliberately withholds every answer. Recent limits candidates to four. Lexical uses the authorized topic labels. Semantic adds similarity and a margin check. Intelligence reads the consolidated field after a correction and an unverified proposal. Reviewed uses a published revision. The test supplies short answers and no tools. It tests action recall, not external task success.

| Path | Correct sources | Correct supported answers | End-to-end p95 ms | Median input | Median cached |
|---|---|---|---|---|---|
| none | 0 / 0 / 0 | 0 / 0 / 0 | – / – / – | – / – / – | – / – / – |
| recent | 3 / 3 / 4 | 3 / 3 / 4 | 4501 / 349 / 406 | 119 / 120 / 119 | 0 / 87 / 87 |
| lexical | 19 / 20 / 21 | 19 / 20 / 21 | 540 / 398 / 445 | 120 / 120 / 120 | 87 / 87 / 87 |
| semantic | 24 / 24 / 24 | 24 / 24 / 24 | 977 / 494 / 498 | 120 / 120 / 120 | 87 / 87 / 87 |
| intelligence | 24 / 24 / 24 | 24 / 24 / 24 | 563 / 520 / 486 | 120 / 120 / 120 | 87 / 87 / 87 |
| reviewed | 24 / 24 / 24 | 24 / 24 / 24 | 509 / 503 / 836 | 120 / 120 / 120 | 87 / 87 / 87 |

Every arm withheld 24/24 unsupported questions on all three sets with zero wrong selections. The first replay had picked “Missing parcel” on the generic word “parcel”. After removing request framing, a strict subset of a longer title cannot qualify through similarity alone. The holdout probes incomplete names in unrelated domains. Every reviewed bank passed the 95% threshold for both source and response. The recent and lexical baselines missed supported questions. The no-memory control makes no model call and cannot measure spontaneous hallucinations.

The first control gave the non-reviewed arms a bare field and a different prompt. Even with 24/24 sources, semantic and consolidated reads then generated only 23, 17 and 24 exact actions. On the matched prompt, the difference disappeared. The evidence supports a benefit for semantic routing and prompt structure. These short tasks provide no incremental accuracy evidence for review over equally well formatted, correct facts. Review controls who can approve an action and what evidence supports it. The fixed execution order, cold first call and prefix reuse also limit speed comparisons. Minimum free RAM during the matched run was 3,852 MiB.

## Local release checkpoint, 17 December 2026

The working tree after Sprint 2G commit `15b8d399` was tested locally. Its package manifests still identify 0.6.0. These tarballs are local candidates. Neither the npm registry nor any production deployment was updated.

- Passed recursive pnpm checks and builds with workspace concurrency one, console staging, agent tests, 286 console tests in 31 files and a separate TypeScript check of 14 edited console files. The console command used a 15 s timeout per test on this machine. No repository timeout was increased.
- Passed SQLite memory, episode, intelligence, proposal, discovery, learning, verification and bridge tests. The three original verification sets each scored 20/20 with 20 negative controls blocked. The separate PostgreSQL 17 bridge fixture passed, including signed renewal and live grant changes. The encrypted PGlite replication suite passed reconnect, receipt loss, conflicts, deletion, renewal after expiry, isolation on the same device and denied replay.
- All 105 memory access mutations failed as expected. Compatibility conformance reported zero violations with 252/334 measured, 31 external-disabled, 50 expected refusals and one blocked fixture. This is partial route coverage.
- Passed all 11 compressed and unpacked package budgets. The backend and compiler have only 9,526 and 1,485 bytes of compressed headroom respectively. The combined framework measured 26,817,862 bytes compressed and 104,276,837 unpacked.
- The initial Docker release proof failed on the tools service. Compose referenced a service and child module missing from the npm template manifest. Added `tools-service.mjs` and `tools-execute.mjs` to [staging](../../packages/frontbase/stage.mjs) and matched generated files to the repository for both CLI scaffolds. Repeated recursive checks, build, staging, budgets and the full consumer proof in a new directory.
- [Clean consumer proof](../../packages/frontbase/test/release-consumer.mjs) passed all 11 archives under strict NodeNext and Bundler resolution, including 97 full package imports. Node, Docker Compose, local Workers with D1 and the local Vercel function with HTTP libSQL all passed health, first-admin creation, setup closure, console asset and published page checks. The agent, tools, Garage, Redis, Postgres and Frontbase services passed Docker health. The setup task exited. No proof containers or related benchmark, server or database processes remained.

Run these commands sequentially from the repository root. The consumer proof needs Docker and npm dependencies. It creates disposable projects and a local package registry.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
pnpm console:stage
pnpm --filter @frontbase/agent test
node packages/backend/test/compat-conformance.mjs --gate
node scripts/quality/package-sizes.mjs
pnpm --filter @frontbase/example-cf-full smoke:host
node packages/frontbase/test/release-consumer.mjs --serial
```

**Open verification.** Repeat the shared-record workflow with an enrolled host, real user and agent grants, two physical devices and an authorized live remote destination. Confirm online revocation, offline expiry, same-identity renewal and pruning explanations in the visible editor. Expand beyond English, short text fields and brief actions before treating these measurements as general conversation, visual, tool-execution or cross-provider limits. No fresh three-profile 93-turn suite, mobile eviction run, public npm install of these changes, hosted Cloudflare, hosted Vercel or production credential checks were run in this checkpoint.

## Cross-machine rollout check · 17 December 2026

[PR #71](https://github.com/drmoyassine/frontbase-framework/pull/71) merged as `a8b1ef1d` after [contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49966697649). Study in USA and Frontbase Cloud passed zero-traffic probes before promotion. Their deployed console entries matched the corresponding build hashes. The VPS built the merge from main and all six long-running services became healthy. On each host health returned 200, setup stayed closed and unauthenticated linked-memory requests returned 401.

**Boundary.** The test application used the merged backend with PostgreSQL 17 on loopback, two published profiles and synthetic cookie-authenticated sessions with separate device keys, signed permits and live assignment lookups. A test relay forwarded requests from a separate Linux browser over its authenticated automation connection. The database stayed private. The browser stores used encrypted Frontbase device entries in PGlite. Each run checked 32 database assets from Study in USA and the VPS against the build. Production customer assignments and accounts were unchanged. Shared-record offline sync requires the [host integration](../plans/frontbase-memory.md#sprint-2h-and-2i-integration).

| Clients | Verified current reference | Live Workers AI first token | Text updates |
| --- | --- | ---: | ---: |
| Windows Chrome and Edge with separate profiles | 7162 | 1,397 ms | 11 |
| Windows Chrome and Cloudflare Browser Run on Linux | 8367 after a remote offline correction | 1,233 ms | 11 |

Both runs tested competing edits, an offline queue across a Chrome restart, duplicate replay, explicit conflict resolution, offline expiry, renewal with a fresh read, authorized agent transfer, unrelated-case rejection, permission withdrawal, synchronized deletion, revoked device replay and a different login. The isolated Workers AI binding used `@cf/google/gemma-4-26b-a4b-it`. Each run sent one current reference. The harness excluded prior private messages and competing values. Agent denial before inference and user denial afterward each returned 403 without another model call. These are two functional checks, not an accuracy sample or a mobile hardware test.

**Clock regression.** The initial Linux run rejected the default permit before sync. The remote clock lagged the issuer by roughly 0.4 seconds, making a full 15-minute permit look too long. The successful cross-machine run requested 14 minutes explicitly. The [regression test](../../packages/frontagent/test/offline-replication.mjs) reproduces a 500 ms lag and checks the shorter default. Explicit signed expiries remain intact. The device still rejects permits over 15 minutes and closes an active handle on clock rollback.

## Deployment at 6f95fe71

On 17 December 2026 [PR #72](https://github.com/drmoyassine/frontbase-framework/pull/72) passed [its checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/49970847036) and [main contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49972644823). The merged tree matched the tested head. The signed default became 14 minutes. The maximum remains 15 minutes. The 500 ms regression failed on the previous default and passed on the new one.

| Host | Active deployment checked on 17 December | Result |
| --- | --- | --- |
| Study in USA | `f37d7faa-1524-41ba-b000-11f426972094` | Zero-traffic probes passed, then 100% served the new version. Console hash matched and all 23 bindings were preserved. |
| Frontbase Cloud | `1467b488-e934-46b6-838c-75b979e0a505` | Same promotion checks. Both console entries matched and all 17 bindings were preserved. |
| Self-hosted VPS | EasyPanel `cmxr1bwsl06q808p7e2n8csdh` | Built merge #72 from main. The running image matched the build digest. Six persistent services were healthy. The Linux console hash differed from Windows. Memory controls and database worker were present. |

All three hosts returned HTTP 200 for health, kept setup closed and returned 401 for anonymous linked-memory access. The post-merge checks measured 252 of 334 API contracts with zero violations. The remaining routes comprised 31 external-disabled, 50 expected refusals and one blocked fixture. All 105 memory access mutations were rejected.

The two-machine exercise above ran twice with the new default. It used independent encrypted PGlite stores on Windows Chrome and Linux Chromium, an isolated application using PostgreSQL 17, synthetic authenticated identities and a real Workers AI Gemma 4 binding. Each run verified 32 deployed database assets. The account and assignment tests were separate from the production health probes.

| Run | Verified reference | Text deltas | First token | Total model turn |
| --- | --- | ---: | ---: | ---: |
| Before promotion | 8367 | 11 | 1.264 s | 4.508 s |
| After promotion | 4926 | 11 | 11.281 s | 15.670 s |

The final remote offline correction replaced 2638 with 4926. The local user received the corrected reference. The outgoing model request excluded old, competing and unrelated private values. Browser restart, single replay, explicit conflict resolution, expiry offline, renewed access with a fresh read, assignment removal, synchronized deletion, generation rotation and new-login isolation passed. Revoked access caused no additional model request. Two calls do not establish a latency percentile or a model accuracy rate.

The [next acceptance work](../plans/frontbase-agent-consolidation.md#sprint-2k--production-acceptance) uses actual application sign-in, published assignments and a visible editor walkthrough. The checks above cover neither personal data sync under a production identity provider nor physical phones. These releases left public npm versions and existing customer assignments unchanged.

## Sprint 2K.1

17 December 2026, development branch `codex/agents-dashboard` based on `6f95fe71`. The [dashboard](../../packages/console/src/components/dashboard/AgentsDashboard.tsx) reuses the workspace editor, Local Edge visitor profiles and FrontAgent keys. The source [guide](../guides/frontagent-records.md) covers assignment and removal. Existing prompts, live workspaces and npm versions stay unchanged.

### Correct sources and answers

| Application | Approved field | First Nano run | Explicit copy instruction | Low-memory repeat | Wrong source |
| --- | --- | ---: | ---: | ---: | ---: |
| Equipment servicing | Technician code | 20/20 | 20/20 | 20/20 | 0 |
| Order fulfillment | Courier code | 19/20 | 20/20 | 20/20 | 0 |
| Project delivery | Reviewer code | 20/20 | 20/20 | 20/20 | 0 |

The [browser test](../../scripts/test-frontagent-records.mjs) uses the built Workspace Agent, Chrome and the stock Nano model. It authenticates separate operator and reader accounts, creates two published agents, inserts a competing record and supersedes an older value before each question. For every response the browser must receive the requested record ID and exact current fact. The only number in the answer must match the current value. An old or competing value fails the bank immediately. Minimum 19/20 **in each application**, zero wrong sources. Each bank uses five question forms with varying four-digit values. These are extraction tests with a host-selected record. They do not establish a 95% success rate on arbitrary retrieval, conversations or tools.

The low-memory repeat starts a fresh browser per bank and opts out of the unrelated personal history worker in that disposable browser. Record access checks remain enabled. The earlier two full runs used the normal personal sync setting. An additional default-mode retry completed 20/20 equipment cases before the guard stopped the next bank. Interrupted runs are excluded. The low-memory repeat recorded a minimum of 2,204 MiB free. Product defaults are unchanged.

The first failure returned only the last digit of `2384`. The current field had reached the browser intact. The [test application](../../packages/backend/test/record-application.mjs) now asks its agents to copy names, numbers and identifiers exactly. The rerun retained this case in each bank and generated 19 fresh values per bank. The model weights and existing published profiles were unchanged. In the first repeat, median send-to-complete times were 2.96, 2.72 and 2.86 seconds in table order. Sampling found at least 2,795 MiB free in the first run and 3,057 MiB in the repeat. An improved run with different inputs alone cannot establish a causal effect.

### Authorization and isolation

The [backend test](../../packages/backend/test/record-connection.mjs) inspected the actual request immediately before a controlled completion. It passed 20/20 in each application, separately on SQLite and in a disposable PostgreSQL 17 application on the VPS. The test exercised password sign-in, publication, a different account, a different record, wrong tenant, workspace, source, type and field, stale revision, independent user and agent revocation, device rotation, replay, re-enrollment, deletion and session invalidation. Unavailable references fail before a successful stream can start. The harness rechecks access before inference. A status check returns only the current revision. The controlled completion carries no model quality score.

The VPS run used an isolated service with the built adapter, route and tests over the installed runtime, no published port, no production database and no external network. The completion check for deployment `cmxr7629s06x708p7epdb00pd` required a zero test exit. The temporary service was removed. PostgreSQL persisted authenticated users, revisions and entries during the run. The application supplied assignments and device enrollments from a disposable registry. Production hosts must supply those lookups from their own trusted data.

### Browser and recovery checks

The studio walkthrough used a separate disposable PostgreSQL 17 database, authenticated Frontbase accounts and one Windows machine. In each of the three applications the operator published through the UI, verified the expected denial without an assignment, then gained access after assignment. An encrypted PGlite correction survived a disconnected browser close and replayed after restart. An independently signed-in second Chrome profile checked the source in Memory Explorer. Nano answered with 6284, 7435 and 8531 respectively. The minimum sampled available memory was 2,254 MiB. The 390 px viewport test opened the navigation drawer, selected Infrastructure, returned to AI Agents and checked for horizontal overflow. It is desktop Chrome at mobile width.

The second-machine attempt hit Cloudflare Browser Run HTTP 429 on all three attempts, including a retry after a cooldown. A separate run stopped at the RAM preflight. The earlier Linux proof used a different build and fixture, so the new signed-in **two-machine** case remains open. No production device passphrase was changed.

The prepared builder ran against a disposable local production build with SQLite and a loopback origin. It prepared Nano, MiniLM and encrypted storage, stopped the origin, restarted Chrome offline, rejected a wrong passphrase and unlocked with the correct one. Reloading during the first save reopened the previous name. Waiting for save completion before leaving the editor preserved the edit. A separate new local page and a note also survived restart. On reconnect a concurrent server edit caused review. The explicitly accepted copy returned HTTP 201 as a separate private page. The server edit stayed intact and the other local draft stayed local. The minimum sampled free RAM for the completed run was 2,548 MiB. This does not cover interruption during a save, layout preview on the target hosts or offline inference with every model.

### Reproduction and boundaries

Run one job at a time. From the root, build the workspace, run `node packages/backend/test/record-connection.mjs` and repeat with the [disposable PostgreSQL fixture](../../packages/backend/test/offline-database.mjs). For actual answers set `CHROME_EXE` if necessary and run `node scripts/test-frontagent-records.mjs <model-directory>` with `lfm230.gguf`, `mini.onnx` and `mini.tokenizer.json`. Append `--no-personal-sync` to reproduce the low-memory repeat. Add `maintenance`, `dispatch` or `projects` to rerun just one bank. The profile defaults are 4K and six threads where available. Run the [memory mutation gate](../../packages/backend/test/agent-memory-mutation.mjs) after building the backend.

Recursive type checks and builds passed with workspace concurrency one, along with the console pin, the agent suite, 297 focused console tests in 33 files and all eleven archive budgets. The memory gate rejected all 108 mutations, including the previous 105 and three new field checks. The API gate measured 252 of 334 community probes with zero violations. It classified 31 as externally disabled, 50 as expected refusals and one as a blocked fixture. The release baseline checked 389 full contracts, two-tenant upgrade and 15 migrated renders. All four conformance mutations failed as expected and the original fixture hash was restored.

Still open for [offline qualification](../plans/frontbase-agent-consolidation.md#offline-verification-checkpoint) are production-host builder recovery, real customer identity-provider enrollment, physical mobile browsers, fresh disconnected installs and the rest of the runtime matrix. A temporary VPS contract run is separate from upgrading the deployed console. No production cutover or publication.

### Prepared builder verification

17 December 2026. The local 2K.1 commit is `b1f8c8f8`. These live checks exercised the existing production consoles. Each used an independent temporary Windows Chrome profile, the operator's interactive sign-in, a new device-only passphrase and the previously selected model. No draft was reconnected or published.

| Host | Model prepared with MiniLM | Wrong passphrase and correct unlock | Offline insert, save, publish disabled, second restart and restored canvas | Successful HTTP outside service worker during both restarts | Minimum sampled available MiB |
| --- | --- | --- | --- | ---: | ---: |
| Study in USA | Qwen3.5-0.8B | Pass | Pass | 0 | 2,548 |
| VPS | Nano | Pass | Pass | 0 | 3,034 |

The initial Study test opened the offline panel while initialization was still remounting it. Waiting for local sync readiness before entering the key resolved the test race. Both test profiles were removed. The existing browser keys and installed models were left alone.

An independent PostgreSQL 17 application used two disposable Frontbase accounts. Chrome published the current-record policy, observed denial before assignment, changed the service code from 5910 to 6284 offline, exited, restarted and replayed the encrypted queue. A second authenticated profile verified 6284. A private Cloudflare development preview in KWI ran the framework offline-memory client with the second account’s synthetic exchange relayed by the test host. The client verified version 2 by digest, reopened its in-memory store without another read and rejected the wrong seal. Minimum available memory was 2,680 MiB. No production login or database was sent to the preview.

Cloudflare Browser Run still returned 429. The Worker check covers a second machine but does not exercise independent sign-in, Chromium, PGlite or durable storage on that machine. Keep that check open for 2K.3.

## Sprint 2K.2

Working tree, no rollout. The prior release serves the same visitor entry on Study in USA, Frontbase Cloud and the VPS. SHA-256 matched the archived visitor entry on all three (`caae60457d534d0175d64d90f1d2debbb4170e11c332535e1733406130b3db31`). All three returned HTTP 401 for anonymous workspace model inventory and linked memory. This establishes endpoint protection and the visitor entry version only.

### Answer release and runtime checks

[The shared turn](../../packages/agent/src/run-agent-turn.ts) reads the reference again after context allocation. For linked, read-only questions it buffers up to 2 MiB of response events and rechecks the live grant, subject and value before releasing any text. A mismatch, loss of network, deadline, cancel or oversized answer withholds the result. This cannot undo a disclosure to an inference provider already authorized at dispatch. Regular turns retain incremental streaming. The [browser adapter](../../packages/console/src/components/agent/deviceInference.ts) repeats the uncached request and compares the recipient. A status check for Docker or remote returns only the revision and cannot select records or fetch the field. [Memory explorer](../../packages/console/src/components/agent/MemoryExplorer.tsx) checks the runtime selected in chat. An assignment check is separate from provider health.

The [record tests](../../packages/backend/test/record-parity.mjs) exercised an independently revoked agent and user, cancellation after dispatch, record reassignment, a simulated expired device permit and rollback with reapproval. Both destinations used a controlled provider for the interruption tests. Browser revocation used a simulated device stream. No protected text was released. The live models used synthetic data and a local application with normal sign-in. No production agents or grants were modified.

Each bank has 20 four-digit values, five prompt variants, a rival record and a superseded value. One value in each bank is the permanent 2384 regression. The other 19 are sampled anew, independently across runs. A reply must contain the requested number exactly once with no other number. Wrong-source selections fail immediately. Thresholds apply separately per bank. These tests measure short-field extraction. They cannot establish general accuracy across free-form questions, tools or longer histories.

| Initial run | Equipment | Fulfillment | Project | Wrong sources |
| --- | ---: | ---: | ---: | ---: |
| Docker Qwen3.5-0.8B | 19/20 | 19/20 | 20/20 | 0 |
| Workers AI Gemma 4 26B A4B | 19/20 | 20/20 | 20/20 | 0 |

The two Docker errors were unsupported digits on the same “Look up” wording. Gemma produced one empty reply. The approved reference was correct in all three inputs. The revised **test profile** asks for verbatim extraction, temperature zero and an output budget of 512. The adapter forwards the published settings, with thinking disabled for the remote test. The first remote run applied its own 256-token cap and temperature of 0.1. These changes were tested together. No global customer prompt or default changed.

| Revised policy | Equipment | Fulfillment | Project | Wrong sources | Median verified release in ms, same order |
| --- | ---: | ---: | ---: | ---: | --- |
| Browser Nano | 20/20 | 20/20 | 20/20 | 0 | 2,175 / 2,425 / 2,434 |
| Docker Qwen3.5-0.8B | 20/20 | 20/20 | 20/20 | 0 | 410 / 500 / 486 |
| Workers AI Gemma 4 26B A4B | 20/20 | 20/20 | 20/20 | 0 | 701 / 606 / 723 |

The [browser driver](../../scripts/test-frontagent-records.mjs) measures submit to a visible reply in Workspace Agent. It used local Chrome, Nano and MiniLM at 4K with the six-thread configuration. Personal sync was off in the disposable browser. The [server driver](../../scripts/test-frontagent-record-runtimes.mjs) measures request to completed verified event stream, excluding any client network and paint. Docker used an isolated loopback-only llama-server with the existing read-only Q4_K_M, 4,096 context, six threads and no GPU. Remote used an isolated Workers AI binding. No claim is made about its physical context or CPU. All three used equivalent published definitions, independently published in disposable databases. Separate revised runs used fresh codes. The initial two server targets shared each fixture instance. The server request assertions cover the destination, exact current reference, exclusion of private history and rival data, tools off, temperature, output cap and one call per allowed request. Browser and server timings have different boundaries.

Ordinary chat with a separate, read-only published profile used a disposable page. Latest measured time to first text and actual text deltas follow. In each run the agent called `pages_list` once, returned the page title Orchid Observatory and the API refused `pages_update` with HTTP 403.

| Runtime | Chat | Page read |
| --- | --- | --- |
| Docker | 1,570 ms, 14 deltas | 1,055 ms, 10 deltas |
| Workers AI | 2,087 ms, 20 deltas | 1,607 ms, 9 deltas |

A separate Docker visitor draft remained unavailable until publication. Its public projection omitted the internal prompt. A forged system prompt was rejected before dispatch. The public answer streamed in 12 deltas, first text at 282 ms. Docker visitors use the public completion path, distinct from the full workspace harness. The existing visitor selector supports browser and Docker only. No remote visitor or public workspace grant was introduced.

### Offline checks during 2K.2

A replay of the archived visitor build on loopback used a disposable visitor, a local model mirror and simulated sync. It missed a clock request using the tool name. A natural wording got the time but exposed a test defect. The old assertion counted a pending question and its completed answer as separate conversations. The [visitor test](../../scripts/test-offline-visitor-model.mjs) now checks replay identity by operation and the final state by record key, including both completed answers and the saved note.

A first attempt supplied the read ahead of the note and question. Nano sometimes declined. Supplying the clock after the question without removing irrelevant history led it to repeat the saved note. For exact standalone clock questions, [the browser client](../../packages/frontagent/src/index.ts) now uses only the raw question, the published instructions and the result of a single granted built-in clock read. Namesakes and saved notes cannot trigger the fast path. The change is scoped to the visitor path with the raw question available. It does not enable arbitrary new tools or override the model's answer.

| Browser profile | Disconnected visible text updates | Available MiB minimum | Saved note, exactly two answered turns, lost acknowledgement replay, account isolation, opt-out |
| --- | ---: | ---: | --- |
| Nano | 18 | 2,994 | Pass |
| Mini | 18 | 3,100 | Pass |
| Vision, text | 18 | 3,150 | Pass |
| Qwen | 41 | 3,052 | Pass |

Each used an independent temporary profile and the **local** release candidate. The test prepared the model and MiniLM, closed the tab, reopened disconnected, checked the granted read and the reply's year and time format, and required zero successful HTTP responses outside the service worker. No second model download was permitted. Each transcript reported the current date and time. These are smoke tests, one final run per model, separate from the accuracy banks. An earlier Qwen attempt stopped at 2,179 MiB free. The harness now waits for its previous renderer to release memory before reopening. A separate console test run experienced system-wide pressure below 2 GiB. No model was started during that dip.

[Offline shell](../../scripts/test-frontagent-offline.mjs) and [application](../../scripts/test-frontagent-offline-app.mjs) checks passed on disposable applications. They include interrupted upgrades, mobile Chromium emulation, private exclusions, selected form fields, ticket renewal, offline updates, two resolution choices, revocation, lost access, account isolation, fresh-client recovery and encrypted sync. Neither physical phones nor an unrelated customer identity provider were exercised.

[Vision in Workspace Agent](../../scripts/test-frontagent-profiles.mjs) used a local browser fixture at 4,096 tokens, six CPU threads and MiniLM. Run `node --expose-gc scripts/test-frontagent-profiles.mjs <model-directory> vision --offline-image` after building. The initial fixture omitted the offline shell and failed after a new chat. A repeat stopped at the memory preflight. After staging the browser build with Frontbase's service worker and workspace manifest, the same profile greeted normally, read the test page with one `pages_list` call and identified a solid red image in 4,942 ms online. A new chat on the same open page identified red in 4,444 ms disconnected. The live profile refresh failed as expected. No HTTP request succeeded outside the service worker and the model, MiniLM and projector download counts were unchanged. This check does not cover a cold browser restart with image input.

### Local checks and remaining coverage

- Workspace `pnpm -r --workspace-concurrency=1 check` and `build`, console artifact validation and all 11 archive budgets passed. Backend packed to 2,475,572 of 2,482,624 bytes.
- The console agent suite passed 299 tests in 33 files before the visitor clock update. The final focused run passed all 42 tests in the three changed suites. All nine installation checks passed separately, including the reconnect message for missing local files. Offline replication passed at 64 and 1,000 vectors with replay and conflicts. The server tests passed profile persistence, source selection, hosted streaming, grants, visitor controls and tenant isolation.
- The memory mutation gate rejected 110 of 110 changes. Compatibility checks preserved the community baseline (252 conforming, 31 external-disabled, 50 expected refusals and one blocked fixture), 389 full contracts, the two-tenant upgrade and 15 migrated renders. Four fixture mutations failed as expected and the original hash was restored.
- Still open are an independent signed-in browser on separate hardware, real identity provider and physical mobile coverage, live-host signed applications and the full disconnected release matrix. The checks left production deployments, billing and existing device keys unchanged. No npm or production rollout.

For the next pass use the [record integration guide](../guides/frontagent-records.md), [service parity fixture](../../packages/backend/test/record-parity.mjs), [server model driver](../../scripts/test-frontagent-record-runtimes.mjs) with an operator-supplied adapter and [browser driver](../../scripts/test-frontagent-records.mjs) with local model files. Use disposable records and run each inference target by itself. Provider credentials stay outside the repository.

## Sprint 2K.3

17 December 2026. Local changes on `codex/agents-dashboard` after 2K.2 commit `e81eaa6d`. No rollout or change to model defaults.

### Independent browser recovery

One disposable PostgreSQL 17 application hosted two assigned agents and an unrelated account. Windows Chrome and Linux Chromium on the VPS signed in independently with ordinary application credentials. Browser Run returned HTTP 429, so the Linux client ran in a temporary, unprivileged container limited to 1,200 MiB and 1.25 CPUs. The container had no published ports. An authenticated relay provided access to the isolated test application only.

1. Windows Chrome read service code `5910`, disconnected, queued `6284`, closed, restarted and synced the encrypted pending correction.
2. The second browser received 401 without a session. It signed in independently and retrieved `6284` through its own assignment. It prepared its own encrypted PGlite store. The storage check found no plaintext code in the stored payload.
3. The Linux browser exited and reopened the same profile with the network disconnected. It recovered `6284` from the local store. The test runner supplied the prepared static files and device unlock material. Private records never came from the static file cache. Earlier runs failed during preparation and on a missing offline worker asset. The final run prepared the worker and WASM dependencies before disconnecting.
4. On reconnection the authorized read succeeded, revocation returned 403, restoration gave the current value, and an unrelated signed-in account received 403. The minimum sampled available memory on Windows was 3,295 MiB. The relay was stopped and the test service removed. The existing VPS deployment was unchanged.

This closes the independent signed browser check for a linked record on an isolated app. The external identity provider, live signed application flows, physical mobile devices, the release installer and first-use air-gapped provisioning remain separate checks in 2K.5. Offline access to a cached field is limited by its permit. Linked chat still requires a fresh online check.

### Memory controls and review

- The [operator guide](../guides/frontagent-records.md) covers named connections and the manual fallback. Returning a choice does not assign a record. The [connection test](../../packages/backend/test/record-connection.mjs) checks actor scoping, no-store responses, label filtering and the absence of private identifiers. In Chrome the published agent passed Browser and Docker access checks and failed Remote as configured. The approved field stayed out of the check output.
- In the first Chrome walkthrough, changing the expiry consumed the previous text revision. The fix makes expiry independent of the one-level text history. The repeated walkthrough saved a seven-day note, edited it, expired it, restored the old text while insertion stayed disabled, reactivated it and forgot it. The [browser test](../../scripts/test-frontagent-records.mjs) can run without any weights using `node scripts/test-frontagent-records.mjs --memory-controls` after building the workspace.
- Expiry suppresses new retrieval according to the device clock. It leaves the note available for review. Forget queues a tombstone for sync. Previously sent messages retain any text quoted in them. A stale edit cannot overwrite a newer one or revive deleted data. Both versions of a conflicting note are withheld from recall until the owner resolves it.
- Test diagnostics show the static profile prompt, required and reserved tokens, unused input space, counts of omitted items and any reported usage. Runtime-injected evidence and tool payloads stay out of the trace. A provider with no section counts is identified explicitly.
- The [learning example](../../packages/backend/test/record-learning.mjs) passed for maintenance, fulfillment and project delivery. An application event leads to a suggestion, separate review and publication. An authorized trial uses the exact revision. The application checks the action and outcome against independent synthetic receipts, then corrects a previously successful result. Rollback fails while the source is revoked and succeeds as a new revision once restored. Applications supply their own evidence and reviewers. This example does not measure learning gains on unseen tasks.

### Quality and verification

The [test application](../../packages/backend/test/record-application.mjs) uses synthetic data. Every model case has a rival record and an older value for the assigned record. The driver verifies the record ID and current reference independently of grading the model. Correct means one number in the answer matching the entire current code. Extra prose is allowed. A stale or rival value fails immediately. The minimum is 19/20 in each application. These scores measure short identifiers on a host-selected record. They do not measure open-ended retrieval or exact response formatting.

The first run used the 2K.2 test profile with 19 fresh values per application and one fixed regression. All 60 reads were correct. Nano copied only `2` from the approved courier code `2352`. The field was correct before generation and neither competing record appeared in the answer.

| Diagnostic change | Correct | Decision |
| --- | ---: | --- |
| Shorter copy instruction | 3/6 | Rejected |
| Quoted values with original instruction | 6/6 pilot, then 20/20, 20/20, 7/9 | Stopped early on project delivery after two misses |
| Plain label and value | 11/12 | Rejected |
| JSON object with a single field | 11/12 | Rejected |
| Bare value | 3/12 | Rejected |
| Identify the field as text and preserve every digit in order | 12/12 | Advanced to full test |

The last four pilots replayed four difficult codes in all three applications. All retrieval assertions passed. The [browser](../../scripts/test-frontagent-records.mjs) and [server](../../scripts/test-frontagent-record-runtimes.mjs) drivers now share these regressions (`2384`, `2352`, `5856`, `7691`) and accept `--identifier-text` to exercise the candidate instruction in disposable published profiles. Each new full run uses those four and 16 fresh values per application. No answer rewriting, post-processing or retries. The trial changes only the test application's instructions. Docker and remote model runs for this variant remain open.

Run `node scripts/test-frontagent-records.mjs <model-directory> --no-personal-sync --identifier-text` locally with the files described in [2K.1](#sprint-2k1). Browser Nano used the 4K profile and six-thread configuration, one browser at a time. Personal sync was disabled for the model run only. Time is measured from send to visible verified reply, including the first request. Different random cases and background load limit timing comparisons.

| Application | Original correct | Text instruction correct | Wrong sources in both runs | Original median / p95, ms | Text median / p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Equipment servicing | 20/20 | 20/20 | 0 | 1,908 / 2,500 | 2,169 / 6,302 |
| Order fulfillment | 19/20 | 20/20 | 0 | 2,421 / 3,061 | 2,427 / 4,001 |
| Project delivery | 20/20 | 20/20 | 0 | 2,429 / 2,989 | 1,939 / 3,013 |

The revised equipment run included one correct reply after 45,384 ms. The median includes that observation and p95 uses nearest rank. The cause of that stall is undetermined. Minimum sampled free RAM was 2,938 MiB in the original run and 2,703 MiB in the revised run. The text instruction met the 95% per-application minimum with zero incorrect sources. The different random samples do not establish a statistically reliable gain. Keep the candidate opt-in for testing. Include identifier accuracy, tail latency and a comparison on identical records in 2K.4.

### Verification scope

- Workspace checks and builds passed serially with `pnpm -r --workspace-concurrency=1 check` and `build`. Console pin validation and all 11 archive budgets passed. The backend packed to 2,476,248 of 2,482,624 bytes. The existing Vite large-chunk warnings remain.
- The [offline replication checks](../../packages/frontagent/test/offline-replication.mjs) passed, including 64 and 1,000 vectors, dropped acknowledgements, conflicts, racing edits, stale deletion and prevention of revival. The [access mutation test](../../packages/backend/test/agent-memory-mutation.mjs) rejected all 110 injected errors.
- The backend sent the correct field in 60/60 captured requests, 20 per application. No wrong source, stale field or earlier message reached the harness. These were controlled responses, separate from the Nano results. Chrome also passed the final connection and note walkthrough.
- Backend conformance reported 252 conforming, 31 external-disabled, 50 expected refusals, one blocked fixture and zero violations across 334 operations. The 389 full contracts, two-tenant upgrade and 15 migrated renders passed. All four fixture mutations triggered the expected rejection and the final fixture hash matched the original. This gate does not exercise external services with real credentials.
- Console tests passed 306/306 in 32 files using `pnpm --dir packages/console exec vitest run --maxWorkers=1 --testTimeout=30000 src/components/agent/ src/components/dashboard/AgentsDashboard.test.tsx`. This includes 60 fresh note selections across three applications, zero stale picks after expiry, and three-version undo checks. The first run exposed a test that expected the previous text to disappear on expiry. The corrected assertion verifies both exact texts, the retained deadline and removal of the oldest version.

## Sprint 2K.4

17 December 2026, local development on `codex/agents-dashboard` after `937e9730`. One CPU model at a time, 4,096 tokens and six threads in isolated Chrome. English synthetic cases. Keep the 95% floor for **each bank** and fail on any stale, unrelated or unauthorized selection. The controls below include failures. No model, hosted prompt or account was changed.

### The 45.38 second Nano turn

The archived equipment question asked for the assigned technician code. The correct value was `5431`. Its original 45,384 ms measurement covered the entire browser test wait. There were no native timestamps, so an exact retrospective cause is unavailable.

The [record driver](../../scripts/test-frontagent-records.mjs) now has an opt-in [paired replay and timing probe](../../scripts/frontagent-record-trace.mjs). Both arms use the prior text run's 60 synthetic current values in the same order and deterministic rivals and outdated records. The archived run did not preserve the original decoys. New chat clears the session between examples. All 120 completions reported zero cached prompt tokens. The first case in each application includes browser startup work after Send. We exclude that case from subsequent-turn percentiles. The UI buffers this particular answer for a final permission check, so the first model chunk is earlier than visible text.

| Bank | Original correct | Text instruction correct | Original visible p50 / p95, ms | Text visible p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: |
| Equipment servicing | 20/20 | 20/20 | 2,013 / 2,725 | 2,463 / 5,556 |
| Order fulfillment | 19/20 | 20/20 | 2,204 / 12,377 | 2,292 / 3,147 |
| Project delivery | 18/20 | 20/20 | 1,676 / 2,256 | 2,103 / 2,622 |

Visible latency measures click to first nonempty assistant DOM update. Nearest-rank p95 of 19 subsequent samples is the maximum. The original profile shortened `2352` to `2` in two banks and `7691` to `7` in one. The first project control stopped at its second miss. The full paired rerun reproduced both and failed at 18/20. Only the complete run is counted. Both arms selected the correct current source 60/60. Treating identifiers as text passed every accuracy bank. Its equipment p95 still exceeded five seconds.

| Probe | Total test wait | First model chunk | Visible | Prefill | Decode | Three reads combined |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `5431`, original instructions | 1,908 | 1,628 | 1,869 | 688 | 217 | 26 |
| `5431`, text instructions | 2,430 | 1,691 | 1,904 | 712 | 190 | 25 |
| `9769`, slowest replay | 12,611 | 9,430 | 12,377 | 6,797 | 2,905 | 50 |

Times in ms. Total starts before the Playwright click and includes its polling delay. On the slowest replay the 82 input and 11 generated tokens took 9.70 seconds in native inference. The host CPU was 98% busy, at least 3,835 MiB was available in sampled readings and the browser timer's largest delay was 10 ms. Host activity includes the model. This identifies slow native computation in that instance. It cannot establish which process caused the load or explain every second of the historical stall. The text arm's median native prefill and decode were 894 and 232 ms, against 736 and 217 ms in the control. The three reads cost a median 29 and 27 ms respectively. Keep the permission checks intact. Testing a profile that copies identifiers as text is appropriate for this kind of field. Do not impose that instruction on every workspace.

### Mixed tools, private notes and restart

The [mixed fixture](../../scripts/frontagent-mixed.mjs) keeps 20 supported requests and 20 paired unanswerable price questions in one synthetic PGlite workspace. The opening comparison is retrieval-only. No unqualified candidate is sent to a model. The ordinary workspace has a one-reference limit in this test. The second pass interleaves explicit single-note generation and granted reads, including a collision with an outdated page list. No private note is used as a tool argument.

1. Ordinary discovery found 20/20 places, but offered location notes for 19/20 missing prices. Grounded lookup declined all 20 and missed one question about the origin of a ferry. Nano answered 19/20.
2. Distinguishing departure from arrival and time, and requiring price evidence, fixed the original questions. Adding two real prices exposed **two wrong choices** for missing items in the ordinary retrieval comparison. A currency check alone was insufficient.
3. Require the named subject and the requested field in the same affirmative clause in the supported English forms. Both ordinary and grounded retrieval found both prices and declined both missing items. Grounded lookup selected the origin despite a matching arrival and departure time. These checks cover specific question forms. Open-ended queries, currency conversion and multi-part questions are outside this evidence.

| Final 40 lookups | Supported top result | Unsupported withheld | Wrong at one-reference limit | Newly encoded notes | Retrieval p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ordinary | 20/20 | 20/20 | 0 | Uninstrumented | 428 / 1,444 |
| Grounded, initially empty | 20/20 | 20/20 | 0 | 22 | 165 / 252 |
| Grounded, in RAM | 20/20 | 20/20 | 0 | 0 | 192 / 316 |
| Grounded, reloaded from encrypted storage | 20/20 | 20/20 | 0 | 0 | 215 / 293 |

The same 40 questions repeat in each condition. The ordinary path ran first, including MiniLM startup. The last row excludes 964 ms of explicit preparation and clears the RAM index once. It exercises local restoration only. Vector reuse avoided re-encoding but did not consistently reduce elapsed time in this small bank. Keep the index and vector reuse optional.

- After the retrieval probes Nano answered **20/20** supported requests with the expected place and declined **20/20** missing prices before inference. Four interleaved tools ran exactly once each. A correction from Tallinn to Kyoto survived clearing the resident index. The York/Oslo, competing rental durations, spare key, airport bus and projector cases passed with all five negative controls. Conflicting durations required a clarification.
- First Nano text took 4,685 ms on the initial answer, then 524 / 783 ms p50 / p95. Median native prefill and decode took 228 and 130 ms. Median prefix reuse was 69 tokens. The minimum available memory at the 20 answer checkpoints was 3,728 MiB.
- The independent 100-exchange equipment replay with a persistent browser restart at 50 passed 25/25 focused reads, zero stale answers. Median first text was 390 ms. The replies included a correct field label, so none were exact bare-value strings. These are 25 real generations against a deterministic update sequence. They do not measure 100 generated conversations.

The independent acceptance bank ran with 128 notes, 25% index coverage per probe and the existing `--require-95` gate. Nano used the correct source and returned the expected value for **40/40** supported questions. It clarified **40/40** unsupported questions. There were zero extra or unrelated selections. Median first text was 653 ms, prefill 259 ms and decode 131 ms. The browser used 1,461 MiB of private committed memory at the end of the run. Available RAM stayed at or above 3,364 MiB in the samples. The test verifies the required retrieved fragment separately from the question in the current context planner.

### Catalog and model controls

Each baseline has 12 social and ordinary requests with all 13 tools granted, seven actual tool requests and 12 no-grant controls. The [catalog driver](../../scripts/frontagent-catalog-benchmark.mjs) installs a synthetic published profile in SQLite. It observes proposals, tool execution, the first text callback and wllama timings. The timed tools return synthetic data. The health envelope is also checked against a real authorized backend route in the disposable app. The historical `page-42` value is a synthetic argument check. Live page tools require a valid ID. No workspace action is sent to a live application.

The first LFM run failed one health lookup. An exact, authorized Local Edge health read now uses the existing direct path. A database failure gets a separate message even when the service itself is reachable. The formatter withholds provider details and errors. No prompt override, permission, skill, grant or tool budget checks are skipped.

| Model | Exact tool requests before → after | Warm first text p50 / p95 before → after, ms | Median prefill / decode per pass after, ms | Decode tokens/s after | Median reused tokens after | MiniLM / stub read median after, ms |
| --- | --- | --- | --- | ---: | ---: | --- |
| Nano | 6/7 → 7/7 | 525 / 3,136 → 333 / 2,295 | 319 / 214 | 55.9 | 39 | 15 / 4 |
| Mini | 7/7 → 7/7 | 709 / 5,383 → 518 / 3,787 | 520 / 265 | 36.7 | 39 | 15 / 4 |
| Vision, text only | 7/7 → 7/7 | 806 / 5,167 → 508 / 3,614 | 496 / 270 | 38.1 | 39 | 15 / 4 |

Warm times cover the 18 subsequent full-catalog requests, including direct reads. Cold first text was 9.17 / 9.46 / 8.10 seconds before and 4.27 / 6.28 / 6.20 after. Before the change the median prefill / decode times in ms were 633 / 502, 687 / 337 and 871 / 390. The host ran faster on the second pass, including on tasks with no code changes. Only the direct health lookup avoids both model passes by design. The 93/93 routing score covers exact executed calls and parsed proposals. It does not certify the replies. No tool ran on the 72 non-tool prompts. Nano printed a fictitious call on the France question with and without grants. All three struggled with counting. Do not claim a 95% general chat score.

### Qwen timing controls

The earlier [50.97 second clock turn](frontagent-tokenizer-recovery.md) ran on Study in USA. A local replay with a new custom clock instruction and a single clock grant took 30.21 s to first text, 32.58 s total. The first model pass took 26.40 s including 16.05 s of prefill for 331 tokens. The second pass took 5.32 s, including 2.92 s of prefill. Just 14 ms elapsed between passes. A warm retry reused 327 and 345 prompt tokens, taking 4.08 s to first text and 7.04 s total. The default authorized direct clock path took 1.6 ms with no model pass. Different prompts, caches and load preclude exact attribution of the historical delay.

Browser Qwen under its normal policy had 29/31 routing matches. It called the clock twice for a counting request and produced repeated empty arguments on the page read. All 13 tools in the first greeting required a 923-token prompt, with first text after 60.00 s despite warm weights. Using the LFM 0.45 cutoff in the benchmark only reached 30/31 and removed the unwanted clock calls. It did not fix the missing ID. Warm full-catalog first-text p50 / p95 fell from 1.05 / 39.97 s to 0.64 / 17.13 s among replies that produced text. Missing replies remain failures. Qwen remains outside the five-second p95 gate. This is a local browser control. Docker and live remote settings are unchanged.

The generic schema exposed no arguments even when the description required an ID. With the cutoff held fixed, the benchmark added a required string `id` for three read functions. Qwen then produced 8/8 exact tool requests, including the original short ID and an additional UUID whose response had a different title. The UUID was copied intact and the answer was “Cedar Workshop”. First text on that request took 20.56 seconds. This is a fixture-level experiment with synthetic results and an unchanged permission boundary. Keep the cutoff and typed schemas experimental on Qwen. Validate them together and separately across runtimes before changing defaults.

Two additional no-tool controls used concise published instructions instead of the full workspace prompt. Both removed the fictitious syntax and restored Nano's arithmetic and France answers. Neither made Nano count to ten. Mini and Vision produced the sequence with the second instruction. These narrow controls are insufficient reason to replace a published agent's guardrails or change the default model.

### Reproduction

Use the local weights from [2K.1](#sprint-2k1) and a built console. Set `CHROME_EXE` to the local Chromium executable and `FB_QWEN_FILE` to the pinned Qwen GGUF if it is not named `qwen.gguf` in the fixture directory. Execute commands sequentially in the checkout. The historical project bank is expected to exit nonzero on the control with 18/20.

```powershell
$models = 'C:/path/to/models'
node scripts/test-frontagent-records.mjs $models --no-personal-sync --replay-2k3
node scripts/test-frontagent-records.mjs $models --no-personal-sync --replay-2k3 --identifier-text
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 qwen
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --policy=B qwen
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --discovery --mixed nano
node scripts/frontagent-context-4k.mjs $models --continuity --modes=B --focus --workspace --gate --holdout
```

For the extra Qwen arm, set `FB_TYPED_READS=1` only for the policy B command. For each alternative conversational control set `FB_CONVERSATION_CONTROL` to `1` or `2` and use `--catalog` alone. Clear overrides between runs. For the separate acceptance bank set `FB_QUALITY=acceptance`, `FB_SIZES=128`, `FB_FILL=25`. Use `--catalog --system1 --memory-notes --note-policy=scale-partial --memory-nano` and save stdout. Run `node scripts/report-frontagent-memory-evidence.mjs --require-95 <log>`. The first launch at size 64 refused to seed its 80 required source records. The 128-record run preserved every case and distractor.

### Local verification and remaining gates

- The rebuilt equipment bank passed again at 20/20. The `5431` response appeared at 1,977 ms and the runner observed it at 2,437 ms. Visible latency after the first turn was 1,841 / 4,407 ms p50 / p95. Keep the earlier slower results. The different loads and small samples do not establish a reliable five-second bound. The selected Windows power events did not show a sleep or resume near the original run.
- The workspace passed `pnpm -r --workspace-concurrency=1 check` and `build`, the console asset pin and 11 archive budgets. The existing large-chunk warnings remain. The backend archive was 2,476,248 bytes against a 2,482,624 byte limit. Console and dashboard tests passed 311/311 in 32 files. Six catalog policy tests passed.
- Access tests rejected 110/110 memory mutations. Vector replication passed at 64 and 1,000 records including dropped acknowledgments and conflicting edits. The backend conformance gate found zero violations, 252 conforming operations, 31 externally disabled, 50 expected refusals and one blocked fixture. All four fixture mutations were caught and the source hash was restored.
- The shell test passed cache repair, quota failure during upgrade, preservation of the previous working version, and a mobile viewport offline restart. A simulated viewport does not establish physical mobile reliability.
- `node packages/backend/test/offline-sync.mjs` passed replay, scope isolation, encrypted revision and deletion handling, damaged vectors, verified application sessions, rate and size checks. The minimum sampled available memory for this test was 3,538 MiB.
- The [app browser test](../../scripts/test-frontagent-offline-app.mjs) passed guest inbox retries, the ticket-free editor, offline restore in a new tab, reconnect, deletion, identity change and removal of the editor on denial. The signed-in SDK conflict resolved, then the native form test timed out waiting 30 seconds for the fieldset to re-enable during restore after a conflict choice. The first run sampled at least 2,447 MiB free. A separate signed-only diagnostic stopped at the 2,300 MiB RAM guard during second-device setup. A subsequent wait for 4,320 MiB of headroom expired without starting another browser. The first timeout is unexplained. Repeat the unchanged app test with more headroom before qualifying both conflict choices, clean-client recovery and revocation on this build. Keep production and physical-device acceptance open.

### 2K.4 follow-up

Local CPU browser qualification, 17 December 2026. These results supersede the pending local retests above. They do not qualify a hosted provider, a complete air-gapped installation or mobile hardware. The four profiles ran serially at 4,096 tokens and six threads. Vision used text input.

#### Are the replies useful?

The [reply checks](../../scripts/frontagent-reply-quality.mjs) score output separately from routing. They reject missing text, raw tool syntax, unexpected proposals or executions, bad read arguments, unrelated records, incomplete number ranges and mismatches against the individual English tasks. Each bank must meet 95% on its own. A single miss in a bank of 8 or 12 fails. Warm p95 must be within five seconds, including a separate check on generated replies. Cold prefill must be within 15 seconds and the median decoder must produce at least five tokens/s.

- Removing irrelevant tool instructions helped with the invented function call, refusals and some generic responses. Early versions still gave incomplete counts, bad arithmetic, a wrong color and a premature farewell. The final browser path uses short model-specific instructions on the first tool-free Smart text turn with the stock prompt. This changes the instructions sent on that turn, including the stated persona. It does not rewrite a saved revision. Custom instructions, retrieved evidence, skills, linked records and chat follow-ups keep their existing handling. The model still writes social replies. There is no hardcoded reply to a greeting.
- The default browser path computes exact, bounded integer ranges and simple integer operations locally. Fractions, division by zero, compound requests and unsafe integers are excluded. Qwen skips catalog input only on a complete built-in ranking with no intent, no positive decision and all scores below 0.45 on eligible turns.
- Exact title requests use a single authorized read and require a matching ID in the successful response. The formatter releases only the title. In isolated SQLite the real API returned the expected title for a newly created page, rejected the original short example ID with HTTP 400 and returned 403 after the grant was removed. Timed reads use synthetic responses. They are evidence of routing and formatting, not free-form model calls or live network speed.

| Browser | Generated answers | Local calculations | Authorized reads | First cold text, s | Warm generated p50 / p95, ms | Extra bank p95, ms | Median decode, tokens/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 29/29 | 7/7 | 8/8 | 4.13 | 356 / 516 | 322 | 52.7 |
| Mini | 29/29 | 7/7 | 8/8 | 4.12 | 623 / 892 | 778 | 34.6 |
| Vision | 29/29 | 7/7 | 8/8 | 5.72 | 546 / 744 | 706 | 38.3 |
| Qwen | 29/29 | 7/7 | 8/8 | 10.87 | 596 / 789 | 1,005 | 15.4 |

Per profile the original 12 requests with all grants, the same 12 without grants, all 8 read requests including the UUID, and 12 additional prompts passed. No unintended tools ran. Warm generated p50 and p95 use the nine subsequent model answers in the original full-catalog bank. These are independent one-message requests with warm weights. The additional and no-grant banks include local arithmetic. No-grant p95 was at most 752 ms. The slowest direct read took 13.9 ms with a fixture. Initial native prefill was 582 / 739 / 944 / 2,611 ms respectively. The minimum sampled available RAM across the four final profile runs was 2,806 MiB.

The additional cases were used for tuning. These are regression scores on short English requests. They do not establish general conversational accuracy. Manual review found a stray quotation mark after Mini's farewell, a broad color description from Nano and an echoed thank-you from Qwen. The hyperlink check accepts “webpage” as a destination and still requires a linking action. It rejects a bare noun or a second sentence.

To reproduce, set `FB_CHECK_REPLIES=1` and run the catalog commands above with `--catalog --system1` and no policy override. Supply `FB_QWEN_FILE` separately for the browser Qwen control. Save each run's standard output to a UTF-8 log and run `node scripts/frontagent-reply-quality.mjs <log> --extra`. Clear these overrides before the other suites.

#### Repeat after rebuilding

With 128 records and a quarter of the note index ready, the independent memory acceptance test passed `--require-95`. Nano answered 40/40 supported requests on the correct record and clarified 40/40 missing answers. It made zero unnecessary selections. Median first text took 610 ms, including 153 ms for the read and 218 ms for native prefill. Median decode took 124 ms. Browser private committed memory was 1,472 MiB at the final checkpoint. Available memory stayed at or above 3,060 MiB in the samples.

The paired replay used the text identifier instruction. Each row has one cold send and 19 subsequent sends. The visible p95 is the slowest of those 19. The timed linked-record path includes the final permission check before releasing the answer. All times below are in ms except the last column.

| Application | Correct | Cold visible | Warm visible p50 / p95 | Median prefill / decode | Median combined reads | Median tokens/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Equipment servicing | 20/20 | 2,779 | 1,803 / 2,599 | 702 / 192 | 26 | 60.0 |
| Order fulfillment | 20/20 | 3,709 | 1,967 / 2,588 | 741 / 231 | 27 | 55.5 |
| Project delivery | 20/20 | 3,360 | 1,802 / 2,035 | 733 / 159 | 26 | 62.6 |

The archived `5431` case returned the right value again. The first chunk came at 1,486 ms, the DOM at 1,703 ms and the test wait finished at 1,906 ms. Native prefill took 700 ms, decode 192 ms and the three reads 25 ms total. None of the repeats reproduces the 45,384 ms observation. The old sample cannot be attributed to a particular stage. Retain the timing probe and the earlier slow runs when comparing hosts. All 60 linked answers matched the active record and none matched a stale or unrelated code. All three banks met the latency target in this replay. Earlier samples exceeded it. These short tests on a shared CPU cannot guarantee tail latency.

The mixed replay passed all 20 supported answers, 20 absent-answer checks and four interleaved tool calls. All five historical failure cases and their negative controls passed, including York instead of Oslo and clarification for conflicting kayak durations. Ordinary retrieval, the empty index, the resident index and the restored index each had zero wrong picks. Their retrieval p50 / p95 measurements were 395 / 1,357, 163 / 243, 141 / 237 and 183 / 297 ms respectively. First generated text took 4.34 s cold and 482 / 690 ms warm. Available memory stayed at or above 2,975 MiB in the samples. Keep optional vector reuse separate from the primary quality result.

#### Offline recovery on loopback

The full [application test](../../scripts/test-frontagent-offline-app.mjs) passed with `--low-memory`. Both signed-in clients stayed active through conflict resolution. After the first saved its recovery note, the test closed it before opening a clean client. The option limits browser compilation and page caching, retains the original 30-second timeout and stops the process below 2,300 MiB available. It changes no production behavior. The first successful repeat had at least 2,984 MiB available. The previous timeout has no proven cause.

The rebuilt shell recovered from a stalled download and a quota failure. A narrow Chromium viewport reopened offline. To cover unsynced edits, the visitor fixture staged a small replacement bundle, injected a quota failure on the last cache write and verified that the previous install and cache set were intact. After a disconnected reload the original form values, the collection edit and pending receipt survived, with zero changes on the server. After reconnect the original sync assertions still passed. Separate checks covered loss of a page asset and the “Keep this tab open” warning, both native form conflict choices, revocation, unrelated accounts, deletion, and recovery of acknowledged chats, notes and application records on an empty client. A complete loss of unsynced private storage cannot be reversed from the server.

The first repeat with the pending-edit fault reached a minimum of 2,670 MiB free. After the visitor status fix and full rebuild, all nine groups in the application test passed again with at least 2,640 MiB free in the samples. The quota condition is injected, with no attempt to fill the user's disk.

A [visitor installation test](../../scripts/test-offline-visitor-model.mjs) cut a real Nano response at byte 262,144. Repeatedly sending short chunks allowed wllama to keep making progress, so the first simulation timed out at 84%. The corrected fixture returns HTTP 503 on the automatic range request. This exposed a real visitor status bug. Reopening the chat store displayed “Saved on this browser” even though the model was incomplete. The visitor now distinguishes chat storage from successful manual preparation, offers a retry and omits raw download URLs from setup errors. A reopened profile does not imply current model readiness.

The manual retry in a fresh tab resumed at byte 262,144 with the same validator and succeeded. The offline tab exercised the real clock, observed 18 frames and received no successful HTTP responses outside the service worker. A subsequent tab recovered the answer and saved note. Reconnection synchronized exactly two completed conversations and one memory despite a lost acknowledgement. Account isolation and persistent opt-out passed. Minimum sampled free memory was 2,943 MiB. The run used a local mirror, disposable visitor and simulated sync service. It covers this particular interruption and validator, without promising resume across changed files.

Run with Chromium available and the built console. Set `CHROME_EXE` for a local Chrome installation if needed. Run one command at a time.

```powershell
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs --low-memory
node scripts/test-offline-visitor-model.mjs nano "$models/lfm230.gguf" "$models/mini.onnx" "$models/mini.tokenizer.json" --clock --natural --interrupt-install
```

#### Development checks

- The recursive workspace check and build passed sequentially, as did `pnpm console:check` and all 11 archive budgets. The generated console pin changed. Existing Vite size and Node version warnings remain.
- The focused console and dashboard tests passed 318/318 across 32 files. The policy and reply checks passed 10/10. Memory access rejected 110/110 mutations. Offline replication (including 64 and 1,000 vector transfers), backend offline sync and workspace profiles passed.
- Backend conformance reported 252 conforming operations, 31 external-disabled, 50 expected refusals, one blocked fixture and zero violations out of 334. The first fixture run exited with Windows status 3221225477 in a Node 26.7.0 child while verifying the fourth restore. The source had no diff. The full unchanged repeat passed all four negative tests and checked the restored source hash. The process exit remains unexplained. These are synthetic tests without live external credentials.
- Keep the physical-device, deployed identity, actual disk pressure, fresh air-gapped installation and isolated Docker checks on the [2K.5 matrix](../plans/frontbase-agent-consolidation.md#offline-verification-checkpoint). The optional typed tool schema experiment still needs independent runtime verification. No live deployment, publishing or model replacement was performed.
