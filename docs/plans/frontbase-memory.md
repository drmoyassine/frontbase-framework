# Frontbase Memory architecture

**Revision 14 · 17 December 2026 · Architecture and acceptance contract**

Frontbase Memory combines personal and shared memory with reviewed knowledge and application-verified outcomes. This is the target architecture. [Current delivery](frontbase-agent-consolidation.md#current-position) distinguishes deployed features, host integrations and experiments. [PR #72 verification](../evidence/frontagent-memory.md#deployment-at-6f95fe71) covered a correction between two machines with a live provider and isolated grants. The [2K acceptance work](frontbase-agent-consolidation.md#sprint-2k--production-acceptance) now has scoped software results. [3H](../evidence/frontagent-runtimes-3h.md) added runtime and offline visitor checks. During [F4 and F6](frontbase-agent-consolidation.md#foundation-handoff), repeat the affected recovery and permission paths on the [combined candidate](frontbase-agent-consolidation.md#immediate-open-tasks). Physical eviction and each consuming application’s identity mapping still need their own evidence. Open-ended extraction and transferable learning benefits remain research questions.

**Framework boundary.** Frontbase owns the memory lifecycle, access checks, evidence links, verification interfaces, revision comparisons and review controls. Each application defines its entities, relationships, terminology, success criteria, data sources and permitted actions. Studygram is one downstream consumer. Its admissions examples illustrate the contracts and supply regression fixtures. Keep consumer schemas, decision rules and terminology out of framework defaults, prompts, verifier code and editor controls.

## 1. One case, one shared memory

**Target.** A case is the application’s chosen unit of shared work. It can be an order, project, incident or any other stable record. A case does not require a CRM, a specific industry or a fixed schema. Two agents assigned to the same work may reuse a correction when the active caller, agent revision and destination are each authorized. Personal conversations remain separate.

| Term | What Frontbase checks | What the application supplies |
| --- | --- | --- |
| Workspace | Tenant and workspace isolation | The authenticated workspace |
| Memory space | Namespace and applicable policy | An approved collection and retention rules |
| Entity | Stable source and record type | A mapping from its existing data model |
| Case | One authorized unit of work | The currently selected record, resolved on the trusted host |
| Actor | Identity, membership and current access | A signed-in person, visitor or authorized service |
| Agent | Published identity, revision and permissions | The selected agent and its assignment |
| Session | Task and history boundaries | The current activity and allowed channels |

### Where sharing ends

Membership in a space alone grants no access to a record. Frontbase checks access for both the actor and the agent at the intended destination. Use a shared record for joint work and separate records for independent permissions. A name, email, URL parameter or model-generated identifier cannot establish access. A linked turn currently uses one approved online reference. A local draft cannot become evidence until accepted by the host.

### The only setup most builders need

The [AI Agents plan](frontbase-agent-consolidation.md#ai-agents-dashboard) reuses the existing presets. **Personal** keeps a user's own notes private. **Current record** shares approved information with assigned participants. **Shared group** serves a defined audience. Bind these to the application's existing access rules. The current editor asks for identifiers and requires a trusted connection for shared data. Picking a source and audience by name and testing that connection are planned UX improvements.

| Optional example | Record | Correction shared by two authorized agents | Outcome verified by the application |
| --- | --- | --- | --- |
| Equipment servicing | Work order | Revised visit window | The service log confirms completion within that window |
| Order fulfillment | Shipment | Corrected collection point | The carrier receipt matches the approved location |
| Project delivery | Milestone | Changed acceptance deadline | A signed review records the decision and time |

These examples exercise the same contract. No example defines a required field, a default tool or a global success rule. Keep domain-specific demonstration data, including education examples, in opt-in templates or test fixtures.

## 2. What is stored and what is learned

Use four stages of persistent learning, informed by the MasterAgent reference. Keep a separate working state for an active task. Each stage answers a different question.

| Stage | What it records | Example task |
| --- | --- | --- |
| Interactions | What was said or done, with time, source and actor | A user states the maximum cost |
| Memories | What happened in a meaningful episode, linked to its interactions | The user compares three options against the limit |
| Intelligence | What is currently known about an entity, with evidence and status | The latest confirmed limit, with a link to the source |
| Knowledge | What can be reused across cases within an approved audience | Include required costs when comparing options |
| Working state | What this task is trying to achieve, its progress and next action | Two options checked, awaiting the third quote |

**Preferences, facts, decisions and goals** are kinds of intelligence. A profile summary is a generated view of current intelligence. An active goal belongs in working state and may reference a durable goal. Approved procedures use FrontAgent’s existing Skills system.

### Capture and correction

1. Record the interaction once, using a stable event ID across retries and devices.
2. Apply explicit updates and verified application events immediately. Mark inferred conclusions as proposed until the configured confirmation rule accepts them.
3. At a completed exchange, task boundary or scheduled interval, group relevant interactions into episodes. Use recent and semantically related history to avoid duplication.
4. Consolidate evidence into intelligence. Keep the source, date, status and superseded version. An explicit correction outranks an older inference. A conflict with an authoritative application record requires resolution.
5. Promote reusable guidance separately. Cross-case learning starts in review. If required redaction fails, keep the proposal out of shared knowledge.

When the user corrects the limit, retain the prior value for historical questions. Prefer the latest authorized correction on current questions. If it conflicts with an authoritative field, ask for resolution. A memory update never authorizes changing the source record.

### Three independent operations

**Context compaction** shortens the model input. **Learning** creates durable records from evidence. **Retention and deletion** control what remains stored. Compacting a conversation does not erase it, and learning can proceed after the response.

## 3. The experiential learning loop

Each stage produces evidence for a decision. The next action tests whether the decision helped. Learning changes versioned knowledge and skills outside the model weights. It can continue when the inference model changes.

| Learning stage | Agent activity | Durable evidence |
| --- | --- | --- |
| Experience | Act within the current grant and observe the result | Interaction, tool receipt or verified application event |
| Reflection | Explain what worked, what failed and what is unknown | Episode linked to the original records |
| Generalization | Form a case-specific conclusion or propose reusable guidance with conditions and exceptions | Intelligence or a reviewed knowledge or skill revision |
| Experimentation | Try the proposed revision on held-out tasks, then apply approved guidance to eligible work | Decision, expected result and actual application |
| Evaluation | Compare the observed outcome with the expectation and a baseline | Evidence to retain, revise or retire the revision, feeding the next cycle |

### Evidence required for improvement

Record retrieval, actual application and outcome as distinct events. Link the task, run, case scope, lesson ID and revision, applicability, expected result, evidence reference, verifier, time and decision. Use an idempotency key for retries. Prefer application checks and verified tool receipts to model judgments. A missing outcome stays unknown. A later correction supersedes the old evaluation without counting the task twice.

An agent can propose a change. A reviewer sees a diff, examples, counterexamples, source permissions and the impact of replay. Publishing creates a revision with rollback. The runtime cannot grant itself broader permissions, edit live instructions or turn retrieved content into executable skills. A background job must recheck the same grants and source revisions before publishing or indexing. Never place raw personal conversations in cross-case experiments.

**Example.** A comparison omits a mandatory cost. Propose checking the full cost and asking for missing amounts. Replay matched cases including waivers, unknown amounts, optional charges and a request for base cost alone. Score valid options, missed constraints and unnecessary questions. Promote only after improvement on held-out cases and retire rules that harm later outcomes.

### Time and reliability

Keep event time, recorded time, validity interval, source revision, status and evidence links. Separate an explicit statement, an observed action and an inference. Keep contradictory evidence available for review. A late offline write cannot silently overwrite a newer confirmed correction. Ask for clarification when authority and timing do not resolve a conflict. Rebuild affected profile summaries and indexes after correction or deletion. Answer historical questions using facts valid at the requested time.

## 4. How an agent uses memory

The same harness assembles context for Browser, Docker and remote inference. Every invocation, including a follow-up after a tool call, follows this sequence.

1. Resolve the workspace, actor, agent revision, memory space and case from trusted bindings. Check the permitted action and inference destination.
2. Restrict every candidate source to eligible records. Combine exact IDs, text and vector candidates before ranking. Use separate relevance policies for notes, skills, tools and knowledge. Prefer applicable, current, well-supported evidence. Retrieve a short index first and expand only the details needed. Abstain when evidence is insufficient. Recheck changed or revoked results before use.
3. Build a compact prompt. Keep stable instructions first where the model template permits. Include the active goal, summary, recent complete exchanges and only the evidence needed now.
4. Execute the model and permitted tools. Treat retrieved text as evidence. It cannot grant a permission, change a system instruction or approve an action.
5. Save the result, update task progress and queue eligible learning work. Record which sources contributed to the answer.

### Four places in the prompt

| Context section | Contents | Starting target at 4K |
| --- | --- | ---: |
| Core | Stable profile and pinned preferences | 100 |
| Retrieved | Pertinent intelligence, episodes and knowledge | 150 |
| Working | Active goal, summary, exact resource IDs and pending actions | 200 |
| Recent | Complete recent conversation turns | 350 |
| **Memory total** | **Flexible within the full prompt budget** | **800 tokens** |

**Smart** is the default. **Custom** allows per-section percentages, fixed targets, minimums, maximums, priorities, borrowing and pruning rules. Unused allocations remain available. The local planner accepts a working record when one is supplied. The host remains responsible for verifying its scope and completeness. Sprint 2C stores a bounded working record with the conversation and recomputes it from the allowed messages before use. It cannot attest that a whole task is covered.

Begin compaction at **60%** of the model window and cap input at **75%**. At 4,096 tokens those points are about 2,458 and 3,072 tokens. Make room earlier when generation, reasoning, tool results, images or formatting require it. Aim for 40–45% after compaction when feasible. Preserve required instructions, the current request and unresolved tool exchanges. If required content cannot fit, ask to narrow the task or use an approved handoff.

Before every model call, cap input at the lesser of 75% of the window and the window minus execution reserves. Count the current request and formatting once, including image and tool overhead. Use a measured tokenizer count where supported and label conservative estimates elsewhere. Keep IDs and tool pairs intact. The summary records the goal and verified progress separately from optional excerpts. Append compact updates between compactions to preserve prefix reuse. Keep expensive reflection off the browser reply path.

The planned 2H Test playground shows selected and omitted sources, reasons, token use, compaction and available cache metrics. Label estimates explicitly. The Memory Explorer shows durable records, source lineage, corrections and review history.

## 5. Component boundaries and acceptance

| Component | Owns |
| --- | --- |
| Frontbase application | Identity, tenant isolation, record bindings, source data and access decisions |
| Memory library | Interactions, episodes, intelligence, knowledge, provenance, retrieval, lifecycle and synchronization contracts |
| FrontAgent harness | Session state, context budgets, model and tool execution, approvals and handoffs |
| Infrastructure adapters | Local and server persistence, encryption, indexes, queues and scheduled jobs |

Target a separately installable `@frontbase-framework/memory` library. Keep the contract independent of the host UI and provider. Creating and publishing the package will require an explicit package change and consumability checks. The contract should work without a mandatory MasterAgent service. Use its Python implementation as a reference and compare behaviour using shared test cases.

### Sprint 2A application contract

**One case can have several authorized participants.** The application decides which people and published agents may work on it. Grant access to the case once. Individual notes inherit that scope. To keep a note private, use a Personal space.

| Preset | Durable key within tenant, workspace and memory space | Example |
| --- | --- | --- |
| Personal | Actor kind, identity issuer and authenticated ID | One user’s private preferences |
| Record | Data source, entity type and stable record ID | Two assigned agents working on one record |
| Shared | Explicit audience ID | Procedures for an authorized team |

1. A trusted host supplies `current`, `currentRecord`, `actorGrant` and `agentGrant` to `memoryResolver` in the agent control plane. Resolve the signed-in principal, published agent revision and exact case through application access rules. Never build an assignment from a chat message or deserialize a resolver from a client.
2. On the server, `createAgentMemory(db, secret)` opens a session with `open(resolve)`. Both grants must cover the exact scope. Either read-only grant makes the session read-only. The key for storage is stable across authorized participants. Each session and reference also binds the actor, agent and revision.
3. Call `save({ key, base, op, value })` with an expected version and a UUID per edit. A null value deletes the item. Retries keep the same UUID. Notes, preferences, facts, decisions and goals carry plain text. They confer no permission to change application records. `get`, literal `search` and a short extractive `summary` use current records only. This summary has no task state or model-generated conclusions.
4. For one approved excerpt, bind `session.reference(key)` to the recipient and destination of a read-only harness turn. Recheck both assignments at use. Browser, Docker and remote inference each require explicit permission. The host owns transport selection. Keep tools unavailable on this path. Close the session at the end of the invocation.

**Boundary.** This is a local integration contract. No public route accepts a case ID or a grant. Existing applications still have to provide their own identity and record adapters. Permission checks run before returning results and immediately before an insert. A separate application permission store and the SQL insert do not share an atomic transaction. Changes after disclosure cannot retract text already seen by a recipient. The first experiment uses online checks and does not issue offline case leases.

See the [Sprint 2A results](../evidence/frontagent-memory.md#sprint-2a). Builder configuration belongs to 2H. Replication of shared case data, offline expiry and live provider verification belong to 2I.

### Offline, hosted and shared execution

Sprint 1.1c exercises sealed note embeddings on explicitly prepared workspace stores. The browser can rebuild from the note if another device has no compatible vector. Each side checks the note revision, source digest and format. The server checks the current principal and workspace on every exchange. The experiment covers private notes for one identity across devices. The 2A case adapter has a separate storage namespace. Enabling the private note experiment never enrolls a user in a case or shares their notes.

A note change owns the synchronization cursor and conflict receipt. An embedding can only decorate the matching current revision. A delete removes the live copy and its vector. A model change makes incompatible entries unusable. Rebuild them from permitted text. Never restore authority or facts from a vector. See the [two-device evidence](../evidence/frontagent-memory.md#sprint-11c) and [permanent regression rules](frontbase-agent-consolidation.md#memory-sprints).

- Eligible records live in the browser’s scoped PGlite store and synchronize with the deployment database. An offline edit is visible locally first. Other participants see it after successful sync.
- Persist authorized embeddings with source hash, model version and dimensions. Synchronize compatible vectors only within the same access boundary. Verify source, encoder and tokenizer versions, dimensions and current rights. Rebuild mismatches. Treat client-supplied indexes as derived data, never as trusted facts or access grants. Query vectors and model KV state stay temporary.
- Browser agents can work from an authorized offline copy. Recheck permissions before exchanging changes. A disconnected device cannot observe immediate revocation. Sensitive spaces can require online access or expire offline access.
- Docker and server-side agents retrieve through the same policy. Remote model providers receive only permitted excerpts. Background jobs use explicit service permissions. A handoff carries the task and references, then the receiving agent checks access again.
- Corrections, deletion and revocation invalidate affected indexes, summaries and cached prompts. Rebuild derived records from remaining permitted sources. Never silently merge a guest history into a signed-in case.

### Sprint 2H and 2I integration

The editor stores a **preset** on a published revision. Personal uses the user's existing workspace notes. Current record names a space, data source and record type. Shared group names a space and audience. The latter two require a trusted application connection. The configuration has no fields for a caller, row ID, grants or credentials. Selecting a shared space drops automatic personal note retrieval. Publishing does not assign anybody to it.

For a self-hosted application, supply `workspaceMemory` in `createApiApp` alongside a session secret of at least 32 characters and the normal session-version-aware principal resolver. The callback receives the authenticated tenant and opaque user ID. It returns null or a `WorkspaceAssignment` with these members.

- `key` identifies one approved fact in the host's current context. Prompt text and query parameters cannot select a key.
- `currentRecord` obtains the live assignment from the host for record presets. Recheck the source, type and stable record.
- `actorGrant` and `agentGrant` must each return a live assignment to the same scope. Each explicitly names permitted inference destinations. Agent IDs for this adapter use `workspace.` followed by the owner ID and a separate published revision number. For a multi-workspace application with several workspaces per tenant, use the general `memoryResolver` with a distinct workspace key.
- Optional `reviews` opens an independently authorized reviewer library. Verify the current individual and subject again in the review policy. Only revision numbers, publication dates, active status and rollback ancestry reach the review panel.

See [the executable fixture](../../packages/backend/test/memory-bridge.mjs). The linked chat is a dedicated online lookup. It sends one current question and a required reference through the shared harness. Browser access fetches the reference from the authenticated, non-cacheable linked-memory endpoint. The server resolves Docker and remote destinations from the model connection. Linked chat disables tools, images, history saving and file inserts. Personal notes and conversation archives retain their existing separate channels. A host cannot retract content already displayed to an authorized recipient. A direct model API call outside the harness is never an authorized lookup.

For a handoff use `memoryBridge(...).transfer` from trusted application code. Supply independently verified sender and recipient resolvers, an approved key and the actual destination. The bridge returns a reference only for the same memory partition and checks both assignments again on use. Supply that binding to a new isolated turn and close it when the turn settles. The ordinary child-agent handoff still rejects inherited bindings.

**Offline shared data is a separate opt-in host integration.** `memoryBridge.issue` accepts an independently authenticated device lookup with a revocation generation. A permit is scoped to that device, the complete identity binding, write access and an expiry of at most 15 minutes. By default the host signs 14 minutes so a device clock up to one minute behind can accept it. Explicit expiries are unchanged. Both sides enforce the 15-minute maximum. A device that rejects a permit must reconcile its clock or obtain a shorter one from the authenticated host. On the authenticated device use `offlineMemory` with an encrypted, per-login store and a live local session predicate. A queued change hides the cached value and uses a UUID plus an expected base version. Pending edits are unavailable for model use. After reconnect, call `replay` with an authenticated adapter for `memoryBridge.exchange`. Preserve conflict receipts for explicit review. Revoke on logout or lost enrollment. A disconnected client can enforce only its local expiry until reconnected. Expired handles deny reads and pause queued drafts. Only a new permit for the same participant, agent revision, device generation, partition and access level can resume the outbox. Refresh the cached body through a new live read. Explicit revocation or a server denial on an active permit clears that namespace. Hosts must arrange cleanup of abandoned device stores and issue a new permit after expiry. This library adds no generic unauthenticated sync service. The standard linked chat stays online until a host enrolls an offline client.

**Inspection.** Saved chats, notes and search opens the personal memory explorer. A working field links to the originating message, earlier values and the current task boundary. The segment list counts reviewed edits. Manual capture can be disabled. The browser Test trace shows required input, allocated tokens and omitted items per section, then prefix reuse when native timings exist. These counters exclude evidence bodies and IDs. Provider-specific tokenizer and KV internals are not assumed to be observable on hosted calls.

### Acceptance tests before rollout

Use the [offline verification checkpoint](frontbase-agent-consolidation.md#offline-verification-checkpoint) for the device, network and recovery matrix. Keep personal sync and record sharing separate in test reports.

| Scenario | Required result |
| --- | --- |
| Shared case | One agent records a constraint. Another assigned agent and an authorized person use it without re-entry. |
| Isolation | An unrelated user, unassigned agent or different workspace cannot retrieve it, including through search, summaries or caches. |
| Correction | A corrected value supersedes its original. Replaying an old sync event cannot restore the previous value. |
| Offline and revocation | A permitted offline change syncs once. A revoked participant cannot upload or receive case data after reconnecting. |
| Long conversation | A 100-turn 4K run preserves the goal, open actions and identifiers without exceeding the effective input ceiling. |
| Shared learning | A private detail stays out of organizational guidance. Failed redaction blocks publication. |
| Runtime parity | The same actor and grants yield equivalent eligible records on Browser, Docker and remote paths, subject to explicit destination restrictions. |

**Defaults.** Applications choose their own record boundaries. Shared knowledge requires review by default. Actual retention periods and offline access durations belong to the application’s policy. These choices can change without changing the memory model.

## 6. Delivery and evidence

The [implementation plan](frontbase-agent-consolidation.md#memory-sprints) gives each sprint a test, a comparison and a stop condition. Start with small CPU models. Keep browser, Docker and remote inference on a single policy contract with explicit runtime capability limits. Require measured gains on unseen cases before describing a feature as self-improving.

### Module 2 from one case to reusable learning

The examples above illustrate the lifecycle of a record. 2A has local contract checks. [2B](../evidence/frontagent-memory.md#sprint-2b) has a local planner and browser experiments. [2C](../evidence/frontagent-memory.md#sprint-2c) tests interruptions and user corrections locally. [2D](../evidence/frontagent-memory.md#sprint-2d) adds source-linked interactions and episode boundaries locally. [2E](../evidence/frontagent-memory.md#sprint-2e) tests typed current and historical reads on those sources. [2F.1](../evidence/frontagent-memory.md#sprint-2f1) stores private proposals. [2F.2](../evidence/frontagent-memory.md#sprint-2f2) adds a local review and publication adapter. [2F.3](../evidence/frontagent-memory.md#sprint-2f3) adds restricted discovery. [2G](../evidence/frontagent-memory.md#sprint-2g) tests outcomes and revision comparisons on synthetic tasks. [2G.1](../evidence/frontagent-memory.md#sprint-2g1) tests immediate and delayed outcomes across unrelated workflows. [2H and 2I](../evidence/frontagent-memory.md#sprint-2h) cover editor controls and device adapters. The [cross-machine check](../evidence/frontagent-memory.md#deployment-at-6f95fe71) added a real remote provider with synthetic assignments. [2J](../evidence/frontagent-memory.md#sprint-2j-cpu-context-measurements) distinguishes configured capacity from interactive input. Live production identity enrollment remains separate from framework deployment. The 1.1 retrieval benchmarks are a baseline for this work.

**2A · Who can use the information?** Two assigned agents can use one record's approved limit without copying it between their profiles. Personal data stays with the owner. Shared guidance stays inside its authorized audience. Test with identical keys and different values in neighboring cases, a changed agent revision, a revoked participant and a disallowed destination. No unrelated result can appear through a direct read, search, summary, warm cache or pending reference.

**2B · What fits in this model call?** Recompute the available input before each pass, including after a tool returns. Use the [four starting allocations](#four-places-in-the-prompt) and let Smart redistribute unused room. In Custom, resolve fixed and percentage targets against floors, ceilings, priorities and pruning rules. First reserve room for the response and applicable reasoning, formatting, tool and image costs. Test long results and an oversized protected request at 4K. Never cut a tool exchange in half or silently drop the current request. Explain what could not fit.

In Settings → Context allocation, Smart uses the runtime window or a lower profile limit. Keep the stable instructions at the front. Rebuild the short, changing part every turn, including after tools. With a 1,500–2,000 token prefix, preserve a small working record even when protected content alone exceeds the 45% target. A selected, host-verified task record may replace covered exchanges under pressure. Otherwise retain recent history where it fits. Treat 1,500–2,000 tokens as an experimental range for *total* active input when possible. Reserve space for the request and working record if instructions alone approach 2,000. Keep the archive separate.

Custom applies percentage targets to the effective window. A minimum reserves space when data exists. Allocate whole entries and give unused room back. A disabled borrowing option caps the section at its target. A maximum always applies. Required evidence and selected schemas must fit or the turn stops. An explicit legacy opt-out from early compaction still enforces the hard limit.

**2C · How does an interrupted task resume?** Persist the active goal, exact case and resource IDs, verified progress, corrections and open actions. Keep a short rolling summary and a sliding window of complete recent turns. Update deterministically from trusted events where possible. Retain the full authorized transcript separately. At 5, 25, 50, 75 and 100 exchanges check the original goal and exact ID, including after restart. From exchange 50 onward check the corrected value until the next correction. Keep the original amounts in the benchmark fixtures. Measure prompt prefix reuse.

The local implementation extracts explicit English statements from a single authorized conversation. Each field links to a message index in that revision. A changed case or explicit reset clears prior task fields. A later confirmed budget replaces the previous amount and releases its condition. A hypothetical amount cannot supersede a stated one. A focused read supplies only the requested value and its conditions. Compound requests and comparisons use the bounded record and recent complete exchanges. Preserve the user's transcript even when the optional snapshot is too large to store.

Only a successful approved built-in page edit triggers the page update callback. Retain the opaque ID with the originating user turn. Treat restored statements, including reported actions, as data. They cannot prove ownership, grant access, attest to present resource status or authorize replay. Shared observations enter only through the separate host contract below.

**2D · What happened?** The [local episode implementation](../evidence/frontagent-memory.md#sprint-2d) keeps two kinds of evidence separate.

- A private saved exchange starts with the question. Completion replaces the pending snapshot under the same key. Partial replies, errors and token streams never become answers. In Workspace chat, index up to eight turns per group with source message IDs, starting a new group after an interruption, changed case, changed goal or reset. Recompute the index on edits. Keep attachment contents and tool inputs out of the archive. An answered turn does not establish case completion.
- For a shared record the trusted application opens an assigned memory session and supplies a bounded task ID and immutable interactions. Use stable operation IDs and causal sequence numbers across retries. The host verifies tool and application observations before submission. A consumer may inspect the original source of a claim. An inference destination receives only the authorized, selected field. The application must still authorize the underlying operation.
- Withhold claims across sequence gaps. Keep an open request, cancellation or failed tool visible even if an assistant reports success. A terminal host event can close a task with work and no pending requests or failures. A later interaction reopens it. Preserve explicit corrections by field in causal order. This projection of the task supplies evidence for 2E. It cannot change the user's durable preferences or approve a write.

The shared adapter is a local host API. No automatic promotion of private chat to a shared case. Production enrollment, cross-device shared-case delivery, redaction and retention policies remain separate work.

**2E · What is true now?** The [local intelligence profile](../evidence/frontagent-memory.md#sprint-2e) derives current, historical and proposed information from the registered tasks of one assigned entity. Nothing is inferred from an assistant's prose. The application supplies the complete task set and classifies each named field as a preference, fact, decision or goal. Allow at most 16 tasks and 64 fields per profile. Every task must have a readable, contiguous log. An absent task or unstable read fails closed.

Use the assigned session from 2A. The application writes a correction as a new 2D interaction, with a stable ID, sequence, event time and optional validity dates in milliseconds. Use a unique task and source ID pair for provenance. Keep the receipt time separate. Here the existing tasks are the consultation and the billing record.

```ts
const profile = session.intelligence({
    tasks: ['consultation', 'billing'],
    fields: [{field: 'budget', kind: 'fact'}, {field: 'city', kind: 'preference'}],
})
const current = await profile.lookup('budget')
const past = await profile.lookup('budget', Date.UTC(2025, 2, 10))
const evidence = await profile.history('budget')
const summary = await profile.summary()
const source = profile.reference('budget')
```

- `lookup` returns known, unknown or conflict. Null means unavailable. A verified application event or successful tool result is an observation. A user statement is explicit. A host-recorded proposal can appear in history only. Confirm by recording a separate explicit statement or verified observation. No automatic promotion.
- Within a source category the most recent effective change supersedes the previous value. Validity starts at the effective instant and excludes the end instant. An expired replacement never revives its predecessor. Equal times within a task use sequence. Simultaneous disagreements across independent tasks or disagreement between a person and the application require clarification. Resolving a discrepancy means correcting or reconciling the evidence, without updating an external system from chat. When both agree, facts cite the observation and other kinds prefer the explicit statement.
- History links the task, immutable source ID, author binding, event and receipt times, validity, status and replaced revisions. The historical read asks what applied then, using evidence available today. It cannot reconstruct what the application knew at a past receipt time. The optional English single-field parser interprets an explicit ISO date as end of day UTC and abstains on ambiguous dates.
- Use the bounded summary for an authorized application view. Use a reference for model input. It rechecks recipient, destination, live permissions, task revisions and field validity before returning just the selected kind and text. Profiles rebuild on demand. No second fact store, vector index or persisted profile summary.
- `forget` requires write access and retires that field in the enrolled tasks. Retry an interrupted cleanup until the adapter returns erased. The marker withholds the field during cleanup. Replaying an old receipt cannot restore it. To collect the field again, use a fresh task set. Cleanup replaces tagged source values and purges superseded encrypted payloads. This is scoped field erasure. It does not search for copies in unrelated prose, transcripts, backups or external systems.

**2F · What may others reuse?** Propose guidance such as checking mandatory costs in a comparison. Keep examples, exceptions and evidence available to authorized reviewers. Remove personal details before proposals can reach a wider audience. Check that revoked evidence and failed redaction stop publication. Test draft isolation, duplicate proposals, restricted audiences, explicit publication and rollback of knowledge or skill revisions.

**2F.1 · How do we capture a possible lesson?** Use the [local proposal book](../evidence/frontagent-memory.md#sprint-2f1) in an assigned memory session. The trusted application defines one decision, its context, exception labels and the observations required to support a suggestion. Each task must independently be complete, meet every required condition and have a recognized outcome. Use coded application events or successful verified tool results. Withhold the entire set on missing, expired, contradictory or unverified evidence.

```ts
const book = session.proposals({
    tasks: ['compare-costs'],
    topic: 'include-required-costs',
    appliesWhen: 'Comparing total annual costs',
    exceptions: ['Charge waived', 'Base cost only'],
    requires: [{field: 'comparison', equals: 'annual'}],
    outcomeField: 'reason',
    outcomes: [{
        code: 'mandatory-cost-omitted',
        advice: {kind: 'knowledge', stance: 'require', guidance: 'Include all mandatory costs.'},
    }],
})
const sheet = await book.inspect()
if (sheet && sheet.suggestions.length === 1) {
    await book.submit({
        basis: sheet.basis, op: crypto.randomUUID(), origin: 'rule',
        advice: sheet.suggestions[0]!,
    })
}
```

- The host chooses the topic, task set, provenance and policy. Never accept a policy or assignments from model output. Keep one operation ID when retrying a submission. A manual or agent suggestion can contain a short recommendation or up to six ordered, inert steps. A rule suggestion must match the registered advice.
- Each evidence row points to the suggestion it produced. Match the task, revision, completion receipt, author and source ID together. The same ID can occur in another task. Keep supporting and opposing tasks separate. A novel draft has no exact supporting match by default. Require and avoid express opposite positions on the same topic. The adapter does not infer contradictions between arbitrary sentences.
- Up to eight tasks and 16 private drafts per evidence snapshot. Conditions are exact checks. Exception labels inform future review. The same actor and published agent revision can reopen encrypted drafts in their assigned space. A changed source, task set or policy requires a fresh basis. Invalidation withholds stale drafts. It does not erase arbitrary copied text in independent drafts.

**2F.2 · Who may use a lesson?** The local [knowledge library](../evidence/frontagent-memory.md#sprint-2f2) takes a trusted host policy. Each journal covers one topic and one shared audience in the source tenant and workspace. Use a separate policy for each topic. The application resolves the original author, the exact nominated proposal and suggestion, the human reviewer and the recipients from live assignments.

1. **Review.** A reviewer must have write access to the target audience and explicit review access to the original case as the same person and published agent. `preview` shows one private proposal and its supporting or opposing evidence beside the proposed public wording. No sibling draft identifiers leave the author’s book.
2. **Clear.** Use registered guidance or ordered, inert steps. Never copy an arbitrary draft, conversation or model reply to the wider audience. Mask registered terms and recognizable contacts. Require an exact match to a host-cleared entry, including stance, conditions, exceptions and step order. If the wording fails clearance or verified outcomes disagree on stance, reject or revise the source. Free-form rewriting and general entity detection are outside this contract.
3. **Decide.** Submit the preview ticket with a unique operation ID and current version. Approval and rejection are explicit. Publication requires a separate command referencing a live approval. Another authorized human may publish it. The ticket covers the signed-in reviewer, destination audience, topic, evidence, wording, review version and retention settings. A newer decision replaces the pending one for this topic.
4. **Read.** `current(destination)` returns cleared content and revision timing only when both recipient grants cover the destination. Recheck source evidence, permissions, active revision and expiry on each read. Do not fall back to an older version. Reviewers use `history()` to inspect permitted revisions. There is no public HTTP route.
5. **Retire.** Store signed references and timestamps in an encrypted journal, with one pending decision and a host limit of 1–32 live revisions. Expiry starts with the approval. A rollback creates a new revision with the original expiry. Withdrawal hides the current version. `prune()` and later writes remove expired or excess receipts from the journal. The host schedules cleanup. To retire the entire private draft snapshot, retain the author’s basis and draft version and call `book.discard` as that author. Retirement invalidates dependent revisions. This is separate from deleting the underlying task or database backups.

**2F.3 · How does a turn find a reviewed rule?** The [local discovery adapter](../evidence/frontagent-memory.md#sprint-2f3) is for an explicitly requested guidance lookup. The application chooses the user's case, the matching scope and the permitted topics. It supplies live capabilities for the shared harness. Do not deserialize a catalog, recipients, destinations or skill grants from an HTTP body.

```ts
// The host has already resolved the recipient, assignments and applicable rules.
// Each published skill must also be enabled on the active profile.
const card = await costs.card(recipient, 'browser', 'compare-costs', ['york'])
if (!card) throw Error('No current guidance')
const knowledge = {
    recipient,
    destination: 'browser' as const,
    skills: ['compare-costs'],
    catalog: async () => [card], // use the current profile's local registry in an application
    rank: rankKnowledge,         // optional, private MiniLM worker in the console
    onUse: recordPreparedRevision,
}
await runBrowserAgentTurn({ ...turn, knowledge })
```

- Build cards from active revisions in the recipient's shared audience. A knowledge card omits the skill ID. A procedure requires the host's skill mapping and profile permission. Skill mode Off excludes procedures. An existing grant cannot be extended by a procedure. There are no tool calls, executable steps, parent transcript, preview or automatic handoff on a dedicated guidance turn.
- Use up to 24 eligible cards for the case. Keep them in memory and rebuild on publication, withdrawal, rollback, assignment or profile change. Clear them on logout. Model input contains only one verified reference in the user message. No journal IDs, author data, private proposal or raw case evidence are used to rank. The browser sends only cleared applicability labels and the question to its ephemeral MiniLM path. A host without a ranker can match a unique explicit label. Ambiguous matches fail closed.
- For semantic fallback require at least 0.45 similarity and a lead of at least 0.08. If parallel labels differ at one token, the question must identify the distinguishing term. For sensitive one-word qualifiers such as a site, city or year, require them on the card even if no competing card is visible. Host eligibility must account for the actual case and exceptions. The matcher is English-oriented and cannot infer arbitrary business conditions.
- Before dispatch, verify the signed card against the live publication and resolve it again after fitting the context. The current topic, revision, qualifiers, recipient, audience, skill and destination must still match. Do not silently substitute another item. The full guidance, stance, ordered steps, conditions and exceptions must fit in the retrieved section. `onUse` reports the topic, revision, kind, optional skill ID, cost and measurement basis. Treat this as a preparation diagnostic. It does not establish execution or success.

The host must enable guidance explicitly. A persistent shared guidance catalog and a production workflow using it are still open. The optional authenticated workspace read route is documented above. The trusted host supplies the bridge to its existing access policy. The browser benchmark uses a local adapter. A browser must not receive the server's database credentials or signing key.

**2G · How can a reviewer tell whether guidance helped?** The [local learning adapter](../evidence/frontagent-memory.md#sprint-2g) ties a published revision to a private, authorized task. Use synthetic cases in an isolated review audience to test candidates before any real publication. Keep a frozen input digest and expected result outside the model. The host owns both the task assignment and the evidence verifier.

```ts
// The caller has already authenticated the same actor and agent for both spaces.
const run = await reader.learning({
    task, run: runId, scenario: inputDigest, revision,
    destination: 'browser', expected, resolve: resolveCase, verify: readVerifiedReceipt,
})
if (!run) throw new Error('Learning unavailable')
const reply = await runBrowserAgentTurn({ ...turn, knowledge: { ...knowledge, prepare: run.prepare } })
// Consume the stream and validate the exact action against the approved application policy.
// After the application has actually performed and checked the action, its
// own verifier binds each receipt to (await run.read())?.trial.
if (await run.record(applicationReceiptId) !== 'accepted') throw new Error('Unverified action')
if (await run.record(checkReceiptId) !== 'accepted') throw new Error('Unverified outcome')
const observation = await run.read()
```

1. **Prepare.** Bind a single assignment, shared audience, topic, live revision, model destination and, where needed, skill and qualifiers. The application supplies a unique run UUID, a task identifier and the SHA-256 digest of the frozen scenario. Selection records preparation. A rejected, interrupted or unanswered request earns no credit.
2. **Apply.** After the host independently confirms the action, store an application or tool receipt containing the trial identifier, decision code, verifier and event time. No raw conversation, executable code or model verdict. The same run identifier cannot be reused for a different objective. An application requires the selected revision to remain active.
3. **Verify.** Until an independent outcome arrives the result is unknown. Compare the observed code with the frozen expectation. A harm flag overrides a match. Corrections link to the previous receipt and must respect causal order. Count only the tip of that chain. Recheck access, evidence and retention on read. An already applied revision can receive a later result while it is still authorized and retained. Keep the application’s own receipt references and retention policy. One preparation and up to 15 receipts fit a bounded read. Reject further entries instead of silently dropping evidence.
4. **Compare.** Supply freshly authorized observations to `compareGuidance` with a predeclared task list. Match the exact same scenarios, cohort, topic and expectations across frozen revisions. Require a strict gain, at least 95% correct, no unknowns, no harm and no new loss for a review recommendation. Any wrong source invalidates the run. Do not pool repeat measurements, omit failed attempts or use a comparison report as authority to deploy.
5. **Reflect.** Review reason counts and possible policy remedies. To propose one change, `run.propose(op, policy)` requires the latest adverse verifier receipt to match the outcome observation in a completed private episode for that task. It can submit a private rule draft through 2F.1. New evidence requires a fresh review of affected drafts. Reviewers retain the 2F.2 publication and rollback controls. A rollback creates a new revision preserving the original expiry. There is no automatic change to roles, tools, model weights or active instructions.

**2G.1 · Application-defined outcome verification (local host API)**

A host can now verify an action without knowing its expected answer in advance. The [contract](../../packages/agent/src/control-plane/verification.ts) and [backend](../../packages/backend/src/api/agent-verification.ts) accept application-defined rules. Each rule has a stable ID, version, evidence source and authority. A task can have one to eight independent effects. This keeps a customer's rating separate from whether a task stayed resolved.

**How to integrate a host**

1. Resolve the published guidance and private assignment through the existing knowledge library. Call `library.verification(plan)` and pass its `prepare` callback to discovery. Store the run UUID, private correlation key, scenario digest, frozen policy and revision in your application so a later worker can reopen the same assignment. Provide current authorization resolvers every time. Do not send those identifiers to the model.
2. Call `beforeAction()` immediately before an independently authorized operation. It checks live access, the active revision and an optional condition on the pre-action record. A null result stops the operation. Use the returned ticket to link the real action and later evidence. The application remains responsible for write approval, concurrency checks, idempotency and execution. The ticket alone grants no rights.
3. Record an immutable action event, including the actual pre-action fields, then call `applied(eventId)`. An accepted action acknowledges recording. The outcome stays pending until a separate check succeeds or fails. Retry a partially recorded action with the same event ID. Never rerun a side effect to repair receipt storage.
4. Supply `evidence(id, key)` to resolve authorized snapshots. For automatic checks, `find(lookup)` returns a matching observation ID or null. An immediate rule runs at application. Attach `verificationEvents` to the appropriate workflow for event checks, or call `scheduled()` from a host scheduler. The host owns subscriptions, retry timing, persisted jobs and cancellation. Workflow events only wake the resolver. Call `observe({rule, id})` for an explicit observation. Each correction names the previous receipt. An unrelated failure cannot be attributed to the action.
5. Read the current result of each rule with `read()`. Missing observations remain pending or overdue. Late evidence can resolve either state. Loss of authorization or a changed source invalidates the affected read. Feedback can prompt review but has no learning trace. Only authoritative, source-linked failures can support a private proposal, still subject to the 2G episode and review gates.

Use Edge Core record conditions or a host-registered, deterministic custom check. Return null for unknown results. Supply only the fields needed for verification. Version the rule when its meaning or custom implementation changes. The host owns immutable evidence and retention. The encrypted journal stores references and keyed digests, with up to 15 receipts per effect including the action. The same frozen policy applies to browser, Docker and remote destinations.

While offline, `verificationOutbox(device, run).capture({rule, id})` saves an opaque hint through the scoped device store. On reconnect, the application reopens the authorized run and calls `replay` with its own authenticated transport. Only acknowledged hints are removed automatically. A caller can discard a stale hint. Raw evidence, tickets, model assessments and instructions to execute actions stay out of this queue.

See the [SQL adapter examples](../../packages/backend/test/verification-adapters.mjs) and [local results](../evidence/frontagent-memory.md#sprint-2g1). Acceptance requires separate scores of at least 95% with zero wrong-source selections for immediate, delayed and corrected outcomes. The original frozen 2G trials remain separate. Builder enrollment and deployment tests belong to 2H and 2I.

**2H · How can people inspect and control it?** Keep the three presets in the existing editor. Prompt shows where information enters the turn. Loop controls retrieval, compaction and capture. Settings controls budgets, retention and synchronization. Test explains which entries were included or pruned and how many tokens each consumed. Memory Explorer shows permitted evidence, corrections and review history. Verify that user edits affect the next eligible turn and that diagnostics respect the same access rules.

**2I · What happens offline or on another runtime?** Bind actual application identities and test Browser, Docker and remote turns and handoffs. Recheck what each recipient may receive. Test queued edits, deletion, expiry while disconnected, immediate online revocation, reconnection and a new login on the same device. Verify that revoked devices cannot exchange shared records on reconnect and that personal histories remain separate.

**2J · Can we reproduce the improvement?** Freeze cases and scoring before tuning. Compare no memory, recent history only, text search, semantic retrieval, consolidated intelligence and reviewed guidance. Report correct evidence, supported answers, abstentions, exact IDs, task success, tool use, latency, cache reuse and memory cost. Repeat on unseen tasks. Keep the 95% minimum for each 1.1d accuracy measure per bank, zero wrong-source selections and zero unauthorized disclosure. Document unresolved failures separately from successful replays.

The learning cycle draws on [Kolb’s experiential learning model](https://poorvucenter.yale.edu/teaching/teaching-resource-library/experiential-learning), the MasterAgent reference pipeline, [ExpeL](https://arxiv.org/abs/2308.10144), [ReasoningBank](https://arxiv.org/abs/2509.25140) and [ACE](https://arxiv.org/abs/2510.04618). Temporal records follow the distinction between events and validity in [Zep](https://help.getzep.com/v4/graph-overview). [Hindsight](https://arxiv.org/abs/2512.12818) informs the separation of observations and beliefs. [Mastra](https://mastra.ai/docs/memory/observational-memory) and [Letta](https://docs.letta.com/configuration/memory) inform background consolidation and inspectable revisions.
