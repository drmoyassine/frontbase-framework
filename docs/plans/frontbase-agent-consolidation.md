# Frontbase agent consolidation plan

Updated 2026-12-13.

The current browser work adds [stock Nano, Mini and Vision](../guides/frontagent-browser.md) to the existing wllama harness. The Docker model remains Qwen3.5-0.8B. Keep [training and evaluation](frontagent-training.md) independent of the stock launch and downstream cutover.

This is Frontbase’s delivery plan for the agent control-plane handoff. The Studygram proposal and Agent Runtime handoff remain the downstream references. Frontbase owns the shared runtime and contract, and each consumer owns its editor and data. [Decisions](../history/DECISIONS.md)

## Where we are

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| A · Contract handoff | Delivered by Agent Runtime | Frontbase adopted the headless code, definition contract and acceptance suite. Consumer cutover is tracked under Phase C. |
| B1 · Package | Published | `@drmoyassine/frontbase@0.1.0` contains the headless agent and LiteParse subpaths. A clean install from npm passed all 33 package acceptance checks on Node 22. |
| B2 · Editor and revisions | Merged and deployed | Workspace and visitor definitions support drafts, publication and rollback. The VPS smoke test exercised publication and rollback with a real workspace tool. |
| B3 · Runtime integration | Merged and deployed on Study in USA and the VPS | PR #39 merged as `fc4950ef`. Study in USA streamed from browser wllama. The VPS streamed from Docker Qwen, executed `engine_status` under a published profile and restored the original settings. Live Cloudflare Workers AI also passed in an isolated Frontbase workspace. The live Studygram-to-Frontbase handoff passed in isolated staging. |
| B4 · Portable runtimes and media | Merged and deployed on Study in USA and the VPS | PR #40 merged as `2d794745`. The 0.2.0 tarball passed 33 acceptance checks and npm staging validation. npm still lists 0.2.0 as staged after the reported approval. The clean public-registry install is pending. The VPS preview verified streamed text, native Qwen vision, a published tool grant and rollback. Zig remains experimental. |
| Per-agent loop settings | Deployed with B4 | Published profiles control tool mode, tool calls per turn and deadlines. The existing draft, publication and rollback workflow carries these settings. Older profiles use runtime defaults. |

[Release audit](../history/PUBLIC-RELEASE-AUDIT.md) · [Distribution guide](../../packages/frontbase/README.md) · [Shared harness PR](https://github.com/drmoyassine/frontbase-framework/pull/39)

## Next in Frontbase

1. **Finish npm publication.** Approve the staged 0.2.0 package in npm, then compare the published digest with the verified tarball and run a clean unauthenticated registry install. [B4 release](https://github.com/drmoyassine/frontbase-framework/pull/40) · [GitHub contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/48485655392)
2. **Per-agent loop settings verified.** Two profiles used separate tool limits. The deadline cancelled an in-flight browser provider request. Draft isolation, publication, rollback, a permitted tool call and a denied write were verified. [Workspace harness](../../packages/agent/src/workspace-turn.ts#L15) · [Loop contract](../../packages/agent/src/control-plane/types.ts#L196)
3. **Live connected provider verified in isolation.** An isolated Frontbase workspace used the existing Cloudflare account and live GLM-4.7-Flash inference. It streamed three visible updates, executed one authorized pages_list call across two model passes and rejected an ungranted write. The pages and published profile were disposable fixtures.
4. **Cross-app handoff passed in live isolated staging.** The unmodified Studygram Edge Function and fresh Supabase database saved and served two revisions. Frontbase read them over HTTPS and streamed the updated Qwen workspace reply. Browser visitor reload received only the public binding, and the Docker visitor path streamed using that binding. A real HTTP 503 exercised the encrypted last-good copy. Read-only, tenant isolation, binding removal and revocation checks passed. [Phase B PR](https://github.com/drmoyassine/frontbase-framework/pull/41)

The Studygram cutover follows the live provider and cross-app acceptance checks.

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
