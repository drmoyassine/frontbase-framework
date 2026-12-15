# Offline saving and sync verification

Local preview on Windows, 2026-12-14. Source branch `codex/frontagent-offline` based on `5a53e352`. All model work ran serially on CPU. The local checks used synthetic data. See the separate [hosted rollout](#hosted-rollout) for production results.

## Reproduction

Run from the workspace root with dependencies installed and Playwright Chromium available. The browser scripts bind to loopback and use disposable storage. Run these commands one at a time.

```sh
pnpm -r --workspace-concurrency=1 build
pnpm -r --workspace-concurrency=1 check
pnpm console:check
pnpm --filter @frontbase/example-cf-full smoke
pnpm --filter @frontbase/example-cf-full smoke:host
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node packages/frontagent/test/offline-replication.mjs
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent src/lib/offline-builder src/pages/app-user-session.test.ts src/pages/visitor-session.test.ts src/lib/sessionRecovery.test.ts src/lib/sessionRecoveryFetch.test.ts --maxWorkers=1 --testTimeout=30000
pnpm --filter @frontbase/console test:session-recovery-mutation
node packages/backend/test/compat-tenant-matrix.mjs
node packages/backend/test/compat-negative.mjs
node scripts/quality/package-sizes.mjs
node --test scripts/quality/guards.test.mjs
```

## Automatic operation

The default changed after the initial run below. The browser tests now start without explicit installation. The service worker test verifies ordinary visits, opt-outs, private page exclusions, concurrent requests for the same install, version changes, failed refresh and offline fallback. The app test opens two collections concurrently, writes offline, retries a form submission, reloads and verifies two encrypted rows after reconnect. A second guest starts with a separate inbox. Disabling storage persists across reloads and an explicit re-enable restores the first guest's own data.

The same app test also opens a new published visitor profile with a simulated Docker SSE response. It uses the built chat client and actual SQLite sync API. The question and complete reply return after reload. Opting out and sending another question leaves server history unchanged. This tests the history integration independently of inference.

### Local model and reconnect

In a new Chromium profile, the local Worker and D1 test account started PGlite after sign-in with zero decoder downloads. A memory note saved during a live disconnection before any offline passphrase was set. First use then loaded the pinned Nano model from the local mirror. The operator enabled offline reopening, closed Chromium and stopped the test origin. After a cold restart, the wrong passphrase failed and the correct one unlocked the builder. A new page survived a reload. Offline MiniLM search ranked Gallery first for “photo gallery”. Nano answered “Hi” with “Hello! How can I assist you today?” The page, conversation and second note survived a further offline browser restart. After reconnect the authenticated API returned both unique notes and the new conversation, including the reply. A reviewed draft returned 201 and a separate Pages API read confirmed private visibility. With zero pending changes, turning workspace saving off removed the local access pointer. Reloading retained the disabled setting and made no new workspace sync request.

The standalone visitor acceptance test used the built visitor client, a local mirror of the 153,406,304 byte Nano model, a test profile and Frontbase's SQLite API. Send “Hi” online, close the tab immediately after server receipt, reopen offline, save “I like tea”, send “Hello!” and reopen offline again. Both question and answer pairs and the note came back with no additional model fetch. On reconnect, one request retried the first operation ID. The server held exactly three encrypted rows. The authenticated guest read returned the two distinct questions and the original note. Removing the guest cookie prevented access to the old history. Turning saving off survived a reload.

### Checks on the default path

- 234 tests passed in 27 console files, including 23 page draft tests and seven automatic enrollment tests. A separate expanded TypeScript probe returned exactly the same 15 file locations and error codes as the baseline.
- Serial recursive build and check passed. Windows refused one generated file write during the final rebuild. Resuming at the affected full example completed the remaining packages. Staged console, local adapter smoke, dependencies and 11 archive checks passed. Framework and console archives measured 32,471,551 and 19,709,224 compressed bytes.
- The offline store and both API suites passed. Tenant checks covered 175 operations. Compatibility review covered 334 operations. All seven injected session faults were detected. Real provider inference, multi-device live deployment and a hosted PostgreSQL database remain outside this run.

## Earlier explicit preparation run

- Workspace build and check, staged console check, local Worker smoke and per-host artifact smoke passed. The host matrix uses local adapters and stubs. It does not prove live cloud deployments.
- 212 focused console tests passed across 26 files. The 10 builder tests also passed with the additional checks on stale-editor reads and private creation. The SQLite Pages API returned the new private flag after a separate GET. Metadata-only changes, foreign accounts and stale drafts were refused.
- Both browser scripts passed. The first exercised actual service worker fallback, a failed installation refresh, missing credentials on snapshot requests, rejection of private content, and an online 403 followed by offline navigation. The second ran the built SDK and PGlite, saved a personal record, submitted the same response twice offline, reloaded the page and confirmed exactly two encrypted rows in the actual SQLite backend on reconnect. A fresh browser context could see neither. No model download or external network service was needed.
- PGlite with pgvector and the SQLite replication store passed a dropped acknowledgement while the user continued editing, operation replay, conflicting versions, both resolution choices, deletion, paging, limits, personal app collection isolation, invalid JSON and authorized nearest-neighbor filtering. API tests also covered signed-in app identities with a simulated provider, missing authorization, origin checks, replayed requests and rate limits.
- Compatibility checks passed 175/175 tenant operations and audited 334/334 registered operations. The session suite caught all seven injected faults. Isolated backup and conformance fixture checks caught five and four faults respectively. No exhaustive unrelated source mutation sweep was run.
- The dependency and archive gates and all seven package guard tests passed. The staged console and framework each included exactly one PGlite WASM module. The separately run, broader agent TypeScript probe still reports 15 diagnostics. All 15 reproduce on the baseline when including the same project, variables and analytics dependencies.

### Earlier browser acceptance run

Use a freshly initialized single-site development Worker with a local D1 database and a disposable administrator. Mirror only the pinned Nano decoder and MiniLM assets on the test origin to avoid downloading them again. No production accounts or live providers are required.

1. Sign in and open FrontAgent settings. Verify no offline database assets load before preparation. Prepare Nano, MiniLM, saved pages and the published profile on a trusted device.
2. Close Chromium, stop the site origin, and cold-open the same browser profile with networking disabled. Try an incorrect passphrase, then unlock with the correct one. Create and save a new layout. Reload and verify that the draft is still present.
3. Search components for “photo gallery”. The first result in this run was Gallery. Save an explicit memory note, send “Hi” and confirm a real local model reply. Nano responded “Hello! How can I assist you today?” Reopen while disconnected to verify that chat, note and page remain.
4. Reconnect to the same Worker and verify the persisted conversation and note via the authenticated sync API. Review the local page before submitting it. The final run created a draft with HTTP 201. A separate Pages API read confirmed the expected page name and `isPublic: false`. The sync API also returned the unique test note along with the stored conversations.

A separate visitor run used the real CPU Nano decoder on a local test origin with a simulated sync endpoint. It generated a reply offline, restored the note and chat on reopen, replicated them when connected and showed no history for the second identity. The model-free SDK test above uses the actual backend and exercises the browser-to-database path independently.

## Rollout checks

The multi-tenant console build excludes the single-site history search loader. The asset guard and regenerated server shell passed locally. In the first browser acceptance run on the regenerated shell, the account menu hid the navigation before the logout response arrived. Both recorded requests to check the account began while logout was still pending. The test now requires a completed HTTP 200 logout response, hidden navigation and an independent HTTP 401 from the account endpoint. Three consecutive runs passed against the local Worker. No session or authorization rules changed for this test.

## Hosted rollout

On 14 December 2026, [PR #62](https://github.com/drmoyassine/frontbase-framework/pull/62) passed its [contracts run](https://github.com/drmoyassine/frontbase-framework/actions/runs/49286837422) and merged at `610d5b56`. Each host was tested with isolated guest browser contexts and synthetic data. Disconnecting the test browser left the live site available.

| Check | Study in USA | Self-hosted VPS |
| --- | --- | --- |
| Build at rollout | Cloudflare Worker `610d5b56`, 100% traffic, 84 offline assets checked | Returned to main after MCP merged at `6eda02ce`. At handoff the Linux console fingerprint matched `e8e9045c`. Rechecked 84 assets and unchanged visitor and SDK hashes. |
| Offline browser inference | Nano replied with the expected test code in 3.9 seconds | Nano replied with the expected test code in 2.9 seconds |
| Public navigation | All four live publications sampled, including the homepage, were excluded by policy | The eligible homepage reopened offline with HTTP 200 from the service worker |
| Signed-in workspace | Online note survived reload and removal synced | Same result |

The Nano checks used the published visitor instructions. After the first online answer the test closed the tab, reopened offline, saved a note and requested the code again without downloading weights. A second offline reopening restored the conversation and note. On reconnect the server returned both exact question and answer pairs and the note. The two timings are single observations.

On each host the app test saved one personal record and queued the same submission ID twice while offline. After a disconnected reopening and automatic sync, a server read returned one record and one submission. Deleting the record synchronized a deletion marker. An independent guest saw zero records in both the chat and app tests.

The temporary Nano profiles and their revisions were removed with approval. Their profile and sync endpoints returned 404. The existing VPS Qwen profile still returned 200. Removing a profile does not establish erasure of previously synchronized data. No customer page was edited, and the rollout did not publish an npm version.

## Remaining evidence

- The production workspace check used the online sync UI. Passphrase unlock, disconnected builder edits, review and private creation were exercised on a local Worker. Test these on both hosts with disposable pages.
- The VPS browser Qwen test stopped at 1,171 MiB free RAM under a 1,300 MiB guard. No offline Qwen reply was verified. The [later Studio exercise](frontagent-studio.md#serial-offline-browser-runs) covers local Nano, Mini and Vision text replies.
- Two Chrome contexts with real app sessions and a simulated identity provider passed on [SQLite and PostgreSQL](frontagent-studio.md#signed-in-sync). Repeat with a live provider on separate devices. Test physical mobile devices, eviction under disk pressure and upgrades with unsent changes.
- The SDK tests establish personal storage and replay within Frontbase. The Studio branch adds an anonymous static article path to the live renderer. Native form delivery offline, permissioned external data sources and dynamic live-layout support remain open. See [operating limits](../guides/offline.md) and the [ordered backlog](../plans/frontbase-agent-consolidation.md#next-in-frontbase).
