# P13 combined review on isolated main

2026-12-21 · [Control](https://github.com/drmoyassine/frontbase-framework/commit/17a000c8) · [Candidate](https://github.com/drmoyassine/frontbase-framework/commit/2f15ad4c641db40aa8ef908b32116de3e4d2dcd6) · [Contracts CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/50761483337)

## Scope and rollback

Branch `codex/p13-combined-review` starts at the fetched main `17a000c8`. No merge to main, hosting changes, package publication or production access. The planning worktree and the Study-in-USA worktree remain separate. Test accounts, databases and pages are disposable. This is local distribution evidence. Host qualification remains M5.

| Input | Integrated revision | Disposition |
| --- | --- | --- |
| `122676d0` | `935f8eb3` | Node application bundling. Preserve native package resolution. |
| `131b12c8` | `8633188b` plus `d6bf3bde` | Keep the migration fix with the contention repair. The original patch alone failed concurrent installs. |
| `d2fcf171` | `f7e3e3bc` plus `2f15ad4c` | Rebuild the tracked Vercel function after integration. Both input branches touched the build script. |

Keep the incremental publication writer, request-scoped Saved View reuse, first-edit index and lazy charts excluded. Compare the isolated tip with the control before promotion. For rollback use the previous complete artifact set from main. No migration definitions or ledger format changed. For a selective rollback revert the affected group in a separate review, regenerate the tracked Vercel entry, rebuild packages and rerun the same checks. Do not roll back user data.

## What broke and how it was checked

The native migration test failed during a concurrent installation, then failed in five of six fresh reproductions. In the trace one installer received `SQLITE_BUSY` at BEGIN. The other committed. The contender then acquired the lock but kept failing at COMMIT even though the migration ledger was already current. Bounded retries alone did not solve this. The same scenario passed five diagnostic repetitions with connection renewal.

The fix reopens the native file connection only on a busy transaction start. The existing migration loop retries and reads the ledger again. No new timeout, expanded retry budget, HTTP reconnect or changes to in-memory databases. The forced contention test now runs in a child process so Windows releases native handles before fixture cleanup. The repaired [native regression](https://github.com/drmoyassine/frontbase-framework/blob/2f15ad4c/packages/backend/test/migrations-native.mjs) passed ten consecutive repetitions and again in the final suite. This includes concurrency, a forced losing writer, rollback, process interruption, restart and memory isolation.

## Verification

- Windows, Node 22.23.5, pnpm 10.15.1. Frozen offline installation passed. An initial check before the build lacked generated translation declarations. The full `pnpm -r build` followed by `pnpm -r check` passed on the repaired code.
- All 17 targeted commands passed on the repaired build. These covered the [snapshot](https://github.com/drmoyassine/frontbase-framework/blob/2f15ad4c/scripts/ci/vercel-snapshot.test.mjs), [store handoffs](https://github.com/drmoyassine/frontbase-framework/blob/2f15ad4c/docs/evidence/m4-sync-control.mjs), FrontAgent SDK, runners, migration upgrade, concurrent HTTP-shaped transactions, bounded retries, failed DDL, authorization, publication, queries, translation and offline storage. Compatibility retained 252 conforming operations, zero violations, 31 externally disabled, 50 expected refusals and one blocked fixture. The tenant matrix passed 175/175 across 39 tables.
- **M3 stays closed.** Publication boundaries and integration passed, including review, activation, owner checks, rollback to v1, 10,049 programs at offset 10,032, and live Saved View and localized list tests. Preserve the earlier hosted restoration evidence. No new hosted CPU claim.
- **Offline recovery.** The initial test launch missed the local fixture helper. With its path corrected, real headless Chrome using disposable profiles restored a 12-card and 12-row layout after a full offline restart in both EN and AR. Each reconnected once with one authorized PUT. Account, role, tenant, revision and in-flight sync checks passed. Existing physical-touch evidence carries forward. Longer sessions, hardware performance and field INP were not measured again.
- **Host builds.** The repaired full build and targeted builds matched for the Node and Vercel entries and the 96 static files. The Vercel staged, rebuilt and committed bytes agree at SHA-256 `0c77fc2e5231f5260aa47e8748df6e2e29ec0a720e41f2b48561255b7e278269`. A preliminary comparison mixed two revisions and was discarded. The final same-revision check reproduced the existing Deno and Worker raw hash variation. The compared outputs match after ignoring strict-mode directives for diagnosis only. That comparison does not establish byte identity. Both Vercel and Deno artifact gates passed. Deno remains artifact-only.
- **Package gates.** All 11 packed and unpacked budgets passed unchanged. The full package was 28,566,429 bytes packed and 113,368,275 unpacked. Builder was 93,591 and 517,926 bytes respectively. The client exclusion check, SDK handoff, Vercel config, state resolver and its mutation suite, host and Worker smoke tests passed. Two CLI dry runs produced the same 100-file Vercel stage, including 95 public assets. The internal SDK archive stays out of the public stage.
- **Deployment guards.** Deployment gates passed, including 25 orchestration failure cases. A local setup run reported a Hyperdrive mutation timeout or escape under concurrent build load. The unchanged rerun caught that mutation with its original timeout and all 22 execution faults. The cause of the first failure is unknown.

- **Upgrade and rollback.** Built a file database with all but the final two migrations on one revision, wrote an Arabic sentinel, completed the ledger on the other revision, reopened, then returned to the first revision. Both directions preserved the schema fingerprint, every version and the sentinel. No migration was reapplied on reopen.
- **Contracts CI.** All 14 jobs succeeded on the pinned runtime revision, including the nine mutation groups. Test-only changes are identified separately below.

## Startup comparison

[All 36 observations](m4-p13-startup.csv) are in milliseconds. Pair by run and pair number. Subtract `restartMs` from `resumeTotalMs` for post-health time. `totalMs` and `resumeTotalMs` include the launch and restart respectively.

The existing control checkout `f76d916a` and main `17a000c8` have the same Git tree. Two local Node entries used their respective installed dependencies, fresh file databases and loopback ports. The harness checked health, admin login, an authorized list, creation, publication, the rendered marker, restart with the original cookie and rejection of an anonymous admin read. The first warm-up of the main control exceeded the 30 s observation cutoff. A new run used a 120 s observation ceiling for both entries without changing the application. Exclude one warm-up per arm, alternate AB and BA for six pairs and report medians. Concurrent local work and filesystem load limit interpretation. This is a local functional and directional comparison. It cannot replace the earlier dedicated restart study or establish hosted CPU.

| Measured interval | Main ms | Candidate ms | Candidate faster |
| --- | ---: | ---: | ---: |
| Fresh process to health | 6527.9 | 3353.9 | 6/6 |
| First login | 113.0 | 91.1 | 4/6 |
| First authorized list | 27.6 | 27.9 | 3/6 |
| Create | 32.4 | 32.0 | 3/6 |
| Publish | 35.3 | 36.0 | 3/6 |
| First public render | 32.0 | 31.6 | 4/6 |
| Fresh process through first render | 6779.5 | 3607.7 | 6/6 |
| Restart to health | 5811.4 | 2880.0 | 6/6 |
| Authenticated read after restart | 44.5 | 53.1 | 2/6 |
| Public render after restart | 37.7 | 39.3 | 2/6 |
| Restart through render | 5902.9 | 2974.2 | 6/6 |

The post-health read and render interval went from 82.1 to 93.1 ms, with individual paired differences from −27.7 to +39.5 ms. The repeat below keeps this question separate from time to readiness.


| Additional six-pair runs, median ms | Main | Candidate | Candidate faster |
| --- | ---: | ---: | ---: |
| Repeat · fresh through render | 5797.8 | 3815.7 | 5/6 |
| Repeat · restart through render | 3882.6 | 2557.7 | 6/6 |
| Repeat · post-health read and render | 54.4 | 74.7 | 1/6 |
| Idle · fresh through render | 4941.6 | 1951.9 | 6/6 |
| Idle · restart through render | 3328.9 | 1681.8 | 6/6 |
| Idle · post-health read and render | 55.3 | 54.1 | 1/6 |

The idle comparison ran without concurrent package installs or builds. Measure each paired difference before aggregating. Separate arm medians can move in the opposite direction from the majority of pairs. The candidate reached the first public render sooner in 17/18 fresh launches and 18/18 restarts. After health alone, the first read and render were slower in 14/18 pairs. Retain the bundle for its end-to-end startup gain. Treat post-health time as a measured cost and keep it visible in M5. These short runs do not establish a steady-state or request CPU improvement. No further tuning is scheduled.

## Installed consumers

The main package and ten standalones passed runtime imports and strict NodeNext and Bundler type checks for 102 and 101 export paths respectively. Both agent acceptance runs passed 33/33. The standalone compiler created the pure and full projects. The pure project installed, built and tested successfully.

The initial Node client stopped at an Undici parser assertion during the installed host test. The [test-only follow-up](https://github.com/drmoyassine/frontbase-framework/commit/f45d283b) drains the remaining successful HTTP bodies before the next request. The host phase resumed from the existing installation after verifying the full archive integrity, with a fresh database and the same status, authentication, asset, setup and public-page assertions. The fixture used the same probe function as the committed repair. This is a split verification run. No package contents changed.

All three generated-project CLI dry runs passed. The installed Node package, default Docker Compose project, local Worker with D1 and packaged Vercel function against the pinned local HTTP libSQL container passed health, first administrator, sign-in, Console HTML and JavaScript, create, publish, anonymous access and closed setup. The three generated hosts referenced the same Console entry. The package test runs the agent acceptance checks separately. This exercise verifies host access, not the quality of inference. The CI result above covers the runtime commit. The later test-only change was verified locally.

## Exit decision

M3 stays closed with the existing publication writer and Saved View reads. Keep all three P13 inputs together with the two runtime repairs for M4. Close the local integration review on this branch. No change to main. Preserve the prior EN/AR browser, touch and Builder measurements with their limits. Longer sessions, field INP, mobile hardware performance and the Arabic readiness signal remain unverified here. M5 should qualify the pinned runtime on isolated hosts, starting with uncached Cloudflare EN/AR, and account for the three earlier CPU terminations. Keep the 8 ms p95 objective directional. No public release, hosted libSQL service or production deployment follows from this result.
