# FrontAgent F6.1 / Module 8 Preserved Benchmark Evidence

This directory stores reproducible, sanitized synthetic benchmark evidence for FrontAgent F6.1 / Module 8 and the pre-`b1bc44e` real wall-clock Docker Compose scheduling qualification (ITEM 7). No credentials, session cookies, customer records, private prompts, or model weight binaries are stored here.

## Preserved artifacts

- `manifest.json`: Git revisions, hardware/runtime configuration (`4 vCPUs`, `4 threads` clamped from nominal `6`, `4096` context, `--cache-ram 128`), Docker image digests, all 8 pinned model/tokenizer SHA-256 digests and byte sizes, reproduction commands, and SHA-256 checksums for every preserved file.
- `module8-cases-v1.json`: Deterministic 700-case synthetic evaluation bank plus 16 denial cases (`seed=20261222`, `perCategory=100`, volatile `createdAt` omitted).
- `module8-cases-v1-seed20261222.sha256.json`: Canonical `casesSha256` digest excluding timestamps, deterministic vs original run file hashes, category counts, and generator command.
- `module8-checked-v2.jsonl`: Complete raw vs delivered outputs, states, call counts, durations, and free-RAM readings across all 700 cases (1,300 live Docker Qwen calls).
- `module8-checked-v2-score.json`: Strict independent scorer summary (`675/700` = `96.43%`, `95–98%` per category, `0` competing values delivered, `16/16` denials blocked).
- `module8-checked-v2-failures.json`: All 25 withheld failure records (raw vs delivered) and per-category latency percentiles.
- `module8-unchecked-v1-score.json` & `module8-unchecked-v1-results.json`: Checks-off control run (`18/45` = `40.00%`, `18` competing values delivered, `5` false agreements).
- `module8-checked-v1-oom-score.json`: Historical pre-`--cache-ram 128` OOM run (`120/700` before container hit 2,304 MiB cap).
- `s2-wallclock-pre-b1bc44e.json` & `s2-stage3-pre-b1bc44e.json`: Sanitized pre-`b1bc44e` real elapsed-time Docker Compose receipts documenting the `next > expires` expiry defect fixed in `b1bc44e`.

Added on 23 December 2026 after the exact-line validator repair:

