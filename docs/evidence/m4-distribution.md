# M4 item 10 · Build and distribution baseline

2026-12-20 · [Architecture plan](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Comparison data](m4-distribution.csv) · [Package policy](../../scripts/quality/README.md)

**Hold promotion.** The planning branch built successfully but standalone Builder failed both size limits. The other ten packages passed. Correct the Builder overage first. No limits, dependencies, production services or DNS changed.

## Comparison

A is [main 8c605704](https://github.com/drmoyassine/frontbase-framework/commit/8c6057044040984e861f9f66e7bef0e9304f6c5c). B is [planning branch f9d41c22](https://github.com/drmoyassine/frontbase-framework/commit/f9d41c2284aa999d40f7d2c059f956f3c7f4ba80). Both refs were verified remotely before measuring. The comparison includes all branch changes since main. It cannot isolate the edit index.

| Local wall time | A | B |
| --- | ---: | ---: |
| Frozen install, populated store | 74.07 s | 72.22 s |
| Recursive build, including staging | 183.16 s | 128.94 s |
| Recursive check, after build | 63.58 s | 44.89 s |
| Package guards, dependency scan and dry pack | 44.20 s | 39.95 s (failed size gate) |
| API spec check with backend compilation | 33.98 s | 32.38 s |
| Client regeneration | 6.64 s | 5.89 s |

One sequential run per revision, A first. Store reuse, filesystem caches, machine load and task scheduling affect the comparison. The 54.22 s shorter build is directional. Repeat in alternating order before claiming a durable gain. The CSV records per-project start, end and elapsed time relative to the command. Jobs overlap. Never sum their times to estimate the wall clock.

### Where time went

1. **Console determines when the full app can start building.** On B it ran from 46.23 to 98.02 s. Community Vite reported 39.34 s and the embedded FrontAgent build another 5.79 s. On A Console finished at 102.15 s, then backend compiled for 35.09 s. On B backend overlapped Console and finished at 76.07 s. The branch adds a Console dependency on Builder, changing the build order. A different task scheduler could change the overlap. Backend and Console checks also overlapped on B.
2. **The same SDK is bundled twice.** All 14 standalone FrontAgent files matched the embedded SDK by path and SHA-256 on each revision (23,869,691 matching bytes on B). [Console mode](../../packages/frontagent/build.mjs) also builds a portable archive, verifies shared inference assets and stages the offline database and manifests. Only the common SDK build is a reuse candidate. B already ran the first SDK build in parallel with edge-core. Do not count its entire duration as recoverable.
3. **Distribution has separate costs.** After Console, the full example and package staging consumed another 30.9 s on B. The quality command spends most of its elapsed time after dependency reporting while computing gzip sizes for all 11 packages. Release packing produces actual files separately. Preserve the guard and measure the opportunity to consume the same verified tarballs before changing the build.
4. **Install remains material with zero downloads.** Both locks resolved 1,041 packages. The only lock change adds a local Builder link. Direct declarations rose from 244 to 245, still 166 distinct names. This comparison cannot predict a cold registry install.

## Distribution and browser

| npm package | Packed A → B (bytes) | Extracted A → B (bytes) |
| --- | ---: | ---: |
| Full | 26,708,346 → 26,748,410 | 103,351,960 → 103,496,562 |
| Console | 16,922,279 → 16,932,620 | 55,994,656 → 56,032,107 |
| Builder | 100,512 → 108,559 | 528,055 → 570,955 |
| Edge core | 507,438 → 512,071 | 3,263,450 → 3,278,991 |

The [reviewed limits](../../scripts/quality/package-sizes.json) for Builder are 103,493 packed and 543,548 extracted. B needs to shed **5,066 and 27,407 bytes** respectively. The five new descriptor files account for 42,646 of 42,900 extra extracted bytes, including 30,831 for generated stock controls. These controls power the [offline fallback](../../packages/console/src/lib/builder/registryDescriptor.ts). Test a more compact representation that reconstructs the exact controls. Preserve both descriptor imports, types, source maps, ordering, host overrides and offline behavior. Repack before drawing any conclusion about compressed savings. Do not reset the baseline as part of measurement.

The staged full and standalone admin trees matched byte for byte on each build. Both offline manifests resolved all 44 admin and 31 FrontAgent asset references. The Builder service worker matched the source build in both trees. B ships 53,292,281 bytes in that admin tree. FrontAgent accounts for 40,637,634 including 16,766,919 offline database bytes. These are overlapping disk sizes.

| Browser artifact | A raw / gzip bytes | B raw / gzip bytes |
| --- | ---: | ---: |
| Admin HTML references (entry, preload and CSS) | 4,606,199 / 1,273,754 | 4,642,188 / 1,281,856 |
| JavaScript directly under admin assets | 7,699,796 / 2,266,082 | 7,735,760 / 2,274,171 |
| Builder service worker | 631,280 / 169,503 | 632,068 / 169,716 |

Gzip level 6 per file. These rows overlap. The B entry script alone is 4,448,290 bytes raw. Measure route-specific imports before splitting it. The offline database and inference assets dominate disk size. Their size cannot be used to infer initial network transfer.

### Local dashboard visits

Both clean Chrome 159 visits reached initial setup. It loaded 311,662 decoded resource bytes per revision, excluding navigation. After creating disposable accounts on loopback SQLite, we visited the dashboard from an empty browser context and sampled same-origin resource timing nine seconds after load. There were no page errors or HTTP failures.

- With ordinary HTTP caching and external DNS blocked, A recorded 5,174,839 decoded bytes and B recorded 5,211,484. The main script appeared once. The active `/frontbase-admin/builder-sw.js` registration scoped `/frontbase-admin/builder/` on both. The server returned the exact expected script lengths and JavaScript content type.
- With Playwright request interception blocking external requests, HTTP caching disabled, the same window included offline preparation, repeated entry requests and inference WASM. A recorded 55,669,399 decoded bytes and B recorded 55,742,679. Each included 17,271,331 decoded bytes of offline database requests. Do not interpret that as blocking load size or attribute the difference to caching alone. The two snapshots captured different phases of background activity. Measure until offline preparation completes before changing preload policy.
- One visit per condition per revision. These are local resource observations. No production visitor traffic was sampled.

## Cold processes and hosts

| Median over five fresh Node processes | A | B |
| --- | ---: | ---: |
| Builder import | 926.4 ms | 470.5 ms |
| Edge core import | 684.7 ms | 456.7 ms |
| Backend import | 4,490.2 ms | 2,657.0 ms |
| Console asset locator import | 11.2 ms | 4.7 ms |
| Descriptor / built-ins imports, independently | absent | 6.6 / 7.8 ms |
| Launch through local SQLite HTTP health | 6,074.7 ms | 3,688.5 ms |

Backend was the slowest import on both builds. The B backend samples span 1,792.8–5,398.6 ms. Node health ranged from 5,136.9–6,966.7 ms on A and 2,761.0–5,882.5 ms on B. Machine conditions changed across the sequence. Startup and imports use separate processes and different entry points. Do not attribute the health difference to the backend import or claim a speedup without alternating repeats.

| Host | Local evidence on both | Unmeasured |
| --- | --- | --- |
| Node | Fresh SQLite setup, authentication, closed setup, admin assets, publish and anonymous fetch passed. | Deployed latency |
| Cloudflare | CLI dry run, local Wrangler and D1 passed the same functional checks. Full Worker gzip 1,468.5 → 1,471.8 KiB. | Hosted rollout, CPU and quotas |
| Docker | Scaffold and CLI dry run passed. Docker Desktop Linux engine pipe unavailable. | Layers, container launch and Compose checks |
| Vercel | CLI dry run and generated handler byte equality passed. Build-reported gzip 1,745.8 → 1,749.4 KB. | The HTTP libSQL fixture requires Docker. Function execution and hosted deployment remain open. |

Installed bytes in the full consumer package subtree including nested dependencies rose from 126,980,071 to 127,124,673. The whole consumer node_modules including type tools rose from 271,996,604 to 272,141,206. These are logical file lengths, excluding symlinks. Do not add these figures together. The archive already includes 10,153,794 bytes under node_modules.

## Verification and remaining work

The actual 11 tarballs per revision matched the compressed and extracted bytes from the policy run. Producing them in separate npm processes took 50.13 s on A and 44.11 s on B in aggregate. This excludes installation and type checking. All eight package guard tests passed on both revisions. The policy failure on B was confined to Builder.

The full consumer installed the tarball with TypeScript 6.0.3 and Node types 24.10.0. It took 87.48 s on A and 83.76 s on B. Runtime imports took 5.90 / 6.18 s. Strict NodeNext and Bundler checks together took 32.29 / 37.98 s. Different registry cache warmth and background load prevent a conclusion about timing regressions. The full package imported 97 → 102 paths. Standalone Builder imported 6 → 8 including `descriptor` and `descriptor/builtins`. Edge core imported 29 → 32 with `layout-enrichment`, `query-rows` and `directory/contract`. No prior export disappeared. Generated compiler projects built and tested.

The older main browser exclusion test stopped at a deleted Canvas.tsx before evaluating the bundle. Keep that failure on record. Running the updated [test](../../packages/builder/test/no-leak.mjs) against main in isolation passed. B passed directly. The test checked the Builder browser graph, Console and service worker for prohibited backend, driver and canary imports. The full example's client check, OpenAPI freshness and schema synchronization passed on both. Dependency changes remain outside this measurement pass.

## Reproduction and limits

- Windows 11 x64, i7-1165G7, eight logical CPUs, 16 GiB RAM, Node 26.7.0, pnpm 10.15.1 and npm 12.0.2. The full example requests Node 22. Repeat on the supported Node 22 runner before promotion. Both installs reported ignored dependency build scripts under the existing package-manager policy. No scripts were approved to bypass this.
- Use `git archive` for each pinned commit in its own fresh directory. Run `pnpm install --offline --frozen-lockfile`, `pnpm -r build` and `pnpm -r check` sequentially without the CI incremental flag. Time subprocesses and timestamp the first lifecycle command and final Done line per project. Neither revision starts with dist or node_modules. Both read the same local pnpm store. The OS file cache was not flushed. Lightweight monitoring and asset checks ran on the same workstation. Results include filesystem effects.
- For a source archive, recreate its tracked-file list in a temporary Git index from `git ls-tree -r -z --name-only` before `pnpm quality:packages`. Check exact inventory. Run the [browser exclusion gate](../../packages/builder/test/no-leak.mjs), backend `contracts:check`, Console `client:generate` and [client sync](../../scripts/check-client-sync.mjs). SHA-256 of sorted relative client file paths and contents separated and terminated by NUL was identical before and after generation and across A/B. The CSV records this digest plus hashes of the actual artifacts.
- Use the [consumer harness](../../packages/frontbase/test/release-consumer.mjs) in disposable copies. Timestamp the run helper, record npm pack output and use the populated local npm cache with the harness's empty npm configs. Require npm tarball installs outside the source trees. The standalone registry is loopback only. Standalone checks run in batches of up to three. Only invoke the local Cloudflare check from the final host matrix. Retain CLI deploy dry runs for all hosts. This is a subset of release qualification. Report guard and real pack times separately. Exclude live deployment, registry publication, hosted timing and M5 qualification.
- For each import sample, start a fresh Node process in the clean full consumer. Measure dynamic import time using the process clock, and spawn through exit from the parent. For startup use a separate new process, fresh SQLite file, ephemeral loopback port and a health poll with 20 ms backoff. Stop the process after HTTP 200. Five measurements of each in each build, same order. Report medians with all raw observations. These are cold processes with a warmable filesystem, independent of hosted latency or Worker CPU.
