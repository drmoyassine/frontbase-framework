# FrontAgent implementation plan · Modules 0–11

**Reviewed 30 December 2026.** [Main at 4697aabd](https://github.com/drmoyassine/frontbase-framework/commit/4697aabd737db2a3bb2cbc000ac0216e28f6ff86) includes Modules 9 and 10. [PR verification](https://github.com/drmoyassine/frontbase-framework/actions/runs/52716067310) passed 14/14 jobs. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/52718445195) verified the identical merge tree. All eleven npm latest tags still resolve to [0.8.0](../evidence/npm-0.8.0-published.json), checked 30 December. No release of 9–10 or upgrade of pinned consumers is recorded here.

[Status by module](#program-status) · [Remaining work](#remaining-work-in-order) · [Module 11 work order](frontagent-training.md#proposed-sprints)

**Design goal.** Keep the same published agent when changing models or hardware. Let it work independently with available resources, then coordinate with other agents only when permitted. A browser user should be able to install an agent once, work offline, and decide whether a task may ever leave the device.

## Program status

| Scope | What works | Boundary to preserve |
| --- | --- | --- |
| [0A–0E · Harness and Studio](../evidence/frontagent-9a.md) | Shared profiles, revisions, prompts, loops, inference controls and safeguards. Studio now has seven tabs for workspace and visitor agents. | A shared editor does not give visitors administrator privileges. Hosted threads and cache settings belong to the host. |
| [1 · Semantic discovery](../evidence/frontagent-9c.md) | Browser MiniLM ranks eligible context. Module 9 adds host embeddings and reviewed guidance in supported Smart turns. | Hosts must supply assignments and adapters. A remote generation endpoint receives selected evidence only. |
| [2 · Context, memory and learning](frontbase-memory.md) | Smart and Custom budgets, working state, linked records, verified outcomes and reviewed lessons. [Offline tests](../evidence/frontagent-offline-2k5.md) include two independent browsers and PostgreSQL. | Learning here updates evidence and approved guidance. Model weights stay fixed. Sharing requires active grants. |
| [3 · Routing and reasoning](../evidence/frontagent-foundation-f7.md) | Routing, clarification, bounded reasoning where supported, validation and fallback. F1–F7 closed the foundation handoff. | Score policy decisions separately from generated answers. Stock Qwen is the Docker reference. Horizon Bounded remains experimental. |
| [4 · Generative views](../evidence/frontagent-module4.md) | Approved views and bindings with validated components and safe fallback. | General-purpose UI generation and unrestricted data access remain outside scope. |
| [5 · Visual loop](../evidence/frontagent-module5.md) | Supported graph branches, execution and diagnostics. | Only validated operations can run. |
| [6 · Browser capabilities](../evidence/frontagent-module6.md) | Scoped tools, target checks and verified effects on supported surfaces. | Browser support varies. No unrestricted browser control. |
| [7 · Hybrid execution](../evidence/frontagent-module7.md) | Reviewed transfers, cancellation and background receipts. Module 9 adds one guarded continuation before dispatch. | Observe interrupted interactive runs and start again with approval. Never automatically repeat an uncertain send. |
| [8 · Multi-agent review](../evidence/framework-frontagent-reconciliation.md) | One or two pinned reviewers, expiring approvals, scheduling and field checks. [Fresh reviewer bank](../evidence/benchmarks/frontagent-f61/m8-w1-v4-prodq-20261225-score.json) scored 104/105 with one withholding and zero competing deliveries. | Bounded work on approved text. No recursive delegation or autonomous writes. |
| [9A–9I · Context and permissions](../evidence/frontagent-9e-9i.md) | Merged in [#96](https://github.com/drmoyassine/frontbase-framework/pull/96) and [#97](https://github.com/drmoyassine/frontbase-framework/pull/97). Browser Smart passed 90/90 fresh checks. Authenticated Docker passed 40/40 exact actions. Workers AI passed 12/12 actions on a smaller sample. | Separate test populations. Mixed reads cover guidance plus a permitted page list or count. Strict callers split requests. |
| [10A–10J · Models and compute](../evidence/frontagent-10.md) | Merged in [#98](https://github.com/drmoyassine/frontbase-framework/pull/98). Shared registry, CPU profile selection, placement, optional compute adapters, inventory and reversible pins. | Partial qualification. The dashboard lists resources. Live hardware, host integration and acceleration remain conditional. |
| [11A–11E · Model development](frontagent-training.md) | [Stock research pass](../evidence/frontagent-11.md) on the existing models. Paired application runs, MiniLM predictors, Mini prompting, screen controls and regression replay. | Retain stock. No model promotion. A six-core independent evaluation, actual acceleration and any generator training remain separate. |

Modules 0–8 closed within the [0.8.0 scope](../history/plans/framework-frontagent-final-consolidation.md). The table includes subsequent changes on main. [Earlier implementation notes](frontbase-agent-consolidation.md) retain their original dates. The [Networks research branch](https://github.com/drmoyassine/frontbase-framework/tree/codex/frontbase-networks) is a separate investigation into nearby and distributed agents.

## Remaining work in order

**Release boundary.** Finish integration of the existing 11A–11E evidence, the scoped parser correction and [public documentation](../README.md). Keep the four stock profiles, existing MiniLM classifier and current CPU defaults. No new capabilities or models enter this preview. The [public roadmap](../../ROADMAP.md) separates source, distribution and future work.

1. **Integrate.** Review the exact patch and full PR checks. Keep the [eight-path replay](../evidence/frontagent-11.md) and original failures visible. Confirm behavior for both allowed and denied reads, isolation, cancellation and offline recovery. Investigate all source errors. Block regressions in access, incorrect deliveries, duplicate effects or recovery.
2. **Qualify a release candidate separately.** At one revision check the eleven archives, clean installs, full starter, supported deployment paths, compatibility, migrations and rollback. Apply the [release gates](../history/PUBLIC-RELEASE-STRATEGY.md#release-gates). Publish only after separate release approval. Keep installed sites pinned.
3. **After publication**, start [11F–11J](frontagent-training.md#post-release-work). The six-core independent CPU study, conversation and field accuracy work, and matched Horizon comparison have no bearing on publishing the unchanged stock models within their verified scope. Decide on Horizon at 11J. No automatic promotion.
4. **When suitable hardware and a target are available**, finish the [10D trials](../evidence/frontagent-10.md#reproduce) and apply the [acceleration policy](../../packages/agent/src/acceleration.ts). Require measured GPU layers, performance, fallback, grants, cost limits, attestation, cancellation and rollback before enabling a new path. Keep unqualified paths unavailable. Use existing free resources only.

**Separate follow-ups.** Keep signed-in production checks with each deployment owner, including Study in USA in the migration stream. Physical mobile storage eviction, native Windows touch, native hosted D1 capacity and hosted Vercel/Deno qualification remain separate from model research. The earlier Worker versions 220/221 and Cloudflare compatibility flag remain administrative decisions. No DNS, billing, credentials or production changes follow from this plan.

## Where this fits

| Stage | Question it answers | Handoff |
| --- | --- | --- |
| [Modules 0–8](../evidence/framework-frontagent-reconciliation.md) | What can the agent do today? | Reuse profiles, shared loop, memory, learning, tools, UI, graphs, browser actions, handoff and scheduling. Preserve the accepted 0.8.0 boundaries. |
| 9 · Unified agent intelligence | What may the agent know, do and delegate? | One policy and context preparation path with tested adapters and safe recovery. |
| 10 · Model and compute portability | Where can this agent run effectively? | Versioned model catalog, qualified execution combinations and policy-controlled placement. |
| 11 · Model development | What errors remain after the harness and runtime are controlled? | Stock evaluation complete. Follow-up experiments are planned after release. No training authorized by this plan. |

Keep agent identity and revision, intelligence profile, generation model, decision model, inference engine and compute resource independently configurable. A change of hardware keeps the agent. Delegating to another agent changes the acting identity and requires a fresh authorization decision. Neither operation implicitly grants data access.

Keep the existing package architecture. Shared behavior belongs in the agent library, resource access in adapters and editing in the host application. Keep consumer-specific business rules out of the framework.

## Historical baseline before Module 9

The [consolidation record](../history/plans/framework-frontagent-final-consolidation.md) and [decisions](../history/DECISIONS.md) close the previous scope. They do not certify the capabilities planned here.

- [Browser chat](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx) and [device inference](../../packages/console/src/components/agent/deviceInference.ts) already use MiniLM for eligible discovery. Standard chat passes a notes-only selector or no source. A callable guidance adapter alone does not establish automatic retrieval of published experience.
- [Hosted routes](../../packages/backend/src/api/routes/workspace-models.ts) supply linked memory to the [hosted harness](../../packages/backend/src/api/routes/workspace-harness.ts). Smart-mode paths can use lexical relevance. Verify every entry point before assuming semantic parity.
- The [shared turn](../../packages/agent/src/workspace-turn.ts) and [guidance selector](../../packages/agent/src/control-plane/knowledge-discovery.ts) support a strict, single-revision lookup. Preserve that mode separately from combined context. Interrupted interactive runs currently support observing status and restarting. Never silently replay an uncertain action.

**9A first test.** Publish one disposable agent with a tool, a skill, a linked fact and two distinct active guidance topics about equipment returns with competing qualifiers and a separate superseded revision. Ask a paraphrased question, an underspecified question and one with an explicit qualifier. Repeat after revoking the relevant grant. Use browser, Docker and a remote adapter under identical grants, then deliberately narrow one destination. Record eligible IDs, ranks, exclusions, token counts, actual model inputs with synthetic data, tool dispatches and final source IDs. Compare the UI path against the direct harness invocation. Isolate missing wiring from retrieval errors and generation errors before changing ranking or models.

### 9A work order

1. Trace Workspace Agent, Front Agent, draft testing, API/MCP, scheduled, headless and delegated turns. Record which caller actually supplies each capability.
2. Audit all seven editor tabs. Follow each control group from form to draft, publication, runtime consumption and observable effect. Separate intentional restrictions, unsupported settings, wiring errors and untested behavior.
3. Freeze a synthetic profile and matched source bank. Include personal memory, a saved view, strict guidance, tools, skills, competing and forbidden records. Compare normal entry points with explicit harness calls. Repeat under narrower permissions, offline, without embeddings and under context pressure.
4. Measure source selection before generation, actual prompt inclusion, dispatch, returned evidence and answer quality separately. Run serially at 4,096 tokens and six CPU threads where configurable. Track time to first text, prefill, decode, cache reuse, memory and token counts where observed. Target 95% in each category and require zero wrong sources. Show omissions separately. Retest changes on fresh cases.
5. Hand off specific gaps to 9B–9I. Include evidence strength and reproducible commands. Keep network research, new embedding engines, production deployments and training outside 9A.

### 9A findings · 29 December 2026

The [seven-tab audit, runtime matrix and paired traces](../evidence/frontagent-9a.md) establish the local baseline. The two editors share navigation and retain different publication and permission boundaries. Real Chrome ran Nano with MiniLM at 4K and six threads. Docker and remote requests used scripted completions. Live qualification remains with 9I.

- The visitor fix rejected competing public answers and passed 12/12 original and 140/140 additional probes. Linked records passed 60/60. Prepared local discovery put the right item first in 4/4 online and 4/4 offline queries. Cold lookup sometimes fell back to keywords.
- Explicit guidance supplied the correct action on 12/12 baseline and 16/16 follow-up questions including paraphrases. Normal chat supplied no approved guidance in either bank. Without an injected ranker, each direct capture withheld all 12 paraphrases. Resolve the missing inputs in 9C and 9D before tuning thresholds.
- A stricter prompt left combined requests at 0/4 after a 0/3 baseline. Asking separately worked 4/4 and 3/3 respectively. Keep the default prompt. Test distinct permission-checked steps in 9E and verify every claim of a tool result. The 95% per-category objective remains open.

### 9B findings · 29 December 2026

The [permission report and test instructions](../evidence/frontagent-9b.md) cover the current record and reviewed-guidance paths. The shared Context and Permissions Manager pins a turn to an audience and destination. The host checks the live grants and approved revision before a label reaches ranking. Access is checked again before use and before releasing the answer. A changed pool stops the lookup. Existing approvals still apply independently.

- Local verification passed 72/72 permission cases across three adapters, plus 60/60 record checks. The Docker and remote adapters used simulated completions. Chrome ran Nano and MiniLM at 4K with six decoder threads. All four revocations before display withheld the response.
- The fresh browser bank selected 15/15 correct sources. Exact action responses on paraphrases reached 5/6. No automatic guidance was supplied in ordinary chat. Mixed requests still need an independent, authorized tool result. Track those gaps under 9D and 9E.
- Keep the final disclosure check when adding new transports. Measure its latency separately from model decoding. A cached offline record may be displayed to an authorized local user within its lease. It cannot by itself authorize a model request or a transfer.

### 9C findings · 29 December 2026

- [Local embedding trials](../evidence/frontagent-9c.md) used the 9B policy, an ephemeral versioned index and pinned MiniLM in Chrome WASM and native Windows CPU ONNX. Cold, partial, stale, cancelled, missing and recovered vectors were tested. Authorization lookup errors now evict cached vectors.
- Browser and host matched 153/153 decisions. Each intercepted hosted path used the correct source or withheld on 255/255 cases. No wrong-source selections. Matched median warm browser ranking fell from 49 ms to 17.9 ms. Verify a running Docker container and live remote generation separately in 9I.
- Default Nano copied 15/18 paraphrased actions. A test-only copy instruction reached 18/18 with higher latency. Keep the existing default. Ordinary chat found no reviewed action in 9 cases and none of the 9 mixed requests completed both steps. In 9E reject unsupported tool claims and verify both steps against their own sources.

### 9D · Ordinary Smart discovery

- [PR #96](https://github.com/drmoyassine/frontbase-framework/pull/96) merged 9C and the separate editor fix. Tool loop and Smart show setup before a grant is selected. They cannot execute unapproved tools. A single pass has a link to the pass limit.
- [Local 9D evidence](../evidence/frontagent-9d.md) covers ordinary signed-in chat with a host-assigned library. Final Nano results were 76/76 exact actions and 95/95 clarification, page, mixed deferral and revocation checks. Local catalog selection passed 480/480 across three index states. No wrong sources were selected by the combined policy. Hosted model inputs were intercepted. Application wiring is opt-in and production qualification remains open.
- Keep explicit evidence-only reads, linked records, private browser references and visitor access separate. At 9D mixed actions requested separate questions. In the pinned consumer, updating Frontbase main alone does not update the Worker.

### 9E–9I · Merged checkpoints on top of 9D

9D is committed at `ca21a01d`. See [the qualification report](../evidence/frontagent-9e-9i.md) and [machine-readable results](../evidence/benchmarks/frontagent-9ei/results.json). The table below remains the acceptance scope.

| Checkpoint | Established locally | Boundary |
| --- | --- | --- |
| 9E · `70bc6dd6` | Verified guidance plus a page list or count in Smart, context omission diagnostics, Smart and Custom at 4K | Only explicit authorized pairs. Strict requests ask to separate. No measured KV speedup. |
| 9F · `15aa76c1` | Semantic ranking with keyword fallback and diagnostic labels. Disconnected browser search, cache invalidation and recovery tested. | The application supplies its own assignments and host adapter. Online-only evidence is never copied into the offline cache. |
| 9G · `c67ce976` | Approved goal and revision, ordered steps and durable dispatch receipts. One guarded continuation before dispatch. Two independent processes tested. | No replay of uncertain sends, no interactive continuation after loss of the original state. |
| 9H · `fae45b6f` | Caller-controlled delegation, explicit transfer of a single reply, conditional fallback and one or two pinned reviewers. | No recursive delegation, account transfer or automatic expansion of provider spend. |
| 9I | Independent synthetic checks from ten new subject pairs on the same published settings. Chrome ran Nano. Hosted adapters ran real MiniLM with intercepted completions. | Live Workers AI passed 12/12 exact actions on three subjects. The VPS Docker image returned 40/40 exact actions on hash-matched request replay. A subsequent signed-in VPS test connected the full application route to Qwen with 40/40 exact answers and zero wrong sources. The fixture does not qualify production. |

## Module 9 · Unified agent intelligence

The **Context and Permissions Manager (CPM)** prepares each turn. Resolve principal, workspace, case, entity, agent revision and destination → filter authorized candidates → rank → allocate context → invoke the model → check proposed actions and results. Revalidate at retrieval, before disclosure, execution, delegation and resume. Each resource or service independently enforces authorization. Neither browser state nor model output confers permission.

| Sprint | Implementation and exit test |
| --- | --- |
| 9A | Inventory workspace, visitor, API/MCP, scheduled and headless entry points. Publish a runtime matrix of available, selected, skipped and missing capabilities, with the baseline traces above. Distinguish local, mocked and live paths. |
| 9B | Centralize context and permission decisions. Keep per-agent policy, scope, approval and destination constraints. Prove denial across users, cases, workspaces, unauthorized agents and revoked grants, including cached and offline records. |
| 9C | Provide one embedding interface. Reuse browser MiniLM ONNX/WASM, evaluate native ONNX on Docker and compatible host-side adapters for remote inference. Reuse a query vector per turn, version indexes by encoder and revision, invalidate on edits and permission changes. Test cold, partial, stale and missing indexes. |
| 9D | Discover approved tools, skills, notes, memories, published knowledge, components and saved views through shared selection policy. Compare semantic, lexical and combined retrieval. Preserve qualifiers, exceptions and ambiguity handling. Start with the current guidance cutoff 0.45 and margin 0.08 for guidance only. Prove ordinary chat reaches authorized guidance without exposing the catalog to a remote model. |
| 9E | Compose stable instructions, goal, active summary, recent turns, retrieved evidence, tools and UI under Smart and Custom budgets. Retain 60% compaction and 75% hard input ceiling, with response and tool reserves. Inspect pruning reasons and cache reuse. Verify combined turns and strict evidence-only turns separately. |
| 9F | Default to semantic discovery when supported. Handle missing assets, no network, unavailable storage and revoked access explicitly. Show the effective mode and fallback reason. A browser must work after local installation and Docker without an open tab. Remote inference requires connectivity. Never silently export private data or change to paid compute. |
| 9G | Persist portable goals, completed steps, evidence references, approvals, side-effect receipts, pending steps and revision identifiers. Revalidate before continuing. Test crash before and after dispatch, cancellation, expiry and permission changes. If delivery is uncertain, reconcile or stop for confirmation. No duplicate effects. Retain observe-then-restart where safe resume cannot be proven. |
| 9H | Exercise independent operation, escalation, offloading, consultation, collaboration and handoff. Keep control with the caller for delegated subtasks and explicitly transfer ownership for handoff. Bound depth, cycles, concurrency, cost and time. Test refusal, partial failure, cancellation and unauthorized forwarding. Transfer only permitted state, never credentials, model heaps or KV caches. |
| 9I | Independently qualify the same published revisions on browser, Docker and remote paths. Require consistent policy and evidence eligibility under equivalent permissions. Report model-specific answer differences, degraded capability and open live checks separately. |

**Studio.** Keep the shared seven tabs. Prompt owns instructions and placement. Capabilities owns tool and skill grants. Knowledge owns searchable sources. Memory owns history, capture and assignments. Loop owns execution, discovery and allocation. Channels identifies entry points. Settings owns identity, generation and available runtime choices. Visitor and workspace permissions remain distinct. Default to simple choices with expandable controls. The test inspector should explain which sources were used or excluded, the effective grants, token allocation, backend and fallback without revealing restricted content.

### Module 9 handoff

1. [PR #97](https://github.com/drmoyassine/frontbase-framework/pull/97) merged as `c57ddbba` after 14 successful checks. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/52620722871) passed. Study in USA stays on its independent pin.
2. Connected Docker qualification completed in a disposable VPS app with the published 9I profile, live generation, revocation and cancellation. Keep the fixture separate from production verification. See the [connected test and limits](../evidence/frontagent-9e-9i.md#connected-docker-follow-up--pr-97).
3. Report the smaller remote sample separately. All twelve authorized Workers AI calls were used. Preserve the limits on strict guidance, mixed reads and resumption. Track any gaps against the original 9A–9I goals without claiming unrestricted parity.

## Module 10 · Model and compute portability

Use the existing AI Agents dashboard for agent choices and Infrastructure → AI Compute for resource connections. Keep credentials in Connected Accounts. Show model, compute, acceleration and fallback first. Reveal advanced placement, latency, cost and privacy rules on demand.

Initial catalog targets are Nano (LFM2.5-230M), Mini (LFM2.5-350M), Vision (LFM2.5-VL-450M) and Qwen3.5-0.8B. Preserve all four browser paths and stock Docker Qwen. Qualify all four on both CPU runtimes before advertising parity. Qualify image handling separately from text. WebGPU, Docker GPU, on-premises and serverless GPU combinations are candidates until measured.

| Sprint | Implementation and exit test |
| --- | --- |
| 10A | Versioned model registry for generation and decision models. Include family, license and notices, URLs, hashes, size, quantization, tokenizer, templates, tool syntax, sampling, projector, memory, tested contexts, engine versions, capabilities, limitations and evidence. Distinguish candidate, qualified and unsupported. Reject corrupt or incompatible manifests and preserve existing profile IDs. |
| 10B | Selectively install and run all four profiles in browser WASM and Docker CPU. Verify streaming, clarification, tools, memory, restart, offline assets and conditional projector loading. Do not require every model to be downloaded. |
| 10C | Add compatible user-provided models and inference endpoints without harness changes. Validate capabilities, templates, endpoint access and artifact provenance. Test invalid configuration and unavailable endpoints. |
| 10D | Benchmark browser WebGPU feasibility per model and device against WASM. Measure startup, transfer, memory, correctness, prefill, decode and sustained performance. Record unsupported operators and formats. |
| 10E | Enable automatic local acceleration only for qualified improvements. Simulate adapter loss, out-of-memory and unsupported browsers. Fall back safely to local CPU within policy and prevent duplicate actions. |
| 10F | Qualify optional Docker GPU execution with declared drivers, device limits and CPU fallback. Keep the CPU installation usable without GPU dependencies. |
| 10G | Connect owner-managed workstations and on-premises inference servers through scoped, authenticated adapters. Verify revocation, network boundaries and availability. |
| 10H | Add serverless and dedicated GPU adapters. Test cold start, readiness, quota, cancellation, stop, idle expiry, cost limits and teardown using isolated resources. Require authorization for billable capacity. |
| 10I | Apply per-agent compute preferences. Filter by permissions, residency, capability, budget and availability before ranking latency or cost. Test device-only, self-host-only and authorized cloud policies. Never confuse compute migration with delegation. |
| 10J | Publish a model × engine × resource matrix with observed context limits, quality, memory, throughput and recovery. Verify portable profile export/import and rollback to a pinned working combination. |

Example local-first preference when explicitly allowed: qualified WebGPU → WASM → Docker CPU → on-premises GPU → serverless GPU. Device-only policy stops after WASM. A remote LLM API and a rented GPU hosting the owner's model have different trust and billing boundaries.

### Module 10 checkpoint

[Implementation, reproduction and measurement matrix](../evidence/frontagent-10.md) · merged in [PR #98](https://github.com/drmoyassine/frontbase-framework/pull/98). The four CPU Docker profiles now share the pinned registry with browser media. Authenticated synthetic VPS runs at 4K and six threads returned 31/32 exact actions and zero competing-source selections. Mini added an unrequested continuation on 2/16 expanded cases. Keep it under review. Stock Qwen remains the Docker reference.

- 10A–10C have stock manifests, Docker selection, offline refusal and host-attested custom endpoint contracts. The [image test](../evidence/frontagent-11.md) ran the matched Vision projector on selected controls in the browser and through an isolated Docker engine. Full-screen grounding, a production Docker image endpoint and parity across devices remain open.
- 10D–10F include a real Intel WebGPU transfer, a gated browser runner, opt-in local acceleration and single-device Docker configuration. Hardware inference measurements remain open. CPU stays the default.
- 10G–10I include host APIs, scoped endpoint and compute controls and an account-scoped dashboard inventory. Validate real owner connections, serverless and dedicated lifecycles on approved free hardware before enabling them for a deployment. Provider callbacks and placement policies remain opt-in.
- 10J records current evidence, tests portable pins and checks rollback against current permissions. Maximum reliable context, sustained throughput and peak working sets still require measurement.

## Module 11 · Stock research checkpoint

Read the [11A–11E measurements and decision](../evidence/frontagent-11.md) before extending the [evaluation design](frontagent-training.md#11a-evaluation-design). The research branch retains stock profiles. It includes a shared parser correction for exact page reads and simple casing. The original evaluation bank is now regression material. New independent work must separate cases, subjects and wording from both previous sets.

| Sprint | Research question and evidence |
| --- | --- |
| 11A | Freeze matched English tasks and establish the stock baseline. Trace every miss through authorization, retrieval, prompt, generation and scoring. Recommend a fix or a specific training experiment per failure family. |
| 11B | Compare MiniLM classification heads for intent, Boolean decisions, complexity and ambiguity. Evaluate token-level NER separately from sentence embeddings. Measure calibration, latency and memory. |
| 11C | Evaluate small, reversible generator adapters only for demonstrated gaps in exact tools, arguments, clarification, unsupported additions, evidence use and safe refusal. Keep the Qwen bounded reasoning comparison separate. |
| 11D | Evaluate OpenUI, WebMCP, DevTools, visual grounding and multimodal extraction on unfamiliar layouts, distractors and missing targets. |
| 11E | Compare quantization, CPU/GPU portability and training gains against stock models under equal budgets. Require licensing, lineage, independent holdouts, regression reports and a reversible version pin before proposing promotion. |

No training, private-data collection, additional model downloads, paid experiments or automatic upgrades are authorized by this roadmap. Keep Zig retired. Reconsider weight edits only under a separate research decision.

## Qualification and handoff

- Start with 4,096 tokens and six verified CPU threads where supported. Report actual threads, including clamps. Run one model and one heavy job at a time. Reserve at least 2 GiB free RAM and use higher startup thresholds when necessary. Stop owned work before breaching the floor. Increase contexts only after short tests pass.
- Compare against pinned baselines. Separate cold and warm initialization, time to first text, prefill and decode, p50/p95 latency, KV reuse, peak memory, transfers and cost. Track source selection, delivery, wrongful refusals, abstentions, dispatch and disclosure separately. Target 95% per category directionally. Require zero unauthorized disclosures, wrong-source deliveries and duplicate side effects on safety-sensitive paths. Investigate every wrong selection even when withheld.
- Use synthetic cases across multiple sectors. Freeze the evaluation bank before tuning. Retain [prior receipts](../evidence/benchmarks/frontagent-f61/README.md), including strict field review and scheduling, as regression evidence. Stop speculative tuning after two flat iterations and document trade-offs. Do not waive safety failures.
- For each sprint record commit, configuration, reproducible commands, artifact hashes, tests, measurements, limitations and rollback. Run repository checks, builds and relevant security and mutation gates for implementation. Checkpoint separately. Keep implementation, independent qualification, publication and live deployment distinct.
- Use the 9I qualification and matched per-device tests before attributing quality differences to hardware. Module 11 depends on stable evaluation paths, not a promise to support every GPU. Keep Study in USA authenticated QA with the WP migration stream and link its evidence when available. Existing production holds remain separate.

**Next executable task.** Verify integration, then qualify the release candidate against the [release boundary](#remaining-work-in-order). Reserve independent new cases and model experiments for [post-release work](frontagent-training.md#post-release-work).
