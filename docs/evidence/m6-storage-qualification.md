# M6 browser storage qualification and engine decision

2026-12-22 · [Roadmap](../history/plans/framework-local-first-sync.md#proposed-delivery-sequence) · [Earlier timings and first timeout](m6-storage-changes.md) · [Baseline](m6-pglite-baseline.md)

## P16 refresh diagnosis

The original English profile stopped showing records after the 204 scope check, 200 data response and transaction-start mark. The old trace ends there. It cannot prove whether storage, lock scheduling or a stalled host caused that particular failure.

A [controlled reproduction](../../examples/cf-full/test/pglite-baseline.mjs) queued a second holder of the public-list Web Lock for 17 seconds before the write. This exercises the same queue a competing tab uses. On the unchanged `b9486d9f` reader the transaction started 248 ms after reconnect and was durable at 704 ms. The competitor acquired the lock at 704 ms. There was no new readback or paint at the unchanged 16-second deadline. The viewer had released its lock after committing and queued behind the competitor to read the result. This is a sufficient cause of the same symptom. The original three-row run did not deliberately introduce contention.

The [viewer](../../packages/frontagent/src/offline/list-store.js) now reads the committed state before releasing the last list's lock. It still yields between lists, rechecks each subsequent copy and runs network calls outside transactions. Refresh can still wait for an earlier holder, the server or storage. It has no 16-second service guarantee. Pinned pagination also counts UTF-8 JSON bytes per page with array delimiters and rejects duplicate IDs. The final complete size check remains. For 2,000 records in 167 pages that cuts the number of row serializations for the running limit check from 168,332 to 2,000, without changing the number of server reads.

## Compatibility and recovery

The [upgrade fixture](../../examples/cf-full/test/pglite-upgrade.mjs) runs four separate Chrome launches per language against the same disposable profile. It serves the previous database client, store and worker from Git at `8a98952f`, using the installed PGlite and vector dependencies. It uses synthetic unlock material and records. The two clients use the same persistent schema and scope. This is a storage-client upgrade with stable database binaries.

1. Create an encrypted private note, its stored vector, two searchable vectors and a new offline Builder draft with the old client.
2. Open with the current client, recover the same content and edit the draft. In a separate pre-vector database, stop Chrome during a transaction after the first real column addition and an uncommitted sentinel update.
3. Reopen before bootstrapping the schema. Confirm neither column exists and the original sentinel survived. Retry through the real database opener and confirm both columns exist.
4. Return to the old client and recover the revised draft. On every launch, check the note, stored note vector, nearest permitted vector, prepared Builder page and the byte-for-byte JSON download from Builder's draft handler.

All eight stages passed. React controls were isolated from login and the admin shell. No actual user profile, server enrollment or external synchronization was involved. Separate shell tests exercise failed installation under a storage quota. This does not qualify a future database binary format change or power-loss durability.

## Scale and memory

Local headless Chrome, 390 × 680 CSS viewport, synthetic SQLite data, approved Arabic title fixture. Each cycle installs from loopback, restores after a full offline restart, exercises search and encrypted readback, then refreshes a changed title. Pinned lists use twelve rows per page, one scope request plus 21 or 167 record requests. The default viewed-only behavior is unchanged. Pressure runs retain a touched 48 MiB buffer in the viewer and signal critical memory pressure through Chrome before reopening the encrypted store and refreshing. No host memory exhaustion or physical low-memory device was simulated. Worker measurements are point samples before that allocation. The live buffer was checked again after refresh.

[Individual stage and memory samples](m6-storage-qualification.csv) use browser milliseconds and MiB. The final matrix below shows seconds from offline viewer navigation to populated rows and from reconnect to the updated DOM. Each cell is a single observation. Search and DOM timings exclude compositor presentation.

| Test | EN restart | AR restart | EN refresh | AR refresh |
| --- | ---: | ---: | ---: | ---: |
| 3 rows with competing lock | 3.06 | 4.16 | 1.92 | 2.28 |
| 250 under pressure | 3.16 | 2.79 | 2.66 | 1.48 |
| 2,000 under pressure, previous list reader | 3.34 | 2.86 | 5.06 | 6.13 |
| 2,000 under pressure, revised reader | 2.95 | 1.81 | 4.16 | 3.21 |

The checks require exact row counts, direction, search and reset, an encrypted item, expected page order and updated text within 16 seconds. The controlled lock case also checks readback before the competitor takes ownership. In the first corrected lock pair, refresh took 2.08 and 1.22 seconds. The first 2,000-row pair went from 2.92/3.20 seconds to 4.01/9.25 seconds (EN/AR). The final comparison reversed that direction. The revised worker showed 10.72/11.04 MiB JS heap and 47.55 MiB backing storage after the 2,000-row restart. The reference showed 10.98/10.71 MiB and 47.55 MiB respectively. The runs shared a host with other verification and had different background loads. There is no evidence for a general latency or p95 claim. Retain the lock fix for correctness and the page accounting change for its deterministic reduction in work.

### Cache footprint

Chrome 159.0.8154.112 on Windows reported different origin Cache Storage usage even with identical stored paths and body sizes. For example the last contention pair used 19.68 and 17.48 MiB. After the timed measurements the harness enumerated every cached database path and measured each body. Each of the 24 database paths transferred once. The revised pressure fixtures stored 23 bodies totaling 16,764,780 bytes. The contention fixture injected an additional 311 bytes of test code, bringing its total to 16,765,091 bytes. The remaining 5,976 bytes belonged to the network-only tracker. An initial check that expected all 24 responses to be cached exposed this difference. The test now checks the exact installed paths and total bytes. No duplicate stored database body accounted for the higher quota readings. The origin total includes other files and browser overhead. Its precise breakdown remains unknown.

### Regression checks

Workspace checks and build passed. Vercel's tracked and staged entry matched the build at `df0ac0a4322ad877d467fea991a68983bde8f23d`. The tests below passed, including partial failures, duplicate IDs, cumulative UTF-8 overflow, expiry, deployment replacement, multi-tab changes, tenant and permission checks, conflict recovery and the service worker no-leak gate.

## P17 decision

Keep one browser engine, PGlite. Skip the Turso WASM prototype for this cycle. The lock failure was in the viewer. The large list needed 167 server requests, independent of the local engine. Changing the database would leave both issues in place. This decision makes no claim about relative Turso performance.

Reopen only with a reproducible engine-specific bottleneck on a supported device. First isolate database startup, durability or memory from asset delivery, network reads and lock waits. Compare the same records, encryption and restart workload in one isolated prototype. Require repeatable end-to-end gains, vector search parity, interrupted upgrade recovery and rollback before reconsidering the default.

## Reproduce

Use a full Git checkout containing `8a98952f` and `b9486d9f`, installed workspace dependencies and local Chrome. Run from the repository root with no other benchmarks in progress.

```powershell
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
$env:CHROME_CHANNEL='chrome'
node examples/cf-full/test/pglite-upgrade.mjs
node examples/cf-full/test/pglite-baseline.mjs 1 --contend
node examples/cf-full/test/pglite-baseline.mjs 1 --pressure --rows=250
node examples/cf-full/test/pglite-baseline.mjs 1 --pressure --rows=2000 --reference
node examples/cf-full/test/pglite-baseline.mjs 1 --pressure --rows=2000
node examples/cf-full/test/offline-viewed-records.mjs
node examples/cf-full/test/offline-coverage.mjs
node packages/frontagent/test/browser-storage.mjs
node packages/frontagent/test/offline-replication.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node packages/edge-core/test/offline-database-assets.mjs
node scripts/test-frontagent-offline.mjs
Push-Location packages/compiler
node test/sw-no-leak.mjs
Pop-Location
```

Use `--contend --reference` for the expected failure. The test stops at the first timeout. Reference runs replace only the served list module in a fresh profile. All reported changes and checks were local. No production, DNS, hosted storage or customer accounts were changed.
