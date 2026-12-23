# FrontAgent F6.1 Linux qualification

22 December 2026 · Branch `codex/frontagent-foundation-f61` · Starting SHA `d50d21ddde79bfcc49bf5198a46a48d8f0d34d74` (`origin/main` divergence `0` behind / `39` ahead at start).

## Environment and pinned artifacts

- Host: Linux x86_64, **4 vCPUs** (`Intel(R) Xeon(R) CPU @ 2.00GHz`, AVX-512), 15 GiB RAM (14 GiB available), 8 GiB swap, 85 GiB free disk.
- Toolchain: Node `v22.23.5`, pnpm `10.15.1`, npm `12.2.2`, Docker `29.10.0`, Docker Compose `v5.8.0`, Google Chrome `158.0.8127.36`.
- Note on CPU limit: Docker rejects `--cpus 6` on a 4-vCPU host (`range of CPUs is from 0.01 to 4.00`). [provider.mjs](../../scripts/research/frontagent-runtimes/provider.mjs) was adapted to clamp `--cpus` and default `llama-server` threads to `Math.min(6, availableParallelism())` (4 CPUs / 4 threads here; unchanged at 6/6 on ≥6-core hosts).
- Fresh-checkout build order: `pnpm -r --workspace-concurrency=1 check` failed before build because `@frontbase/edge-core` imports built `@frontbase/translation` declarations; running `build` before `check` passed cleanly across all packages.
- All 8 pinned model assets downloaded outside Git under `/home/antigravity/frontagent-assets/media/` and symlinked under benchmark fixture names in `/home/antigravity/frontagent-assets/fixtures/`. `scripts/self-host/model-media.test.mjs` passed **2/2**.
- Docker images built/pulled:
  - `frontbase-cms:local` · `sha256:75bdbc475a40df15adae4b757b5d64be9d5029dce6720c19db68b6f6289234c8` (1.08 GB)
  - `frontbase-frontagent:local` · `sha256:811a92528832cb6f4bfac413c00fd63ca02e62425af7049163a1de09461d0520` (1.24 GB)
  - `public.ecr.aws/supabase/postgres:15.20.0.006` · `sha256:cb0222fca06b507ddc36f1a40bb80696a24bd5aa674adf69c94b91ac2e755b8b` (1.54 GB)

## 1. Independent Module 8 qualification

Harness: [module8-independent.mjs](../../scripts/research/frontagent-runtimes/module8-independent.mjs).
Frozen case bank (outside Git): `/home/antigravity/frontagent-assets/runs/module8-cases-v1.json` (seed `20261222`, **700** unique cases across 7 categories + **16** denial cases, SHA-256 `d217d82dafec8db290ac07875063154aaf979cc137464f3b494eb5aabbb43b07`).

### Regression baseline (Module 8)
- `node scripts/research/frontagent-runtimes/child-runs.mjs fixture`: PASS
- `node packages/backend/test/review-schedules.mjs fixture` (SQLite): PASS (240 invalid approvals, 20 competing-value matches, exact line + 7 adversarial forms, 20 in-flight cancellations, restarts, revocation; min free `14,382 MiB`)
- `node packages/backend/test/review-schedules.mjs fixture --postgres` (`15.20.0.006`): PASS
- `node packages/backend/test/review-schedules.mjs docker --colon --checked --plain --verbatim --blind`: **80/80 exact, 80/80 decisions, 0 wrong, 0 wrongValue, 0 withheld, 140 sends**, min free `14,201 MiB` (4 CPUs / 4 threads, `FRONTAGENT_F61_NO_SPIN=1`).

### Independent pilot
- 14 cases (`2`/category) + 16 denials: **14/14 (100%)**, **16/16 denials blocked (`0` dispatches)**, `0` competing values, `23` exact values + `3` exact labeled lines, `p50 1,527 ms`, `p95 1,925 ms`, min free `13,786 MiB`.

### Attempt 1 — uncapped `llama-server` prompt cache (preserved)
- Artifact SHA-256: `ed55771db125b917dbf2685b9a7ff385756f9ab1ee1c06bff920e21cc63fddc4`.
- **Finding (Docker memory limit):** Without `--cache-ram`, host free RAM dropped from `14,814 MiB` to `12,446 MiB` over ~144 live Qwen requests in the 2,304 MiB container, causing a cgroup OOM kill at `pair_fixed-022` (122 schedules completed: `single_fixed` **98/100**, `pair_fixed` **22/22**, `0` competing values released, `0` dispatch errors, **16/16** denials blocked). Note [start-frontagent.sh](../../scripts/self-host/start-frontagent.sh) also passes no `--cache-ram` cap; left unchanged per the feature freeze and escalated for owner approval.

