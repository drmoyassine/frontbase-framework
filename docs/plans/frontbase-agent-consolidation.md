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
| B4 · Portable runtimes and media | Implemented and verified locally | `codex/agent-b4-modalities` at `16788bcc` includes the browser runtime and Docker recipe in the unified tarball. Clean-install tests ran real inference on both. Browser PDF extraction, OCR, speech transcription and native Qwen vision passed, along with opt-in Docker vision, 33 package checks and 446 LiteParse tests. Review, distribution and rollout are pending. Zig remains experimental. |

[Release audit](../history/PUBLIC-RELEASE-AUDIT.md) · [Distribution guide](../../packages/frontbase/README.md) · [Shared harness PR](https://github.com/drmoyassine/frontbase-framework/pull/39)

## Next in Frontbase

1. **Release B4.** Open the PR from `codex/agent-b4-modalities`. Rerun contracts and workspace checks against the merge candidate, then build a new version of `@drmoyassine/frontbase`. Verify a clean registry install after publication, including actual wllama inference and a Docker build from the exported recipe. Stage on Study in USA and the VPS. Check text, an attachment, streamed vision, tool permissions and rollback before promotion. Keep the release version and artifact identity in the audit.
2. **Complete per-agent loop settings.** The shared workspace turn currently caps tool calls at two and builds `loop_config` from that constant. Carry `toolCalling`, `maxToolSteps` and `turnBudgetMs` from the published definition through the existing editor and compiler to the browser and hosted adapters. Keep the existing defaults for saved profiles. Report effective limits or unsupported transport modes. Test two profiles with different limits, draft isolation, rollback, cancellation, and approved and denied tool calls. [Workspace harness](../../packages/agent/src/workspace-turn.ts#L15) · [Loop contract](../../packages/agent/src/control-plane/types.ts#L196)
3. **Qualify a live connected provider.** Use a ready existing provider that supports native tool calling. From the production Workspace Agent, verify incremental text and a scoped read-only workspace tool under the published profile. Record the provider and tool result. Kaggle remained queued and was cancelled before execution, so its attempt provides queue and cancellation evidence.
4. **Prove the cross-app handoff on staging.** Use an authorized Studygram staging definition and verify that publishing a persona reaches the next Frontbase Workspace Agent turn and the next visitor embed reload. Test the last-good persona during a temporary outage, cache invalidation on explicit removal, and isolation between tenants. Check that the visitor projection exposes only public fields. The existing Frontbase-only revision tests cover local propagation and fallback. This check closes the remaining cross-app Phase B acceptance.

Steps 2 and 3 can run alongside B4 release preparation. The Studygram cutover follows Phase B acceptance.

## Phase C · Consumer cutover

1. **C1 · Studygram.** Pin the verified `@drmoyassine/frontbase` version in both the edge shim and Docker runtime. Keep Studygram’s editor, tools, grants, MasterAgent memory and attachment pipeline. Register Browser Hosted and Docker Hosted Qwen separately for app chat. Offer server-backed inference on WhatsApp and API channels. Verify the hosted agent API and MCP endpoints, byte-identical prompt snapshots, matching tool sequences and memory behaviour, and the vision fallback before the coordinated cutover.
2. **C2 · Agent Runtime CRM.** Pin the same shared engine in Agent Runtime. Retain its CRM API, policy mirror, console and data ownership. Run CRM and agent regressions before switching the consumer.
3. **C3 · Cleanup.** Remove duplicated engine code after both consumers pass acceptance and have a verified rollback path.

Durable runs, configured handoff, delegation, scheduling and video remain follow-up work.
