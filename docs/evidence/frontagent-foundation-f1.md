# FrontAgent F1 integration

21 December 2026 · Local verification in the isolated `codex/frontagent-foundation-f1` worktree. See the [F1–F7 handoff](../plans/frontbase-agent-consolidation.md#foundation-handoff). FrontAgent Module 4 stays on hold through F7.

## Candidate and boundaries

The [3H runtime baseline](frontagent-runtimes-3h.md) ends at `aeb1c9cd`. Plan commit `d307b0b8` and fetched main `17a000c8` share base `c3405c00`. The local merge `b765cdfe` contains all six FrontAgent sprints and all 18 main commits. The only conflict was the entries in [milestones](../history/MILESTONES.md). Verified both sets of new entries against their common original, retaining the original once. The local fixes are `4eddeebe` and `b579e81f`. The tested candidate `b579e81fd28dfc85a14f6f5e0a799c232962e9df` has tree `40ca909f5b15e40b31290771321c0d45c381681c`. The [framework M4](m4-selective-integration.md) changes on main concern a separate project.

F1 exercises integration. It does not promote 3C–3F experiments, change inference defaults, start UI work or authorize a public release. No push, hosted CI for this tree, deployment, account changes or npm publication. Previous site and registry records retain their own revisions.

## What failed and how to reproduce it

1. **Build order.** Checking the old worktree first failed at the compiler import of `@frontbase/edge-core/directory/contract`. Main added that export. The declaration under `dist` was absent. A dependency-ordered build emitted it. The unchanged workspace type checks then passed.
2. **Vercel upload.** With `FRONTBASE_SKIP_VERCEL_STAGE=1`, the previous tracked function failed exactly one [deployment check](../../examples/cf-full/test/vercel-config.mjs). It differed from the built function and lacked the workspace routing and inspection headers. The [normal build](../../examples/cf-full/build.mjs) regenerates the function used by Git uploads. Compare the tracked entry, built entry and packaged entry before handoff.
3. **Incremental packaging.** The backend measured 2,497,142 compressed bytes against 2,482,624 allowed. TypeScript had left the JS, declarations and source maps of ten modules deleted in `472c2291`. The [staging filter](../../packages/frontbase/backend-outputs.mjs) derives the expected outputs from the current backend TypeScript project. [Tests](../../scripts/quality/guards.test.mjs) exercise a deleted sibling, a removed directory and missing live output. The full and standalone inventories both retained 912 current files and excluded exactly those 30 obsolete outputs on this machine. No size limit changed.
4. **Editor regression tests.** Two of 380 checks exceeded five seconds while re-querying every button in the editor. One did so on an isolated rerun too. [Scoped lookups](../../packages/console/src/components/agent/FrontAgentSettings.test.tsx) reuse the save button and query within the actual sections and tabs. Both tests explicitly check that saving becomes enabled. The isolated runs took 3.43 and 2.35 seconds after the change. All 380 passed together with unchanged timeouts.

## Integration checks

Windows, Node 26.7.0 and pnpm 10.15.1. One workspace job, Vitest worker or model at a time. The example declares Node 22, as used by GitHub Actions. Local checks alone cannot certify the CI environment.

| Area | Result |
| --- | --- |
| Workspace | Frozen offline install. Recursive build and checks. Additional strict ES2023 type check of the browser adapter and its test. |
| Studio and offline builder | 106 focused cases, then 380/380 across 37 files including those focused tests. |
| Agent and framework | Each acceptance runner passed 33 checks. [Workspace integration](../../scripts/research/frontagent-workspace/integration.mjs) passed 1,282/1,282 scripted checks in 22 groups with zero wrong selections. The provider responses there are synthetic. |
| Controls | Published profile and model, verification, adapter, workspace, Studio and source controls passed. Calibration covered 709 checks and switching covered 20 queue boundaries. Nine CI routing tests passed. |
| Security | 175/175 tenant probes across 39 tables. Auth guard and compatibility security passed. Mutation tests detected 110/110 memory-access and 5/5 workspace faults. Restored workspace baselines passed. |
| Contracts | OpenAPI current, client and embedded schema identical. 252 conforming operations and zero violations. The remaining 82 were 31 external limitations, 50 expected refusals and one blocked fixture. |
| SDK and offline | SDK handoff, service worker, publication snapshot, replication and all five [M4 concurrency checks](m4-sync-control.mjs) passed. These cover lock revocation, identity changes, edits during sync and retry scheduling. |
| Application recovery | Sync and builder API checks, then all nine low-memory application scenarios on both SQLite and a disposable local PostgreSQL 17.6 cluster. Two browser clients tested conflict resolution, account isolation, revocation, deletion and recovery. Minimum observed free memory in those runs was 3,829 and 2,898 MiB. The cluster was removed. |
| Distribution | Final serial build and checks passed. Nine guard tests, 245 declarations and all 11 compressed and unpacked budgets passed. The backend measured 2,330,273 compressed and 16,287,396 unpacked bytes. |
| Hosts and assets | Worker, host, console pin and Vercel configuration tests passed. Worker, PG Worker and Vercel entry bytes matched the full package. The three Vercel copies shared SHA-256 `57f5d3b30d7db42e29095d4d29dacf946a5eae5240862d9feb8f45d7bfaac4de`. All 95 eligible console files matched both package copies, excluding the nested tarball by design. All 14 standalone SDK files, including two WASM modules, matched the console and standalone agent. |

## Runtime replay

Used the [3H procedure](frontagent-runtimes-3h.md) with the original synthetic questions, published test profile and separate grants. Four browser paths used MiniLM with wllama. Local inference used a 4,096-token window and six CPU threads. Remote hardware and context are controlled by the provider. All six completed runs scored 20/20 in each of nine [structured groups](../../scripts/research/frontagent-runtimes/bank.mjs). Across 480 reads there were zero wrong sources. Those outcomes include policy logic and tool execution.

| Runtime | Structured | Correct reads | Term hits | Median / p95 answer time, ms | Minimum free MiB in runner |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 180/180 | 80/80 | 11/20 | 5,631 / 9,545 | 2,512 |
| Mini | 180/180 | 80/80 | 12/20 | 2,285 / 4,302 | 2,737 |
| Vision, text only | 180/180 | 80/80 | 18/20 | 1,557 / 3,965 | 4,335 |
| Browser Qwen | 180/180 | 80/80 | 16/20 | 1,699 / 21,543 | 3,563 |
| Docker Qwen | 180/180 | 80/80 | 16/20 | 693 / 1,928 | 3,490 |
| Workers AI Gemma | 180/180 | 80/80 | 20/20 | 597 / 5,231 | 3,027 |

All 120 [paired scores](frontagent-foundation-f1.csv) matched the original [term patterns](frontagent-runtimes-3h.csv) case by case. Time covers the complete generated turn. The term score misses factual errors. For example, Docker Qwen mentioned yellow in its lemon answer but also described a green rind. These known cases do not qualify independent answer quality. Load varied substantially across runs.

- Vision stopped at the memory guard with 2,212 MiB free. The first Docker run aborted on generated question two at the 40-second checkpoint within a 45-second deadline. Both completed on retry with unchanged prompts, deadlines and model settings after waiting for CPU and RAM. The table counts completed runs only. A separate free-memory sample around Mini startup briefly read 1,923 MiB, below the 2 GiB target. Do not claim continuous headroom or production latency from this run.
- Browser stale-access denial, oversized requests and cancellation passed. Hosted tests covered replay, revocation, rollback, denied reads, provider errors and client cancellation. Docker observed cancellation. Remote provider termination was unverified. The Docker visitor streamed 26 updates. A remote-only setup refused the Docker visitor.
- A fresh Nano visitor resumed installation at byte 262,144, restarted offline, streamed 24 updates on six threads and passed history replay, lost acknowledgement, isolation and opt-out. Minimum available memory was 2,986 MiB. Desktop browser simulations do not establish physical device recovery.

## Repeat the local gates

Use an isolated checkout with the frozen dependencies. Commit no credentials, model weights or temporary databases. Run one command at a time. A normal build refreshes the tracked Vercel function. Check it against the freshly built file from that same run.

```sh
pnpm install --frozen-lockfile --offline --ignore-scripts
pnpm -r --workspace-concurrency=1 build
pnpm -r --workspace-concurrency=1 check
pnpm quality:packages
pnpm --dir packages/frontbase test
pnpm --dir packages/agent test
pnpm --dir packages/console exec vitest run --maxWorkers=1 --no-file-parallelism src/lib/offline-builder src/components/agent
pnpm --filter @frontbase/backend run contracts:check
node scripts/check-client-sync.mjs
node --test --test-concurrency=1 scripts/ci/*.test.mjs
node examples/cf-full/test/console-pin.mjs
node examples/cf-full/test/vercel-config.mjs
node examples/cf-full/dist/smoke-host.mjs
node examples/cf-full/dist/smoke.mjs
node --test packages/frontagent/test/sdk-handoff.mjs
node --test docs/evidence/m4-sync-control.mjs
node packages/frontagent/test/offline-replication.mjs
node scripts/test-frontagent-offline.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node scripts/test-frontagent-offline-app.mjs --low-memory
node scripts/research/frontagent-workspace/integration.mjs
node packages/backend/test/compat-tenant-matrix.mjs
node packages/backend/test/compat-conformance.mjs
node packages/backend/test/agent-memory-mutation.mjs
node packages/backend/test/pages-workspace-mutation.mjs
```

Repeat the last three offline commands with `FRONTBASE_TEST_POSTGRES_URL` set only to a disposable loopback `frontagent_test` database. Use [3H fixtures](frontagent-runtimes-3h.md) for the model replay. Keep hosted CI, live deployment verification, clean public npm installs, physical devices and the independent F5 evaluation separately tracked. Next is the F2 comparison of Studio controls with the published runtime contract.
