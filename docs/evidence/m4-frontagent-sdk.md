# M4 item 10 · FrontAgent SDK build reuse

2026-12-20 · [Architecture plan](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Initial distribution measurements](m4-distribution.md) · [Builder size repair](m4-builder-size.md)

**Keep the change for review.** The default recursive build now compiles the visitor SDK once. The paired SDK and packaging measurements improved in both orders. This is build-time evidence only. Production, DNS, npm releases, dependencies and package limits are unchanged.

## Build contract

[FrontAgent](../../packages/frontagent/build.mjs) still builds a clean portable SDK for standalone builds and prepack. [The reuse check](../../packages/frontagent/sdk-handoff.mjs) stores only fingerprints under the ignored FrontAgent `.tmp` directory, outside both distributions. Console checks the build inputs and reads and verifies the output bytes before staging them. It rebuilds when the SDK is missing, changed, incomplete or cannot be verified. A Console build with no preceding SDK build is supported.

- Inputs cover the build scripts, SDK source, visitor HTML, notices, package manifests, shared Console source and wllama files, built Agent files, TypeScript configuration, pnpm lock and Node environment. This assumes the workspace's frozen installation. Locally patched dependency contents under node_modules are outside this check. Custom Vite variables and FrontAgent production env files bypass reuse.
- Both Console modes use the same packaging path. Compare ORT and wllama bytes against the already-built Console references. Pack the portable SDK before adding the offline database. Generate the visitor and admin manifests last. No runtime caches or shared filesystem links are introduced.
- The [regression test](../../packages/frontagent/test/sdk-handoff.mjs) runs in the existing [offline job](../../.github/workflows/contracts.yml). It checks changed inputs, missing, altered and extra outputs, and a custom environment.

## Local comparison

A is [the pushed baseline](https://github.com/drmoyassine/frontbase-framework/commit/c674a41185fbb8e394588c310cd0b9d59da90339). B is `2d47f9ff`. Windows x64, Node 22.23.5, pnpm 10.15.1, npm 11.19.0, same frozen installation, populated store and local machine. All measurements are process wall time in seconds. No registry downloads.

| Order | Standalone SDK | Console packaging including SDK | Combined | SDK compilations |
| --- | ---: | ---: | ---: | ---: |
| 1 · A | 7.56 | 14.11 | 21.67 | 2 |
| 2 · B | 8.19 | 3.19 | 11.38 | 1 |
| 3 · B | 7.38 | 3.23 | 10.61 | 1 |
| 4 · A | 6.92 | 8.44 | 15.36 | 2 |

To repeat, build the workspace prerequisites once. In a disposable copy start each timed pair without the two SDK output trees or receipt. Preserve the compiled admin app and seed its FrontAgent assets folder with the same three inference assets. Time `node build.mjs` in packages/frontagent and then `node ../frontagent/build.mjs --console` in packages/console. Include the receipt checks, offline staging and npm pack. Compare the resulting files to the complete baseline after each pair.

The two savings were 10.29 s (47.5%) and 4.75 s (30.9%). In separate clean-output `pnpm -r build` runs, A took 345.78 s and B 153.38 s. Community Vite alone took 92 s and 42.88 s respectively, before SDK staging. Those unrelated timings varied considerably. One full run per version cannot attribute the workspace difference to SDK reuse. The repeatable finding is removal of one compilation and faster combined SDK packaging. No claim about page speed or hosted builds.

## Verification

- Matched SHA-256 by path across 14 SDK files (23,869,691 bytes), 88 Console files and 88 example admin files. Matched all 19 portable archive members and the archive itself (`frontbase-frontagent-0.1.1.tgz`, SHA-256 `a259ddcba922ba4edc1b01a95ae7f4909dc47b66406325ab98fa8d1e02445c35`). The archive excludes offline-db.
- Recomputed both manifests over the named files. Admin has 44 entries (`2ddc5b43ad68fc0298e948eb`), visitor 31 (`b00e1f88df844f6711bf2eb9`). Both versions matched. The 20 database files remain present. The [self-host staging step](../../packages/frontbase/stage.mjs) excludes the downloadable archive. Comparing like for like, all 87 files in each full and standalone admin distribution and 14 Agent browser files matched their corresponding baseline.
- Across the complete staged tree, 8,324 of 8,326 files were byte-identical. The two generated ES modules `app/dist/worker.mjs` and `app/dist/vercel.mjs` contained three and six additional `"use strict";` directives respectively. Removing those directives in memory for comparison left identical bytes. No generated code was patched. No hosted behavior is inferred.
- `pnpm -r build`, `pnpm -r check` and `pnpm quality:packages` passed including eight guard tests and all 11 package budgets. The Console archive remained 16,932,620 packed and 56,032,107 extracted bytes. Builder remained 93,591 and 517,926. No limits changed.
- `node --test packages/frontagent/test/sdk-handoff.mjs` and `node packages/console/wllama/verify.mjs --dist` passed. Separately, with the standalone output moved aside, running the Console packaging step rebuilt the identical 88-file tree. Seeding the embedded directory with deliberately incorrect wllama bytes caused the expected inference mismatch failure on reuse. Restored and verified the original two trees.
- `node packages/frontagent/test/offline-replication.mjs`, `node scripts/test-frontagent-offline.mjs` and `node scripts/test-frontagent-offline-app.mjs` passed. Covered PGlite, pgvector, SQLite, interrupted upgrades, quota recovery, two-device conflicts, identity separation, revocation and replay. The Console Vitest selection for offline-builder, registryDescriptor and sessionRecovery passed 55 tests in seven files.
- Repeated the [cold restart exercise](m4-restarts-touch-and-published-pages.md#editor-recovery) in Chrome 159 with synthetic loopback accounts. English LTR and Arabic RTL each recovered the expected mixed draft, both 12-row widgets and exactly one authorized PUT on reconnect.

The community build was exercised locally. Cloud mode shares the packaging command but was not built separately. Remote CI, registry publication, Docker, hosted Workers and Vercel were outside this comparison. Next, measure image layers and cold startup on an isolated Docker daemon.
