# M6 P20 and P21 · scoped refresh and recovery

2026-12-22 · Isolated Windows checkout based on `b631ca0e`. Test fixtures and documentation only. No hosted deployment, production credentials, customer data, billing or DNS changes.

## P20 · retain the portable reader

A scaling limit at large coverage is the number of authorized reads. The server still resolves the Saved View and localized projection for every group of IDs. Checkpoints save response bytes. They do not remove the underlying queries, the comparison work or the trip to the server.

[Cost harness](../../examples/cf-full/test/offline-sync-cost.mjs) exercises the built live publication handler with local SQLite and synthetic institution titles. One title has an approved Arabic translation. The others exercise source fallback. All requested IDs are explicitly supplied by the harness to model an already viewed set. Browsers do not automatically download this many rows. The normal limit remains 100 rows. The 250 and 2,000 cases require explicit larger grants.

| Viewed per language | Batches | Full body EN / AR (B) | Unchanged checkpoint values (B) | One edit, values plus body EN / AR (B) |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 9 | 14,276 / 14,322 | 8,086 | 9,425 / 9,431 |
| 250 | 21 | 35,439 / 35,521 | 19,984 | 21,323 / 21,325 |
| 2,000 | 167 | 286,208 / 286,728 | 159,718 | 161,059 / 161,065 |

Full means a legacy refresh of the **same retained IDs**. The unchanged case returned 204 and zero response body on every batch. Counts include JSON bodies and the extra checkpoint header values in both directions. They exclude shared request fields, ID filters, HTTP framing, compression and transport. One edit returned one row, with an English source change or an Arabic approval change. Initial checkpoint creation costs more than legacy refresh. At 2,000 rows the initial EN body alone was 437,576 B.

| Local handler wall time (ms) | EN full / unchanged / one edit | AR full / unchanged / one edit |
| --- | ---: | ---: |
| 100 | 238 / 585 / 498 | 335 / 277 / 210 |
| 250 | 303 / 409 / 435 | 559 / 407 / 415 |
| 2,000 | 3,754 / 3,751 / 1,924 | 2,060 / 3,650 / 5,010 |

Medians of three full and three unchanged sweeps at 100. Single passes otherwise, after initial seeding. Other tests shared the machine. These are noisy handler totals excluding network and device writes. No production speed, p95 or provider performance claim follows. At 50 ms round-trip time, 167 sequential batches would add 8.35 seconds of network delay per language before scope probes. This is an estimate.

### Provider assessment