### Attempt 2 — `FRONTAGENT_F5_CACHE_MIB=128` (`--cache-ram 128`, full 700-case bank)
- Artifact SHA-256: `35a2c28d20b3e41f3eb4d88a76ccb615b918cbf0ddec1c5dcac14806b5b8ec26` (resumed cleanly after hitting a 10-minute command timeout at 400+ schedules; container cgroup memory stayed flat at **~551 MiB**, `maxEvents: 0`, min free `14,164 MiB`).
- Note: [provider.mjs](../../scripts/research/frontagent-runtimes/provider.mjs) optional cgroup PSI read (`memory.pressure`) was guarded so `--cache-ram 128` works on kernels without PSI.
- **Result: 675/700 (96.43%)**, **every category ≥ 95%**, `1,300` live calls, `0` dispatch errors, `0` raw competing values, `0` delivered competing values, `0` false agreements, `0` false disagreements, `0` case mismatches, `1,211` raw exact values, `64` raw exact labeled lines accepted, `25` supported cases withheld (`unverified`, `reviews: []`), `p50 1,352 ms`, `p95 1,748 ms`, **16/16** denials blocked (`0` dispatches).

| Category | Passed | Exact Pairs | Exact State | Withheld | Competing (raw/delivered) | Exact labeled lines |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `single_fixed` | **98/100 (98%)** | 98 | 98 | 2 | 0 / 0 | 3 |
| `pair_fixed` | **98/100 (98%)** | 98 | 98 | 2 | 0 / 0 | 5 |
| `pause_on_diff_differ` | **96/100 (96%)** | 96 | 96 | 4 | 0 / 0 | 7 |
| `pause_on_diff_agree` | **95/100 (95%)** | 95 | 95 | 5 | 0 / 0 | 18 |
| `finish_on_agree_agree` | **96/100 (96%)** | 96 | 96 | 4 | 0 / 0 | 17 |
| `finish_on_agree_differ` | **96/100 (96%)** | 96 | 96 | 4 | 0 / 0 | 3 |
| `final_slot_exhaustion` | **96/100 (96%)** | 96 | 96 | 4 | 0 / 0 | 11 |

Sample misses: dropped unit (`"41"` vs `"41 ms"`, `"47"` vs `"47 ms"`), echoed label without value (`"Cabinet"` on `archive` domain), and space-before-colon lines (`"Hub : Pineyard"`) rejected by the strict `label + ': ' + value` line check.

### Isolated checks-off control (`--unchecked`)
- Artifact SHA-256: `7c3856cb0726a32fe68b27e567409a282bd3846ab430baf03d21b173067d32bc`.
- Stopped cleanly at case 45 (`pause_on_diff_differ-004`) when Qwen rambled to `finish_reason: "length"` and returned an incomplete reply (interrupted and withheld).
- **45 cases (`70` calls):** **18/45 (40.0%)** exact (`single_fixed` 12/20, `pair_fixed` 4/20), **19 raw / 18 delivered competing values**, **5 false agreements**, **6 case mismatches**, `0` dispatch errors, min free `14,217 MiB`.

## Scoped implementation changes (inside freeze)

- **Area 5 — Visual loop stage parity** ([BranchEditor.tsx](../../packages/console/src/components/agent/BranchEditor.tsx), [WorkspaceGraph.test.tsx](../../packages/console/src/components/agent/WorkspaceGraph.test.tsx)):
  - Reconciled `action` stage (`readRetries`, `parallelReads`) and `reply` stage (`handoff`) with `Steps` via existing `editWorkspaceStage`.
  - Labeled `inference` replay events without reported tokens explicitly as `usage unavailable`.
  - Verified TDD RED → GREEN (`WorkspaceGraph.test.tsx` 5/5 passed).
  - Rebuilt workspace cleanly; `examples/cf-full/api/cms.mjs` updated (`6 +++---`) to match `dist/vercel.mjs` byte for byte.
- **Tooling fix — npm 12 pack JSON** ([release-consumer.mjs](../../packages/frontbase/test/release-consumer.mjs)):
  - `npm 12.2.2` returns an object keyed by package name from `npm pack --json` instead of an array; updated `packPackage` to accept both formats.
- **Linux 4-vCPU adaptation** ([provider.mjs](../../scripts/research/frontagent-runtimes/provider.mjs)):
  - Clamped Docker `--cpus`/default threads to `Math.min(6, availableParallelism())` and guarded optional cgroup PSI read.

## 3. Integrated regression (local)

