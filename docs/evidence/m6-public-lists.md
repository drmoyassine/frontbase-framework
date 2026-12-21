# M6 P15 public Saved View reads

Local evidence for `codex/m6-resource-inspector` after cache commit `ddd6ec4a`, 2026-12-21. See the [operator guide](../guides/offline.md#keep-public-saved-view-records-on-a-device) and [next checks](../history/plans/framework-local-first-sync.md#proposed-delivery-sequence). No production or hosted verification.

## Checks

- `pnpm -r build` and `pnpm -r check` passed. The first build found a filename collision with the existing offline records module. The new reader is named `public-lists.js`. Regenerated the final manifest with `node packages/frontagent/build.mjs --console` and tested that browser build. Vite chunk warnings remain.
- Five console Vitest suites passed, 41 checks covering list cache and consistency, Repeater controls, conditional hidden filters and the Saved View inspector. The resource policy and inspector model passed 20 Node checks.
- `node packages/backend/test/live-layout-serving.mjs` passed from the repository root on Node 22.23.5, including English and Arabic anonymous projections, source and view scope, filters, request shape, denial, credentials and private previews. One invocation from the package directory exited with Windows status -1073741819 before output. The same suite subsequently passed from both the project root and the original package directory. The process exit remains unexplained.
- Backend live-list consistency passed and the live-list consistency and translation live-list mutation suites detected 3/3 and 9/9 faults. Backend offline-sync and offline-builder, FrontAgent offline-replication including offline-cache, and compiler sw-no-leak passed.
- Run `node examples/cf-full/test/offline-viewed-records.mjs` with `CHROME_CHANNEL=chrome` after building. A disposable 390 × 630 Chrome profile used real hydrated components, a service worker and PGlite. The loopback fixture simulated anonymous list responses. The server tests exercise the actual publication handler separately.
- The English Grid, Arabic DataTable and English Repeater initially requested only ID 1 of three. Scrolling the Grid added ID 2. Explicit pinning read two pages for all three rows. A first trial navigated before the second Grid write finished and recovered six rows. The test now waits for the committed count, with no fixed post-write sleep. All seven list memberships survived a full restart offline. Arabic search found one local match. Reconnection updated text and removed two memberships. A second-page 503 retained the complete pinned copy. A 403 cleared each scope. Clearing in English, reloading and re-enabling left no saved rows.

## Builder to browser verification

Run `CHROME_CHANNEL=chrome node examples/cf-full/test/offline-coverage.mjs` with the environment variable set for the current shell after building the workspace. The [browser test](../../examples/cf-full/test/offline-coverage.mjs) mounts the actual Builder coverage component on a loopback page. The [server fixture](../../packages/backend/test/offline-coverage.fixture.mjs) uses the Frontbase API, real migrations and encrypted datasource configuration, a temporary SQLite catalog, Saved Views, a compiled active publication and the public list handler. It substitutes an administrator session and a deterministic approved-translation provider. There is no external sign-in, hosted translation request, Worker deployment or production data.

| Check | Local result |
| --- | --- |
| Anonymous, viewer, wrong tenant, wrong view and stale revision | Denied. A caller could not add a field to the approved projection. |
| Default schema | Implicit and explicit public bindings changed together. A different schema was denied. An unapproved pin was rejected. |
| Table pinned, view limited to viewed records | English and Arabic retained one visible ID each. |
| Remove the view override | Both routes inherited all three approved rows. A fourth, excluded row never entered the results. |
| Full Chrome restart while offline | Six localized list memberships in PGlite, English and Arabic titles, RTL viewer. |
| Online refresh | Changed source and approved Arabic values appeared and one deleted row disappeared in each language. Four memberships remained. |
| Turn off saving for the table | The next online check returned two denials and cleared both local copies. |

The final workspace build and type checks passed. Five console suites passed 42 tests, and the policy and inspector models passed 20 tests. Backend live-layout, list consistency, offline-sync, offline-builder and FrontAgent replication passed. Mutation tests caught all three list and nine translation faults. The service-worker no-leak gate passed from packages/compiler after its root invocation failed to resolve the sibling package.

The console regression exercises the enclosing Saved View inspector and checks that saving coverage leaves the view draft alone. The earlier isolated browser test remains the evidence for interrupted pagination and the opt-out. The integrated test uses the real published Repeater on a 390 × 680 viewport. The transport shim serves built assets locally. It does not exercise a hosted shell or a real administrator login.

## Multiple tabs, expiry and replacement

Use the same Chrome integration command above. The extended fixture keeps a stale public page and English and Arabic viewers on the same disposable profile. It also exercises two Builder controls against one stored revision.

| Scenario | Local Chrome result |
| --- | --- |
| Two Builder tabs edit the same revision | The second write returns 409. Reload retrieves the accepted setting. |
| One viewer refreshes a changed title and deleted row | Both viewers show the two remaining records in both languages without manually reloading the other tab. |
| The operator withdraws a field | Both copies are removed. Reopening both lists stores only the permitted title. |
| Another deployment takes over the same URL with the same publication and row IDs | The scope check retires both language copies before submitting a list request. A stale tab cannot remove the replacement copy. |
| The browser disconnects for 25 simulated hours with a 24-hour age limit | English and Arabic viewers empty, the public saved indicator disappears and no list request runs. After a full offline browser restart at the original clock time, expired rows stay gone. |

The server issues a digest of origin, tenant and configured deployment identity. Each list synchronization adds one uncached request to check the deployment. That request is separate from authorization of the actual data query. An operator must rotate the deployment identifier for a replacement site. The deployment change test swaps the configuration and data within the same isolated server. It models a same-address replacement without deploying or moving DNS. The expiry check advances Chrome's clock. It is not a wall-clock endurance test or a guarantee against clock tampering.

The final workspace build and check passed. Both Chrome suites passed, as did live layout serving and list consistency, 3/3 list and 9/9 translation mutations, offline-sync, offline-builder, offline replication and the compiler service worker no-leak test. The initial build caught an optional configuration type mismatch. The browser fixture now checks that a renamed record sorts after C campus on the replacement site.

## Boundaries

The initial online page continues to render its normal result set. Only the approved subset goes into the separate read-only viewer. The ten-minute React Query setting controls memory freshness separately. Public list data is shared within a browser profile. Only open clients can refresh. A device can lose storage, close before a write commits or remain disconnected past expiry. This test did not certify offline writes, private operational data, installed packages, multi-tenant Cloud, other browsers, hosted provider pairings or production. No email, CRM, DNS or infrastructure changes.
