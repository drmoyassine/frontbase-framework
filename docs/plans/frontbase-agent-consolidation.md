# Frontbase agent consolidation plan

Reviewed 20 December 2026 against the [merged recovery work](https://github.com/drmoyassine/frontbase-framework/pull/80) at `20678034` and the [3B.4 rollout](#sprint-3b4-results) at `12dc2e7e`. [Priorities](#execution-order) · [Runtime coverage](#runtime-coverage) · [All 13 modules](#agent-capability-status) · [3B.3 results](#sprint-3b3-results) · [Offline checks](#offline-verification-checkpoint) · [Release work](#immediate-open-tasks)

## Current position

**3A and 3B are live on the three deployment targets.** The shared Smart policy now handles authorized workspace reads, follow-up questions, corrections, cancellations and permission changes in the browser and hosted paths. [3B.4](#sprint-3b4-results) isolated the effect of prompt wording and added a narrow literal-text operation. The four browser profiles passed the targeted product checks. Broader generated answer quality is still below the directional target. [Live provider checks](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) used disposable workspaces. npm is unchanged.

**[3C local experiments](../evidence/frontagent-capabilities-3c.md) covered all eight strategies.** At 4K and six threads the 588 observations showed a cost to longer reasoning. On 16 matched tasks Horizon answered 4 directly and 9 with bounded reasoning, with two competing choices still returned. The structured route had zero wrong-source reads across 100 disposable workspace tasks. Free-text source selection remains unsafe. Keep the deployed policy.

**[3D confidence and cost](../evidence/frontagent-calibration-3d.md) is locally tested.** The controller scored 40/48 before revising the parser, 45/48 on regression and 24/24 on a separate set. Zero wrong-source selections across 32 structured questions. Bounded Horizon solved 9/12 arithmetic stories with 16.33 s median generation time. Keep the shorter 192-token option disabled. The three arithmetic failures now have permanent regression cases in 3F. Four questions per category on the last transfer set are insufficient for promotion.

**[3E local switching](../evidence/frontagent-switching-3e.md) passed the targeted browser checks.** Nano, Mini and Vision text each switched to Horizon and back using one generator at a time. There were 144/144 correct workspace outcomes across six categories and zero wrong-source calls. The three fresh bounded results were correct but took 42–47 seconds. Use device-specific admission costs before any automatic switch. This experiment does not qualify production switching.

**[3F local verification](../evidence/frontagent-verification-3f.md) favors a narrow check against independent evidence.** A single retry on the same authorized reference raised exact action copies from 51/60 to 60/60. All 60 unrelated receipts were rejected. The scoped workspace tests passed 320/320 with zero wrong-source reads and no repeated writes. On 20 additional arithmetic cases, the checked route recovered six and lost one (14 → 19). The host calculator matched it without a generator. Subtraction remained at 11/12. The slower bounded reasoning retry reached only 4/8 under the 25-second deadline. Keep this research local until broader tests.

| What we learned | What it changes |
| --- | --- |
| [3A and 3B qualification](../evidence/frontagent-qualification-3ab.md) found 56 wrong-source requests. [3B.1](#qualification-before-promotion) recovered those cases and recorded zero wrong-source calls across 10,924 targeted runs. | Keep the interruption handling as a candidate. The [combined replay](../../scripts/research/frontagent-listing/results/replay.csv) reused unchanged traces. The [independent screen](../evidence/frontagent-listing-qualification.md) tests this combination on synthetic records. Cross-host and full reasoning qualification remain open. |
| The agent dropped the previous request on all 400 new topic switches. On separate review it still explicitly selected the wrong answer 68 times. | Measure routing and factual conclusions separately. Changing a grader can resolve a quotation error. It cannot fix a wrong answer. |
| The [explicit-read comparison](#sprint-3b2-results) improved 353/400 to 400/400 on the transfer bank. Both new routes passed the 100 negative controls per model. | Use the missed wordings as regressions, collect new language families and test real grants and calls separately. Preserve both the prior Qwen timeout and the two unfinished Qwen controls. |
| [Short record reads](../evidence/frontagent-offline-2k5.md#4--published-revision-across-runtimes) passed 180/180 on Nano, Docker Qwen and Workers AI. | This supports shared field and permission handling. Open conversation, provider latency and the new router each need their own tests. |

### Execution order

| Priority | Deliverable | Decision to make |
| --- | --- | --- |
| Next · 3G | [Studio](#remaining-module-3-work) | Expose supported controls and scoped evidence in the existing editor. Verify the effective policy in Test through draft, publish and rollback. |
| Continuing · Quality | [3B.4 results](#sprint-3b4-results) | Extend the live checks with fresh natural conversations, signed-in restricted accounts, revocation and recovery. Keep raw answer and tool-source scores separate. |
| In parallel · Reliability | [2K.5 integration](#immediate-open-tasks) | [PR #80](https://github.com/drmoyassine/frontbase-framework/pull/80) merged at `20678034`. [Post-merge checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/50607365998). Host, rollback and physical device checks remain open. |
| Before promotion | [Independent and host checks](#independent-and-host-checks) | Freeze one candidate, run fresh cases and verify profiles, grants, cancellation and restart at the host boundary. Review each supported runtime separately. |
| Then · Module 3 | [3H](#remaining-module-3-work) | Qualify each runtime and visitor path with one revision. Keep the direct path available. |
| Product sequence | [Modules 4–8](#acceptance-exercises) | Start with one authorized, saved, reactive UI. Trace its decisions in the visual loop before adding browser actions, server handoff and delegated runs. |
| Independent release work | [Host and package checks](#immediate-open-tasks) | Recheck installed builds on the three sites, then qualify all 11 packages and the Docker, Cloudflare and Vercel starters. Physical mobile tests stay open. |

**Keep stable.** [Phases A and B](#where-we-are) delivered the shared contract and application-owned editors. Use the existing **AI Agents → Prompt, Loop, Settings and Test** workflow. Retain the [Module 0 acceptance criteria](#module-0--unified-frontagent-configuration) when extending it. Use one versioned policy per agent. Every host enforces its own authorized operations.

**Research boundaries.** The [3.0 experiments](#experiment-register) are archived. Dedicated LFM reasoning and weight edits are paused. MiniLM supplies relevance and ambiguity signals. [Horizon Bounded](#reasoning-baseline) remains a research control. The [95% target](../history/DECISIONS.md) guides each Module 3 category. Wrong-source selections, unauthorized actions, disclosures and duplicate effects remain disqualifying. Preserve separate [memory thresholds](#memory-sprints) and [release criteria](../history/PUBLIC-RELEASE-STRATEGY.md). [Training](frontagent-training.md), multilingual expansion, video and [Phase C](#phase-c--consumer-cutover) remain deferred.

### Runtime coverage

| Surface | Current path in source | Boundary to preserve |
| --- | --- | --- |
| [Browser workspace](../guides/frontagent-browser.md) | wllama on CPU with Nano, Mini, Vision or stock Qwen. Nano starts unconfigured workspaces. MiniLM defaults on and respects saved opt-outs. | Selected models and assets must be prepared before disconnection. Vision and Qwen image support needs the matching projector. Offline tools are limited to approved local capabilities. |
| [Browser visitor](../guides/offline.md#use-a-published-app-or-visitor-chat) | Text chat with the published model. Eligible personal data syncs when connected. | First installation needs a reachable origin or local mirror. A prepared chat can reopen offline. A visitor with the same model name as a workspace agent has its own grants. |
| Docker | Stock Qwen3.5-0.8B serves workspace and visitor requests. A local server can be provisioned from [offline media](../guides/offline.md#prepare-the-workspace-from-local-media). | The client must reach the host for new replies. A server isolated from the internet and a disconnected client are separate cases. |
| Connected provider | Published workspace profiles can use an authorized provider. Workers AI has isolated [read and streaming evidence](../evidence/frontagent-offline-2k5.md#4--published-revision-across-runtimes). | Hosted discovery uses keywords. Test each provider’s settings and failures. Remote visitor inference is unavailable. |

**Offline scope.** A prepared [builder](../guides/offline.md#use-the-builder) can reopen with a passphrase, edit and create private drafts. Publication, live data and signed submissions require connectivity. Only eligible anonymous pages can reopen from saved snapshots. Acknowledged personal records can be restored after device loss. Local-only edits can be lost on eviction. The [2K checks](#offline-verification-checkpoint) separate observed results from simulation.

### Deployment evidence

On 20 December, [PR #81](https://github.com/drmoyassine/frontbase-framework/pull/81) brought the [shared policy](../../packages/agent/src/control-plane/workspace-routing.ts) and the [PR #80 recovery changes](../evidence/frontagent-2k5-integration.md) together. [Post-merge checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/50626829800). The three sites served the same workspace bundle. Live inference used [isolated workspaces](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) with synthetic records.

| Surface | Last verified state | Scope |
| --- | --- | --- |
| VPS | [`12dc2e7e`](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) | Six healthy services. [Earlier visitor installation proof](../evidence/frontagent-offline-2k5.md#vps-visitor-installation-at-6ba2120f) used the dedicated model directory. Repeat offline recovery on this release. |
| Study in USA | [`12dc2e7e`](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) | Published page, admin shell, setup status, assets and anonymous access denial passed. |
| Frontbase Cloud | [`12dc2e7e`](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) | Both admin shells, redirect, setup status, assets and anonymous access denial passed. |
| npm | [0.6.0 Developer Preview](../evidence/frontagent-browser-profiles.md#public-npm-release) | On 20 December the public registry returned 0.6.0 for all 11 `@frontbase-framework` packages under `latest`. Only tags were checked. The next preview needs fresh installs, offline verification and starter checks. |

**Supported paths.** A new visitor needs a reachable local site for installation. Prepared browser chat can continue when that site goes offline. [Visitor chat is text only](../guides/offline.md#install-a-published-visitor-agent-without-internet-access), including the Vision profile. [Workspace image input](../evidence/frontagent-offline-2k5.md#local-qualification-before-promotion) has separate coverage. Visitor image support would require an approved projector, a profile grant and a fresh offline image test. Keep it separate from acceptance of the current text installer.

[2K.4 local browser checks](../evidence/frontagent-memory.md#2k4-follow-up) passed the final latency, short English reply, linked record and memory checks, including both offline conflict choices and clean-client recovery. The 176 reply checks include 116 generated answers, 28 local calculations and 32 authorized reads. All three record banks passed 20/20 with zero wrong sources using the text identifier instruction. The original project control failed at 18/20. Preserve the slower earlier timings. Keep vector reuse and model-generated typed calls experimental pending independent runtime checks. No production settings or providers changed.

| Track | Verified | Still open |
| --- | --- | --- |
| Framework and hosts | Phases A and B delivered. [Independent Windows and Linux clients](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) passed normal Supabase Auth sign-in, PostgreSQL conflict resolution, retry and deletion on a temporary VPS site. | Physical phone tests and release-candidate rollout. Other identity providers and customer accounts were outside this exercise. |
| Discovery and memory | Modules 1.1a–d and 2A–2J have implementation and results. The browser uses wllama and defaults to MiniLM. Docker defaults to Qwen3.5-0.8B. | Experimental note ranking and sealed vector reuse need a promotion decision. Shared records require host enrollment. The learning example covers synthetic application events. Each host still supplies its own review process and outcome evidence. |
| Product roadmap | [3A and 3B](#sprint-3b4-results) integrated in the local workspace harness. | Qualify real hosts and generalization before rollout. Training, video, multilingual expansion and consumer cutover remain deferred. |

**Ownership.** Frontbase owns the common harness, memory contracts and authorization checks. Applications own the assignments, success criteria, data sources and their editors. Keep one published profile per agent. Resolve capabilities at the selected runtime. Use the existing Prompt, Loop, Settings and Test surfaces for new controls.

### Sprint 2K · Production acceptance

The following table defines acceptance criteria. Read the [verification matrix](#offline-verification-checkpoint) for results. 2K.1–2K.4 have implementation and test evidence. The [2K.5 software checks](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) passed on disposable accounts. Physical storage pressure remains unverified. Record the application revision, host configuration, identity, device and supported runtime for each run.

| Order | Deliverable | How to accept it |
| --- | --- | --- |
| **2K.1 · AI Agents and application setup** | Add [AI Agents above Infrastructure](#ai-agents-dashboard), remove sector-specific defaults and start on a private, disposable VPS application with PostgreSQL and the normal sign-in flow. Follow the [record and group contract](frontbase-memory.md#sprint-2h-and-2i-integration). Map one business-neutral record and one approved field. Use two assigned agents, an unrelated account and a separate case with a competing value. Document who supplies the connection and how to remove it. | Publish the preset through Studio. Read, correct offline, restart, sync and retrieve the corrected value on a second machine. Verify the source in Memory Explorer. Revoke the user, agent and device separately, then switch accounts and delete the record. Check the database and actual model input. Only an authorized current value may arrive. Confirm the authorized path resumes after re-enrollment. Repeat across three unrelated sectors without changing the framework code. Leave existing accounts and content unchanged. |
| **2K.2 · Prove the same policy across runtimes** | [Isolated results](../evidence/frontagent-memory.md#sprint-2k2) cover 180/180 short fields with zero wrong sources. Interruption tests used controlled streams. Remote visitor inference is unavailable. On that fixture exercise browser Nano, Docker Qwen and an explicitly authorized provider. Repeat available paths on Study in USA and Frontbase Cloud. Use the same published revision and a visitor profile. Add a short setup path or clear unavailable state wherever the host lacks an assignment. | For linked chat, test one approved reference, denial and no private history transfer. Separately test normal chat streaming, a permitted read, a denied write, cancellation, revocation during a turn, rollback and expiry. Compare effective settings, tool receipts, time to first text and errors. Report unsupported paths separately. |
| **2K.3 · Complete 2H and memory UX** | [Local evidence](../evidence/frontagent-memory.md#sprint-2k3) and [operator guide](../guides/frontagent-records.md). Walk through Prompt, Loop, Settings, Test and Memory Explorer. Explain selection, omitted context, source, conflict, retention, deletion and offline eligibility. Show provider measurements only if reported. | Apply a correction, expire it and restore a permitted revision. Verify pruning decisions, token costs, history, opt-out, pending edits, accessible controls and absence of private diagnostic payloads. Provide a host example for the experience → proposal → review → use → verified outcome → rollback cycle. |
| **2K.4 · Requalify quality and cost** | [Local evidence and reproduction](../evidence/frontagent-memory.md#sprint-2k4). Retain the 93-turn suite on stock Nano, Mini and Vision, plus Qwen controls. Compare current defaults with the optional note index, separately with and without vector reuse. Include mixed tool and memory turns, fresh paraphrases, corrections, missing data and the 100-exchange restart. | Keep the [per-bank gates](#memory-sprints). Measure before/after prefill, decode, first text p50/p95, retrieval and tool time, KV reuse and available RAM. Repeat the [identifier cases](../evidence/frontagent-memory.md#sprint-2k3) with identical inputs on both test profiles. Investigate the 45.38 s Nano outlier and the earlier 50.97 s browser Qwen tool turn. Ship a default change only with evidence for quality, isolation and cost. |
| **2K.5 · Offline verification** | [Software checks passed](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) with a simulated mobile browser. | Keep physical mobile verification open and repeat the affected checks on the release candidate. |

**Repeat on the release candidate.** Sign in with the application test identity, publish a Current record preset, and check the authenticated linked-memory read with and without a trusted assignment. A disconnected or unbound host must explain why the record is unavailable. A denied read must stop before inference. Reuse the [existing bridge](../../packages/backend/src/api/memory-bridge.ts), [device queue](../../packages/agent/src/control-plane/offline-memory.ts) and [editor](../../packages/console/src/components/agent/MemorySettings.tsx). Record any integration required outside these paths.

**Operating limits.** Keep personal offline chat and note sync separate from permissioned record sharing. The 14-minute default and 15-minute maximum apply only to cached shared records. On expiry, lock those reads and preserve pending edits. Recheck access on reconnect and before live exchanges. Personal local inference has no such timer. Never feed pending edits to inference. Preserve offline-only operation for local tasks. Begin at 4K with six CPU threads and one model at a time, keep at least 2 GiB free and avoid overlapping builds. The [2J measurements](../evidence/frontagent-memory.md#restored-conversations-with-the-workspace-prompt) establish different fresh and warm costs. A 32K window alone gives no guarantee about filled prompts.

### AI Agents dashboard

**2K.1 in the development checkout.** Open [AI Agents](../../packages/console/src/components/dashboard/AgentsDashboard.tsx) from the root. The order is **AI Agents → Infrastructure → Marketplace → Settings**. Infrastructure keeps the previous `/edge` route. The dashboard uses `/ai-agents` relative to the console base. See [Connect AI Agents to a current record](../guides/frontagent-records.md). Verify the [dashboard sidebar](../../packages/console/src/components/dashboard/DashboardSidebar.tsx), [alternate layout](../../packages/console/src/modules/dbsync/components/Layout.tsx) and [router](../../packages/console/src/App.tsx), including collapsed and mobile navigation.

- **2K.1 · Entry and setup.** The dashboard shows the workspace agent and available visitor agents with their active revision, runtime and readiness. Select one to open its existing **Prompt**, **Loop**, **Settings** and free-form **Test**. Reuse [FrontAgent settings](../../packages/console/src/components/agent/FrontAgentSettings.tsx), the existing visitor editor, draft, publish and rollback. Route legacy Settings → FrontAgent and keys links, the chat gear, the administrator shortcut and Edge Inspector to the same authorized records. Preserve the Cloud and self-hosted access boundaries. Keep unrelated Edge API keys separate.
- **2K.1 · Neutral defaults.** Generalized the [fallback and shared instructions](../../packages/agent/src/agent-profile.ts), [sender fallback](../../packages/agent/src/run-agent-turn.ts) and [starter text](../../packages/console/src/components/agent/PromptSectionsEditor.tsx). Keep the requirement to ground facts in authorized evidence. Check raw and sectioned prompts, fallback and published profiles, sender labels, prompt previews and golden snapshots. Do not rewrite saved customer prompts. Domain examples belong in optional templates and tests.
- **2K.3 · Memory UX.** Keep common settings visible first. Select Personal, Current record or Shared group. Offer authorized data sources, record types, groups and policies by name when the host exposes them. Show the effective audience, allowed destinations and a connection test. A missing connection explains what is unavailable and who can configure it. Never infer access from a selected ID. Offer a documented adapter for custom systems.
- **2K.3 · Inspect and recover.** Reuse [Memory Explorer](../../packages/console/src/components/agent/MemoryExplorer.tsx), [Test diagnostics](../../packages/console/src/components/agent/WorkspaceTestPanel.tsx) and offline controls. Explain the source, last correction, retention, omitted context and token use. Let authorized users act on corrections, deletions and conflicts. Distinguish ready, missing assets, offline, pending sync, conflict and expired access. Listing an agent grants no extra access to anyone's personal history, secrets or records.

**Neutrality test.** Use the same build for three unrelated applications, such as equipment servicing, order fulfillment and project delivery. Change the record mapping, terminology, authorized tools and outcome checks through configuration. New agents must work without consumer-specific branding, schemas or imports. Verify that the same record key in two workspaces cannot leak data. Keep the original study-abroad examples as regression fixtures. The [memory architecture](frontbase-memory.md#1-one-case-one-shared-memory) defines which parts the application owns.

### Offline verification checkpoint

**Software verification passed within the [tested scope](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b).** Repeat affected paths on the release candidate before making release claims. [Local qualification](../evidence/frontagent-offline-2k5.md) passed fresh workspace preparation, two cold reopens on each browser model, wrong-key rejection, permissioned reads, personal notes, draft recovery, the cold Vision image test, and isolated Docker with SQLite. The published extraction profile passed both final banks after a generic prompt selected a retired number. Keep the generic prompt failure distinct from evidence retrieval. The [operating guide](../guides/offline.md) describes today's supported paths.

| Start | Test | Pass condition |
| --- | --- | --- |
| 2K.1 | Prepared builder | Passed the [local recovery and conflict test](../evidence/frontagent-memory.md#sprint-2k1) and [two live restarts per host](../evidence/frontagent-memory.md#prepared-builder-verification). The [deployed assets](../evidence/frontagent-offline-2k5.md#deployment-and-offline-checks-at-7cab94a7) were retested on disposable accounts. A production identity was outside the approved verification scope. |
| 2K.2 | Local inference and approved tools | [Local candidate](../evidence/frontagent-memory.md#offline-checks-during-2k2) passed disconnected chat with a granted clock read and saved note on all four browser profiles. Workspace Vision passed an offline image turn in a new chat. Installer tests cover missing files. The [2K.5 candidate](../evidence/frontagent-offline-2k5.md) passed cold image input, interrupted visitor installation and explicit personal-note lookup. [Fresh visitor installation](../evidence/frontagent-offline-2k5.md#visitor-installation-from-local-media) passed locally for all four text profiles with the Hub blocked. All three deployed visitor builds passed the cold Nano test on a disposable single-site Node installation with a dedicated public directory. The VPS now serves the [published profile’s approved files](../evidence/frontagent-offline-2k5.md#vps-visitor-installation-at-6ba2120f) from a dedicated directory. The Worker deployments keep their existing download sources. |
| 2K.2 | Published apps | The deployed visitor SDK passed isolated guest, signed-in forms, chat, queue, update, conflict and isolation tests on SQLite and PostgreSQL. A live VPS snapshot reopened offline. Study in USA excluded the sampled no-store pages and Cloud excluded its redirect. Isolated Supabase Auth and PostgreSQL passed with Chrome and Edge. Keep live tenant qualification separate. |
| 2K.3 | Reconnect and isolation | [Live disposable Supabase Auth and PostgreSQL](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) passed two-device edits, both conflict choices, one durable receipt after a dropped acknowledgement, deletion, expiry, revocation, logout and account isolation. Shared and personal records were tested separately. |
| 2K.4 | Failure recovery | [Local checks](../evidence/frontagent-memory.md#2k4-follow-up) passed shell repair, simulated quota failure with pending edits, both signed conflict choices, recovery of acknowledged data on a clean client, revocation, and a truncated Nano install followed by a successful new-tab resume. 2K.5 passed an enforced Chrome quota, Linux ENOSPC during media staging and complete loss of a disposable client with an unsynced edit. Only acknowledged data recovered. Physical mobile storage eviction and device low-disk behavior remain open. |
| 2K.5 | Final qualification | The [live VPS mirror and loopback-only installation](../evidence/frontagent-offline-2k5.md#vps-visitor-installation-at-6ba2120f) and [four ordered checks](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) passed within scope. The candidate installer recovered on Linux. Physical phones and rollout of that fix remain open. |

**Three environments.** A prepared browser must work after a restart with the network unavailable. A fresh air-gapped installation must also provision its application, weights, tokenizer, MiniLM, WASM and optional image assets from local media without a first online visit. Track this second proof separately in 2K.5, including integrity checks and a clean browser profile. An isolated Docker deployment must demonstrate a preloaded private server on a network with internet egress blocked. It still needs a reachable server. A disconnected browser cannot use remote inference, online authorization, publishing or signed submissions. Only eligible operations may wait for reconnect. Never count a prepared-browser pass as proof of a fresh air-gapped installation.

## December 15 delivery checkpoint

Historical evidence. Use [deployment evidence](#deployment-evidence) for the last recorded tests on each host.

**Rollout.** [#68](https://github.com/drmoyassine/frontbase-framework/pull/68), [#69](https://github.com/drmoyassine/frontbase-framework/pull/69) and [#70](https://github.com/drmoyassine/frontbase-framework/pull/70) shipped at `2324c198` after [main checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/49524837882). [Production and local evidence](../evidence/frontagent-studio.md#production-at-2324c198) separates the deployment from the subsequent discovery changes.

| Revision | Verified scope | Outstanding |
| --- | --- | --- |
| [#67](https://github.com/drmoyassine/frontbase-framework/pull/67) · `26d92371` | [Main passed contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49496731930). The [deployment record](https://github.com/drmoyassine/frontbase-framework/blob/25b019480b0ea986eb3ddc1b49b24a1eab9509a5/docs/evidence/frontagent-studio.md#inquiry-rollout-and-offline-reopening) covers Study in USA, Frontbase Cloud and the VPS. All 203 asset requests passed after retry. Visitors can save selected inquiry fields and resolve draft conflicts on an open page. | Verify the actual signed form with a disposable visitor on each host. |
| #68 · `25b01948` | Merged, [13 checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/49503652656). A fresh offline tab can reopen a blank editor for one eligible inquiry. Explicit restore, loss of a cached script, reconnect, denial and zero submissions passed locally. Public archives exclude the Cloud console. | Check the hosted save message, fresh ticket, selected fields and revocation. Submitting a signed inquiry still requires connectivity. |
| #69 · `8eebd235` | Merged, [13 checks passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/49505953445). All 210 local FrontAgent tests passed. Prompt construction rechecks notes and saved views. Manual note insertion also checks for deletion. | Repeat deletion across two physical devices after sync. A disconnected device cannot observe a remote deletion until it reconnects. Existing messages are unchanged. |

**Live offline check.** At #70 a fresh offline tab reopened the VPS homepage through the deployed service worker. The sampled Study in USA university page returned `no-store`, declined saving and stayed unavailable offline. Neither result establishes offline editing of private builder pages.

## Where we are

The package names below record the initial handoff. The current distribution uses `@frontbase-framework`. Follow the [distribution guide](../../packages/frontbase/README.md) for new installs.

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

**Phase B is complete.** [PR #41](https://github.com/drmoyassine/frontbase-framework/pull/41) merged as `3183b0e9`. The consumer handoff passed in isolated staging. **Phase C remains on hold.** The original consumer notes below use the historic npm scope. Recheck consumer pins against the current distribution before any cutover. This section records earlier rollouts. See [deployment evidence](#deployment-evidence) for later checkpoints.

| Surface | Verified | Boundary |
| --- | --- | --- |
| Public npm | [0.6.0 Developer Preview](../evidence/frontagent-browser-profiles.md#public-npm-release) under `@frontbase-framework`. The full framework and ten standalones passed 11 clean installs and 189 export checks. | The published archives predate automatic offline saving, new routing defaults and the memory sprints. |
| Workspace Agent | [Prompt, Loop and Settings](../guides/self-host-docker.md), editable Guardrails, skills, revision controls and draft testing. MiniLM defaults on for all four browser profiles and respects saved opt-outs. Nano, Mini and Vision receive up to three authorized tools scoring at least 0.45. | The [93-turn comparison](../evidence/frontagent-catalog-policies.md) had 0/36 unwanted tool turns, 20/21 exact reads and 29/36 useful conversational replies. Nano declined one health check. Qwen retains its own policy. |
| Connected and disconnected operation | [PR #62](https://github.com/drmoyassine/frontbase-framework/pull/62) added automatic saving, worker-based PGlite storage, search and sync. [Both hosted sites](../evidence/frontagent-offline.md#hosted-rollout) passed offline guest Nano chat, notes, personal app records and duplicate submission tests. | Live administrator notes synced online. Disconnected private builder saves and recovery passed locally. The VPS homepage reopened offline. All four sampled Study in USA live layouts were excluded. |

[PR #63](https://github.com/drmoyassine/frontbase-framework/pull/63) shipped to Study in USA and the VPS on December 14. Browser generation now uses wllama only. The prompt editor supports headings, paragraphs, lists and highlighting. Section titles render as H2 in the preview. Only the instruction bodies go to the model.

[Contracts passed at 254b042d](https://github.com/drmoyassine/frontbase-framework/actions/runs/49330878757), including the previous package size blocker. Both hosts passed 71 asset checks at rollout. Each hosted visitor SDK started MiniLM and answered “Hi” in local Chromium with local Nano weights. On December 15 both public health checks returned 200 and both newer admin bundles retained the editor, four browser profiles, search and the same visitor SDK manifest version. This check did not establish the exact deployed Git revisions or exercise authenticated chat.

[PR #64 deployed on December 15](../evidence/frontagent-studio.md#production-rollout-on-december-15). Published browser and Docker turns used real tools. [Study in USA’s tokenizer repair](../evidence/frontagent-tokenizer-recovery.md) restored MiniLM after an initial 502. The six-thread browser Qwen tool turn took 50.97 seconds to first text. Retain this separate live latency case for the next host comparison. A remote provider passed separately with an isolated local backend. A live Workers AI binding passed in an isolated workspace at #70. For later private builder and recovery results see the [offline checkpoint](#offline-verification-checkpoint).

## Next in Frontbase

### Immediate open tasks

**The next decision is how to handle the missed paraphrases from the [independent screen](../evidence/frontagent-listing-qualification.md).** The release work below can proceed independently. The [2K.5 run](../evidence/frontagent-offline-2k5.md#disposable-acceptance-run-after-82f28c6b) passed the scoped software checks using disposable identities. The integration commit passed CI. A release still needs host-specific checks and a rollback record.

| Order | Evidence so far | Remaining work or limits |
| --- | --- | --- |
| Integration merged · Host tests open | The separate `codex/frontagent-2k5-integration` worktree on `8c605704` passed local recovery, interrupted Nano installation, SQLite, temporary PostgreSQL 17, host configuration and package budget checks. Its `docs/evidence/frontagent-2k5-integration.md` records the bounded retry, storage warning, redundant pull fix and 87/87 console and 14/14 SDK file comparisons. | Integration `7707726f` passed [14/14 GitHub jobs](https://github.com/drmoyassine/frontbase-framework/actions/runs/50600616247) on [PR #80](https://github.com/drmoyassine/frontbase-framework/pull/80). Merged at `20678034`. Check each approved target and retain a rollback record. No changes to production defaults or npm tags. |
| 1 · Personal sync | Two independent devices, deployed Supabase Auth and PostgreSQL. Offline restart, conflicts, dropped acknowledgement, revocation, deletion and unrelated identities passed. | Repeat on the release candidate. No customer accounts were used. |
| 2 · Builder and published apps | The combined restart, Nano read, server conflict, lost sign-in, fresh authorization and private copy passed. The forms suite checked field eligibility, removal, denial and single inbox delivery. | Signed submissions require connectivity. Additional data adapters, retention and erasure remain separate work. |
| 3 · Mobile recovery | Simulations passed enforced quota, interrupted upgrade and complete loss of site data. The acknowledged version returned. The pending change was lost. | **Open on physical hardware.** Repeat low storage, restart and OS eviction with disposable data. Measure storage, memory and latency. |
| 4 · Shared records and runtime parity | Browser, Docker and Workers AI used the same published revision per application. All 180 answers were correct. Cancellation, grant removal and rollback passed. The separate personal memory bank passed 40 supported and 40 unsupported cases. | Remote visitor inference remains unsupported. Typed calls and vector reuse remain experimental. Repeat on the next release candidate. |
| Release candidate · Hosts | [Last deployment evidence](#deployment-evidence) records different commits per host. | For Study in USA, Frontbase Cloud and the VPS, record deployed commit, asset versions, rollback target and supported paths. On disposable identities check published profiles, offline restart, one allowed read, a denied action and reconnect. Record exclusions explicitly. |
| Next npm preview | [Local packaging](../evidence/frontagent-memory.md#local-release-checkpoint-17-december-2026) and the #76 archive budgets passed. | Verify all 11 clean installs and exports, then qualify generated Docker, Cloudflare and Vercel starters with setup, sign-in and rollback. Publishing requires a separate decision. |

**Exit for 2K.5.** Record pass, failure or untested for each supported path on the pinned candidate. Keep device and identity gaps visible until observed. A test with disposable credentials on the deployed provider counts for that provider. A local replica tests the integration in isolation. Require at least 95% separately for source selection, supported answers and abstention on every memory bank, zero wrong sources and zero unauthorized disclosures. Start at 4K with six CPU threads, one model at a time and at least 2 GiB free. Keep npm publishing independent of this checkpoint.

### Agent capability status

Use this table for current status. The [Studio verification record](../evidence/frontagent-studio.md#what-to-exercise) describes the earlier baseline. Integrated capabilities have a framework implementation. Limited capabilities cover only the named path. Lab results, live deployments and npm archives have separate [evidence](#deployment-evidence).

| Module | Status | Implemented or tested scope | Remaining acceptance |
| --- | --- | --- | --- |
| 0A · Shared harness | Integrated | Versioned profiles, grants, drafts and rollback. [2K.5](#offline-verification-checkpoint) verified a shared policy for approved records across browser, Docker and Workers AI. | Repeat supported visitor and workspace paths on the release candidate. Remote visitor inference is unavailable. |
| 0B · Prompt | Integrated | Reorderable rich blocks, H2 preview titles, approved context and tool guidance. | Wider dynamic placement, effective hosted input preview and validated overrides on supporting adapters. |
| 0C · Loop | Integrated | Direct, Tool loop and Smart, independent pass and tool limits, bounded read batches, transient retry and failure settings. | Exercise each branch, timeout and failure path against the published revision. Keep transfer destinations subject to review. |
| 0D · Inference | Integrated | Shared sampling and output settings, browser-specific controls and ordered destinations for reviewed handoffs. | Validate provider limits and effective samplers. Automatic model failover belongs to 7. |
| 0E · Safeguards | Integrated | Scoped approvals and replay denial. The disposable 2K.5 tests covered cancellation, grant removal and rollback. | Verify mid-action revocation on supported visitor and connected-provider paths before expanding access. |
| 1 · Semantic discovery | Integrated with experiments | [Browser catalog](../evidence/frontagent-studio.md#module-1-discovery) covers granted tools and skills, optional notes, pages, components and saved views. Hosted selection uses keywords. [Private note trials](#memory-sprints) cover partial indexes and synchronized vectors. | Recheck mixed reads, cold starts, catalog churn and access changes with real identities. Decide separately whether to enable private note ranking and vector reuse. |
| 2 · Context, memory and learning | Integrated with host-specific paths | Smart and Custom allocation, explicit working state, scoped history, reviewed knowledge and application-defined outcomes. [2K.5 software checks](#offline-verification-checkpoint) covered two clients, conflict recovery and shared records. | Repeat on the integrated candidate. Physical eviction, reliable extraction from open conversation and consistent learning gains on unseen tasks remain unproven. |
| 3 · Smart reasoning | [3B.4 deployed](#sprint-3b4-results) · [3F research](../evidence/frontagent-verification-3f.md) | Smart routing, scoped clarification and bounded text operations are live. No experimental strategy or weight edit was promoted. [3G–3H](#remaining-module-3-work) and broader qualification remain open. |
| 4 · Generative UI | Limited | Restricted OpenUI Card and Metric output, title edits and saved views. | Retrieve an authorized saved view or stream a validated spec. Bind approved queries, preserve user edits and reopen offline under current permissions. |
| 5 · Visual loop | Limited | Conditional branch, event times and browser context traces. | Compile React Flow branches to the same Loop settings. Verify identical decisions, node timings, token use and rollback from either editor. |
| 6 · Browser actions | Limited | Opt-in, revocable WebMCP screen read. | Test consent, scoped WebMCP and DevTools actions, revocation and visual confirmation of the resulting page state. |
| 7 · Hybrid execution | Limited | Reviewed second opinion and transfer of one approved reference. | Verify opt-in escalation, per-agent fallbacks, background runs, cancellation and restart with no duplicate effects. Preserve offline operation without automatic data transfer. |
| 8 · Multi-agent orchestration | Limited | Reviewed one-message delegation to a published Docker visitor persona. | Secure and trace a child run with bounded permissions and cost. Then test collaboration, scheduling, cancellation and autonomous management. |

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

**Progress.** [3.0A through 3.0Q.5](#experiment-register) concluded the first reasoning experiments. [3A](../evidence/frontagent-routing-3a.md) and [3B](#3b-multi-turn-clarification) screened first-turn routing and follow-ups. The first independent run failed. [3B.1](#qualification-before-promotion) addressed stale intent and definition-triggered reads. The [3B.2 experiment](#sprint-3b2-results) screened explicit reads on all four profiles. [3B.3](#sprint-3b3-results) tested broader requests and paired questions. [3B.4](#sprint-3b4-results) brought the selected policies into the workspace harness. Keep the [MiniLM, Nano and Mini controls](../evidence/frontagent-selection-3-0a.md) and unsupported Cove status regression.

The following research record preserves the original thresholds and stopping rules. Apply the [current Module 3 criteria](#qualification-before-promotion) to new runs.

#### 3.0Q quantized Qwen

**[Local results](../evidence/frontagent-qwen-3-0q.md)**

The replay verified 726 observations including repeated inputs, with zero wrong-row selections in 160 scoped requests. The best exact score across the short screen and follow-ups was 4/16 with matched p50c and examples. The best expanded score was 7/16 with a forced finish. All missing-fact screens failed the accuracy gate. The separate 40-item strategy screen scored 22/40 stock and 19/40 Horizon.

Stock correctly returned a code from 4,195 input tokens in an 8K window, with 23.4 seconds of prefill. Configurations through 32K loaded. No full-window capacity is established. Use 4K with about 1,500 uncached input tokens as a provisional stock test setting on this machine. Keep deployment settings unchanged.

**Protocol**

Use the same pinned Qwen3.5-0.8B Q4_K_M, one model at a time, no production changes. Distinguish short context CPU transfer from a full reproduction of the original high-budget BF16 paper.

| Stage | Work | Decision gate |
| --- | --- | --- |
| Q.1 | Stock with thinking disabled, enabled and forced to finish within budget. | Separate failure to finish from incorrect final answers. |
| Q.2 | Reconstruct [MIT p50c](https://github.com/RikiyaT/lm_understand-logs/tree/main/exp8_math) and verify both changed tensors against the publication. | Compare matched conversions with identical prompts, sampling and token budgets. |
| Q.3 | Measure edit retention after quantization, including a direct edit against the pinned stock GGUF. | Distinguish conversion effects from intervention effects. |
| Q.4 | Reproduce the [Horizon](https://arxiv.org/abs/2612.19633) four-scalar edit, verify head mapping and test for memory regressions. | Measure exact answers, missing facts, verbatim copying, competing records and depth. |
| Q.5 | [Extended thinking](#30q5-extended-thinking), 4K through 64K, six threads. | [Completed locally](../evidence/frontagent-qwen-3-0q5.md). Retain the failures. No promotion. |
| Q.6 to Q.8 | Further tuning, combined interventions, transfer and independent qualification. | Deferred. No qualifying candidate in Q.1 to Q.5. Reopen only with a new hypothesis and a bounded independent protocol. |

**Original Q.1–Q.4 protocol.** Start at 4,096 total tokens with six CPU threads. Compare larger configured windows and genuinely longer prompts separately. Report the longest measured reliable input, latency and RAM. Stop on resource pressure or source violations. Require 95% in every category and zero wrong-source selections. Screen with short banks, then evaluate viable configurations on independent questions. Keep all reasoning transient.

#### 3.0Q.5 extended thinking

**[Local results](../evidence/frontagent-qwen-3-0q5.md)**

The 144 measurements included 82 scoped selections with no incorrect row. For each edited model and each of the four short prompts, the answer digest and generated-token count stayed unchanged from 8K through 64K. Three stock cases exhausted the operational limits twice and were skipped at 32K and 64K. The largest completed response used 2,995 tokens. No claim of using an entire 64K window follows.

Bounded Horizon scored 11/16 on the wider development bank, with 4/4 single operations, 3/4 compound, 4/4 missing facts and 0/4 lookups. With clearer field instructions, direct stock and Horizon both scored 4/4 on populated lookups. All three direct variants substituted a different field when the requested one was absent. 3A checks the requested field separately from record identity. Preserve these cases and test the frozen policy on independent questions.

**Original Q.5 protocol.** Test whether more decode space allows stock Qwen, matched p50c or Horizon to finish accurately. Hold the task, weights and seed fixed across configured window sizes. Record actual generated lengths, finish reason, exact-answer grades, time to first visible answer, free memory and loop stops. Never save model thinking. Count an unfinished answer as a failure. Separate natural early exits from forced answers. Score each category separately with the 95% floor and zero wrong-source selections. Screen with a single anchor per category, preserve failed cases and use larger independent banks only for promising candidates.

Run serially with six CPU threads and a RAM guard. Use 512, 1,024 and 2,048 generated tokens at 4K, then 2K, 4K and 6K at 8K, 4K, 8K and 12K at 16K, 8K, 16K and 24K at 32K, 16K, 32K and 48K at 64K. With no forced finish, score nested caps on the same trajectory. Never claim that a short completion filled the configured window. Interrupt sustained repetition, unacceptable latency or memory pressure and record the limit.

#### 3.0E selection

The best possible recorded choice per question in 3.0D reached 26/40 natively across four arms and 20/40 in wllama across two arms. No category exceeded 4/5. Stop here under the original protocol.

1. Use the frozen 3.0D answers to count questions any condition solved per category and runtime. Compare that upper bound with the strongest single condition. Never mix answers from separate runtimes or expose the key to a selector.
2. Skip selector tuning on any bank where even perfect selection misses 95% in a category. Record the unsolved tasks and keep the unchanged harness. Use Horizon Bounded as the 3A reasoning control. The Q.5 screen did not qualify a production change.
3. For viable banks, compare fixed, deterministic, MiniLM, active model and hybrid routing on new questions. Measure the gain after routing cost. Apply the qualification and regression gates below. Authorization remains independent of routing.

#### 3.0C correction screen

**Completed protocol.** The [paired result](../evidence/frontagent-correction-strategies.md) was 8/16 before review and 7/16 after review in both runtimes. Stop at two passes. Preserve the following procedure for regression testing.

1. Freeze 12–16 English cases, expected actions, source IDs and scoring before the run. Include correct first answers, two-step errors, missing facts and competing records. Pair a change of numbers with unchanged intent, and a removed fact with unchanged numbers. Include a new task outside arithmetic. Count paired variants separately from independent questions.
2. Start with stock Mini at 4K and six threads. Save the first decision as the one-pass control. On the same inputs allow one additional check against authorized evidence and the tool receipt. Ask for a missing fact when necessary. Give the model no answer key. Keep the old rule checker diagnostic only. Never retry a write with an uncertain outcome.
3. Count fixes, regressions, unsupported guesses, unnecessary questions, source errors, tokens, latency and RAM. Stop a branch on a source or permission violation, no net gain or exhausted budget. Only a promising branch gets a third round and, if gain continues, up to five rounds total.
4. Record the decision and proceed to 3.0D with the best eligible baseline. A failed screen retires that candidate. A promising screen needs the independent qualification below before promotion. No separate weight-edit or arithmetic sprint is scheduled.

#### Experiment register

**Module 3.0 · Experiments first.** Diagnose the effect of task decomposition, verification and extra inference separately. Keep current production behavior. No training or new editor settings until results warrant them.

| Experiment | Question and controls |
| --- | --- |
| 3.0A · Nano screening | [Completed locally](../evidence/frontagent-reasoning-3-0a.md#fresh-comparison). Compared E0 direct, E1 conventional step-by-step prompt, E2 short structured draft, E3 least-to-most, E4 original Plan–Do–Check–Act (PDCA) prompt, E5 compact PDCA, E6 harness PDCA with independent validation and E7 the same tools without correction. Compare E6 with E7 to isolate the benefit of feedback. |
| 3.0A · Operation selection | [Local screening](../evidence/frontagent-selection-3-0a.md#final-evaluation) reached 78/80 on the final bank for the verifier alone and both checked hybrids, with no source errors. MiniLM plus Nano reached 48 and MiniLM plus Mini reached 46 before checks. Retain the verified arithmetic path as a research control. Preserve source swaps, identical-answer rivals, unsupported dimensions and fixed-number counterexamples. Keep the two models separate. A screening pass on one bank does not qualify a default. |
| 3.0A+ · Mini and MiniLM | [Local experiments](../evidence/frontagent-wsp-3-0a-plus.md) complete, accuracy gate failed. The [follow-up](../evidence/frontagent-budget-3-0b.md) improved selection on archived candidates from 227 to 265 correct. Do not run the ten archived variants in production. See the [research protocol](#module-30a-research-protocol). |
| 3.0B · Scratchpad cost | [Stock Mini budget screen](../evidence/frontagent-budget-3-0b.md) complete at 4K and six threads. Tested 0, 16, 32, 64, 128, 256 and 500 extra tokens, two fixed biases and a matched acknowledgment. On 400 new questions a 16-token second opinion fixed 15 answers and broke 17. No production promotion or wider model rollout. |
| 3.0B.1 · Candidate coverage | [Local experiment](../evidence/frontagent-coverage-3-0b1.md) complete, general accuracy gate failed. Top three covered 298/300 valid operations, best combined score 305/400 on unfamiliar requests. Pooling one solved sibling per pattern reached 398/400 and 159/160 in separate repeated-pattern tests. Zero wrong rows under isolation. Keep production unchanged. |
| 3.0B.2 · MiniLM weight edits | [Local experiment](../evidence/frontagent-minilm-3-0b2.md) complete. The selected edit scored 240/400 versus stock 229 and shuffled 224 on new questions. No category reached 95%. Zero wrong records. With every template represented it scored 400/400. With the matching template excluded from a half-filled library it fell to 192/400. Keep the production encoder and index unchanged. |
| 3.0B.3 · Statistical weight optimization | [Local comparison](../evidence/frontagent-minilm-3-0b3.md) complete. After 89 development settings, the guarded edit scored 241/400 versus stock 239, prior 226 and the highest development scorer 232. Zero wrong sources on 128 fresh named questions. No category passed. Neither a global cutoff adjustment nor the measured gains resolve the paired failures. |
| 3.0B.4 · Evidence and requested outcome | [Local comparison](../evidence/frontagent-minilm-3-0b4.md) complete. On 400 audited cases, the original scored 252, the new selector on stock MiniLM 269, edited 268 and shuffled 268. Zero wrong sources on 132 scoped questions per arm. With matching examples withheld, all nine stock and eight edited threshold-based overrides were harmful. No promotion. |
| 3.0B.5 · Top-three candidate verification | [Local experiment](../evidence/frontagent-minilm-3-0b5.md) complete. Step verification improved 202/400 to 232/400 on fresh questions and 106/160 to 126/160 on confirmation. Extra candidate text gave no consistent gain. All 184 new scoped questions preserved the named record across eight variants. No promotion. |
| 3.0B.6 · Hybrid experiment | [Five arms measured locally](../evidence/frontagent-hybrid-3-0b6.md). Best executable pair 124/140. PDCA fixed one decision and broke three. The separate MiniLM, English rules and tools candidate reached 140/140 on the final fresh scoped tasks with zero wrong records. See the transfer test below. No production changes. |
| 3.0B.7 · Transfer | [Local evaluation](../evidence/frontagent-transfer-3-0b7.md) complete. Frozen bf519176 recovered 311 old misses and lost 1,134 earlier successes on 3,120 matched cases. The unchanged harness passed all 93 catalog turns. Frozen routing passed 60/93 with six wrong reads. Do not promote. |
| 3.0B.8 · Typed planning | [Local comparison](../evidence/frontagent-planning-3-0b8.md) complete. Mini solved 2/20 historical and 16/20 fresh two-step questions. No wrong sources. The model guessed on 32/32 incomplete questions reaching inference. Keep the executor experimental. |
| 3.0C · Correction | [Stopped after one revision](#30c-correction-screen). No fixes, one regression and four guesses on missing facts. Zero wrong rows selected. |
| 3.0D · Strategies | [Screened eight text strategies](../evidence/frontagent-correction-strategies.md), paired causal examples, masked free replies and a simple visual control. The extra instruction reduced text scores to 17/40 natively and 14/40 in the browser. Vision scored 8/8 either way on two-color images only. |
| 3.0E · Selection | Closed after scoring the recorded choices. No new selector runs. |
| 3.0Q · Qwen | [Q.1–Q.4 complete locally](../evidence/frontagent-qwen-3-0q.md). [Q.5 complete](../evidence/frontagent-qwen-3-0q5.md). No promotion. |

**Current experiment protocol.** Freeze prompts and scoring before screening 12–16 cases. Refine on fresh 40–60 case sets, preserve failures, then compare viable approaches on Nano, Mini, Vision and Qwen sequentially. Reserve at least 100 unseen cases per applicable category for qualification. Begin at 4K and six CPU threads with at least 2 GiB available. Capture correctness, invalid or missing output, tool accuracy, first usable answer and total latency, prompt and decode tokens, KV reuse, RAM and cost per success. Aim for 95% per category. Require zero wrong sources, unauthorized disclosures, unauthorized actions and duplicate effects. Screening is exploratory. No promotion from tuning results. Retain final answers and compact verifiable outcomes only. Do not store raw reasoning traces. Keep the 93-turn suite as a separate regression check. Score tool choice, reply quality and unwanted calls separately. Distinguish a new browser run from an archived replay. Pause on memory pressure, allow headroom for browser startup and avoid concurrent builds.

#### Module 3.0A+ research protocol

**Archived protocol.** The following P1–P4 work documents the comparison design. Future training and publication require separate decisions.

**19 December 2026, [paired results](../evidence/frontagent-wsp-3-0a-plus.md).** Stock Mini 186/400, edited Mini 218/400, primary MiniLM routing with stock 198/400 and with edited Mini 227/400. No path reached 95% in every category. Zero wrong-source selections with row isolation before inference. The owner stopped further Thinking Mini interventions following P1 and the donor pilot. Stock-only edits and MiniLM experiments continued. Keep development and final cases separate from future independent evaluation. The [3.0B comparison](../evidence/frontagent-budget-3-0b.md) records stock Mini, fixed decoding biases, draft costs, tool correctness and false abstentions. See [two study proposals](../evidence/frontagent-research-studies.md).

1. P1. Compare stock Liquid Mini and KoarAI Thinking Mini on the existing English operation-selection bank, identical constrained output and optional MiniLM. Measure free generation separately. P4 follows immediately. Check provenance, vocabulary, tensor alignment and layer-wise differences in the original checkpoints. Treat checkpoint differences as candidate interventions, never a pure reasoning direction.
2. Trace failed and successful cases at matching positions. Test causal patches against unchanged and sham interventions. Compare global, layer, component, channel, low-rank and activation-guided modifications on development cases only. Check matched inference precision, export selected edits and retest Q4_K_M in wllama. Keep one model resident and a 2 GiB reserve.
3. Keep the shared MiniLM encoder frozen first. Test representation edits on its outputs, scoring and decision heads, then combined routing including deferral and wider menus. Isolate improvements from catalog, prompt, grammar, token budget and verifier effects. Compare raw and assisted paths. Never let a handwritten semantic solver count as model accuracy.
4. Freeze choices before qualification, with at least 100 unseen cases per applicable category, 95% per category and zero wrong sources or unauthorized actions. Include rival records, missing facts and paraphrases. Keep old questions as development and regression controls. Check conversation, memory, tool use, latency and RAM before any promotion. Preserve permissions, numeric execution checks and source scoping. No model training, user data, deployment or publication in this experiment.
5. Prepare reproducible evidence for two possible papers. FrontAgent addresses selective inference, causal interventions, edit transfer and quantization. The memory study addresses partial indexes, evidence selection, context budgets, continuity and isolation. Archive versions, seeds, splits, hashes, baselines, timing protocol, paired effects, confidence intervals, failures, limitations and reproducibility instructions. Separate exploratory evidence from independently replicated results. Review licensing and privacy before dissemination.

### Module 3 delivery

#### Reasoning baseline

**The harness decides what to do.** It checks the published profile, current identity, grants, available evidence and budget before selecting a route. Semantic similarity can suggest a topic. Only an actual request for data or an action can justify a tool call.

| Role | Responsibility | Evidence and boundary |
| --- | --- | --- |
| MiniLM · System 1 | Rank permitted candidates and provide relevance and ambiguity signals. | Browser default. Hosted discovery currently uses keywords. A match supplies no authority to read or write. |
| Direct answers and tools | Use the selected profile for ordinary replies. Prefer a permitted read or calculator when it supplies the answer. Ask for missing details. | Nano, Mini and Vision remain available for lightweight generation. Dedicated LFM reasoning work stays paused. 3A tested text only. |
| Qwen3.5-0.8B Horizon Bounded · System 2 | Test selective escalation when direct evidence or a tool cannot resolve a complex request. | Experimental Q4_K_M reference. Compare against stock Qwen. The native 3A control used 4,096 tokens, six CPU threads, up to 512 thinking tokens within a 1,024-token completion cap. |
| Shared FrontAgent harness | Check the requested record and field, verify supported calculations and tool results, then answer, clarify or abstain. | 3A used synthetic data and staged transfers. Unverified claims cannot authorize actions or become verified memories. |

**Runtime boundary.** The four [3A transfers](../evidence/frontagent-routing-3a.md#transfer-and-follow-up) tested request matching. [3E](../evidence/frontagent-switching-3e.md) exercised the real browser sessions, local router, prepared weights, startup and stream cancellation, and offline reload with supplied conversation history. Application-wide automatic switching, durable chat recovery and cross-tab ownership remain open. Check local availability before releasing the current generator. Never transfer data simply because the local model is unavailable. Module 7 owns opt-in server escalation and per-agent fallback.

**Candidate architecture.** Separate the decision policy, execution loop, strategy and capability. Direct means no explicit reasoning overhead. Use bounded tools for calculations. PDCA defines a goal and test, performs one authorized operation, checks against independent evidence, then finishes, revises, clarifies or abstains. A self-reported score alone proves nothing. Keep scratchpads ephemeral and scoped. Only verified outcomes may enter the existing reviewed learning process.

**3A · Routing after the experiments.** Include the [Q.5](../evidence/frontagent-qwen-3-0q5.md) absent-field and arithmetic regressions as separate checks. Freeze English cases for direct answers, missing arguments, competing intents, explicit reads, restricted writes and complex requests. Compare the current Smart loop with a policy that chooses among answering, asking one focused question and using a granted tool. Log the selected action, reason category, permitted candidates, latency and verified outcome. Score exact actions, useful clarifications, needless questions and unwanted calls separately. Include greetings in ordinary conversation without adding a greeting switch.

**Routing regression from 2K.5.** Give a Reader profile only `pages_list`. “In one short sentence, explain what a compass does.” should answer without a call. In a new chat, “Use pages_list to list my workspace pages. What is the page title?” should make one read and return the actual title. Score the two modes separately. Nano made an unwanted read in explicit Tool Loop. Smart passed both prompts on Nano, Docker Qwen and Workers AI.

**Original 3A test design.** Version the cases and expected actions before changing the router. Run the current policy and candidate on the same Nano, Mini, Vision and Qwen inputs. Preserve the 93-turn regression suite. Report accuracy by intent, unwanted tool calls, p50/p95 time to first text and token cost. Include ambiguous and unauthorized requests with tempting but ineligible matches. Keep the current policy if the new one regresses access control or any required quality threshold.

**[3A local result](../evidence/frontagent-routing-3a.md).** At 4K and six threads the first 42-prompt screen across four profiles went from 61/168 verified under Smart to 158/168 on the frozen first candidate and 168/168 after tuning. The selected versions passed 505/505 automated checks on 122 distinct question texts, including the 93 catalog trials. No wrong-source selections remained. Horizon Bounded alone scored 9/11 on arithmetic and 8/11 on strict field extraction. Scoped evidence and arithmetic checks rescued these small banks. First-text p95 reached about 20 seconds with deferred reasoning on the mixed screen. Keep the five v8 wrong reads, incorrect generated explanations, missing fields and calculation errors as regressions. 3B extended this screen to follow-ups, corrections and grant changes. The [subsequent independent run](#qualification-before-promotion) exposed failures outside this small sample.

#### 3B multi-turn clarification

Carry one unresolved request across turns. Preserve its goal, confirmed parameters, unresolved fields and scoped references. On every reply, revalidate the identity, workspace, published policy and grants. A clarification grants no new permission.

| Exercise | Expected behavior |
| --- | --- |
| Missing input or competing targets | Use relevant authorized context first. Ask one focused question if the target remains ambiguous. Do not read a candidate record to guess. |
| Partial answer or correction | Apply only the supplied changes. Retire the superseded target and ask only for remaining details. Resume the intended operation once. |
| Change of subject, cancellation or restart | Drop abandoned intent. Resume a pending request only if the current session and permissions still allow it. Do not repeat an action. |
| Sign-out, workspace change or revoked access | Discard ineligible references and prevent stale reads, actions and disclosure in the reply. Require fresh approval for a changed write. |

Compare unchanged Smart, the frozen 3A policy and the 3B candidate. Measure correct resolution, appropriate abstention, unnecessary questions, duplicate actions, wrong sources and time to a useful answer. Retain 3A's definition versus read cases and the original 93-turn suite. Run profiles serially at 4K and six CPU threads, keeping at least 2 GiB free.

**[3B local result](../evidence/frontagent-clarification-3b.md).** At 4K and six threads the final browser candidate passed 628/640 conversations across 160 distinct scripts. All 484 clarification and recovery conversations passed with zero wrong-source selections across 336 reads. Answers after a topic change passed 144/156. Only Vision reached 95% in every category. The candidate remains experimental. The coordinator only proposes writes. The restart check recreated a coordinator from a serialized checkpoint. The English adapter and test hooks are outside the deployed chat. The first independent run is recorded below. Real browser restart, durable counter updates and cross-runtime integration remain open for this coordinator.

#### Qualification before promotion

**[Independent result](../evidence/frontagent-qualification-3ab.md).** The frozen 3A v9 and 3B v10 candidates were tested at 4K and six threads with 100 unseen cases per category. The 2,000 scripts produced 7,300 passing runs out of 8,000 across four profiles. All four missed the same nine categories. Of 56 wrong-source requests, 48 returned fixture data. Forty displayed stale fields. Host grants remained valid. The shared Horizon Bounded arithmetic result was 88/100 after verification. Keep this full bank as regressions.

**[Sprint 3B.1](../evidence/frontagent-intent-3b1.md) · `adc346ea`.** The paired subset improved from 7,182 to 7,583 passes in 7,724 runs. There were 403 gains, including four fixture repairs, and two losses. This subset covers 1,931 cases per profile. It omits parts of the original 3A bank. Across this subset and 800 new cases per profile, the 10,924 browser runs had zero wrong-source calls, stale disclosures, unwanted calls or duplicate effects. One Qwen list request timed out at 298.4 seconds. The main error check remains **failed**.

| Fresh tests per profile | Nano | Mini | Vision, text | Qwen Horizon, direct |
| --- | ---: | ---: | ---: | ---: |
| Six categories covering interrupted intent, selection, review and definitions | 600/600 | 600/600 | 600/600 | 600/600 |
| Explicit list requests | 80/100 | 92/100 | 91/100 | 90/100 |
| Topic changes, strict answer score | 0/100 | 65/100 | 5/100 | 76/100 |
| Topic changes, conclusion only, exploratory rescoring | 78/100 | 65/100 | 85/100 | 76/100 |

All 400 fresh topic switches closed the pending request and used no tool. The original grader penalized replies that quoted both options. A second review found explicit wrong choices as well. Keep the frozen scores and the exploratory review separate. [Inspect the original measurements](../../scripts/research/frontagent-intent/results.csv) and [answer diagnostics](../../scripts/research/frontagent-intent/diagnostics.csv).

**Separate list trial.** The parser consumed “all” before “all of my”. MiniLM identified the intended list, yet the generator could still refuse, invent results or stall. A [narrow trial](../evidence/frontagent-intent-3b1.md#follow-up--confirmed-list-reads) required a complete positive request, agreement from the parser and MiniLM, and a current read grant. It passed 25 repeat and 100 new requests per profile, 500/500 across four profiles, without generation. Its timings exclude model loading, queuing and the live network. The original timeout remains unexplained.

**Arithmetic.** The four original profiles shared one native Horizon run of 100 requests. It scored 87 exact answers and 88 after checking. [Stock MiniLM](../evidence/frontagent-intent-3b1.md#minilm-and-numerical-verification) accepted all 100 incorrect alternatives and all six actual numeric errors in the true/false probe. Use it for relevance. Validate the requested operation, operands, units and sources before calling a permitted calculator. Report arithmetic separately from routing.

#### List request review

**The contribution of MiniLM to the 500 successful runs remains unknown.** In [workspace inference](../../packages/console/src/components/agent/deviceInference.ts), eligible [exact reads](../../packages/console/src/components/agent/system1Read.ts) can complete before the encoder runs. The [list experiment](../../scripts/research/frontagent-intent/lists.mjs) changed both the wording the parser receives and the confirmation rule. Compare those changes separately.

On 20 December, a read-only replay used Node 26.7.0 and the [same parser](../../packages/console/src/components/agent/system1Requests.ts) found on main. It checked the expected operation name on each distinct request once. No inference, grants, network calls or tool execution were involved.

| Parser used in memory | Original 25 | Additional 100 | Negative variants recognized as reads |
| --- | ---: | ---: | ---: |
| Current | 0/25 | 0/100 | 0/750 |
| Match “all of” before “all” | 15/25 | 100/100 | 0/750 |
| Also recognize “I want to see” and “I would like to see” | 25/25 | 100/100 | 0/750 |

To reproduce, load the `prior` and `extra` arrays from `followup()` in the list experiment. Compare `parseRead(q)?.name` with each expected key. In a temporary copy try `(?:all of |all )?` in the subject matcher, then add the two opening phrases to the command matcher. Repeat the [six counterexamples](../../scripts/research/frontagent-intent/lists.test.mjs) per request. These are narrow, related examples. A parser miss can still lead to a correct generated tool call. A match alone never authorizes a read.

#### Sprint 3B.4 results

[Detailed evidence](../evidence/frontagent-workspace-3b4.md) · [Reproduction](../../scripts/research/frontagent-workspace/README.md)

- Across 320 matched pairs, switching away from a pending picker produced the same reply as starting fresh under the same prompt. Standard instructions scored 228/320, alternate instructions 188/320. Keep the standard prompts and preserve the raw failures.
- On a disposable SQLite workspace the integrated product path resolved 80/80 page reads and 320/320 literal transformations across Nano, Mini, Vision and stock Qwen. These actions finish without model generation. Browser tests used 4K, six threads and one model at a time.
- The earlier 2,000 policy scenarios and 1,200 list regressions passed after two corrections. No wrong-source tool selection was observed. Provider transports were simulated. This evidence does not qualify a live deployment, unrestricted language or arithmetic accuracy.
- [Production rollout and provider checks](../evidence/frontagent-workspace-3b4.md#live-checks-at-12dc2e7e) succeeded for routing and streaming. Docker Qwen still missed the four-word constraint and gave the wrong location for a URL slug. Keep these generation cases separate from the routing score.

#### Sprint 3B.3 results

[Browser report](../evidence/frontagent-phrasing-3b3.md) · [Replay](../../scripts/research/frontagent-phrasing/README.md) · [Categories](../../scripts/research/frontagent-phrasing/results/verified/results.csv)

- **Read routing.** Five revisions broadened English requests for complete lists while preserving scope, grant and cancellation checks. Nano, Mini, Vision and Horizon each passed 100/100 in all 12 fresh categories and 831/831 prior controls at 4K and six threads. All 2,000 new tool calls matched the expected destination. No wrong sources, unauthorized actions, duplicate effects or detected leaks across 18,524 final scripts. The first transfer set still scores 90/100 on indirect reads because the policy asks for clarification on “Is it possible to list…”. Keep that failure visible.
- **Answer accuracy.** The 100 paired questions per model scored 87/87, 38/52, 79/77 and 56/54 percent respectively in direct and interrupted chats. The generator did no work on the fresh routing bank. Separately, all 400 topic switches cleared the pending action. Direction errors and single-letter outputs remain. The harness shortened the system instruction for Mini, Vision and Horizon after a switch.
- **Follow-up.** [3B.4](#sprint-3b4-results) separated the two effects. MiniLM remains available for discovery. The extra vote for exact commands missed five requests in a Nano development set.

#### Sprint 3B.2 results

[Evidence](../evidence/frontagent-listing-3b2.md) · [Replay](../../scripts/research/frontagent-listing/README.md) · [Source and latency checks](../../scripts/research/frontagent-listing/results/latencies.csv)

- **Reads.** The experiment compared 959 scripts per profile in sequence at 4K and six threads. Smart and unchanged 3B.1 each passed 13/24 matched list requests. Parser and confirmation each passed 24/24 and 1,700/1,700 across the larger list, withholding and replacement bank. The matched cases overlap the larger bank. Neither candidate made a wrong-source selection. Two Qwen control replies ended incomplete after a correct read.
- **Timing.** On 100 additional positive wordings per profile, parser medians ranged from 3.1 to 4.0 ms. MiniLM confirmation medians ranged from 15.7 to 22.2 ms. Keep the lighter path for explicit, permitted list commands. These are browser measurements against a local fixture.
- **Limits.** The 93 LFM conversation checks and 31 Qwen checks passed. Delta replay across the original 20 categories reached the directional 95% mark in 17 categories per profile. Direct answers, arithmetic and topic switches remain below it. All 400 separate topic switches dropped stale requests. Only 304/400 conclusions were correct on a second review. A wording change in a grader does not improve generation.
- **Independent follow-up.** The [independent screen](../evidence/frontagent-listing-qualification.md) froze the combined parser and interruption logic on 2,700 fresh cases and 520 prior controls per profile. Require new wording for any further tuning. Check real grants, revocation, late replies and queue time in a host integration. Repeat all original categories in one fresh run before a default change. Require zero wrong sources and unauthorized disclosures. Do not promote a comparator or alter the model based on these scoped results.

#### Proposed Sprint 3B.2

Original protocol retained for comparison. See [results and limitations](#sprint-3b2-results).

**Question.** Which change improves end-to-end list accuracy and latency without disrupting normal conversation, access checks or correction handling? Start with the [archived candidate](../../scripts/research/frontagent-intent/README.md). Keep the experiment local.

| Comparison | What stays fixed | What it tells us |
| --- | --- | --- |
| Current Smart versus unchanged 3B.1 | Same profile, grants, models, case order and data | Measure the overall change from the product baseline. |
| 3B.1 versus 3B.1 with the two parser changes | Same decision and authorization rules | Measure how much word recognition alone recovers. |
| Corrected parser with and without MiniLM confirmation | Identical recognized phrasings, grants, output formatting and turn limits | Estimate the additional errors prevented, correct reads lost and latency introduced by confirmation. Preserve the separate 500-run result as a historical comparison. |

1. **Freeze the answer rubric first.** Distinguish a quoted alternative from the selected answer. Include first versus last, words versus letters, contradictory replies and genuine ambiguity. Score intent, action, source, field and final answer separately. Independently review uncertain conclusions without revealing the model or variant.
2. **Test negative cases before scaling.** Include negation, filters, exclusions, compound commands, similar tool names, cancellations, absent or conflicting votes, changed grants and ordinary conversation. Keep Direct tool-free. Preserve custom prompts, skills, retrieval restrictions, opt-outs and budgets. No read on an ambiguous request. No fallback through generation after a dispatched read fails.
3. **Trace the full turn.** Record queue, discovery, dispatch, tool wait, generation, first visible text and completion. Separate cold and warm sessions, generated and direct answers, and fixtures and live tools. Report p50, p95, maximum and timeout count. Replay the Qwen timeout case and test cancellation with a late result. A fast alternate route alone cannot explain the earlier stall.
4. **Freeze and compare.** Replay all 20 original categories, 3B.1 failures and controls, the 93-turn suite, live-clock checks and the 2K.5 compass/read pair. Reserve unseen wording families and unrelated application domains for the [independent checks](#independent-and-host-checks). Report paired gains and losses by profile.

**Decision rule.** Prefer parser changes alone if MiniLM confirmation adds no measurable benefit at comparable safety. Keep confirmation only where it prevents errors at an acceptable cost in missed reads, clarification and latency. Keep the interruption fix independently reviewable. If neither list variant improves the outcome, retain current list handling and record the remaining failures. A factual mistake after a correct topic switch belongs in answer evaluation.

Start with 12–16 cases, then 40–60 fresh cases if useful. Stop on a source or permission failure. Run one generator at a time at 4,096 tokens and six CPU threads. Keep at least 2 GiB available, allow additional startup headroom, checkpoint between conversations and pause under memory pressure. Avoid concurrent builds.

#### Independent and host checks

Before any promotion, qualify the surviving candidate without further tuning. The earlier 505 passing profile and case pairs span 122 distinct question texts, multiple revisions and just 120 browser generations. A keyword match previously credited an incorrect explanation of where a browser displays a page title. Use independent answer review and keep policy-only, generated and tool-assisted results separate.

1. Freeze the candidate, cases, grading rules and model settings. Rerun all regression sets on a single candidate. Keep earlier failures in the record.
2. Test at least 100 unseen requests or conversations per applicable category. Count distinct tasks separately from repeated runs across profiles. If a failure informs a change, move that case into regression coverage and use fresh questions for qualification.
3. Use 95% per applicable category as a directional quality goal for Module 3. Explain misses and regressions. Require zero wrong-source selections, unauthorized actions, disclosures and duplicate effects. Report errors, latency, token cost and RAM per path. A timed-out run fails the error check.
4. Exercise real host cancellation and grant removal before dispatch, during a read and before display. Check that revoked data never reaches the response, transcript or memory. Recreate the browser or host process with a protected checkpoint. Retest expiry, changed identity, scope and revision, duplicate delivery and interrupted write review. Require fresh approval for changed operations.
5. Compare the same published profile on prepared offline browser, Docker and connected-provider paths where supported. Use disposable data and include visitor flows on eligible runtimes. Record unsupported paths and differences in discovery. Keep production Smart unchanged pending review of the integrated results.

#### Remaining Module 3 work

| Stage | Work | How to judge it |
| --- | --- | --- |
| 3C · Reasoning capabilities | [First pass complete](../evidence/frontagent-capabilities-3c.md) across 3C.1–3C.8. The typed policy passed all seven sets. Neither generator reached 95% per category on direct answers. | Preserve scoped source checks and direct generation. Reject the order-sensitive menus and deep mode. Keep Horizon Bounded as a comparator only. |
| 3D · Confidence and cost | [Local calibration complete](../evidence/frontagent-calibration-3d.md). Verified fields and budget checks reduced generation. A 0.75 token threshold still returned wrong sources. | Preserve evidence checks. Measure coverage on independent language families before enabling new behavior. Keep permission checks separate from model scores. |
| 3E · Switching | [Browser experiment complete](../evidence/frontagent-switching-3e.md). Missing replacements left the original generator warm. Aborted startup released the new generator in 1.89–2.95 s. | Keep automatic switching off. Verify interactive cancellation, live grants, full restart, cross-tab ownership and local cost estimates before promotion. |
| 3F · [Local verification](../evidence/frontagent-verification-3f.md) | Compared one pass and one bounded Plan–Do–Check–Act correction. Checked sources, units, computation and application receipts. | Keep failures in the regression bank. Ask or abstain on missing evidence, keep one deadline and never retry an uncertain write. Recheck broader language and live adapters in 3H. |
| 3G · Studio | Expose proven controls in Loop and Settings. Show the chosen route, permitted evidence, budget and elapsed time in Test. | Verify draft isolation, publication, rollback and effective settings. Keep advanced controls optional and raw reasoning private. |
| 3H · Runtime qualification | Repeat on eligible workspace and visitor paths with one published revision. Exercise offline restart, access changes and failure handling. | Publish a capability matrix and per-runtime results. Keep the 60% compaction trigger, 75% input ceiling and response reserve. Require a rollback path before changing defaults. |

**3C experiment order.** Start with transient, scoped working state (3C.1) and short drafts or authorized calculations (3C.2). Then test analysis and root-cause diagnosis including Five Whys (3C.3), targeted questioning (3C.4), generating and ranking alternatives (3C.5), approved prior experience (3C.6), composition (3C.7) and native reasoning budgets (3C.8). Compare off, bounded and deeper modes only where supported. Stop any branch that introduces unsafe behavior or fails to demonstrate a useful gain.

**4–8 · Sequence.** Ground saved interfaces in approved data (4), expose the same decisions in an executable visual loop (5), add permissioned browser interactions (6), then verify safe background execution and escalation (7) before extending to delegated and scheduled work (8). The [acceptance exercises](#acceptance-exercises) give the checks for each module.

### Memory sprints

**Evidence through 2K.5.** The [architecture](frontbase-memory.md) describes the target. The [experiment log](../evidence/frontagent-memory.md) records failures, controls and reruns. Use the [2K acceptance matrix](#offline-verification-checkpoint) and [remaining release work](#immediate-open-tasks) for later verification.

**1.1a–b · Controls and selection.** The first policy missed transfer paraphrases. Keep it as a control. The [scale experiments](../evidence/frontagent-memory.md#sprint-11b--16-december-2026) covered 24, 64 and 1,000 notes. [Partial indexes](../evidence/frontagent-memory.md#final-11b-ranking-sprint) exposed subject and field competition. The [failure analysis](../evidence/frontagent-memory.md#11b-accuracy-and-failure-analysis) separated retrieval, stale substitutions and generation errors. The final unseen sample selected 24/24 sources, answered 23/24 cases correctly and withheld all 24 unsupported excerpts. Retain the [2K.4 mixed tests](../evidence/frontagent-memory.md#2k4-follow-up) for release regression.

**1.1c private note synchronization.** [Two-profile tests](../evidence/frontagent-memory.md#sprint-11c) passed locally on SQLite and PostgreSQL 17. Both reused 24/24 compatible vectors without a second encoding pass, rebuilt one offline edit, removed the deleted vector and blocked a revoked search. The opt-in experiment keeps the account's sealed index separate from the public catalog. Existing defaults are unchanged.

**1.1d reliability.** The [local Nano tests](../evidence/frontagent-memory.md#sprint-11d) improved first-source selection from 189 to 191 of 192 and literal answers from 188 to 190 of 192. All 169 unsupported trials withheld evidence. The conflict clarification still counts against the original label. Nano also rendered “ten days” as “10 days”. The 72 distinct first-use checks passed, with zero wrong-source selections in the final runs. Keep this English saved-note path experimental. [2C](../evidence/frontagent-memory.md#sprint-2c) covers explicit task fields. Free-form continuity remains open.

**Permanent regression policy from 1.1c onward.** Keep the original competing records and questions in the benchmark. Score the source ID, actual reply and abstention separately. Each must meet the 95% minimum on each bank. Repeated fill levels never count as independent cases. Retain the original answer labels and record first-use results separately from replays. Fail the gate on any wrong source, extra selection in the single-source trial or selection for an unsupported question. Include variations in which different records arrive first during synchronization. In particular, test the [York versus Oslo substitution](../evidence/frontagent-memory.md#regression-found-during-11c) with one or both records available and with no reliable answer.

- Conflicting kayak rental periods must cause clarification until a revision or authoritative source resolves the conflict. Keep the original six-hour label in the historical accuracy score.
- The [York and Oslo fixtures](../../scripts/frontagent-memory-regressions.mjs) must retain their distinct subjects in either order. With one or both absent, never substitute another destination.
- The spare-key question must retrieve the safe despite unrelated storage in York. Never substitute the damaged-item location.
- The airport bus question must use the 55-minute shuttle journey. Never borrow the downtown fare.
- The projector rental question must elicit six hours from the correct excerpt. A refusal is a generation failure.

Each sprint changes one decision at a time. Record the previous result, vary one factor, replay the same fixtures, test a separate set and keep, revise or revert the change. A prototype stays experimental if its cost or correctness is unresolved. Scope checks, deletion, tool permissions and offline isolation are mandatory at every applicable step.

| Sprint | Delivered or tested | Evidence and limits |
| --- | --- | --- |
| 1.1a · control | Stable note inputs and a note relevance rule independent of the tool cutoff | Reorder 64 notes. Compare literal and paraphrase recall, unnecessary context, and median and tail latency in two domains. |
| 1.1b · experiment | Protected incremental index of eligible private notes. Union nearest vectors with text and exact matches before reranking. | Compare cold and warm 24, 64 and 1,000 records, duplicates, near misses, deletes and account changes. Keep a lexical fallback. Separate candidate recall from final selection and appropriate abstention. Test similar wording with the wrong attribute, such as backup location versus retention. Track RAM and first text against 1.1a. |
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
| 2H · integrated | [Editor and trace](../evidence/frontagent-memory.md#sprint-2h) | Personal, record and group presets, session-only chat, manual notes, source and correction inspection, browser allocation and prefix metrics. The [AI Agents dashboard](#ai-agents-dashboard) includes named connections, destination checks and [note lifetime and recovery controls](../guides/frontagent-records.md#personal-memory-and-review). Hosted counts require provider reporting. Repeat the editor walkthrough on live hosts after rollout. |
| 2I · two-machine test passed | [Identity and replication](../evidence/frontagent-memory.md#sprint-2i) with an [isolated live provider](../evidence/frontagent-memory.md#deployment-at-6f95fe71) | PostgreSQL, encrypted devices, signed renewal, correction, conflicting drafts, transfer, deletion and revocation passed. Verify a real enrolled application and the same published policy across runtimes in 2K. |
| 2J | [Local CPU evaluation](../evidence/frontagent-memory.md#sprint-2j-cpu-context-measurements) | Six matched strategies and all 32 text configurations measured. A short projected field passed in all 32. Fresh input and cached follow-ups have different limits. No image, remote or production capacity claim. |

[Local release checkpoint](../evidence/frontagent-memory.md#local-release-checkpoint-17-december-2026) passed after restoring the tools scripts to both CLI scaffolds. All 11 local consumers and four local runtime targets passed. Application rollout passed separately. Hosted starter qualification and a public package release are still outstanding.

**2J results.** [All 32 CPU text configurations](../evidence/frontagent-memory.md#restored-conversations-with-the-workspace-prompt) passed the short corrected-field task with 640/640 answers and no stale references. At 32K configured, the largest tested active inputs meeting the local cost and accuracy criteria were 1,053 tokens for browser Nano, 829 for Mini and Vision, 462 for browser Qwen and 2,009 for Docker Qwen. Docker LFM was experimental. The larger workload reached 1,138/1,140 on passing steps. Two Docker Mini replies added unsupported conditions. These short field tests give no reliable maximum for general prompts, tools, images or mobile devices.

**2J reproduction protocol, fixed before measurement (17 December).** Run the pinned Nano, Mini, Vision and Qwen text weights individually on CPU in the browser and Docker at 4K, 8K, 16K and 32K where the deployed engine and available memory permit. Separate the configured window from actual tokens evaluated. Measure interactive short turns, a fresh prompt near the 60% compaction point, and warm follow-ups. Verify token counts and an exact identifier at the model boundary. Compare retained prefixes and the bounded active context. Use six compute threads where supported. Keep 2 GiB of headroom and stop unsafe or stalled probes. Do not extrapolate a supported size from a successful allocation.

Provisional local criteria for interactive use are p95 first text within 5 seconds for warm follow-ups, median decode at least 5 tokens/s and a fresh prefill within 15 seconds to call a filled input interactive. Report slower cold work separately. These thresholds are test assumptions. Keep the 95% per-bank minimum and zero wrong sources for memory acceptance. Treat short capacity probes as measurements, not a reliability guarantee. A release checkpoint records installation, package budgets, host checks and remaining blockers. It does not publish packages or change a live host.

**Measurement contract.** Start with one CPU browser profile at 4,096 tokens. Run generation on six verified compute threads, one model at a time, without concurrent builds. Use the single-thread MiniLM worker for retrieval. For candidate milestones repeat Nano, Mini and Vision on the existing 93-turn suite, then exercise 8K and 32K where feasible. Record model and encoder versions, cold versus warm state, permitted evidence, input and output budgets, recall within the injected context, negative controls, stale facts, tool choices, completed tasks, p50/p95 time, prefill, decode, prefix reuse and available RAM. Report unmeasured fields. The initial retrieved-memory target is 150 tokens within 800 total memory tokens at 4K.

Use [LongMemEval](https://arxiv.org/abs/2410.10813) for recall and updates, [MemoryArena](https://arxiv.org/abs/2602.16313) for actions and [Evo-Memory](https://arxiv.org/abs/2511.20857) for transfer. Freeze task splits and judge criteria before tuning. A relevance win alone cannot establish better task completion. Require no authorization regressions and a positive repeatable gain on unseen tasks before claiming learning benefits.

#### Acceptance exercises

1. **Semantic discovery.** [Implementation and measurement](../evidence/frontagent-studio.md#module-1-discovery). Reuse the authorized [workspace search catalog](../../packages/console/src/components/agent/WorkspaceHistory.tsx). On each turn, use MiniLM and PGlite to retrieve relevant tools, skills, memories, UI components, pages and saved views. Preserve a stable prompt prefix. Compare first-token latency, prefix reuse, exact calls and unwanted calls with the [93-turn baseline](../evidence/frontagent-catalog-policies.md) at 4K and six threads, one model at a time.
2. **Context management and experiential learning.** Follow the [memory sprints](#memory-sprints) and verify transfer from an applied lesson to a new task. Budget four tiers of memory covering workspace preferences, relevant facts, a rolling session summary and recent messages with searchable history. Reserve tokens for answers and tool results before automatic compaction. Preserve exact resource IDs and compare quality and prefix reuse against full history.
3. **Smart reasoning.** Use the [Module 3 qualification procedure](#independent-and-host-checks) to compare direct answers, clarification, tool use and bounded reasoning. Require independent review of the final answer even when routing is correct.
4. **Generative UI.** Retrieve an authorized saved view or stream validated OpenUI Lang into the Frontbase component catalog. Keep user edits and widget state separate from the generated spec. Bind approved query IDs to reactive PGlite data. Test incomplete streams, invalid props, offline reopen and permission changes without exposing inaccessible rows or triggering actions during rendering.
5. **Visual agent loop.** Extend the [existing loop controls](../../packages/console/src/components/agent/WorkspaceLoopEditor.tsx) with optional React Flow editing. Compile a trigger, choice, retrieval, context check, inference and action into the same versioned profile. Compare the simple editor and graph on identical inputs. Validate branches and loop bounds before execution. Trace decisions, timing and token use per node and verify rollback.
6. **Browser capabilities.** Limit WebMCP and DevTools to approved pages, tools and data. Start with read-only tasks. Require explicit authorization for actions and verify the resulting page state. Exercise navigation, changed targets, denied requests, revoked consent and visual confirmation with a capable profile.
7. **Hybrid execution.** Configure approved fallback models and handoff destinations separately for each agent. Test explicit opt-in, local-only operation, the exact context shared and review before transfer. Checkpoint background jobs, resume after disconnect, and prove retries and cancellation cannot repeat a completed action.
8. **Multi-agent orchestration.** Start with one scoped child run. Verify that delegation cannot enlarge access, exceed a shared budget or survive parent cancellation. Then test collaboration, scheduling, pause, resume and autonomous management with traceable outcomes and bounded retries.

[Model training](frontagent-training.md), video, multilingual expansion and [consumer cutover](#phase-c--consumer-cutover) remain deferred. Keep stock weights as controls. The [publication ideas](#module-30a-research-protocol) need independent replication and a separate review of evidence, privacy and licensing.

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

**On hold.** Resume only with separate authorization, a qualified release and a rollback path.

1. **C1 · Studygram.** Revalidate the historical package pins and pin the verified `@frontbase-framework/frontbase` version in both the edge shim and Docker runtime. Keep Studygram’s editor, tools, grants, MasterAgent memory and attachment pipeline. Register Browser Hosted and Docker Hosted Qwen separately for app chat. Offer server-backed inference on WhatsApp and API channels. Verify the hosted agent API and MCP endpoints, byte-identical prompt snapshots, matching tool sequences and memory behaviour, and the vision fallback before the coordinated cutover.
2. **C2 · Agent Runtime CRM.** Pin the same shared engine in Agent Runtime. Retain its CRM API, policy mirror, console and data ownership. Run CRM and agent regressions before switching the consumer.
3. **C3 · Cleanup.** Remove duplicated engine code after both consumers pass acceptance and have a verified rollback path.

Framework work on hybrid execution and delegation follows [Modules 7 and 8](#acceptance-exercises). Consumer migration and video remain deferred.
