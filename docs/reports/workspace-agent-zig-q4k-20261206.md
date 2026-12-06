# Workspace Agent Zig Q4_K and byte-dot comparison

December 6, 2026 (Kuwait time). Chrome 158.0.8127.91 ran Qwen3.5-0.8B Q4_K_M locally on the operator’s Intel Core i7-1165G7. Each engine used six CPU threads, a 4,096-token context, greedy sampling and a 32-token output cap. The prompt was exactly `what day is today?`. Its chat template encoded 17 tokens. Thinking and tools were disabled.

## Warm throughput

| Implementation | Prefill tok/s, median (range) | Decode tok/s, median (range) |
|---|---:|---:|
| Original Frontbase Zig | 8.18 (7.71–9.00) | 4.81 (4.40–5.62) |
| Zig, 16-bit Q4_K multi-token kernel | 12.20 (10.36–12.66) | 4.89 (4.48–4.96) |
| Zig, coarse and residual byte dot products | 13.06 (11.02–13.95) | 5.74 (4.91–6.76) |
| Tesseracted, published relaxed-SIMD worker | 30.90 (29.49–32.50) | 16.11 (15.69–16.23) |

The byte-dot build delivered 1.60× the original prompt throughput and 1.19× the original decode throughput. Tesseracted delivered 2.37× its prefill rate and 2.81× its decode rate.

Each of four counterbalanced blocks included every engine once. Each engine visit started with an excluded warm-up, followed by a measured fresh conversation with resident weights. Downloads and model loading were outside the phase timers. The driver recorded streamed chunks, completed work on every Zig compute lane, model settings, artifact hashes, per-run results and complete replies. Zig measured 31 post-prefill decode steps. Tesseracted’s native 32-token timing includes an additional terminal step without vocabulary scoring. The input used only 17 of the configured 4,096 tokens.

All 32 streamed replies matched, including the excluded warm-ups. The table uses the final packaged WASM modules. An earlier four-block run of the kernel candidates measured original Zig at 7.83 / 4.80 tok/s, exact Q4_K at 11.44 / 4.61, residual byte dots at 13.62 / 6.81, and Tesseracted at 32.79 / 16.10. Values in each pair are prefill / decode. The raw file includes both runs. Absolute rates varied between rounds. All 32 replies in the candidate run matched.

## Kernel checks

The 16-bit Zig kernel unpacks each Q4_K weight group once for four prompt tokens and uses SIMD across tokens for the floating-point reduction while preserving each token’s original summation order. Short tails use a two-token or single-token path. Focused six-thread tests on two actual model tensors used identical inputs, 17 tokens, six balanced blocks and 18 warm samples per variant. The feed-forward gate fell from 9.78 to 3.30 ms and the down projection from 11.34 to 3.71 ms. Every output buffer matched bit for bit. End-to-end prefill also includes Q5_K and Q6_K projections and recurrent updates.

The first byte experiment showed why negative Q6_K codes require an explicit offset for portable relaxed SIMD. The corrected kernel uses nonnegative six-bit weight codes and compensates using activation sums from each independently scaled half-block. The corrected one-byte-per-activation experiments each matched 11 of 12 stored reference predictions. The chosen high-precision candidate represents a group of activations with two signed bytes per value, a coarse component and a residual. Both dot products use the relaxed SIMD instruction. The extra work reduces rounding error. [WebAssembly relaxed-SIMD specification](https://github.com/WebAssembly/relaxed-simd/blob/main/proposals/relaxed-simd/Overview.md)

| Correctness probe | Result |
|---|---|
| Exact 16-bit prefill vs original | 3,228,160/3,228,160 logits bit-identical. All 12 wllama reference predictions matched. |
| Ordinary 8-bit in vocabulary only, transformer only, and all K-quant matrices | Each matched 11/12 wllama predictions. The all-matrix version also changed the benchmark reply. |
| Two-byte dot product vs original | 12/12 wllama predictions. Maximum absolute difference across 3,228,160 logits was 0.0018311. |
| Batched vs sequential prefill | All 248,320 logits bit-identical on each of four prompts in both the exact and selected byte engines. |
| Held-out prompts vs original | 36/36 next-token predictions matched across workspace inventory, JSON extraction, JavaScript, arithmetic, ordinary prose and a workspace workflow. |
| One vs six threads on the workspace inventory prompt | Six successive full-vocabulary hashes matched, covering 1,489,920 logits. |

## Workspace Agent integration

Workspace Agent probes support for the relaxed signed-byte dot-product instruction and selects matching coordinator and helper modules. Browsers with standard SIMD128 alone use the exact 16-bit Q4_K path. Six WASM modules were rebuilt with Zig 0.14.1. Nine native kernel tests, three tests executing the relaxed SIMD instructions in WASI, and eleven Workspace Agent session, frame and runtime tests passed. The built device frame streamed `L` → `LANT` → `LANTERN` on six CPU threads with both automatic selection and a forced portable fallback. The test verified the actual WASM filenames loaded in both cases.

`pnpm -r check`, `pnpm -r build`, and `pnpm console:check` passed. The build repeated its existing CF worker size advisory of 1,028.5 KB gzipped against a 1,024 KB project target. The pre-existing local Vercel bundle was preserved by using `FRONTBASE_SKIP_VERCEL_STAGE=1`. This work was built and tested locally without changing Study in USA traffic.

To reproduce the default Zig vs Tesseracted comparison on a local checkout, build the console, set `FRONTBASE_BENCH_ENGINES=tesseracted,zig` and `FRONTBASE_BENCH_CONTEXTS=4096`, then run `node scripts/benchmark-device-inference.mjs <pinned-gguf-path> <chrome-executable>`. Use the stage checksums in the JSON to identify snapshots. [Existing browser benchmark runner](../../scripts/benchmark-device-inference.mjs)

A follow-up profile of the packaged byte path can measure how much of the remaining decode gap comes from the vocabulary projection and how much comes from the transformer projections.

Product source and test changes are in `packages/console/zig/kernels.zig`, `build.mjs`, `test-relaxed.mjs`, the three pairs of WASM assets, and `src/components/agent/zigInference.ts` and its tests in the console package.

See the [per-run measurements and correctness evidence](workspace-agent-zig-q4k-20261206.json) for native timing conventions, individual trials, model replies, six-thread evidence, variant checksums and held-out prompts. The Tesseracted comparison used its public worker and Q4_K_M model package from the experiment. [Published experiment](https://tesseracted.com/experiments-llm-os/)
