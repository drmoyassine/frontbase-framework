# Frontbase agent consolidation plan

Updated 2026-12-14.

The current browser work adds [stock Nano, Mini and Vision](../guides/frontagent-browser.md) to the existing wllama harness. The Docker model remains Qwen3.5-0.8B. Keep [training and evaluation](frontagent-training.md) independent of the stock launch and downstream cutover.

This is Frontbase’s delivery plan for the agent control-plane handoff. The Studygram proposal and Agent Runtime handoff remain the downstream references. Frontbase owns the shared runtime and contract, and each consumer owns its editor and data. [Decisions](../history/DECISIONS.md)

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
| Workspace Agent | [Prompt, Loop and Settings](../guides/self-host-docker.md), editable Guardrails, skills, revision controls and draft testing. English MiniLM is on by default for Nano, Mini and Vision. The local update extends the default to browser Qwen. It offers up to three authorized tools scoring at least 0.45. | The [93-turn comparison](../evidence/frontagent-catalog-policies.md) had 0/36 unwanted tool turns, 20/21 exact reads and 29/36 useful conversational replies. Nano declined one health check. Qwen retains its own policy. |
| Connected and disconnected operation | [PR #62](https://github.com/drmoyassine/frontbase-framework/pull/62) added automatic saving, worker-based PGlite storage, search and sync. [Both hosted sites](../evidence/frontagent-offline.md#hosted-rollout) passed offline guest Nano chat, notes, personal app records and duplicate submission tests. | Live administrator notes synced online. Disconnected private builder saves and recovery passed locally. The VPS homepage reopened offline. All four sampled Study in USA live layouts were excluded. |

## Next in Frontbase

Recommended order for the next Developer Preview. The package check blocks distribution. Hosted testing can proceed independently.

| Priority | Open task | Acceptance criteria |
| --- | --- | --- |
| 1 | Restore the package checks | Inspect the packed backend file list. [Main at e8e9045c](https://github.com/drmoyassine/frontbase-framework/actions/runs/49295252030) exceeded the limits by 135,494 packed bytes and 887,735 unpacked bytes. Remove avoidable content or review any necessary budget change. Rerun the full contracts workflow, including the skipped checks. |
| 2 | Prove disconnected builder work on both hosts | In a disposable workspace, prepare and unlock offline after closing the browser, edit an existing page and create a new draft. Reconnect, verify private visibility with an independent read, test conflicting edits and revoked access, and confirm nothing was published. |
| 3 | Prove account sync and recovery | Exercise a real signed-in app user on two devices. Check offline edits, dropped acknowledgements, conflict resolution, logout, account switching and isolation from guest records. Record the actual database adapter and verify PostgreSQL explicitly. Test pending changes through a service worker update, low disk space and browser eviction. |
| 4 | Extend coverage for public pages and application data | Define a safe offline rendering path for approved public live layouts. Keep personalized and private responses excluded. Connect selected forms and data sources to permission-checked adapters. Verify one delivery per submission ID, retries, denied writes, visible failure states and a documented retention and erasure policy. |
| 5 | Qualify the next npm release | Add the [replication](../../packages/frontagent/test/offline-replication.mjs), [offline page](../../scripts/test-frontagent-offline.mjs) and [app sync](../../scripts/test-frontagent-offline-app.mjs) checks to CI. Test serially on constrained hardware, including browser Qwen and Mini/Vision offline recovery. Record mobile and Vercel coverage separately. Verify all 11 clean installs and generated starters before promoting an approved version. |

### Next agent features

1. **Use search results during a turn.** [Workspace search](../../packages/console/src/components/agent/WorkspaceHistory.tsx) already finds tools, skills, components, pages and notes. Reuse its authorized catalog to retrieve just the relevant context, preserve a stable prompt prefix and fall back to clarification on ambiguous requests. Measure first-token time, prefix reuse, exact calls and unwanted calls against the 93-turn baseline at 4K and six threads.
2. **Manage context and reasoning budgets.** Test compact workspace preferences, relevant memories, a rolling summary and recent messages against full history. Reserve space for answers and tool results before compacting. Preserve exact resource IDs and make older turns searchable. Compare direct replies, clarification and bounded reasoning only on models that support them.
3. **Add saved views and OpenUI.** Retrieve an approved view first. For generated views, validate components, props and query IDs, preserve local edits during streaming and bind larger results to live queries. Verify offline reopening and authorization on reconnect.
4. **Make the loop editable.** Extend the [current loop controls](../../packages/console/src/components/agent/WorkspaceLoopEditor.tsx) with an optional React Flow graph backed by the same published profile. Validate branches and execution limits, show timings and token counts, and keep the simple editor usable. Verify equivalent runs and rollback.
5. **Extend execution safely.** Test scoped WebMCP and DevTools actions against actual page outcomes. Add resumable server runs, cancellation, explicit fallback and browser-to-server handoff before delegation, scheduling and autonomous management. Keep local-only operation available without sending data to a server.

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
