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

## 2. Real elapsed time on Docker Compose

Isolated disposable Compose project `frontagent-s2-clock` (`http://127.0.0.1:44513`, fresh volumes, random credentials, `FRONTAGENT_THREADS=4` on 4 vCPUs, `FRONTAGENT_CONTEXT=4096`, `FRONTBASE_POSTGRES_REPLICAS=1`, `FRONTBASE_AGENT_REPLICAS=1`, `FRONTBASE_GARAGE_REPLICAS=0`, `FRONTBASE_REDIS_REPLICAS=0`), tested against candidate `bb063ae` with zero time advancement, zero manual tick calls, and real 15-minute production cadence.

- **Images tested:**
  - `frontbase-cms:local` · `sha256:8ecc0226f7303d2fc315574f3b8eb681e8287c3dcf80b3ea8cd62f90bb6577a9`
  - `frontbase-frontagent:local` · `sha256:246e74b1e51959b692d01627fadcfd8c3c66d8b7bd399ee962ae52f28d8508b8`
  - `public.ecr.aws/supabase/postgres:15.20.0.006` · `sha256:cb0222fca06b507ddc36f1a40bb80696a24bd5aa674adf69c94b91ac2e755b8b`
- **Live `llama-server` command:** `/app/llama-server --model /models/Qwen3.5-0.8B-Q4_K_M.gguf --alias qwen3.5-0.8b --host 0.0.0.0 --port 8080 --threads 4 --ctx-size 4096 --cache-ram 128 --parallel 1 --n-gpu-layers 0 --jinja`
- **Container memory (`--cache-ram 128`):** `frontagent` cgroup `memory.current` remained flat at **`476,168,192` B (454 MiB)** before Stage 3 → **`476,303,360` B (454 MiB)** after Stage 3 (`+132 KiB`).
- **Docker source & MFA:** `binding:local-edge` (`qwen3.5-0.8b`) advertised `schedules: true`. Admin APIs enforced real TOTP MFA enrollment; anonymous schedule calls returned `401`. All accounts used disposable synthetic identities and RFC 6238 TOTP kept in memory only.

| Exercise | Schedule & due (UTC) | Observed claim / event (UTC) | Drift | Result & DB check |
| --- | --- | --- | ---: | --- |
| **Owner A** (fixed 3-slot, `Asia/Kuwait`, clients closed) | Slot 1 `04:20:02.055Z` | `claimed 1` `04:20:10.649Z` → `differed · ready` `04:20:12.310Z` | +8.6s | `used: 1`, `["Kuwait","Hawalli"]` |
| **Owner A** (after `frontbase` stop `04:27:02Z`–`04:33:17Z`) | Slot 2 `04:35:02.055Z` | `claimed 2` `04:35:06.167Z` → `differed · ready` `04:35:07.568Z` | +4.1s | Real interval **14m55.5s**; `used: 2`, `["Kuwait","Hawalli"]` |
| **Owner A** (slot 3, final) | Slot 3 `04:50:02.055Z` | `claimed 3` `04:50:14.668Z` → `differed · completed` `04:50:15.802Z` | +12.6s | Real interval **15m08.5s** (total **30m04.0s**); `used: 3`, `state: completed`, `hasText: false`, `["Kuwait","Hawalli"]` |
| **Owner B** (paused across full 5-min window, resumed) | Slot 1 `04:20:32.055Z` (grace end `04:25:32.055Z`); Slot 2 `04:35:32.055Z` | `skipped 1 missed` `04:25:34.611Z`; `resumed` `04:26:02.290Z`; `claimed 1` `04:35:37.703Z` → `answered · ready` `04:35:38.464Z` | +2.6s / +5.6s | `used: 1`, `["Muscat"]`, fixed `expires: 04:40:32.055Z`, `next: 04:50:32.055Z` (see bug below; expired `04:50:45.968Z`, `hasText: false`, `reviews: []`) |
| **Owner D** (`frontbase` stopped across slot 1 + grace) | Slot 1 `04:27:47.055Z` (grace end `04:32:47.055Z`); Slot 2 `04:42:47.055Z` | `skipped 1 missed` `04:33:20.542Z` (no catch-up burst, `used: 0`); `claimed 1` `04:42:55.757Z` → `answered · ready` `04:42:56.433Z` | +3.4s / +8.7s | `used: 1`, `["Doha"]`, fixed `expires: 04:47:47.055Z`, `next: 04:57:47.055Z` (see bug below) |
| **C1** (`finish-on-agreement`, equal) | `04:19:02Z` | `claimed 1` `04:19:08.538Z` → `matched · completed` `04:19:10.284Z` | +6.5s | `used: 1`, `["Amman","Amman"]`, cleared (`schedule: null`) |
| **C2** (`pause-on-difference`, unequal) | `04:21:22Z` | `claimed 1` `04:21:27.883Z` → `differed · paused` `04:21:29.568Z` | +5.7s | `used: 1`, `["Manama","Riffa"]`, cancelled & cleared |
| **C3** (`pause-on-difference`, equal) | `04:22:42Z` | `claimed 1` `04:22:45.234Z` → `matched · ready` `04:22:46.806Z` | +2.7s | `used: 1`, `["Riyadh","Riyadh"]`, stayed `ready`, cancelled & cleared |
| **C4** (`finish-on-agreement`, unequal) | `04:24:02Z` | `claimed 1` `04:24:17.581Z` → `differed · ready` `04:24:19.022Z` | +14.7s | `used: 1`, `["Cairo","Giza"]`, stayed `ready`, cancelled & cleared |
| **C5 & auth denials** | Immediate | Duplicate-case label (`Region`/`region`) `409`; cross-owner pause `409`; stale resume `409`; anonymous `401` | — | Zero model dispatches |
| **Owner E** (reviewer revision change + clear) | Future slot | Published new revision of reviewer → `status` returned `revoked`, `reviews: []`, DB `hasText: false` → `clear` returned `schedule: null` | — | DB `state: cleared`, `events: []`, `reviews: []`, `hasText: false` |
| **Owner G** (password rotation revocation) | Due `04:46:06.839Z` | Password rotated `04:45:31.817Z` → old session `401`; host timer `revoked` at `04:46:12.712Z` | +5.9s | `used: 0` (0 dispatches), `hasText: false`, sentinel absent in DB |

