# FrontAgent native checkpoint saves

Local qualification on 2026-12-12, based on `052ba799`. The last section records separate deployment checks for [PR #51](https://github.com/drmoyassine/frontbase-framework/pull/51).

## What changed

The [paired CPU engine](../../packages/console/wllama/README.md) is built from wllama 4.0.0 and llama.cpp b12637 with Emscripten 4.0.20. The [session](../../packages/console/src/components/agent/wllamaSession.ts) opts into the new settings for the pinned Qwen3.5-0.8B 4K text model. It disables the redundant native prompt store and leaves live prefix reuse enabled. The broker continues to own one inactive snapshot per runtime in RAM. The application supplies a per-chat token boundary from successful native cache hits. The writer skips redundant recurrent checkpoints before serialization. The standard reader restores the result. A missing or ineligible boundary keeps all checkpoints. No chat or checkpoint storage was added to OPFS.

The [host](../../packages/console/src/components/agent/deviceSharedHost.ts) used to read job data from a release message. That message has only a conversation ID. This could replace the whole runtime and invalidate a neighboring chat. Release now targets the departing conversation and completes before the next borrower runs. A failed release still replaces the unsafe runtime.

## Two conversations

Windows, headless Chrome 158.0.8127.108, six reported CPU threads, context 4,096, default batch 32, greedy decoding, Qwen3.5-0.8B Q4_K_M. The local test bundled the real retention, client, SharedWorker, host and session with instrumentation. One isolated tab hosted inference for two tabs. The stock control used the same host fix and the original npm runtime. Each run used a fresh Chrome profile with loopback model delivery.

| Through the eighth completed turn | Stock 4.0.0 | Source build |
|---|---:|---:|
| Peak sampled private resident memory of the test Chrome process tree | 4,089 MiB | 2,706 MiB |
| Peak sampled private commit | 5,606 MiB | 3,200 MiB |
| Chat A first / second saved state | 155.4 / 194.2 MiB | 78.3 / 78.6 MiB |
| Chat A first / second save | 2,017 / 2,673 ms | 1,147 / 975 ms |
| Chat A first / second restore | 1,048 / 1,426 ms | 459 / 508 ms |

One paired run. Each of the eight replies, cached prompt counts and evaluated prompt counts matched. The stock run then crossed the 2,560 MiB available-memory guard during the next turn. Its browser was stopped. The source build finished all remaining checks with a 2,761 MiB private resident peak over the entire test. The peak values are sampled Windows process measurements, not model-only allocations. Save/restore timings include bridge work. They do not measure decode throughput.

1. A learned LANTERN and B learned ORBIT. Alternating A, B, A, B kept the streams private. One native load handled all turns.
2. The retention clock advanced during pause/resume only. At 899,999 ms A reused 99 tokens. At 900,001 ms B repeated its last request with a new session, zero reuse and identical output. A still reused 126 tokens. Expiry prevents later reuse. The shared heap may retain pages until overwritten or unloaded.
3. Cancellation removed a queued request before dispatch and stopped another mid-stream. A still reused 153 tokens. B resumed from visible text with zero reuse. Closing B kept A warm. Revoking the final scope rejected new requests and unloaded the runtime.
4. An independent diagnostic run also saved a full control copy. The live records at 16, 72, 77 and 99 yielded 16, 77 and 99 with a 45-token hint. The difference was exactly 20,201,972 bytes. The three records restored successfully. This extra copy was excluded from the table.

## Longer conversation and edits

A separate six-thread 4K run with batch 128 used a 13-tool fixture and MiniLM/PGlite retrieval. The first three selections were `pages_list`, `styles_list` and `engine_status`, all correct. Native serialization kept 865, 999, 1030 from 772, 865, 963, 999, 1030. The 93,715,216-byte result matched the independent selection's digest. The unchanged full save measured 134,119,160 bytes. A hint of 1 returned that full state and 800 selected 772 as the anchor. Four invalid hints were rejected.

After an unrelated prompt, restored turn four reused 1,091 tokens and evaluated four. Editing the prior history reused 865 and evaluated 103. Both calls, their arguments, finish reasons and visible text matched fresh replay with zero cached tokens. This tested tool selection with local fixtures. There were no external tool calls.

## Verification

Run from the repository root after installing the lockfile.

```sh
pnpm -r --workspace-concurrency=1 build
pnpm -r --workspace-concurrency=1 check
pnpm --dir packages/console exec vitest run src/components/agent --pool=threads --maxWorkers=1 --no-file-parallelism
node packages/console/wllama/verify.mjs --dist
node scripts/validate-console-pin.mjs --require-hydrate
node scripts/verify-host-artifact.mjs --host vercel
```

The workspace build and checks, 67 tests in 11 agent suites, focused type checks, paired asset, staged console and Vercel artifact checks passed. The native module SHA-256 was `54797bd58a55416d83e21d79f58b144e2b7715c8ee527dc2b889ba8bb780c92b`. Rebuilding it requires the pinned toolchain. Ordinary application builds consume the generated pair. The memory measurements used a simulated retention clock and a loopback client.

## Deployed dashboard checks

The [merge](https://github.com/drmoyassine/frontbase-framework/commit/88e6ac2203dbf0e5e8d88dad5ecc23bd0396efe8) passed [contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49013320605). Study in USA passed health, closed setup, published page and exact console checks at zero traffic and again after promotion with 23 bindings preserved. The VPS dashboard and visitor JavaScript matched the Linux CI build. Both sites served the expected WASM digest on both routes.

Each signed-in dashboard showed six CPU threads and a 4,096-token window. Replies streamed in the UI. Alternating two tabs preserved LANTERN and ORBIT in each workspace. The prompt asking for a count from one to ten also exposed imperfect model output. Study stopped at nine and the VPS mixed digits and words. Original settings were restored and verified after reload. No hosted inference, vision or larger context run was included.

The VPS browser warned that streaming compilation fell back to buffering. The disk asset handler returned `application/octet-stream`. A direct `WebAssembly.compileStreaming` probe rejected both routes with that type. The disk MIME mapping now specifies `application/wasm`, with a regression check for both staged bundles in `smoke-host.ts`.
