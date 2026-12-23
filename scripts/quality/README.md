# Dependency and npm package checks

For the offline preview, the two updated baselines measure the staged Windows archives with the pinned PGlite worker and pgvector extension. The initial framework baseline is 32,456,747 bytes compressed and 121,994,506 extracted. The initial console baseline is 19,700,702 and 65,090,146 bytes respectively. Each ships one 20-file offline database directory of 16,766,919 bytes. The other nine archives contain none. The workspace loads the database after eligible sign-in. A public page visit alone does not. Test automatic page saving with `node scripts/test-frontagent-offline.mjs`, first-use visitor storage with `node scripts/test-frontagent-offline-app.mjs` and real store replication with `node packages/frontagent/test/offline-replication.mjs` after building the workspace.

Run these commands at the repository root with the pinned pnpm version.

```sh
pnpm install --frozen-lockfile
pnpm -r build
pnpm quality:packages
```

The contracts workflow runs the checks once per full build. Only the build job needs the staged npm distribution. The usual documentation and verified-merge paths still apply.

## Reviewing a dependency change

- `node scripts/quality/dependencies.mjs` checks the root plus direct workspaces in `packages/*` and `examples/*`. It compares installed versions from the frozen install. Different ranges can resolve to one version. A split requires the specific versions, consumer paths and reason in [dependency-policy.json](dependency-policy.json). Remove the entry when the split goes away.
- A declaration in multiple install groups fails. Peer contracts can coexist with a development copy. Transitive packages, peer-only contracts and missing platform-specific optional dependencies are outside this check.
- The unused-dependency check reads tracked JS and TS imports, exports, literal requires and dynamic imports, plus binaries in package scripts. Stage new source files before running it. Config plugins, ambient types, bundled runtimes and workspace packages consumed by file path can require an explicit indirect-use record. An exception expires when a static reference appears or the declaration is removed.
- Treat a warning as a review request. Verify the affected flows before removing any dependency. Existing candidates for separate review are root `c8` and console `@mcp-ui/client`, `@tailwindcss/typography` and `immer`. Static checks cannot prove reachability, detect every computed import or establish that code ships in a browser bundle.

## Reviewing archive growth

The [byte baselines](package-sizes.json) come from local npm 12.0.2 archives for the Phase 6 tree at `7e829391` on Windows. The guard compares `release:pack` with the staged package inventory. It uses `npm pack --dry-run --ignore-scripts --json` and reports each package's compressed and extracted sizes in the GitHub job summary. These measure archive contents only. Dependencies installed separately, browser transfer sizes and Docker images have different costs.

Each dimension permits 3% growth rounded up, with at least 1 KiB compressed or 4 KiB extracted for small packages. The comparison always uses the reviewed baseline. Passing a build never increases the limit. Missing archives and new packages without a baseline fail.

If a limit fails, inspect the file list with `npm pack --dry-run --ignore-scripts --json ./dist` from `packages/frontbase` or replace `./dist` with the affected `./dist/standalone/<name>`. Check for duplicate assets, stale outputs and bundled dependencies. For deliberate changes, include the measured bytes, cause and supporting tests with a targeted baseline edit. Reverting this change removes the checks without changing the distribution or application data.

### Browser agent runtime, 2026-12-14

The standalone agent includes one offline ONNX Runtime WASM module (13,479,978 bytes) for MiniLM alongside wllama. Its measured local archive changes from a baseline of 4,252,106 packed and 15,537,950 extracted bytes to 7,687,043 packed and 28,819,257 extracted bytes. Model weights are still downloaded separately. This runtime adjustment applies only to the standalone agent. The 3% rule is unchanged.

The full framework reuses its console SDK through the browser-runtime export. A local dry run measured 26,344,295 packed and 101,985,517 extracted bytes after deduplication. The [package consumer check](../../packages/frontbase/test/release-consumer.mjs) checks for one copy of each WASM module beside each exported SDK. The [wllama check](../../packages/console/wllama/verify.mjs) verifies the native module and the JavaScript bridge, including the self-hosted archive.

### Integrated backend archive, 2026-12-14

After integrating main at `e8e9045c`, the backend measured 2,410,314 bytes packed and 17,040,367 extracted, up from the reviewed 2,208,483 and 15,681,738. The [previous main build](https://github.com/drmoyassine/frontbase-framework/actions/runs/49295252030) already exceeded the old budget. The Google Ads v26 discovery catalog used for MCP validation has one generated module (672,705 bytes), one source map (344,973) and one declaration (390) in the standalone package. These account for 1,018,068 extracted bytes. The backend also gained installed MCP, OAuth and campaign handling. Keep the 3% rule and all unrelated baselines.

Run `node --test packages/backend/test/mcp-edge-rest.mjs packages/backend/test/frontbase-id.mjs` and `node examples/cf-full/test/marketplace-browser.mjs` after building. Provider transport is simulated. Package-specific tests run in the private Marketplace repository.

### Record localization archives, 2026-12-18

The compiler grew from 111,080 to 114,944 packed bytes and from 403,793 to 418,476 extracted bytes. It adds the shared PostgreSQL localization projection, its declarations and source map, and the single-statement directory list query. The translation archive grew from 62,428 to 64,833 packed bytes and from 373,230 to 384,927 extracted bytes. It adds the 8,823-byte installation SQL and typed approval metadata. Both standalone packages and the full framework retain the files needed to use the feature. These measured changes update only the compiler and translation baselines. The same tolerance applies to every archive. [Previous main candidate measurement](https://github.com/drmoyassine/frontbase-framework/actions/runs/50368902304/job/155390467863) · [Record localization candidate measurement](https://github.com/drmoyassine/frontbase-framework/actions/runs/50371872214/job/155400836893)

### Generative view helpers, 2026-12-23

The UI components archive grew from 4,975 to 6,173 packed bytes and from 13,302 to 17,181 extracted bytes. The package was a one-line placeholder. It now exports the shared generative view catalog (`GENERATIVE_VIEW_COMPONENTS`), strict saved-display validation (`sanitizeViewPreferences`), and the non-mutating table projection and bar-chart helpers (`projectGenerativeTable`, `canProjectAsBarChart`) used by the console. The build omits source maps: `dist/` is 4,237 bytes, and the license, manifest and README account for the rest. Supporting tests: `pnpm --filter @frontbase/console exec vitest run src/components/agent/WorkspaceView.test.tsx` (82 passing) and `node scripts/research/frontagent-runtimes/module4.mjs`. This measured change updates only the UI components baseline. The same tolerance applies to every archive.