- **Real defect found during §2 wall-clock run (fixed in `b1bc44e`):**
  - On `bb063ae`, when a missed slot was skipped and the next runnable slot executed with `used < limit`, `s.next` moved past `s.expires` (`B`: `expires 04:40:32Z`, `next 04:50:32Z`; `D`: `expires 04:47:47Z`, `next 04:57:47Z`).
  - Because `processKey` in [workspace-schedule.ts](../../packages/backend/src/api/routes/workspace-schedule.ts) returned early on `s.state !== 'running' && time < s.next`, the background timer did not reconcile or erase `text` at `s.expires`: Owner B stayed `ready` (`hasText: true`) until `04:50:45.968Z` (**10m14s late**), and Owner D stayed `ready` (`hasText: true`) at `04:50:55.373Z` (**3m08s past `expires`**).
  - **Repair (`b1bc44e`):** Added regression test in [review-schedules.mjs](../../packages/backend/test/review-schedules.mjs) (TDD RED confirmed `'ready' !== 'expired'`), added `&& time < s.expires` to the `processKey` guard in `workspace-schedule.ts`, rebuilt workspace serially, and confirmed GREEN on `review-schedules.mjs fixture` (both SQLite and PostgreSQL 15), `pnpm -r check`, `smoke:host`, `scripts/quality/package-sizes.mjs` (11/11), and byte-identical `examples/cf-full/api/cms.mjs === dist/vercel.mjs`.
- **Cleanup:** `docker compose -p frontagent-s2-clock ... down -v` removed all containers, volumes, and networks (`docker ps -a` empty). Redacted scripts and logs remain outside Git under `/home/antigravity/frontagent-assets/s2-stack/`.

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

### PR #86 CI, merge and 3-host production rollout (`bd9415d`)

- **PR #86** (`codex/frontagent-foundation-f61` head `b9c38734e44f537d77744fa7a826b6ba82d5988c` → `main` **`bd9415d2f521239773ab37b956c3d30fd7f3cd84`**; identical Git tree `fce0255ddfa5dc4663eb30e43f44d7f72870e175`):
  - Pre-merge `contracts` run `51254695374`: **14/14 jobs passed** (`plan`, `build`, `api`, `checks`, all 9 `mutations` shards, `contracts`).
  - Post-merge `contracts` run `51257479818`: **passed** via exact tree match.
  - Local `b9c3873` 11-package proof receipt: `/tmp/fb-proof-b9c-rNTRZIIb` (11/11 packages, 203/203 imports, strict types, 4 local targets, `f7-consumer` passed).
- **Cloudflare Worker build SHA-256 (`examples/cf-full/dist/`):**
  - `worker.mjs`: `ed40d8d8a0ad6f0ac3ac62328b52443191d6e123257318965fc4952a56d5efb8`
  - `pg-worker.mjs`: `e596f6c6712771e9791d87fddf56453bf17520250f04b2e9005782089eca6eea`
- **All three hosts upgraded from `index-CIopASqb-49503221038102.js` to `index-oLs5Jb7J-84012817111997.js`:**

