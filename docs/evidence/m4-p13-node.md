# P13 · Node startup and SQLite migration experiments

21 December 2026 · Isolated local measurements. Both candidates remain on `codex/p13-node-startup`. No deployment, publication, DNS change or hosted database access.

| Arm | Revision | Only change since the preceding arm |
| --- | --- | --- |
| A | `17a000c8` | [Merged main control](m4-p13.md) |
| B | `122676d0` | Bundle application imports for the Node entry |
| C | `131b12c8` | Acquire a native SQLite write lock before discovering pending versions and batch schema plus ledger writes |

## What changed

B lets esbuild resolve the Backend and core graph when building Node, including bootstrap imports that previously resolved back to the external Backend. It keeps edge-infra, the native libSQL driver, Hono and Zod under normal Node resolution. Node's require bridge covers CommonJS built-ins. The existing infrastructure package still owns the guarded network transport, the optional BullMQ driver and the dynamic Neon imports in the Postgres adapter. Login, permissions, session initialization and database readiness still run on the existing paths. This changes packaging. It does not move setup behind a successful health response.

C reuses the HTTP adapter's transaction implementation for migration work on ordinary native file URLs. It keeps ordinary application transaction capabilities unchanged. Memory stores, escaped and query-bearing file URLs, generic clients, D1 and Postgres keep their previous selection. Lock contention follows the existing bounded retry path, rechecking the ledger on each attempt. No changes to rollback commands or migration definitions.

## Paired Linux measurements

All times below are medians in milliseconds over six fresh and six restarted processes per arm. Each row measures its own interval. Totals are observed per run before taking medians. Feature time starts after the health response.

| Step | A · main | B · imports | C · imports and SQLite |
| --- | ---: | ---: | ---: |
| Fresh through health | 3,488.9 | 2,554.6 | 1,781.7 |
| Login | 70.5 | 77.0 | 73.6 |
| First authenticated page list | 17.3 | 16.3 | 17.4 |
| Create | 29.9 | 27.0 | 28.1 |
| Publish | 38.5 | 39.1 | 43.5 |
| First public render | 18.4 | 23.4 | 22.0 |
| After health through render | 173.5 | 183.6 | 188.0 |
| **Spawn through render** | **3,646.1** | **2,729.4** | **1,983.8** |
| Restart through health | 1,559.5 | 1,154.3 | 1,269.2 |
| Authenticated read with saved cookie | 18.1 | 18.8 | 22.0 |
| First public render after restart | 15.9 | 18.3 | 21.1 |
| After restart health through render | 33.9 | 37.4 | 42.0 |
| **Restart through render** | **1,596.4** | **1,195.7** | **1,311.2** |

- **Import change alone.** Loader diagnostics counted 1,224 → 514 distinct files at listen on both fresh and initialized volumes. B reached fresh health and first render sooner in six of six rounds. Restart health improved in five. The unpacked local Docker images were 729,127,510 / 738,890,061 / 738,895,550 bytes. B trades about 9.76 MB of image space for fewer runtime module loads.
- **Migration change alone.** C beat B in all six fresh starts and first renders. Fresh health fell another 30.3%. Restart health rose 114.9 ms (10.0%) and C lost five of six restart pairs. The adjacent identical builds varied by 203.7 ms for A, 160.3 ms for B and 21.4–51.7 ms for C on restart. The direct driver comparison below found a small reopen cost. It cannot account for most of the process gap.
- **End to end.** C reached fresh health 48.9% sooner and completed the fresh journey 45.6% sooner than A. Restart health was 18.6% faster overall. First-use latency alone was mixed. The extra 14.5 ms median after fresh health and 8.1 ms after restart health did not consume the startup gain. These six rounds cannot establish a tail-latency guarantee.
- **Decision.** Retain both revisions separately for review. Pause further runtime tuning. Before integrating, repeat initialized-volume starts and first authorized reads under controlled host load with identical-build controls. Revisit the packaging tradeoff if the first-use penalty repeats. Keep the SQLite change separate until the restart gap is resolved. Follow with the existing Vercel entry, HTTP libSQL and host parity work.

## Windows cross-check

Node 22.23.5, six alternating A/B pairs after a discarded warmup. The first paired comparison used the same installed workspace and identical application code. The Node entry grew from 341,214 to 10,095,965 bytes. The extra entry bytes include dependencies also present in the runtime image.

| Median ms | A | B |
| --- | ---: | ---: |
| Fresh through health | 7,676.7 | 4,722.4 |
| Login | 137.1 | 137.3 |
| First authenticated list | 36.2 | 42.8 |
| Create | 38.5 | 40.3 |
| Publish | 51.1 | 48.8 |
| Render | 43.3 | 47.7 |
| Spawn through first render | 7,985.7 | 5,018.3 |
| Restart through health | 6,779.4 | 3,660.2 |
| First authenticated read after restart | 55.9 | 68.3 |
| Restart through render | 6,883.8 | 3,792.7 |

B reached health and rendered sooner in every pair. The Windows first read after restart was slower in five of six pairs. Total time after health through the first saved page and render was 104.3 → 121.9 ms on restart. Avoid promising faster individual handlers. OS file caches can stay warm, and a process is cold even when its image is resident.

## SQLite integrity

