# M6 P16 shared storage and database assets

Local source evidence, 2026-12-22. [Prior baseline](m6-pglite-baseline.md) · [Per-profile observations](m6-storage-changes.csv) · [Delivery plan](../history/plans/framework-local-first-sync.md#proposed-delivery-sequence)

**Decision.** Keep the shared interface and scoped public read changes on the branch. Each completed candidate cycle transferred each database asset exactly once. Refresh was faster in the complete repeat, with one earlier timeout still open. Cold startup and memory still need work. No production deployment or expansion of offline permissions.

## Changes in order

1. [Browser storage](../../packages/frontagent/src/offline/browser-storage.js) owns worker construction, readiness, schema initialization, error cleanup and a four-method interface. The [encrypted device client](../../packages/frontagent/src/offline/database.ts) and [public lists](../../packages/frontagent/src/offline/list-store.js) still own their scope, SQL schema, authorization and lifetime. No persistent names, schemas, data format, keys or durability settings changed. No cross-identity connection pool.
2. Public pruning and reading use one SQL statement. A modifying CTE returns expired or unscoped keys. The SELECT excludes those keys explicitly because both parts see the same original snapshot. The viewer refreshes its first copy under the same Web Lock and releases the lock between lists. It can skip an empty deployment cleanup only after inspecting all remaining copies under that lock and checking the server identity. Remaining lists recheck the current copy. Network calls remain outside transactions.
3. The [build](../../packages/frontagent/build.mjs) derives an immutable runtime directory name from ordered file names, byte lengths and contents. The public page loads a small observer first. After the offline installer has finished, it imports the versioned database code. The [service worker](../../packages/edge-core/src/sw.ts) can reuse exact immutable runtime URLs from the completed installation. No runtime responses are added to the cache. Missing versions fetch normally. Entry scripts, list data, permissions, manifests and installer requests do not use this shortcut. Keep the service worker and static assets together when upgrading. Older workers can still fetch over the network until replaced.

For one successful viewer refresh of a single unexpired list on the same deployment, the previous implementation issued seven standalone database statements outside the write transaction (two to enumerate, two to recheck, one to clean up the site and two to render). The new path issues two, one for enumeration and one for display. This count follows the code path and excludes the unchanged replacement and quota transaction. It is not a count of underlying filesystem flushes. One scope request and one page request were still required for the fixture. The public browser read path continues to return only the allowed list projection. The shared interface does not add write access.

## Measurements

The [Chrome harness](../../examples/cf-full/test/pglite-baseline.mjs) ran against the loopback SQLite fixture with three permitted titles and a separate encrypted sample. Each four-cycle set used new profiles in EN, AR, AR, EN order. Each cycle included a full browser restart offline, restored content and text direction, search, encrypted item readback, then a live title change on reconnect. The fixture supplies the approved Arabic title locally. Browser wall time in seconds, median of two runs per language unless specified. First save is navigation through the saved indicator, not time to visible content. Offline recovery starts at viewer navigation after Chrome has launched.

| Cumulative build | First save EN / AR | Offline recovery EN / AR | Refresh EN / AR | Database requests / distinct paths |
| --- | ---: | ---: | ---: | ---: |
| Fresh control at `8a98952f` | 12.35 / 11.45 | 4.88 / 5.07 | 5.54 / 5.29 | 43 / 20 |
| Shared interface | 20.12 / 18.75 | 7.43 / 7.90 | 8.29 / 9.20 | 45 / 21 |
| Plus fewer local calls | 15.42 / 15.03 | 5.75 / 5.44 | 3.19 / 3.31 | 45 / 21 |
| Plus versioned assets, first attempt | 10.32 / 11.20 | 4.50 / 3.45 | 2.51 and one timeout / 1.94 | 24 / 24 on completed runs |
| Same final build, full repeat | 7.54 / 5.18 | 2.31 / 1.72 | 0.94 / 1.02 | 24 / 24 |
| Replayed control, one run each | 7.44 / 6.27 | 2.67 / 2.76 | 2.54 / 3.37 | 43 / 20 |

The first final set completed three of four cycles. In the second English profile the scope response was 204 and the data response was 200. The transaction-start mark was present, but the updated DOM was missing at the 16-second deadline. The trace cannot separate a stalled commit, subsequent read, rendering or a host interruption. The same four-cycle run passed without changing the timeout. The CSV includes the failed cycle with partial values from stderr. A queued control waited for four complete rows, timed out and was rerun independently. The timeout remains unresolved. No reliability or p95 claim.

The interface-only set was slower even in worker startup and the unrelated encrypted item write. The repeated control used the original Git sources for the public reader, database opener, worker and service worker with the same dependency files mapped to the original paths in a temporary fixture. It was much faster than the initial control. The stage runs were sequential and small. Timing differences cannot be attributed solely to one code change. Compared with the later control, final English first save was 0.10 seconds slower. Do not claim a universal startup improvement.

### Transfer and storage

- Database assets fell from 33,461,362 to 16,769,684 uncompressed response bytes per initial save. These are server response bodies for `offline-db/` only, excluding the page, hydration, shell manifest, service worker updates and record requests. The benchmark rejects any repeated database asset path and requires both PGlite binary resources. HTTP caching was disabled for the main comparisons. After the full build, one additional profile per locale with HTTP caching enabled (`1 --asset-cache`, CSV `httpassets`) also passed with 24 distinct transfers and the same byte count. Cache Storage remained available for offline installation.
- Chrome reported about 17.46 MiB of initial Cache Storage on the final repeat versus 16.01 MiB in the controls. This is a cost to monitor. Those origin-level snapshots can include compiled code and metadata. The public IndexedDB footprint was about 9.27 MiB on the final repeat.
- After offline restart, public worker heap medians were 12.00 MiB EN and 13.80 MiB AR on the final repeat. Backing storage was 47.45 and 47.28 MiB. These are point samples before reopening the encrypted store, not peak process memory. The change does not establish a memory reduction.

## Rerun

After building the workspace, run from the repository root in PowerShell.

```powershell
$env:CHROME_CHANNEL = 'chrome'
node examples/cf-full/test/pglite-baseline.mjs 2
node packages/frontagent/test/browser-storage.mjs
node packages/edge-core/test/offline-database-assets.mjs
node examples/cf-full/test/offline-viewed-records.mjs
node examples/cf-full/test/offline-coverage.mjs
```

The benchmark uses timing marks in the served copies of the tracker, storage interface and list module. The old instrumentation applies to the baseline commit only. Chrome 159.0.8154.112 ran headlessly on Windows at 390 × 680 CSS pixels. No physical mobile hardware was used. The CSV labels the control, interface, local-call reduction, asset change, full repeat and control replay as `fresh`, `common`, `fewer`, `assets`, `finalassets` and `repeat2`.

The full workspace type checks and build passed. The tracked Vercel entry changed because the service worker changed. Its generated bytes matched the rebuilt function. The comparison to the previous Git entry flagged the expected drift before commit.

The focused lifecycle and immutable-asset tests passed. Existing offline replication with PGlite, pgvector and SQLite, backend offline sync and Builder permission tests passed. The compiler no-leak check initially ran at the repository root, where it could not resolve its sibling package. It passed from `packages/compiler`. The aggregate script retained the earlier nonzero status. The public shell test passed interrupted installation, quota protection and recovery. Both integrated Chrome suites passed, including EN/AR recovery, partial-page rollback, denial, opt-out, tab convergence, scope withdrawal, deployment replacement and expiry. These checks do not qualify migration of a real prior encrypted workspace.

**Next.** Split commit, readback and rendering timings and check the refresh outlier under controlled load. Verify the whole upgrade and rollback path with existing encrypted notes, vector search, Builder drafts and exports. Repeat on larger lists under memory pressure. Keep P16 open.