| Target | Live deployment / version | Rollback point | Preserved bindings / services | Live checks |
| --- | --- | --- | --- | --- |
| **VPS** (`frontbase-frontbase-selfhost.4ky7uo.easypanel.host`) | Easypanel action `cmxzp8q4o00ic07s45mj0ckig` (`Success`, `2026-12-23T05:40:17Z`; `frontbase-cms:local` `sha256:6d6277f0f392b15ed5aa499110ddadcdb264ba77de09dbc4910a9a74cdb09215` / list `sha256:48eff2e62fd8bd6f0796fabbcb85d14b11c8fd4b7854c6e6355448d2bf0db8a1`; `frontbase-frontagent:local` rebuilt with `--cache-ram 128`) | Action `cmxvu9oxc002c07s4ekl68r73` (`12dc2e7e`) | 6 runtime services (`postgres`, `redis`, `frontbase-tools`, `frontagent`, `s3-garage`, `frontbase`) | `/` `200`, `/health` `200`, `/setup` `200`, `/sw.js` `200` (`2,783` B), `/api/auth/me` `401`, `/api/setup/status` `401`, anon schedule `401`, `/frontbase-admin` `200` (`index-oLs5Jb7J-84012817111997.js`) |
| **Study in USA** (`study-in-usa-frontbase.frontbase.workers.dev`) | Deployment `4937afe4-da99-400b-b6ee-f06ab48cfbd5`, version **`308b69f4-18ca-4849-a028-a49820191377`** @ **100%** (tag `bd9415d`, `2026-12-23T06:29:29Z`) | `1c224cb4-24fb-43c1-bfe3-63e49bc54580` (`frontagent-3b4` / `12dc2e7e`) | **23/23** bindings (`nodejs_compat`, `global_fetch_strictly_public`, cron `11 3 * * *`) | `/` `200`, `/ar` `200`, `/health` `200`, `/sw.js` `200` (`2,783` B), `/api/auth/me` `401`, `/api/setup/status` `401`, anon schedule `401`, `/frontbase-admin` `200` (`index-oLs5Jb7J-84012817111997.js`) |
| **Frontbase Cloud** (`app.frontbase.dev` / `frontbase-cloud-staging`) | Deployment `5377b24b-f381-45fb-a1e9-53a9bdc6b9a8`, version **`2b0bd45d-d47c-4b60-a2d1-d6d3445e3be0`** @ **100%** (tag `bd9415d`, `2026-12-23T06:32:49Z`; zero-traffic preview passed first) | `2b04e89f-1e8d-45e1-8e4e-7e19bcdf45bd` (`frontagent-3b4` / `12dc2e7e`) | **17/17** bindings (`nodejs_compat`, D1 + Hyperdrive) | `/` `302 → /admin`, `/health` `200`, `/sw.js` `200` (`2,783` B), `/api/auth/me` `401`, `/api/setup/status` `401`, anon schedule `401`, `/admin/` `200` (`index-BrQk2dio-84012817111997.js`), `/frontbase-admin` `200` (`index-oLs5Jb7J-84012817111997.js`) |

- Note on Study in USA preview URL: preview URLs are disabled on that Worker subdomain (`404`), so bindings/flags/handlers were verified 100% identical via Cloudflare API before promotion and live checks ran immediately after with rollback `1c224cb4-24fb-43c1-bfe3-63e49bc54580` ready.

## 6. Local 11-package distribution proof

Receipt directory: `/tmp/fb-proof-b9c-rNTRZIIb` (and earlier `/tmp/fb-proof-S7ydRv5k`, `@frontbase-framework/*@0.6.0`).
- `release-consumer.mjs --serial`: PASS — all **11/11** packages packed, SHA-512 verified, installed in isolation, **203/203** exports imported, strict `NodeNext` + `Bundler` types passed.
- All 4 local runtime targets passed (`health`, `first admin`, `closed setup`, `console assets`, `published page /npm-proof`): full package on Node, Docker Compose, Cloudflare Workers + D1 (local), Vercel function + HTTP libSQL (local).
- `f7-consumer.mjs`: PASS for both `@frontbase-framework/agent` and `@frontbase-framework/frontbase`.

## Remaining open / external / blocked items

- **§2 Post-fix live re-verification note:** the `b1bc44e` expiry-before-`next` fix is verified on SQLite and PostgreSQL 15 via TDD regression tests and now deployed on all 3 production surfaces; a fresh wall-clock Compose re-run after `b1bc44e` was not executed. (Also `in-flight cancel` and `restart after durable claim` were verified deterministically in `review-schedules.mjs` rather than mid-second in wall-clock Compose.)
- **§3 Live multi-profile browser (`Nano`/`Mini`/`Vision`/`Qwen`) & remote Workers AI (`FRONTAGENT_AI_CONFIG`)**: remote Cloudflare Workers AI credentials not provided; live browser matrix not executed in this turn (all 8 pinned assets downloaded and verified locally under `/home/antigravity/frontagent-assets/`).
- **§4 Two-device real IdP & physical mobile storage eviction tests**: deferred/external.
- **Authenticated live smoke on the 3 production dashboards**: unauthenticated public/auth-denial/asset-hash checks passed on all 3 hosts; signed-in administrator profile turns remain a separate manual/authorized credential check.
- **§6 Public npm version bump, registry publish, and live-host starters**: held pending owner approval of coordinated version/tag.
- **Applied with owner approval:** added `--cache-ram "${FRONTAGENT_CACHE_RAM:-128}"` (with non-negative integer validation) to [start-frontagent.sh](../../scripts/self-host/start-frontagent.sh) and rebuilt `frontbase-frontagent:local` locally and on the VPS.