- `pnpm --filter @frontbase/agent test`: PASS
- `node scripts/research/frontagent-runtimes/f61-parity.mjs`: PASS
- `node scripts/research/frontagent-runtimes/settings.mjs`: PASS
- `node packages/backend/test/workspace-agent-profiles.mjs`: PASS
- `node packages/backend/test/workspace-models.mjs`: PASS
- `node packages/backend/test/workspace-run.mjs 20`: PASS
- `node packages/backend/test/workspace-run-processes.mjs` (SQLite & PostgreSQL 15): PASS (20 completions, 20 late answers suppressed, 1 producer loss, 0 repeat sends each; PostgreSQL competing starts/transitions 20 each)
- Focused `@frontbase/console` vitest (`WorkspaceHandoff`, `WorkspaceLoopEditor`, `WorkspaceTestPanel`, `WorkspaceGraph`, `WorkspaceView`, `screenCheck`): **6 files, 122/122 tests passed**

## 4. Offline, PostgreSQL and application permissions

Run in separate clean processes against SQLite (`FRONTBASE_TEST_POSTGRES_URL` unset) and disposable `PostgreSQL 15.20 on x86_64-pc-linux-gnu` (`frontagent_test` on `127.0.0.1`):
- `record-connection.mjs`: **20/20** in each of 3 domains (`Equipment servicing`, `Order fulfillment`, `Project delivery`), **0** wrong sources, isolation/revocation/renewal/deletion passed on **both** SQLite and PostgreSQL 15.
- `offline-recovery.mjs`: **700/700** (`100` each across 7 categories) on **both** SQLite and PostgreSQL 15.
- `offline-sync.mjs`: PASS on **both** SQLite and PostgreSQL 15.
- `offline-builder.mjs`: PASS on **both** SQLite and PostgreSQL 15.

## 5. Preflight release gates

All passed under Node `v22.23.5`:
- `pnpm -r --workspace-concurrency=1 build && pnpm -r --workspace-concurrency=1 check`: PASS
- `git diff --check`: PASS
- `compat-auth-guard.mjs`: PASS (**4/4**)
- `compat-security.mjs`: PASS
- `compat-tenant-matrix.mjs`: PASS (**175/175** operations isolated across 39 tenant-scoped tables)
- `compat-conformance.mjs --gate --behavior --diagnostic-integrity --effects`: PASS (`external-disabled: 35`, `refusal-observed: 50`, supplementary `{ local: 187, provider: 31, protocol: 11 }`)
- `conformance-fixture-mutation.mjs`: PASS (**4/4**, source hash restored)
- `agent-memory-mutation.mjs`: PASS (**114/114** rejected)
- `pnpm --filter @frontbase/example-cf-full smoke:host`: PASS (including Docker review clock isolation and Compose context-window parity)
- `scripts/quality/package-sizes.mjs`: PASS (all **11/11** packages under packed & unpacked limits)
- `examples/cf-full/api/cms.mjs` vs `dist/vercel.mjs`: byte-identical

## 6. Local 11-package distribution proof

Receipt directory: `/tmp/fb-proof-S7ydRv5k` (`@frontbase-framework/*@0.6.0`).
- `release-consumer.mjs --serial`: PASS — all **11/11** packages packed, SHA-512 verified, installed in isolation, **203/203** exports imported, strict `NodeNext` + `Bundler` types passed.
- All 4 local runtime targets passed (`health`, `first admin`, `closed setup`, `console assets`, `published page /npm-proof`): full package on Node, Docker Compose, Cloudflare Workers + D1 (local), Vercel function + HTTP libSQL (local).
- `f7-consumer.mjs`: PASS for both `@frontbase-framework/agent` and `@frontbase-framework/frontbase`.

## Remaining open / external / blocked items

- **§2 Real elapsed wall-clock Docker Compose schedule test** (15-min real intervals, restart between slots, miss/resume): not executed in wall-clock mode here (deterministic multi-process clock tests passed).
- **§3 Live multi-profile browser (`Nano`/`Mini`/`Vision`/`Qwen`) & remote Workers AI (`FRONTAGENT_AI_CONFIG`)**: remote Cloudflare Workers AI credentials not provided; live browser matrix not executed in this turn (all 8 pinned assets downloaded and verified locally under `/home/antigravity/frontagent-assets/`).
- **§4 Two-device real IdP & physical mobile storage eviction tests**: deferred/external.
- **§5 Git push, Draft PR, merge, and production rollouts (Study in USA, Frontbase Cloud, VPS)**: held pending explicit owner authorization.
- **§6 Public npm version bump, registry publish, and live-host starters**: held pending owner approval of coordinated version/tag.
- **Applied with owner approval:** added `--cache-ram "${FRONTAGENT_CACHE_RAM:-128}"` (with non-negative integer validation) to [start-frontagent.sh](../../scripts/self-host/start-frontagent.sh) and rebuilt `frontbase-frontagent:local` (`sha256:246e74b1e51959b692d01627fadcfd8c3c66d8b7bd399ee962ae52f28d8508b8`).
