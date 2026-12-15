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

- [GitHub contracts at 0e7b08a9](https://github.com/drmoyassine/frontbase-framework/actions/runs/49420896192) passed including the mutation jobs. [The workflow](../../.github/workflows/contracts.yml) uses an isolated PostgreSQL service. Local SQLite and loopback PostgreSQL tests cover workspace drafts and personal sync. Test principals stand in for a live identity provider.
- Local Chrome with synthetic workspace accounts exercised draft publication, direct branching, responsive layout at 375 CSS pixels and real wllama Nano generation at 4K. One run recorded the branch at 23 ms, first visible text at 4.44 s and completion at 4.77 s with zero tool calls. This is a smoke check with semantic selection disabled. It does not establish general latency or routing quality.
- Backend tests use controlled model streams, real application routes and test databases. They check native tool execution, one-shot approvals and stale reviewer rejection. The live VPS check used its existing deployment for a Nano greeting and a time request. The branch has not been deployed to the VPS or Study in USA.
- Offline browser tests inject a quota failure during promotion, simulate cache loss and exercise a narrow Chromium viewport. Physical phones, actual disk pressure, disconnected live builder edits on both hosts, two signed-in devices and offline live-layout submissions remain open.

## Signed-in sync

[The application test](../../scripts/test-frontagent-offline-app.mjs) passed against in-memory SQLite and isolated PostgreSQL 16. Two Chromium contexts got separate opaque HttpOnly session cookies for the same app principal through loopback sign-in. The first wrote a record. The second read it, went offline and edited it. The first made a conflicting change. The second reconnected, selected its local version and the first retrieved it. Both saw the same saved conversation. Revocation returned 401. A new principal saw neither the record nor the conversation. The real Frontbase app session and API paths were used with a simulated upstream identity service and hosted model. No external account was modified.

Local checks passed for 194 console agent tests, all 11 package budgets, the per-host smoke suite, workspace check and build, staged asset validation and the live layout, native form, workflow and translation suites. The GitHub workflow reruns the app test on both database engines.

## Serial offline browser runs

The [visitor model test](../../scripts/test-offline-visitor-model.mjs) serves pinned decoder files on loopback and runs one profile in an isolated Chrome context. The server fixture simulates a lost acknowledgement, keeps its operation ledger and changes the guest identity. Each passing test installs the decoder once, closes the page, reopens offline, saves a note, generates another reply without downloading again, reopens while disconnected, reconnects and confirms two distinct turns and one note after retries. The new identity sees no saved records. Opting out survives reload.

| Browser profile | Starting available RAM | Lowest sampled available RAM | Result |
| --- | --- | --- | --- |
| Nano | 2,940 MiB | 1,685 MiB | Passed |
| Mini | 3,035 MiB | 1,684 MiB | Passed |
| Vision | 2,906 MiB | 1,677 MiB | Passed with text |
| Qwen | 3,005 MiB | Below 1,400 MiB | Stopped before completing the initial reply |

The figures show free memory across the machine. They do not measure each model’s allocation. The separate Qwen prefetch run started with 3,266 MiB free and completed installation. The browser closed at the 1,400 MiB guard when the sample reached 1,389 MiB during inference. The test now asks for 3,840 MiB available before starting Qwen. This is a test precaution, not a measured minimum for the product. Image inference, a physical mobile device, a live identity provider and the production sync backend are outside this test. The backend replay and isolation checks run separately.

The [live renderer fixture](../../packages/backend/test/live-layout-serving.mjs) checks the published guide, cookie and authorization exclusions, audience state, list, preview, form and record-backed routes. The ordinary visit stays on the existing no-store policy. Only the explicitly requested anonymous representation can be stored for offline reading.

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
pnpm --filter @frontbase/backend test:live-layout
```

For real inference, run the following command once per profile with matching files. Use the local Chrome executable via `CHROME_EXE` or install the Playwright browser. The test uses local files only. Replace `nano` with `mini`, `vision` or `qwen` and change the decoder accordingly.

```sh
node scripts/test-offline-visitor-model.mjs nano /path/to/decoder.gguf /path/to/model_int8.onnx /path/to/tokenizer.json
```
