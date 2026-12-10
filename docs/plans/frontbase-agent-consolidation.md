# Frontbase agent consolidation plan

Updated 2026-12-10.

This is Frontbase’s delivery plan for the agent control-plane handoff. The Studygram proposal and Agent Runtime handoff remain the downstream references. Frontbase owns the shared runtime and contract, and each consumer owns its editor and data. [Decisions](../history/DECISIONS.md)

## Where we are

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| A · Contract handoff | Delivered by Agent Runtime | Frontbase adopted the headless code, definition contract and acceptance suite. Consumer cutover is tracked under Phase C. |
| B1 · Package | Published | `@drmoyassine/frontbase@0.1.0` contains the headless agent and LiteParse subpaths. A clean install from npm passed all 33 package acceptance checks on Node 22. |
| B2 · Editor and revisions | Merged and deployed | Workspace and visitor definitions support drafts, publication and rollback. The VPS smoke test exercised publication and rollback with a real workspace tool. |
| B3 · Runtime integration | Merged and deployed on Study in USA and the VPS | PR #39 merged as `fc4950ef`. Study in USA streamed from browser wllama. The VPS streamed from Docker Qwen, executed `engine_status` under a published profile and restored the original settings. Local connected-provider and Anthropic protocol tests passed. Live third-party provider verification and Studygram-to-Frontbase publication remain open. |
| B4 · Portable runtimes and media | Staged | The browser runtime, Docker recipe and LiteParse ship together in the 0.2.0 package. The 0.2.0 tarball passed 33 acceptance checks. The publishing environment’s TLS connection to the public registry reset before upload, so publication and the public registry install remain pending. Study in USA serves the candidate at zero traffic. The isolated VPS preview verified streamed text, native Qwen vision, a published tool grant and rollback. Zig remains experimental. |
| Per-agent loop settings | Verified in the release candidate | Published profiles control tool mode, tool calls per turn and deadlines. The existing draft, publication and rollback workflow carries these settings. Older profiles use runtime defaults. |

[Release audit](../history/PUBLIC-RELEASE-AUDIT.md) · [Distribution guide](../../packages/frontbase/README.md) · [Shared harness PR](https://github.com/drmoyassine/frontbase-framework/pull/39)

## Next in Frontbase

1. **Review staged B4.** Review [PR #40](https://github.com/drmoyassine/frontbase-framework/pull/40) and its [contracts run](https://github.com/drmoyassine/frontbase-framework/actions/runs/48485655392). The [VPS preview](https://frontbase-frontbase-agent-020-preview.4ky7uo.easypanel.host) and zero-traffic Study in USA version use source commit `0e88d648`. Promote after review.
2. **Per-agent loop settings verified.** Two profiles used separate tool limits. The deadline cancelled an in-flight browser provider request. Draft isolation, publication, rollback, a permitted tool call and a denied write were verified. [Workspace harness](../../packages/agent/src/workspace-turn.ts#L15) · [Loop contract](../../packages/agent/src/control-plane/types.ts#L196)
3. **Qualify a live connected provider.** Study in USA listed Kaggle as stopping and both Lightning deployments as unavailable. Use an existing ready provider with native tool calling and verify incremental text and a scoped read-only workspace tool under the published profile. Docker Hosted and the connected-provider fixtures passed.
4. **Prove the cross-app handoff on staging.** Use an authorized Studygram staging definition and verify that publishing a persona reaches the next Frontbase Workspace Agent turn and the next visitor embed reload. Test the last-good persona during a temporary outage, cache invalidation on explicit removal, and isolation between tenants. Check that the visitor projection exposes only public fields. The existing Frontbase-only revision tests cover local propagation and fallback. This check closes the remaining cross-app Phase B acceptance.

The Studygram cutover follows the live provider and cross-app acceptance checks.

## Phase C · Consumer cutover

1. **C1 · Studygram.** Pin the verified `@drmoyassine/frontbase` version in both the edge shim and Docker runtime. Keep Studygram’s editor, tools, grants, MasterAgent memory and attachment pipeline. Register Browser Hosted and Docker Hosted Qwen separately for app chat. Offer server-backed inference on WhatsApp and API channels. Verify the hosted agent API and MCP endpoints, byte-identical prompt snapshots, matching tool sequences and memory behaviour, and the vision fallback before the coordinated cutover.
2. **C2 · Agent Runtime CRM.** Pin the same shared engine in Agent Runtime. Retain its CRM API, policy mirror, console and data ownership. Run CRM and agent regressions before switching the consumer.
3. **C3 · Cleanup.** Remove duplicated engine code after both consumers pass acceptance and have a verified rollback path.

Durable runs, configured handoff, delegation, scheduling and video remain follow-up work.