- **Existing reader.** Keep the same authorization, field projection and fallback on every adapter. A provider-independent next experiment would reduce the number of trips for large grants while keeping response limits, revocation and one atomic local commit. Measure the same fixtures with realistic latency before changing the protocol.
- **Postgres and Electric.** A server-managed projection could expose approved, localized changes through a shape. [Electric authorization](https://electric.ax/docs/sync/guides/auth) requires the service to enforce the permitted shape. Frontbase would also need to join translation changes, track membership exits, constrain displayed IDs and reauthorize policy changes. This adds a proxy and projection lifecycle, especially for separate databases.
- **Turso Sync.** [Turso's embedded database and sync model](https://docs.turso.tech/introduction) offers local reads with push and pull. A dedicated scoped replica would require separate provisioning, isolation, expiry, upgrade and deletion tests. A whole database mirror is outside the approved scope. Retain PGlite and avoid a second browser storage client.

No vendor service was provisioned or timed. Neither alternative has demonstrated a net gain at equal scope. Reopen only for a repeatable end-to-end advantage over the portable reader, including small lists and the cost of access changes. Keep provider cursors separate. On withdrawal, drop the provider copy and cursor, obtain a fresh grant and rebuild from authorized retained IDs. Never use a provider token as a grant.

## P21 · local coverage and limits

[Recovery harness](../../examples/cf-full/test/offline-checkpoints.mjs) uses a real local publication, SQLite source, fixture translation approval service, two tenant/project identities, persistent browser profiles and a loopback origin. A 390 × 680 touch-capable viewport and 1360 × 800 desktop each visit EN and AR. The fixture fixes card geometry before first paint so only three explicitly viewed records enter storage. A fourth stays unseen. A control with no grant loads no offline database resources.

| Environment | Result and boundary |
| --- | --- |
| Chrome 159 and Edge 159 on Windows | Full two-profile test passed with Chromium network emulation and the origin disconnected. |
| Firefox 153 on Windows | Full two-profile test passed with the origin disconnected and synthetic connectivity signals. |
| Playwright WebKit 26.5 on Windows | Both profiles saved EN and AR while connected. Reduced restart test reopened the viewer offline in each language and compared both saved payloads with one row per language. Full fault and reconnect coverage pending. This does not qualify Apple Safari. |
| Node with SQLite | Integrated browser, live list, localized approval, permission and denial tests. |
| Local D1 | The full Chrome run passed with two tenants in the same Miniflare D1 database for metadata. Node handled HTTP and the external catalog stayed on SQLite. |
| Node, Docker Node 22, Deno and local workerd | [Identical checkpoint module](../../examples/cf-full/test/offline-sync-runtimes.mjs) returned matching digests and tombstones. Tested locale, tenant, origin and Saved View changes, excluded IDs and field projection. Docker used a locally installed Node image with networking disabled. This checks portable code only. |
| Vercel | Generated Git entry, staged function and build agree at `8319e9615ddc2e6f457506e676bb2186436089d1`. The snapshot test passed. No hosted behavior claim. |

The full browser test includes unchanged responses, an Arabic-only update, quota failure, interruption between upsert and commit, recovery with the old checkpoint, retry, deletion, filter exit, scope mismatch and same-origin tenant replacement without forwarding old IDs. Each browser profile keeps its own viewed set. No device transfers a private dataset to another.

The first desktop run observed three cards before fixture styles arrived. Applying geometry before hydration fixed the test. Playwright offline mode initially produced Firefox NS_ERROR_OFFLINE and a WebKit navigation error. In the alternate test the loopback server rejects every socket while offline, with navigator connectivity signaled separately. It verifies actual local reads without proving OS connectivity detection. WebKit's initial save exceeded the original 45-second timeout on one run. These runs do not establish acceptable device latency.

The [Chrome lifecycle suite](../../examples/cf-full/test/offline-coverage.mjs) passed twice, including concurrent Builder settings edits, cross-tab changes, grant denial, field withdrawal, deployment replacement, simulated expiry, restart and clock reset. The first run logged a closed BroadcastChannel error during replacement. A repeat with page error stacks enabled did not reproduce it. No assertion failed. Keep the warning open until the caller is identified.

The separate authenticated Builder tests passed 43 tests across five files, including account, tenant, role, impersonation and Retry handling. Backend offline Builder and sync suites covered revision conflicts, workspace isolation and replay. Builder's existing draft path stays separate from read-only public lists. See the [upgrade, interruption and rollback evidence](m6-storage-qualification.md) for earlier local version checks.

**Do not enable multi-tenant Cloud replication or offline operational writes.** Server denial controls subsequent requests. A disconnected lost device cannot receive an immediate deletion command. Public data may remain on disk until the client runs again. Age checks and a device-local copy do not constitute remote wipe. Keep private documents, credentials, form submissions and reservations out. No new support for writable Saved Views.

**Follow-up.** [Later P21 evidence](m6-p21-recovery.md) supersedes the limited WebKit result and records the storage and rollback checks.

**Open P21 gates at this baseline.** Test real low-memory Android and iOS devices after browser termination, prolonged disconnection and storage pressure. Repeat full WebKit fault recovery. Verify restored publication and replacement with the same origin on each intended host, including the packaged Docker CMS. Hosted Cloudflare, Vercel and Deno remain untested here. Require a lost-device and revocation policy plus authenticated, cross-device conflict and rollback evidence before considering private Cloud scope. Keep M5 closed under its previous recorded limits.

## Reproduce

From a built checkout with Playwright engines, installed Chrome and Edge, OpenSSL for WebKit, Deno, and a local Docker daemon with `node:22-slim` already present. All database state is temporary. Windows short runs may need explicit garbage collection to release a native SQLite handle. The initial cost test hit a Windows file lock on cleanup. A repeat with retries exited cleanly. The first D1 run passed assertions but stalled in file cleanup. The bounded cleanup rerun exited successfully.

```powershell
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
node scripts/ci/vercel-snapshot.test.mjs
node examples/cf-full/test/offline-sync-cost.mjs
node examples/cf-full/test/offline-sync-runtimes.mjs --docker
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --protocol --d1
foreach ($engine in 'chrome','msedge','firefox') {
    $env:P21_ENGINE = $engine
    node --expose-gc examples/cf-full/test/offline-checkpoints.mjs
}
$env:P21_ENGINE = 'webkit'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --restart
$env:P21_ENGINE = 'chrome'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --d1
$env:CHROME_CHANNEL = 'chrome'
node examples/cf-full/test/offline-coverage.mjs
pnpm --dir packages/console exec vitest run src/lib/offline-builder src/components/builder/form/OfflineDraftSettings.test.tsx --maxWorkers=1
```

Also passed the [checkpoint regression suite](m6-viewed-checkpoints.md) for browser storage, checkpoint and offline replication, offline assets, FrontAgent, live layout, live list, translation and Saved View queries, the three mutation suites and compiler service-worker no-leak test. No release status change.