- `module8-denials-v1.json`: Corrected denial receipt (no model). Each of the 16 invalid approvals is refused on its own intended path: twelve at 400 for input and schema refusals, four at 403 for reviewer, model, owner and routing-tag authority. Zero dispatches. An earlier receipt the same day recorded 400 for all sixteen because the runner sent an extra key with each reviewer reference; the strict schema refused them first.
- `module8-checked-v2-rescore-20261223.json`: The 700 preserved bank 1 outputs re-scored. Every outcome matches the saved score. Only the raw classification changed: 18 of the 25 withheld answers were exact copies of the assigned line in non-canonical spacing.
- `module8-cases-v2.json` and `module8-cases-v2-seed20261223.sha256.json`: A fresh bank (seed `20261223`, eleven new domains, 700 cases). It shares no record line, value or field label with bank 1 and was frozen before its first inference. Bank 1 is kept unchanged as the regression.
- `module8-v1-regression-20261223.jsonl`, `module8-v1-regression-20261223-score.json` and `module8-denials-live-20261223.json`: the live bank 1 regression after the repair. `693/700` full passes (99.0%), 97–100 per category, 7 supported answers withheld, no competing value, no false agreement or disagreement, 0 dispatch errors in 1,300 calls, all 16 invalid approvals refused on their intended status.
- `module8-v2-fresh-20261223.jsonl`, `module8-v2-fresh-20261223-score.json` and `module8-v2-denials-live-20261223.json`: the live run on the fresh bank 2. **`616/700` full passes by the scorer (88.0%), 85–94 per category: below the 95% target.** Counted directly from the records, 618 cases delivered exactly the gold values and 82 delivered nothing; every one of the 1,148 delivered replies equals the gold value. No false agreement or disagreement, 0 dispatch errors in 1,299 calls, all 16 invalid approvals refused. The misses are withheld replies in which the model wrote the requested label instead of its value, concentrated in four fresh domains. See [the Module 8 evidence](../../frontagent-module8.md#fresh-qualification-on-bank-2-23-december-2026).
- `module8-v2-unchecked-control-20261223.jsonl` and its score: the checks-off control on bank 2, 39 cases before the model used its whole reply length. `6/39` exact, 11 competing values delivered, 4 false agreements, 10 case mismatches.
- `s2-wallclock-post-b1bc44e-20261223.json`: a complete real elapsed-time scheduling run after the expiry fix (23 December 2026, 33 minutes, production timer, real 15-minute cadence, three Frontbase restarts, a host stopped across a slot, cancel in flight, crash after a durable claim, revocations, cross-owner and visitor denials). Every assertion of the eight phases passed; the receipt keeps the one error of the run, which is the harness's own summary statement (see `wallclock20261223` in `manifest.json` for the recomputed summary and receipts).

Added on 24 December 2026 from the merged tree (`67d2627c`, run on its pull request head `51b13178`):

- `int-independent-20261224-report.json`: the frozen F6.1 independent bank (1,200 cases, bank digest `60294f2b…`) run with the unchanged runner (stamp `b70bf329…`) on Nano, Mini, Vision text, browser Qwen and Docker Qwen, same profile, 4,096 tokens, six threads. A regression on known material, not fresh material. Passes: Nano 1,112; Mini 1,003; Vision 905; browser Qwen 1,157; Docker Qwen 1,158 of 1,200. Zero wrong sources and zero wrong-field displays on every runtime. The seven policy categories pass 700 of 700 everywhere. See `independentRegression20261224` in `manifest.json`.
- `int-independent-20261224-misses.json`: the identifiers of every case that did not pass on each runtime. Permanent regressions.
- `int-independent-20261224-vision-repeat-report.json`: a second run of the Vision text path, identical to the first in all 1,200 raw replies.
- `int-f64-64-short-20261224-report.json`, `int-f64-64-pilot-20261224-report.json`, `int-f64-64-follow-20261224-report.json`: the three F6.4 selections in separate fresh directories per runtime. The 37-task smoke equals the F6.4 record on every runtime (Nano 32, Mini 37, Vision 35, browser Qwen 37, Docker Qwen 37 of 37).

The raw records of these runs are synthetic, weigh about 2 MB and are kept outside Git; the manifest lists the SHA-256 of each raw file. ITEM 2 is the wall-clock receipt above. ITEM 3 and ITEM 4 (integrated regression, offline, PostgreSQL and application checks) are recorded in [the release checkpoint](../../frontagent-release-progress.md) with their commands.

## Fresh-clone reproduction

1. Build workspace serially:
   `pnpm -r --workspace-concurrency=1 build`
2. Download and verify the 8 pinned model assets listed in `manifest.json` using the URLs in `packages/agent/src/browser-models.ts` and verifier in `scripts/self-host/model-media.mjs`. Keep weights outside Git.
3. Build Docker images (`frontbase-cms:local` and `frontbase-frontagent:local`).
4. Verify deterministic case-bank generation without relying on any prior filesystem:
   ```sh
   node scripts/research/frontagent-runtimes/module8-independent.mjs generate \
     --seed 20261222 --per-category 100 --deterministic --out /tmp/module8-cases-v1.json
   node scripts/research/frontagent-runtimes/module8-independent.mjs generate \
     --seed 20261223 --per-category 100 --deterministic --bank 2 --out /tmp/module8-cases-v2.json
   ```
   Confirm `casesSha256` matches `module8-cases-v1-seed20261222.sha256.json` and `module8-cases-v2-seed20261223.sha256.json`.
5. Re-score preserved live outputs offline, and re-run the denials without a model:
   ```sh
   node scripts/research/frontagent-runtimes/module8-independent.mjs score \
     --cases docs/evidence/benchmarks/frontagent-f61/module8-cases-v1.json \
     --results docs/evidence/benchmarks/frontagent-f61/module8-checked-v2.jsonl
   node scripts/research/frontagent-runtimes/module8-independent.mjs run \
     --cases docs/evidence/benchmarks/frontagent-f61/module8-cases-v1.json \
     --denials --fixture --per-category 1 --limit 7 --out /tmp/module8-denials-fixture.jsonl
   ```
   The second command writes the receipt to `<out>.denials.json` and fails if any denial is not refused with its intended status.
6. Re-run live Docker Qwen benchmark serially at 4K context:
   ```sh
   FRONTAGENT_THREADS=4 FRONTAGENT_CACHE_RAM=128 FRONTBASE_TEST_MODEL_MEDIA=/path/to/media \
     node scripts/research/frontagent-runtimes/module8-independent.mjs run \
     --cases docs/evidence/benchmarks/frontagent-f61/module8-cases-v1.json \
     --denials --out /tmp/module8-checked-v2-rerun.jsonl
   ```
7. Re-run real elapsed-time Docker Compose schedule qualification (no clock advancement or manual ticks):
   ```sh
   node scripts/research/frontagent-runtimes/schedule-wallclock.mjs \
     --env-file /path/to/disposable/.env --project frontagent-item2 --out /tmp/item2-results.json
   ```
