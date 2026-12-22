# M6 P16 browser storage baseline

Measured locally on 2026-12-22 against `2915e03f`. This is the first measurement before changing storage ownership. No runtime changes or hosted tests. [Plan](../history/plans/framework-local-first-sync.md#proposed-delivery-sequence) · [Benchmark](../../examples/cf-full/test/pglite-baseline.mjs) · [Public list checks](m6-public-lists.md)

## What to work on first

1. **Measure fewer database round trips.** On reconnect, 87–91% of elapsed time fell before the deployment probe or after the data response was validated and ready to commit. The public viewer prunes and reads, then reconciliation prunes and reads again. After replacement it prunes and reads again for display. Even a no-op or read can be expensive. In the installed PGlite 0.6.3 sources, `base.ts` calls `syncToFs()` outside transactions, and `fs/idbfs.ts` calls `FS.syncfs`. These timings include worker messaging, scheduling, rendering and browser storage. They do not isolate filesystem time. Count and time those calls before combining adjacent operations under one lock and transaction. Never hold a transaction over the network, relax durability, extend expired copies or skip server authorization.
2. **Separate initial installation from repeat opens.** Creating the worker through database readiness was the single largest measured cold stage in all six runs. Opening an existing database still ran the schema statement every time. Profile engine initialization, IndexedDB restoration and schema checks separately. Test a versioned schema path with interrupted upgrade and rollback fixtures. Keep public data and private, identity-scoped stores physically separate.
3. **Avoid fetching the same database assets twice.** Measure using only verified, version-matched immutable database files from the completed offline installation for worker startup. Preserve network-first policy for pages and records, explicit denials, atomic installation, worker upgrades and rollback. Do not change general cache policy based on a loopback run.
4. **Budget memory before opening a second store.** Keep the second store lazy. Measure simultaneous workers, memory under pressure, close/reopen and larger lists before choosing an eviction strategy. These measurements do not justify replacing PGlite or opening every view at startup.

## What the user waits for

Medians in **milliseconds**, three independent profiles per locale. Each interval is summarized separately, so medians need not add up. The first save runs after page startup and does not measure the time to first visible page content. A restart starts at viewer navigation after Chrome launches. Search is the average per synchronous local filter and DOM update over 50 inputs per run, excluding paint.

| Browser operation | English | Arabic |
| --- | ---: | ---: |
| Navigation to confirmed first save | 11,772.7 | 7,630.3 |
| Shell installation within that save | 602.4 | 463.0 |
| Database worker creation to ready | 4,652.5 | 4,230.4 |
| Initial public schema statement | 912.0 | 675.1 |
| Full offline restart to three rendered list items | 3,735.8 | 4,245.6 |
| Restart worker creation to ready | 1,686.8 | 1,580.8 |
| Restart schema statement | 849.0 | 957.5 |
| Remaining read, prune and DOM work after schema | 981.1 | 1,174.8 |
| Local search per input | 0.030 | 0.048 |
| Online event to refreshed list | 4,709.2 | 3,237.9 |
| Before probe during refresh | 1,637.4 | 1,444.0 |
| Deployment check including local cleanup | 490.2 | 377.4 |
| List fetch, validation and preparation | 17.0 | 20.1 |
| Commit through rendered refresh | 2,271.8 | 1,396.4 |
| Separate encrypted device store open including schema | 3,555.8 | 2,658.7 |
| First encrypted local write after open | 380.9 | 333.0 |
| Encrypted device store reopen offline | 1,800.3 | 2,237.5 |
| First restored local item read after reopen | 481.5 | 380.4 |

The browser sent one anonymous scope check (204) and one data request (200) per initial save and per refresh. Median loopback server handling of these two calls on refresh was respectively 1.8 and 9.2 ms in English, 1.2 and 13.7 ms in Arabic. Scope checking on the client includes deleting other deployments, even when none match. These are elapsed times, not Worker CPU or hosted network timings.

## Footprint

MiB means 1,048,576 bytes. These are medians from Chrome DevTools Protocol snapshots taken after the first save and after offline recovery, before opening the second store in each browser process.

| Measurement | English | Arabic |
| --- | ---: | ---: |
| Initial response bodies for FrontAgent assets | 31.91 | 31.91 |
| Cache Storage after installation | 16.01 | 16.01 |
| IndexedDB after public list only | 9.28 | 9.27 |
| IndexedDB after both stores on restart | 16.74 | 16.74 |
| Public worker used JS heap after first save | 15.91 | 20.62 |
| Public worker backing storage after first save | 47.19 | 101.26 |
| Public worker used JS heap after restart | 12.04 | 12.19 |
| Public worker backing storage after restart | 47.28 | 47.28 |

`Runtime.getHeapUsage` reports JS heap and backing storage separately. These snapshots exclude the rest of Chrome and are neither peak memory nor process RSS. Initial backing storage ranged from 47.19 to 101.34 MiB across the six runs. The intervals overlap and the sample is small. No language-specific memory or speed conclusion follows. `Storage.getUsageAndQuota` reports origin accounting rather than exact files on disk. The three-row response bodies were just 573 and 595 bytes. This mostly measures fixed costs and says little about scaling.

The primary run disabled the HTTP cache through Playwright routing. In two additional fresh profiles (one per language), routing was disabled, a loopback-only network setup was used and `offline-db/` assets were given an hour of HTTP cache freshness. Both controls passed the same recovery and refresh assertions. The server still sent 31.88 MiB of FrontAgent assets per profile. In all eight cycles, both `pglite.wasm` (9,465,583 bytes) and `pglite.data` (6,298,042 bytes) appeared once in installer requests and once in normal requests. One copy of this pair is 15.03 MiB. These are uncompressed local response body sizes, not deployed wire sizes. The [installer](../../packages/frontagent/src/offline/prepare.ts) uses `cache: 'no-store'` and populates Cache Storage separately. The [service worker](../../packages/edge-core/src/sw.ts) tries the network first. The control tests duplicate transfer, not a latency improvement.

## Reproduction

Use the built workspace and run from the repository root in PowerShell.

```powershell
$env:CHROME_CHANNEL = 'chrome'
node examples/cf-full/test/pglite-baseline.mjs 3
node examples/cf-full/test/pglite-baseline.mjs 1 --asset-cache
```

Node 26.7.0, Windows, headless Chrome 159.0.8154.112, 390 × 680 CSS pixels, fresh profiles in EN/AR, AR/EN, EN/AR order. This is a desktop browser with a narrow viewport, not mobile hardware. The harness emits JSON per completed cycle alongside the fixture checks. It adds timing marks in memory to the served copy of the public list module. No application files or published pages are instrumented on disk.

The loopback [fixture](../../packages/backend/test/offline-coverage.fixture.mjs) runs the real published Repeater, SQLite Saved View and a local approved-translation provider. It pins three permitted titles in one language per profile. Only the changed first title has a translated fixture value. A separate store uses the shipped database module, pgvector schema, encrypted codec and a synthetic local item (title repeated 80 times). The test driver retains the disposable key for the restarted browser. This tests local write and recovery, not passphrase recovery or a signed-in Builder session.

After fully closing the browser the test reopens the same profile. It drops loopback connections, sets the browser offline, checks service worker delivery, the correct language direction, three restored rows, zero list refresh attempts and local search. It verifies the encrypted item, changes the SQLite title, then reconnects and checks the updated text. A returned HTTP 503 is intentionally different from losing the network. An initial fixture used 503 and a subsequent trial left the browser online. Neither trial was included.

### Individual runs

The [timings and footprint CSV](m6-pglite-baseline.csv) contains the six primary runs followed by both cache controls. Filter `asset_cache` to `disabled` to reproduce the main tables. The additional Arabic cache control reported 176.27 MiB of worker backing storage immediately after initial save. Treat this as a reason to capture repeated memory samples, not as a peak or a cache effect.

| Run | First save ms | Offline rows ms | Refresh ms | Worker ready ms | First write ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| EN 1 | 11772.7 | 2875.8 | 2817.2 | 4652.5 | 300.7 |
| AR 1 | 7019.1 | 4245.6 | 3237.9 | 3988.1 | 301 |
| AR 2 | 7630.3 | 3170.2 | 2171.2 | 4230.4 | 333 |
| EN 2 | 8054.1 | 3735.8 | 4709.2 | 4402.5 | 380.9 |
| EN 3 | 12083.4 | 4486 | 5295.5 | 6711.1 | 694.8 |
| AR 3 | 11523 | 4920.3 | 5349.6 | 5754.5 | 593.5 |

All six primary cycles passed. Both asset-cache controls passed. `pnpm -r check`, `pnpm -r build`, benchmark syntax validation, evidence link checks and the Vercel snapshot comparison passed. The committed Vercel entry and rebuild both hashed to `bce8362034c9e61135511876b4212c4df47412d4`. No p95 estimate, throughput forecast or release qualification is implied. Outstanding P16 checks include migration interruption and rollback, real notes and vector search, Builder draft and export parity, and larger loads. No changes to production, DNS, customer data or application defaults.
