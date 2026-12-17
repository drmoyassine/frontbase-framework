# Frontbase agent consolidation plan

Updated 2026-12-16.

The current browser work adds [stock Nano, Mini and Vision](../guides/frontagent-browser.md) to the existing wllama harness. The Docker model remains Qwen3.5-0.8B. Keep [training and evaluation](frontagent-training.md) independent of the stock launch and downstream cutover.

This is Frontbase’s delivery plan for the agent control-plane handoff. The Studygram proposal and Agent Runtime handoff remain the downstream references. Frontbase owns the shared runtime and contract, and each consumer owns its editor and data. [Decisions](../history/DECISIONS.md)

## December 15 delivery checkpoint

**Rollout.** [#68](https://github.com/drmoyassine/frontbase-framework/pull/68), [#69](https://github.com/drmoyassine/frontbase-framework/pull/69) and [#70](https://github.com/drmoyassine/frontbase-framework/pull/70) shipped at `2324c198` after [main checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/49524837882). [Production and local evidence](../evidence/frontagent-studio.md#production-at-2324c198) separates the deployment from the subsequent discovery changes.

| Revision | Verified scope | Outstanding |
| --- | --- | --- |
| [#67](https://github.com/drmoyassine/frontbase-framework/pull/67) · `26d92371` | [Main passed contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49496731930). The [deployment record](https://github.com/drmoyassine/frontbase-framework/blob/25b019480b0ea986eb3ddc1b49b24a1eab9509a5/docs/evidence/frontagent-studio.md#inquiry-rollout-and-offline-reopening) covers Study in USA, Frontbase Cloud and the VPS. All 203 asset requests passed after retry. Visitors can save selected inquiry fields and resolve draft conflicts on an open page. | Verify the actual signed form with a disposable visitor on each host. |
| #68 · `25b01948` | Merged, [13 checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/49503652656). A fresh offline tab can reopen a blank editor for one eligible inquiry. Explicit restore, loss of a cached script, reconnect, denial and zero submissions passed locally. Public archives exclude the Cloud console. | Check the hosted save message, fresh ticket, selected fields and revocation. Submitting a signed inquiry still requires connectivity. |
| #69 · `8eebd235` | Merged, [13 checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/49505953445). All 210 local FrontAgent tests passed. Prompt construction rechecks notes and saved views. Manual note insertion also checks for deletion. | Repeat deletion across two physical devices after sync. A disconnected device cannot observe a remote deletion until it reconnects. Existing messages are unchanged. |

**Live offline check.** At #70 a fresh offline tab reopened the VPS homepage through the deployed service worker. The sampled Study in USA university page returned `no-store`, declined saving and stayed unavailable offline. Neither result establishes offline editing of private builder pages.

## Where we are

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| A · Contract handoff | Delivered by Agent Runtime | Frontbase adopted the headless code, definition contract and acceptance suite. Consumer cutover is tracked under Phase C. |
| B1 · Package | Published | `@drmoyassine/frontbase@0.1.0` contains the headless agent and LiteParse subpaths. A clean install from npm passed all 33 package acceptance checks on Node 22. |
| B2 · Editor and revisions | Merged and deployed | Workspace and visitor definitions support drafts, publication and rollback. The VPS smoke test exercised publication and rollback with a real workspace tool. |
| B3 · Runtime integration | Merged and deployed on Study in USA and the VPS | PR #39 merged as `fc4950ef`. Study in USA streamed from browser wllama. The VPS streamed from Docker Qwen, executed `engine_status` under a published profile and restored the original settings. Live Cloudflare Workers AI also passed in an isolated Frontbase workspace. The live Studygram-to-Frontbase handoff passed in isolated staging. |
| B4 · Portable runtimes and media | Merged and deployed on Study in USA and the VPS | PR #40 merged as `2d794745`. The original 0.2.0 tarball passed 33 acceptance checks. Current distribution evidence is recorded below. The VPS preview verified streamed text, native Qwen vision, a published tool grant and rollback. |
| Per-agent loop settings | Deployed with B4 | Published profiles control tool mode, tool calls per turn and deadlines. The existing draft, publication and rollback workflow carries these settings. Older profiles use runtime defaults. |

[Release audit](../history/PUBLIC-RELEASE-AUDIT.md) · [Distribution guide](../../packages/frontbase/README.md) · [Shared harness PR](https://github.com/drmoyassine/frontbase-framework/pull/39)

## Current rollout

**Phase B is complete.** [PR #41](https://github.com/drmoyassine/frontbase-framework/pull/41) merged as `3183b0e9`. The consumer handoff passed in isolated staging. **Phase C remains on hold.** The original consumer notes below use the historic npm scope. Recheck consumer pins against the current distribution before any cutover.

| Surface | Verified | Boundary |
| --- | --- | --- |
| Public npm | [0.6.0 Developer Preview](../evidence/frontagent-browser-profiles.md#public-npm-release) under `@frontbase-framework`. The full framework and ten standalones passed 11 clean installs and 189 export checks. | The published archives predate automatic offline saving and the updated routing defaults. |
| Workspace Agent | [Prompt, Loop and Settings](../guides/self-host-docker.md), editable Guardrails, skills, revision controls and draft testing. MiniLM defaults on for all four browser profiles and respects saved opt-outs. Nano, Mini and Vision receive up to three authorized tools scoring at least 0.45. | The [93-turn comparison](../evidence/frontagent-catalog-policies.md) had 0/36 unwanted tool turns, 20/21 exact reads and 29/36 useful conversational replies. Nano declined one health check. Qwen retains its own policy. |
| Connected and disconnected operation | [PR #62](https://github.com/drmoyassine/frontbase-framework/pull/62) added automatic saving, worker-based PGlite storage, search and sync. [Both hosted sites](../evidence/frontagent-offline.md#hosted-rollout) passed offline guest Nano chat, notes, personal app records and duplicate submission tests. | Live administrator notes synced online. Disconnected private builder saves and recovery passed locally. The VPS homepage reopened offline. All four sampled Study in USA live layouts were excluded. |

[PR #63](https://github.com/drmoyassine/frontbase-framework/pull/63) shipped to Study in USA and the VPS on December 14. Browser generation now uses wllama only. The prompt editor supports headings, paragraphs, lists and highlighting. Section titles render as H2 in the preview. Only the instruction bodies go to the model.

[Contracts passed at 254b042d](https://github.com/drmoyassine/frontbase-framework/actions/runs/49330878757), including the previous package size blocker. Both hosts passed 71 asset checks at rollout. Each hosted visitor SDK started MiniLM and answered “Hi” in local Chromium with local Nano weights. On December 15 both public health checks returned 200 and both newer admin bundles retained the editor, four browser profiles, search and the same visitor SDK manifest version. This check did not establish the exact deployed Git revisions or exercise authenticated chat.

[PR #64 deployed on December 15](../evidence/frontagent-studio.md#production-rollout-on-december-15). Published browser and Docker turns used real tools. [Study in USA’s tokenizer repair](../evidence/frontagent-tokenizer-recovery.md) restored MiniLM after an initial 502. The six-thread browser Qwen tool turn took 50.97 seconds to first text. Profile this before further routing changes. A remote provider passed separately with an isolated local backend. A live Workers AI binding passed in an isolated workspace at #70. The combined production offline builder exercise remains open.

## Next in Frontbase

### Immediate open tasks

Production rollout through #70 passed on all three hosts. For the next qualification, use separate test identities, disposable pages and personal-inbox forms. Preserve current grants, device passphrases and published content. Verify the combined console and Vercel assets again after each rebuild.

**P1 · Runtime parity.** [#70 evidence](../evidence/frontagent-studio.md#production-at-2324c198) covers browser and Docker on VPS revision 4, Study browser revision 1 and an isolated Workers AI binding. On Study in USA and the VPS, test the same published profile on each available runtime, including a live connected provider. Capture a streamed turn, a permitted read, a denied operation and the effective settings. Test cancellation and permission changes during a run. Record unavailable providers separately. Reproduce the browser Qwen tool delay with warm weights at 4K and six threads, timing prefill, tool I/O and decode separately.

The archive size issue at `e8e9045c` is closed. [PR #63 passed contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49330878757) after the [archive review](../../scripts/quality/README.md#integrated-backend-archive-2026-12-14). The later Marketplace URL, cloud publication smoke and principal-key mutation failures are closed on [PR #64](https://github.com/drmoyassine/frontbase-framework/pull/64). [All 13 checks passed at 37d3240b](https://github.com/drmoyassine/frontbase-framework/actions/runs/49453538323). Every later commit still needs its own checks.

| Priority | Open task | Acceptance criteria |
| --- | --- | --- |
| P1 | Offline builder | Combined Nano and private draft recovery passed on the [local Worker](../evidence/frontagent-studio.md#combined-builder-and-model-exercise). Use disposable pages on Study in USA and the VPS. Verify signed-in Nano and a legitimate tool request. Prepare the builder, close the browser, reopen offline, unlock, edit an existing page and create a private draft. Recover edits after another restart. Reconnect, verify private visibility independently, resolve conflicts, test revoked access and confirm nothing was published. |
| P1 | Cross-device sync | The [two-browser exercise](../evidence/frontagent-studio.md#signed-in-recovery) passed on SQLite and PostgreSQL 17 including deletion while offline, recovery of synced chat, note and application data in a clean client, and role denial. Repeat with the production identity provider on two devices. Verify PostgreSQL persistence of conversations, explicit memories and personal app records. Test offline edits, dropped acknowledgements, conflict resolution, logout, account switching and isolation between users and guests. Record each host’s actual database adapter. |
| P1 | Offline published applications | The live renderer can now mark a narrow subset of anonymous static articles for offline reading. Verify cache and revocation on the hosts and extend eligibility without caching private responses. The [December 15 rollout](../evidence/frontagent-studio.md#december-15-rollout) includes the SDK for selected-field drafts and inbox receipts. [PR #67](../evidence/frontagent-studio.md#inquiry-rollout-and-offline-reopening) deployed [save for later](../guides/offline.md#saving-a-form-for-later) for loaded, single-step inquiries on all three hosts. Ticket-free reopening passed in the local browser fixture. Verify both on hosted pages, verify inbox-only controls, revalidate native submissions online and connect selected data sources through permission-checked adapters. Verify one delivery per submission ID, retries, denied writes, visible failures and documented retention and erasure. |
| P2 | Offline resilience | Test low storage, browser eviction and interrupted service worker upgrades with pending edits. Verify recovery of synced records and clear warnings when unsynced data cannot be recovered. Nano, Mini, Vision and Qwen passed the [local disconnected text exercise](../evidence/frontagent-studio.md#serial-offline-browser-runs). Repeat on physical phones and measure recovery under actual storage pressure. |
| P2 | Next npm release | Keep [replication](../../packages/frontagent/test/offline-replication.mjs), [offline page](../../scripts/test-frontagent-offline.mjs) and [app sync](../../scripts/test-frontagent-offline-app.mjs) checks in CI. Package the accumulated changes, verify clean installs and exports for all 11 packages, and qualify generated starters end to end on Docker, Cloudflare and Vercel before promoting an approved version. |

### Agent capability status

The [Studio verification table](../evidence/frontagent-studio.md#what-to-exercise) records the starting behavior. The four rows below highlight partial features. The [delivery checkpoint](#december-15-delivery-checkpoint) distinguishes draft fixes from production.

| Capability | Status | Available now | Remaining work |
| --- | --- | --- | --- |
| Dynamic tool and skill discovery | Partial | Smart ranks granted tools. Browser MiniLM ranks relevant skills and optional local context. Hosted agents use keyword selection. | Verify catalog invalidation, revocation and ranking quality across runtimes. |
| Persistent agent memory | Partial | [Saved chats and explicit notes](../evidence/frontagent-offline.md#hosted-rollout) persist, sync and can be searched. Opt-in local retrieval supplies relevant notes. Text compaction preserves recent exchanges. | Persist bounded summaries, verify token accounting and complete retention controls. [Local deletion and stale-result tests](../evidence/frontagent-studio.md#rechecking-private-context-before-use) passed. Repeat across production identities after sync. |
| OpenUI generative interfaces | Partial | Stream limited Card and Metric statements. Edit, save and reopen a title locally. | Expand approved components, editable properties and reactive bindings. |
| Visual execution loop and telemetry | Partial | Per-agent loop controls and the [test panel](../../packages/console/src/components/agent/WorkspaceTestPanel.tsx) expose basic turn traces. | The first conditional branch executes from the published profile. Extend to editable branches and per-node timing and token counts. |

### Module 0 · Unified FrontAgent configuration

Use the approved interactive FrontAgent Studio mock (frontagent-studio.html, Direct / Tool loop / Smart revision) as the interaction and acceptance reference. Keep the mock local. Preserve Prompt, Loop, Settings and a free-form Test panel. Show the common path first, progressively disclose advanced settings, and explain unavailable options. Check keyboard access, mobile widths, saved drafts, rollback and a real run. A visible control alone does not pass.

The [current verification table](../evidence/frontagent-studio.md#what-to-exercise) distinguishes implemented behavior from acceptance work. Use the [Studio test](../../scripts/test-frontagent-studio.mjs) to check draft isolation, ordering, independent limits and published behavior before qualifying a provider. For native calls, compare the final model pass, tool permissions and reported token counts across runtimes. Keep message roles and tool schemas under the runtime adapter.

**Module 0 validation.** The shared profile and permission tests cover destinations, cancellation, revocation and replay. The prompt editor now includes local reference placement and count. The loop exposes temporary read failures and an ordered list for reviewed handoffs. Test the same published settings on available browser, Docker and hosted paths, including visitors. Record runtime-specific limits. Do not count unreviewed retries, unsupported model templates or transfers of private history as available.

| Module | Acceptance criteria |
| --- | --- |
| 0A · One profile per agent | Use the same validated, versioned settings contract and harness across browser, Docker and connected providers. Preserve old revisions and defaults. Resolve runtime limits explicitly. Verify equivalent effective settings, permissions and events with the same published profile on all three paths. |
| 0B · Prompt | Reuse the sortable rich sections for instructions and examples. Make live context, skills, tool descriptions and usage, retrieval, memories, history, user message and assistant prefix individually configurable and reorderable where the model permits. Preview effective input, validate and restore defaults. Restrict advanced Jinja to compatible runtimes. Keep model framing under adapter control. No greeting filter. |
| 0C · Loop | Direct suppresses tools without deleting grants. Tool loop offers authorized tools. Smart uses discovery, clarification and eligible fast reads. Clicking a node opens its actual settings. Expose selection, calling protocol, reasoning, model passes, tool calls, parallel reads, retries, approval, failure, deadline and handoff policies. Reuse these settings in module 5. Enable handoff only when modules 7 and 8 can honor it. |
| 0D · Settings | Consolidate model, context, temperature, Top K, Top P, Min P, repetition penalty, output limit, stop sequences, CPU threads, KV retention, timeout and fallback. Wire each supported value through inference. Avoid duplicate saved values. Show runtime defaults and constraints. Keep device preferences distinct from published behavior. |
| 0E · Safeguards | Enforce grants and reviewed writes at the server boundary for every runtime. Bind approval to the caller, workspace, published revision, exact operation and arguments. Test cancellation, denied actions, replay, expiry, permission changes and draft escalation. No retry of ambiguous writes. Never send local data to another runtime without authorization. |

Track settings coverage per runtime. Keep unsupported features unavailable until the corresponding execution path is verified. Extend the published profile through modules 1–8, including retention, routing, per-user quotas and scheduling, without introducing a second editor configuration.

### Next agent features

All eight modules have some implementation. Use the following [verified starting points](../evidence/frontagent-studio.md#what-to-exercise) to sequence the work. Completion requires the acceptance exercises below.

| Modules | Starting point | Next proof |
| --- | --- | --- |
| 1–2 · Discovery and memory | Authorized search, optional local references, synced chats and notes, [local 4K context allocation](../evidence/frontagent-memory.md#sprint-2b) and a [local case adapter](frontbase-memory.md#sprint-2a-application-contract). | Test catalog revocation and post-sync deletion, then verify durable goals, retained IDs, corrections and prefix reuse across restarts. |
| 3 · Reasoning | Smart can use a complexity signal on browser Qwen. | Measure ambiguity, clarification and enforced reasoning limits per supported model. |
| 4–5 · UI and loop | Card and Metric output, saved title edits, a conditional branch and turn traces. | Bind approved live data, preserve edits and execute an editable graph with per-node costs. |
| 6 · Browser | A revocable, read-only WebMCP screen tool is available by opt-in. | Test scoped actions, denial and visual verification through browser integrations. |
| 7 · Hybrid | A reviewed message can go to a hosted model for a second opinion. | Exercise opt-in fallback, queue recovery, cancellation and safe retries after interruption. |
| 8 · Delegation | A user can send one reviewed message to a published Docker visitor persona. | Verify scoped child runs and permission inheritance before collaboration, scheduling and autonomous management. |

### Memory sprints

**16 December 2026.** Use the [Frontbase Memory architecture](frontbase-memory.md) and [local experiments](../evidence/frontagent-memory.md) for Modules 1.1 and 2. Keep the production acceptance work above open. Do not bundle a host rollout, npm publication, training or downstream migration with an experiment.

**1.1a decision.** Keep the current defaults. The [paired browser test](../evidence/frontagent-memory.md) gained admissions recall but missed all six distinct transfer paraphrases in both orders and increased median time. Retain 1.1a as a repeatable control, and rerun the separate 100-exchange continuity test after each change to prompt assembly.

**1.1b decision.** The [scale experiments](../evidence/frontagent-memory.md#sprint-11b--16-december-2026) improved warmed note retrieval at 24, 64 and 1,000 records. Keep the scoped RAM index, hybrid selection and explicit preparation experimental. On the separate challenge, six of eight questions with no answer still received notes. Before promoting any defaults, test field-specific evidence and correct answer use on new cases, include partially prepared indexes, and check private references alongside legitimate tools. Keep sync of private vectors in 1.1c as a separate policy decision.

**1.1b follow-up.** [Five synthetic banks](../evidence/frontagent-memory.md#sprint-11b-follow-up) tested the requested field, attribution, brief prompting and extraction. At 1,000 notes first lookup improved from 0/8 to 7/8 on sparse questions. A stronger neighbor without the needed field still suppressed the correct result after preparation. Keep this experimental. Next compare ranking among supported candidates with a veto for conflicting subjects. Use fresh near-misses with the same field, shuffle insertion order, sample partially filled indexes, and verify actual short-context replies. Report any loss between cold and prepared retrieval. Defer derived-vector sync in 1.1c until this check.

**1.1b partial indexes.** [Partial-index sweeps](../evidence/frontagent-memory.md#final-11b-ranking-sprint) found no losses as the experimental index filled at 24, 64 or 1,000 notes. On fresh competing subjects, correct first keys stayed at 7/8 while unnecessary context fell from 1/8 to 0/8 at every measured state. Nano used all seven supplied facts. A price question without evidence still elicited a generic estimate. Keep the selector experimental. The next scoped task is 1.1c, starting with a two-device invalidation test for edits, revoked access and encoder changes. No vector sync has been implemented in this sprint.

**1.1b accuracy gate.** The [five-whys investigation and measurements](../evidence/frontagent-memory.md#11b-accuracy-and-failure-analysis) traced separate retrieval, subject substitution and generation failures. The experimental local notes-only path cleared 95% separately on each final mixed bank. The last unseen sample retrieved 24/24 sources, produced 23/24 correct answers and withheld all 24 unsupported excerpts. Keep first-use failures visible alongside replays. Recheck weak paraphrases, conflicting durations and the rental refusal on more diverse data before rollout. Keep long-history retention in 2C. Test two-device invalidation and synchronization separately in 1.1c.

**1.1c private note synchronization.** [Two-profile tests](../evidence/frontagent-memory.md#sprint-11c) passed locally on SQLite and PostgreSQL 17. Both reused 24/24 compatible vectors without a second encoding pass, rebuilt one offline edit, removed the deleted vector and blocked a revoked search. The opt-in experiment keeps the account's sealed index separate from the public catalog. Existing defaults are unchanged.

**1.1d reliability.** The [local Nano tests](../evidence/frontagent-memory.md#sprint-11d) improved first-source selection from 189 to 191 of 192 and literal answers from 188 to 190 of 192. All 169 unsupported trials withheld evidence. The conflict clarification still counts against the original label. Nano also rendered “ten days” as “10 days”. The 72 distinct first-use checks passed, with zero wrong-source selections in the final runs. Keep this English saved-note path experimental. General long-conversation retention remains in 2C.

**Permanent regression policy from 1.1c onward.** Keep the original competing records and questions in the benchmark. Score the source ID, actual reply and abstention separately. Each must meet the 95% minimum on each bank. Repeated fill levels never count as independent cases. Retain the original answer labels and record first-use results separately from replays. Fail the gate on any wrong source, extra selection in the single-source trial or selection for an unsupported question. Include variations in which different records arrive first during synchronization. In particular, test the [York versus Oslo substitution](../evidence/frontagent-memory.md#regression-found-during-11c) with one or both records available and with no reliable answer.

- Conflicting kayak rental periods must cause clarification until a revision or authoritative source resolves the conflict. Keep the original six-hour label in the historical accuracy score.
- The [York and Oslo fixtures](../../scripts/frontagent-memory-regressions.mjs) must retain their distinct subjects in either order. With one or both absent, never substitute another destination.
- The spare-key question must retrieve the safe despite unrelated storage in York. Never substitute the damaged-item location.
- The airport bus question must use the 55-minute shuttle journey. Never borrow the downtown fare.
- The projector rental question must elicit six hours from the correct excerpt. A refusal is a generation failure.

Each sprint changes one decision at a time. Record the previous result, vary one factor, replay the same fixtures, test a separate set and keep, revise or revert the change. A prototype stays experimental if its cost or correctness is unresolved. Scope checks, deletion, tool permissions and offline isolation are mandatory at every applicable step.

| Sprint | Smallest deliverable | Benchmark before advancing |
| --- | --- | --- |
| 1.1a | Stable note inputs and a note relevance rule independent of the tool cutoff | Reorder 64 notes. Compare literal and paraphrase recall, unnecessary context, and median and tail latency in two domains. |
| 1.1b | Protected incremental index of eligible private notes. Union nearest vectors with text and exact matches before reranking. | Compare cold and warm 24, 64 and 1,000 records, duplicates, near misses, deletes and account changes. Keep a lexical fallback. Separate candidate recall from final selection and appropriate abstention. Test similar wording with the wrong attribute, such as backup location versus retention. Track RAM and first text against 1.1a. |
| 1.1c · verified locally | Sync compatible derived vectors and invalidate on source, access or encoder change | Reconnect two devices, change permissions mid-search and verify no stale results. Repeat on SQLite and PostgreSQL. |
| 1.1d · verified locally | [Retrieval and answer reliability after vector sync](../evidence/frontagent-memory.md#synced-and-disconnected-retrieval) | Keep the five permanent cases above. Require at least 95% separately for correct first source, correct supported answers and withholding unsupported evidence on each bank, including fresh cases. Repeat cold, partially filled and synchronized lookups. |
| 2A · verified locally | [Personal, Record and Shared access](../evidence/frontagent-memory.md#sprint-2a) through trusted application bindings | Two agents share a synthetic case on SQLite and PostgreSQL. Check isolation through search, summaries, cached answers, references and destination changes. Production enrollment and offline case sync remain in 2H–2I. |
| 2B · verified locally | [Per-pass Smart and Custom allocation](../evidence/frontagent-memory.md#sprint-2b), 60% compaction and 75% input ceiling. Keep verified state ahead of optional history on long prefixes. | Replay 4K prompts with long tool results, images and reasoning reserves. No overflow or partial tool pairs. Fail explicitly when protected input cannot fit. |
| 2C · verified locally for explicit fields | [Rolling task state and recent exchanges](../evidence/frontagent-memory.md#sprint-2c) with scope resets and correction handling | Six local Nano configurations at 4K and six threads. Each of three final banks passed 25/25 across exchanges 5, 25, 50, 75 and 100 including a full browser restart at 50. Broader extraction and deployed parity remain unverified. |
| 2D · verified locally for explicit interactions | [Checkpoint private exchanges and assemble source-linked episodes in a separately assigned task](../evidence/frontagent-memory.md#sprint-2d) | SQLite and PostgreSQL 17 passed both 24-case banks. Nano copied 24/24 supported fields in each bank at 4K and six threads. No wrong sources. The host supplies verified events. Automatic private-to-shared promotion is excluded. |
| 2E · verified locally for registered fields | [Derive current and historical intelligence from assigned sources](../evidence/frontagent-memory.md#sprint-2e) with explicit, observed and proposed values, conflicts and erasure | SQLite and PostgreSQL 17 cleared two 24-case banks. Nano returned the correct single field in 24/24 per bank, with zero source errors. Scripted English reads only. Production assignment and free-form extraction remain separate. |
| 2F.1 · verified locally for private drafts | [Capture private knowledge and procedure drafts](../evidence/frontagent-memory.md#sprint-2f1) with exact source and opposition links | SQLite and PostgreSQL 17 cleared both 24-case banks with zero wrong sources. Nano passed 24/24 authorized next-step extractions and draft readbacks per bank. No automatic publication. |
| 2F.2 · verified locally for restricted publication | [Review and publish a cleared knowledge or procedure revision](../evidence/frontagent-memory.md#sprint-2f2) with retention and rollback | SQLite and PostgreSQL 17 each passed two 24-case sets with zero wrong sources. Nano reproduced the authorized next step in 24/24 cases per set. No live discovery or procedure execution. |
| 2F.3 · verified locally for explicit guidance turns | [Discover one authorized knowledge or skill revision](../evidence/frontagent-memory.md#sprint-2f3) and check it again before inference | CPU Nano and MiniLM passed 24/24 per set with zero wrong sources and a median 30 added text tokens. Blocked all 35 denied requests on SQLite and PostgreSQL 17. Host enrollment and live provider validation remain separate. |
| 2G · verified locally for host-bound trials | [Track verified applications, corrections and private proposals](../evidence/frontagent-memory.md#sprint-2g) on frozen task pairs | Nano with host calculators scored 24/24 and 23/24 on first use, zero wrong sources. A mislabelled case was corrected and replayed at 24/24. SQLite and PostgreSQL 17 confirmed reviewer rollback. Production integration remains separate. |
| 2G.1 · verified locally | [Application-defined outcome verification](../evidence/frontagent-memory.md#sprint-2g1) with immediate and delayed checks, feedback and corrections | Three sets of 20 passed on SQLite and PostgreSQL. Nano achieved 95–100% per set, zero wrong sources. External integration belongs to the host. |
| 2H | [Local editor and trace](../evidence/frontagent-memory.md#sprint-2h) | Personal, record and group presets, session-only chat, manual notes, source and correction inspection, browser allocation and prefix metrics. Outstanding live editor walkthrough, hosted metrics and retention controls. |
| 2I | [Identity and replication adapters](../evidence/frontagent-memory.md#sprint-2i) | Signed permits, authorized replay and isolated transfers. Test fixtures intercept the three model boundaries. Live application enrollment, remote inference and a real two-device rollout remain open. |
| 2J | [Local CPU evaluation](../evidence/frontagent-memory.md#sprint-2j-cpu-context-measurements) | Six matched strategies and all 32 text configurations measured. A short projected field passed in all 32. Fresh input and cached follow-ups have different limits. No image, remote or production capacity claim. |

[Local release checkpoint](../evidence/frontagent-memory.md#local-release-checkpoint-17-december-2026) passed after restoring the tools scripts to both CLI scaffolds. All 11 local consumers and four local runtime targets passed. Validate live account and device behavior independently before rollout.

**2J context experiment, fixed before measurement (17 December).** Run the pinned Nano, Mini, Vision and Qwen text weights individually on CPU in the browser and Docker at 4K, 8K, 16K and 32K where the deployed engine and available memory permit. Separate the configured window from actual tokens evaluated. Measure interactive short turns, a fresh prompt near the 60% compaction point, and warm follow-ups. Verify token counts and an exact identifier at the model boundary. Compare retained prefixes and the bounded active context. Use six compute threads where supported. Keep 2 GiB of headroom and stop unsafe or stalled probes. Do not extrapolate a supported size from a successful allocation.

Provisional local criteria for interactive use are p95 first text within 5 seconds for warm follow-ups, median decode at least 5 tokens/s and a fresh prefill within 15 seconds to call a filled input interactive. Report slower cold work separately. These thresholds are test assumptions. Keep the 95% per-bank minimum and zero wrong sources for memory acceptance. Treat short capacity probes as measurements, not a reliability guarantee. A release checkpoint records installation, package budgets, host checks and remaining blockers. It does not publish packages or change a live host.

**Measurement contract.** Start with one CPU browser profile at 4,096 tokens. Run generation on six verified compute threads, one model at a time, without concurrent builds. Use the single-thread MiniLM worker for retrieval. For candidate milestones repeat Nano, Mini and Vision on the existing 93-turn suite, then exercise 8K and 32K where feasible. Record model and encoder versions, cold versus warm state, permitted evidence, input and output budgets, recall within the injected context, negative controls, stale facts, tool choices, completed tasks, p50/p95 time, prefill, decode, prefix reuse and available RAM. Report unmeasured fields. The initial retrieved-memory target is 150 tokens within 800 total memory tokens at 4K.

Use [LongMemEval](https://arxiv.org/abs/2410.10813) for recall and updates, [MemoryArena](https://arxiv.org/abs/2602.16313) for actions and [Evo-Memory](https://arxiv.org/abs/2511.20857) for transfer. Freeze task splits and judge criteria before tuning. A relevance win alone cannot establish better task completion. Require no authorization regressions and a positive repeatable gain on unseen tasks before claiming learning benefits.

#### Acceptance exercises

1. **Semantic discovery.** [Implementation and measurement](../evidence/frontagent-studio.md#module-1-discovery). Reuse the authorized [workspace search catalog](../../packages/console/src/components/agent/WorkspaceHistory.tsx). On each turn, use MiniLM and PGlite to retrieve relevant tools, skills, memories, UI components, pages and saved views. Preserve a stable prompt prefix. Compare first-token latency, prefix reuse, exact calls and unwanted calls with the [93-turn baseline](../evidence/frontagent-catalog-policies.md) at 4K and six threads, one model at a time.
2. **Context management and experiential learning.** Follow the [memory sprints](#memory-sprints) and verify transfer from an applied lesson to a new task. Budget four tiers of memory covering workspace preferences, relevant facts, a rolling session summary and recent messages with searchable history. Reserve tokens for answers and tool results before automatic compaction. Preserve exact resource IDs and compare quality and prefix reuse against full history.
3. **Smart reasoning.** Test adaptive complexity scoring and ambiguity detection. Compare direct replies, targeted clarification and bounded reasoning on supported models. Measure unnecessary tool calls, task accuracy, latency and token use.
4. **Generative UI.** Retrieve an approved saved view first. Stream OpenUI Lang into Frontbase components, validate props and query IDs, preserve editable props and widget state during streaming, and bind larger results to reactive PGlite queries. Verify offline reopening and authorization on reconnect.
5. **Visual agent loop.** Extend the [existing loop controls](../../packages/console/src/components/agent/WorkspaceLoopEditor.tsx) with an optional React Flow editor. Compile configurable nodes and conditional branches into executable steps backed by the same published profile. Enforce execution limits, show per-node token consumption and latency, and verify equivalent runs and rollback in the simple editor.
6. **Browser capabilities.** Scope WebMCP and DevTools actions to authorized pages and permissions. Verify the resulting page state and visual outcome, including denied and failed actions.
7. **Hybrid execution.** Support explicitly enabled browser-to-server escalation, model fallback, background execution, cancellation and resumable runs. Keep local-only operation available without server handoff. Verify that retries do not repeat completed actions.
8. **Multi-agent orchestration.** Add scoped delegation, sub-agents and collaboration, followed by scheduling and autonomous management. Verify inherited permission limits, cancellation and traceable outcomes for delegated work.

[Model training](frontagent-training.md), video and multilingual expansion remain deferred. The existing stock profiles remain the comparison baseline.

## Phase B acceptance details

1. **Per-agent loop settings verified.** Two profiles used separate tool limits. The deadline cancelled an in-flight browser provider request. Draft isolation, publication, rollback, a permitted tool call and a denied write were verified. [Workspace harness](../../packages/agent/src/workspace-turn.ts#L62) · [Loop contract](../../packages/agent/src/control-plane/types.ts#L196)
2. **Live connected provider verified in isolation.** An isolated Frontbase workspace used the existing Cloudflare account and live GLM-4.7-Flash inference. It streamed three visible updates, executed one authorized pages_list call across two model passes and rejected an ungranted write. The pages and published profile were disposable fixtures.
3. **Cross-app handoff passed in live isolated staging.** The unmodified Studygram Edge Function and fresh Supabase database saved and served two revisions. Frontbase read them over HTTPS and streamed the updated Qwen workspace reply. Browser visitor reload received only the public binding, and the Docker visitor path streamed using that binding. A real HTTP 503 exercised the encrypted last-good copy. Read-only, tenant isolation, binding removal and revocation checks passed. [Phase B PR](https://github.com/drmoyassine/frontbase-framework/pull/41)

## Connect a staging persona source

Configure the optional reader on a self-hosted Frontbase deployment. Set `FRONTBASE_AGENT_CONTROL_PLANE` to a JSON object with the exact control-plane agent URL and its bound identities. Set `FRONTBASE_AGENT_CONTROL_PLANE_KEY` separately as a server secret with the read scope.

```json
{
  "url": "https://studygram.example/functions/v1/control-plane/control/v1/agents/staging-persona",
  "localTenant": "_root",
  "consumer": "frontbase",
  "remoteTenant": "integration-stage",
  "slug": "staging-persona",
  "workspaceSubject": "<Frontbase administrator ID>",
  "visitor": {
    "profileId": "<published Frontbase visitor profile UUID>",
    "bindingKey": "staging-widget"
  }
}
```

Configure either surface or both. The selected local profiles must already be published. The reader applies the remote persona to the workspace and the named public binding instructions to the visitor. Frontbase controls tool grants, skills, runtime, and other local profile settings. Remove both environment variables to disconnect the source.

For a Supabase function with gateway JWT verification enabled, add "supabaseAnonKey" to the JSON using that project's legacy public anon JWT. Frontbase sends it as the gateway bearer while the function authenticates the scoped consumer key. An elevated JWT or an opaque publishable key is not accepted as the gateway credential.

## Phase C · Consumer cutover

1. **C1 · Studygram.** Pin the verified `@drmoyassine/frontbase` version in both the edge shim and Docker runtime. Keep Studygram’s editor, tools, grants, MasterAgent memory and attachment pipeline. Register Browser Hosted and Docker Hosted Qwen separately for app chat. Offer server-backed inference on WhatsApp and API channels. Verify the hosted agent API and MCP endpoints, byte-identical prompt snapshots, matching tool sequences and memory behaviour, and the vision fallback before the coordinated cutover.
2. **C2 · Agent Runtime CRM.** Pin the same shared engine in Agent Runtime. Retain its CRM API, policy mirror, console and data ownership. Run CRM and agent regressions before switching the consumer.
3. **C3 · Cleanup.** Remove duplicated engine code after both consumers pass acceptance and have a verified rollback path.

Durable runs, configured handoff, delegation, scheduling and video remain follow-up work.
