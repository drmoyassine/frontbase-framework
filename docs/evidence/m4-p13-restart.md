# M4 P13 · Controlled restart and first use

21 December 2026 · Local Docker Desktop Linux, Node 22.24.0. Both code changes are pushed for review. Production and DNS are unchanged.

**The 115 ms restart regression did not repeat.** In the main test the median paired difference was +19.17 ms. The interval includes zero and excludes +115 ms. Consecutive starts of identical code differed by 74.35 ms at the median. In a separate test switching only the transaction path, migrations and immediately following initialization cost an extra 0.96 ms together. The largest fluctuations occurred before database setup.

**Decision.** Retain both commits for review and stop tuning this path. The [fresh installation gains and rollback checks](m4-p13-node.md) stand. The restart comparison supplies no evidence for reverting the migration batch or adding a special no-op bypass. This evidence does not prove identical performance or identify the exact cause of each historical slow process. Move P13 to verifying the tracked Vercel entry against another clean build and the upload path. No M5 promotion.

## First use and readiness

All 96 measured plain restarts passed readiness, authenticated page retrieval, public rendering, anonymous denial and graceful shutdown. Values are elapsed milliseconds. B is imports only, C includes native SQLite batching. A positive paired change means C was slower. The two medians are descriptive. The comparison uses within-block differences, so the change need not equal the difference of those medians.

| Interval | B median | C median | Paired change | Conservative interval | C slower out of 24 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Spawn to listening | 749.76 | 774.76 | +19.64 | −29.96 to +50.93 | 14 |
| Listening through health response | 27.93 | 27.03 | −0.83 | −2.91 to +2.74 | 11 |
| Spawn through health | 783.23 | 802.37 | +19.17 | −30.67 to +53.49 | 13 |
| First authenticated page read | 14.61 | 14.13 | −0.33 | −1.46 to +1.80 | 10 |
| First public render | 13.54 | 12.62 | −0.31 | −3.58 to +0.87 | 11 |
| Both requests after health | 28.72 | 27.28 | −0.52 | −6.68 to +2.39 | 11 |
| Spawn through public render | 810.64 | 826.94 | +18.57 | −32.11 to +55.14 | 13 |

Restart differences were +28.20 ms in BCCB blocks and +5.58 ms in CBBC blocks. First-use differences were −0.52 and −0.69 ms respectively. The trial found no consistent transfer of startup cost to first use. These are restart measurements on initialized volumes, separate from first login or new installations.

## Where the time went

All 36 measured diagnostic restarts passed. Each had zero pending migrations. In the closest comparison, C and D run the same entry with the same installed adapter. Only D suppresses the new native migration capability at the migration call.

| Paired C minus D | Median ms | Conservative interval ms |
| --- | ---: | ---: |
| Spawn through start of database setup | +54.65 | −88.75 to +171.68 |
| Migration check | +0.45 | +0.11 to +0.71 |
| Session and seed checks until Console construction | +0.49 | +0.37 to +0.91 |
| Combined migration and session/seed checks | +0.96 | +0.48 to +1.63 |
| Spawn through health | +55.22 | −98.88 to +205.61 |

The migration hook cannot cause time already spent before it runs. In C versus D, nearly the entire median gap was already visible before database setup. In C versus B with B's original adapter, that earlier interval instead favored C by 34.29 ms. Time from database setup through health differed by −0.31 ms in that comparison. The combined migration and session/seed step was 0.89 ms slower with C. The extra work is consistent with write-lock acquisition and native libSQL reopening a detached connection on first reuse. These measures cannot assign the remaining variability to a particular module, host scheduling or filesystem state. Treat pre-database startup variation as the strongest explanation supported by the repeat.

## What was isolated

The [first six rounds](m4-p13-node.md#paired-linux-measurements) measured 1,154.3 ms for B and 1,269.2 ms for C. The 114.9 ms difference was a difference between two sample medians. The individual C minus B restart times were +16.5, +277.9, +111.8, +481.2, +79.8 and −120.8 ms. That test recreated the image environment and seeded a separate database per trial.

For the repeat, the [image recipe](m4-p13-restart/build.mjs) built the server entries for `122676d0` (B) and `131b12c8` (C) with the same pinned Node 22 base, dependency tree and Console assets. Both uninstrumented entries load C's installed infrastructure package. B ignores its extra migration capability. Separate diagnostic runs also load B's original adapter for B. The image was built locally and the builds finished before measurement.

The [probe](m4-p13-restart/probe.mjs) starts each pass in one non-root, network-disabled container with a read-only root, a disposable volume and loopback HTTP. It creates a synthetic account and page, publishes locally, stops the server and saves the initialized SQLite bytes. Before every trial it writes the exact same bytes to the same path, verifies equality and refuses unexpected journal files. It reuses the same cookie and session secret within that pass. Each trial starts a new Node process. The parent records elapsed time from spawn through the listening message and a completed database-backed health check. It then reads the saved page with the original cookie, verifies its ID, renders the public page and checks the marker. An anonymous API request must return 401. Each request uses a fresh connection. Shutdown and file restoration fall outside the timings.

The [plain pass](m4-p13-restart/plain.jsonl) excludes one warmup per arm. There are 24 four-start blocks, alternating BCCB and CBBC. This balances position and gives a pair of adjacent identical runs inside every block. Compute the mean of each arm's two observations within each block and subtract B from C. Report the median of those 24 differences. The middle pair estimates ordinary variation using the median absolute difference of adjacent identical starts. It is a noise reference, not an adjustment to the effect estimate.

The [diagnostic pass](m4-p13-restart/trace.jsonl) uses a separate fixture and one warmup per arm. A load hook times stages in the same process and checks zero pending migrations. D runs C with only the native hook suppressed at the migration call. Compare C with D to test the cost of taking the native transaction path. Twelve blocks cover all six permutations twice. The hooks add overhead, so only compare within this pass.

The [analysis](m4-p13-restart/analyze.mjs) uses the 7th and 18th sorted block differences for 24 blocks and the 3rd and 10th for 12. These are conservative intervals for the median paired difference under independent continuous block differences. Repeated runs on one machine can be correlated. Treat these intervals as local evidence. They do not establish a fleet-wide tail latency guarantee. File caches can remain warm. This repeat covers existing-volume process restarts and first reads. It excludes new installs, image pulls, container provisioning, cold filesystem caches and live providers.

## Reproduce

Copy the [build script](m4-p13-restart/build.mjs), [container runner](m4-p13-restart/run.mjs), probe and analysis to a fresh scratch directory named by `$r`. Use a checkout with both Git objects, Docker Desktop's Linux context, an unused builder and tag, and Node 22. No credentials or external database are needed for the trials. Building requires the base image and package downloads.

```powershell
node "$r/build.mjs" $r
node "$r/run.mjs" $r smoke 1
node "$r/run.mjs" $r plain 24
node "$r/run.mjs" $r trace 12
node "$r/analyze.mjs" $r
```
