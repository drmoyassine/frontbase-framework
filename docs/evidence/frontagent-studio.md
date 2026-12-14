# FrontAgent Studio verification

Updated 2026-12-15. [Draft PR #64](https://github.com/drmoyassine/frontbase-framework/pull/64) tracks an implementation in progress. [The plan](../plans/frontbase-agent-consolidation.md#module-0--unified-frontagent-configuration) is the acceptance checklist. The local interactive Studio mock is the UX reference. It was neither embedded nor published as part of this work.

## What to exercise

Open the editor with the existing administrator shortcut in Settings → FrontAgent. Use Prompt, Loop and Settings to edit one draft. Test with free text before publishing. Change permissions, save, publish and roll back. Run the same request using each source. An unavailable feature should be explained or hidden. The rendered prompt, permissions, model input and recorded events should agree.

| Module | Current behavior | Remaining acceptance work |
| --- | --- | --- |
| 0A | Workspace browser, Docker and provider paths read a common published definition. Native browser and hosted calls share the turn runner. | Recheck provider-specific protocol support, text paths, visitors and effective sampling on live providers. |
| 0B | Sort and format instruction sections. Control role, screen, history, skills and local references. | Dynamic block order, model-aware framing, effective preview, supported template overrides and reset. |
| 0C | Direct, Tool loop and Smart control offerings without removing grants. Select steps to adjust policy. | Independent pass limits, parallel reads and broader failure policy. Browser Smart can use MiniLM. Hosted Smart currently uses keywords. |
| 0D | Shared temperature, output and supported Top P. Browser tuning covers Top K, Min P, CPU cap and prefix reuse. | Stop sequences, repetition controls, retention duration, fallback chain and runtime-specific validation. |
| 0E | Short-lived single-use review binds the principal, tenant, revision, operation, arguments and connected installation. All connected MCP tools require review, regardless of remote hints. Only explicit transient reads retry. | Recheck cancellation and in-flight permission changes against real installations. |
| 1 | Published grants constrain semantic selection. Device-only opt-ins cover notes, saved page names, view titles and component descriptions. Local references disable tools for that turn. | Quality, deletion and cross-account tests on actual personal catalogs. |
| 2 | Compact text using a conservative UTF-8 estimate and output reserve. Retain recent exchanges, excerpts and identifiers. | Tokenizer measurements, image budgeting and durable tiered memory. |
| 3 | Browser Qwen can use the existing Smart complexity signal. | Independent complexity classification, ambiguity testing and enforceable thinking budgets. |
| 4 | Restricted OpenUI statements render Card or Metric. Title edits persist locally. | Reactive bindings and safe additional components. |
| 5 | A visual condition can select a direct reply for a first turn, follow-up or image. Steps expose timings. | Editable general graph, timing and token attribution per node. |
| 6 | A temporary read-only WebMCP screen tool is opt-in and revocable. | Native browser integration, scoped DevTools commands and visual verification. |
| 7 | Opt-in second opinion sends one explicitly reviewed text message to a selected hosted model. | Authorized automatic fallback, durable queue, cancellation and restart. |
| 8 | A human can delegate one reviewed message to a published Docker visitor persona using its public instructions. No inherited history, skills, tools or nested calls. Server rechecks the selected revision. | General agent delegation, child-run tracing, collaboration, scheduling and management. |

## Verification boundaries

- [GitHub contracts at 77622f31](https://github.com/drmoyassine/frontbase-framework/actions/runs/49417729095) passed including the mutation jobs. [The workflow](../../.github/workflows/contracts.yml) uses an isolated PostgreSQL service. Local SQLite and loopback PostgreSQL tests cover workspace drafts and personal sync. Test principals stand in for a live identity provider.
- Local Chrome with synthetic workspace accounts exercised draft publication, direct branching, responsive layout at 375 CSS pixels and real wllama Nano generation at 4K. One run recorded the branch at 23 ms, first visible text at 4.44 s and completion at 4.77 s with zero tool calls. This is a smoke check with semantic selection disabled. It does not establish general latency or routing quality.
- Backend tests use controlled model streams, real application routes and test databases. They check native tool execution, one-shot approvals and stale reviewer rejection. The live VPS check used its existing deployment for a Nano greeting and a time request. The branch has not been deployed to the VPS or Study in USA.
- Offline browser tests inject a quota failure during promotion, simulate cache loss and exercise a narrow Chromium viewport. Physical phones, actual disk pressure, disconnected live builder edits on both hosts, two signed-in devices and offline live-layout submissions remain open.

## Repeatable checks

Run the workspace checks and build first. Stage and check the example console. Use one test worker on low-memory machines.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
pnpm console:build -- --skip-build
pnpm console:check
pnpm --filter @frontbase/console exec vitest run --maxWorkers=1 src/components/agent --testTimeout=15000
node packages/backend/test/workspace-agent-profiles.mjs
node packages/backend/test/workspace-models.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs
node scripts/quality/package-sizes.mjs
```