The [driver probe](m4-p13-node/sql.mjs) switches only the migration capability on the final build. In six paired fresh-file and reopen runs the schema fingerprints matched. The old path issued 98 individual executes and one query. The new path used one ledger setup execute, one query and one batch of 97 statements, including all 34 version entries. Both reopened files used one setup call and one query, with zero migration batches. These counts describe driver calls. Filesystem flushes were not instrumented. The initial driver smoke test overlapped builds and is excluded from latency claims.

For [driver measurements](m4-p13-node/driver.jsonl) run [driver.mjs](m4-p13-node/driver.mjs) in the network-disabled C image. The control uses the sequential code path by omitting the optional capability. Fresh migration time alone fell from 798.44 to 19.65 ms. On initialized files, opening the runner, checking migrations and reading the ledger took 1.13 → 1.74 ms. Native libSQL detaches the connection when it opens a transaction. The next query can pay a small reopen cost. Avoid attributing the full process timing change to this step.

The new native test starts independent processes on one database, checks one installation and a no-op, then forces both a late SQL error and process termination after writes but before commit. The prior schema and ledger survive each fault and a subsequent valid upgrade succeeds. Both memory URL forms preserve their data. The first test invocation raced the Backend build and reached the old sequential code, which returned SQLITE_BUSY. The completed native build passed.

## Verification boundary

- Recursive `pnpm -r check` and `pnpm -r build` passed. All three clean Docker images passed the staged console gate. `pnpm quality:packages` passed eight guard tests, the dependency check and all 11 size limits. The first size invocation ran before standalone staging finished and failed with ENOENT. The rerun used the completed build.
- Both configured and open setup passed the fresh Node journey including login, publishing, editorial save and restore, stale edit rejection, session continuity, persistence and private route denial. State resolution, generated session secrets, Console pin and Vercel configuration passed on freshly generated outputs.
- Backend native migrations, existing migrations, HTTP-shaped transaction contention and bounded retries, backup and restore, offline Builder and offline sync passed. Infrastructure runner, D1 REST counts, PostgreSQL state, atomic write, bootstrap journal, row ownership, session, isolation, Node transport and browser exclusion tests passed. The Builder no-leak check passed.
- The full build regenerated `examples/cf-full/api/cms.mjs`. Its staged bytes matched `dist/vercel.mjs`. The tracked original was restored after testing. The [Vercel snapshot discrepancy](m4-p13.md) remains open. No generated host file is part of these two commits.
- This scope excludes live providers, hosted HTTP libSQL, clean downstream package installs, the full browser/offline model suite, optional BullMQ and hosted AI workloads, and CI. The local controls do not qualify any cloud host.

## Reproduce

Use a new empty scratch directory, the three Git objects and the Docker Desktop Linux context. Copy [build-docker.mjs](m4-p13-node/build-docker.mjs), [pair.mjs](m4-p13-node/pair.mjs), [linux.mjs](m4-p13-node/linux.mjs), [analyze.mjs](m4-p13-node/analyze.mjs), [driver.mjs](m4-p13-node/driver.mjs) and [sql.mjs](m4-p13-node/sql.mjs) there. Run from the repository root with Node 22. Only use unused image tags and an unused builder name.

```powershell
docker buildx create --name fb-p13-native-lab --driver docker-container --bootstrap
node "$t/build-docker.mjs" $t a=17a000c8 b=122676d0 c=131b12c8
node "$t/linux.mjs" $t trace
node "$t/linux.mjs" $t linux
node "$t/analyze.mjs" "$t/linux.jsonl"
node "$t/sql.mjs" $t
Get-Content -Raw "$t/driver.mjs" | docker run --pull=never --rm -i --network none --read-only --no-healthcheck --tmpfs /tmp:rw,noexec,nosuid,size=16m fb-p13-native-c:lab node --input-type=module -
```

The three image builds used clean Git archives and overlapped. Build timings are excluded. Run the SQL probe with the C packages built locally. To repeat the Windows A/B, build A and B with identical dependencies, retain A's `dist/node.mjs` as `dist/p13-control.mjs` beside B, then run `node "$t/pair.mjs" $t imports p13-control.mjs node.mjs` before changing the adapter or Backend. Use [recorded Windows rows](m4-p13-node/imports.jsonl) to compare. The Linux runner uses the same HTTP steps in each image's own working directory.

Each Linux trial uses a non-root, network-disabled container with a read-only root, disposable volume and no published ports. Start the clock just before spawning Node, wait for the listening message, then read the full response from the real health endpoint. Authenticate, list pages, create a page, publish locally and assert the anonymous page contains the test marker. Start a new process on the same database, use the original cookie to read the saved page, verify its public content and check unauthenticated API denial on both starts. Each HTTP request uses a new connection. Timings exclude container creation, image pulls and shutdown. Trial data and sessions are synthetic. No deployment credentials are supplied.

The file-count pass uses a synchronous Node loader hook in a separate process. It counts distinct file URLs before the listening message. It excludes built-ins and does not measure parsed code size or CPU time. Discard one initial A/B/C cycle and run each permutation once. The raw observations are [Linux timings](m4-p13-node/linux.jsonl) and [loader diagnostics](m4-p13-node/trace.jsonl). Small samples describe this machine. No claim about hosted p95, Cloudflare, Vercel or Deno startup follows.
