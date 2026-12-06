# Experimental 256-value scaling in the Workspace Agent Zig runtime

On December 6, 2026, Frontbase compared its two local Zig modes with Tesseracted on the operator’s machine. The CPU runtime selector for on-device Qwen includes **Frontbase Zig fast · 256-value scaling (experimental)**. Both modes use the same GGUF, Web Worker and WASM module. Selecting ordinary Zig uses the existing arithmetic.

## Warm throughput

Qwen3.5-0.8B Q4_K_M ran in Chrome 158.0.8127.91 on an Intel Core i7-1165G7 with a 4,096-token window and six execution threads. Each trial used the same 17 prompt tokens for `what day is today?`, greedy decoding, a fresh conversation and a 32-token output cap. Tools and thinking were off. Each of six rounds used a different engine order, one warm-up per engine and one measured turn per engine. Values are warm median tokens per second. The range across the six measured turns is in parentheses.

| Engine | Prefill, tok/s | Decode, tok/s |
|---|---:|---:|
| Current Zig | 7.56 (4.61–12.66) | 3.74 (1.91–5.22) |
| Zig fast (256) | 15.11 (8.18–19.06) | 6.90 (4.35–8.88) |
| Tesseracted | 22.26 (10.50–29.10) | 10.95 (4.69–14.54) |

The experimental-to-current ratio of medians was 2.00× in prefill and 1.84× in decode. The experimental mode won all six paired rounds in both phases. Model download, startup and warm-up are excluded. The two Zig modes count 31 timed decode steps after prefill supplies the first output token. Tesseracted reports 32 native decode steps for the same 32 emitted tokens. The context setting is capacity. The prompt filled 17 positions.

## Token decisions

For each output position the three engines received the same preceding tokens from current Zig’s greedy completion. Each of the 32 decisions is counted once. Independent free-running generations were also captured.

| Pair | Different choices on identical prefixes |
|---|---:|
| Current Zig and Zig fast (256) | 0/32 |
| Current Zig and Tesseracted | 0/32 |
| Zig fast (256) and Tesseracted | 0/32 |

All three produced the same 32 output tokens independently, including the incorrect date “Thursday, October 24, 2024.” Time and calendar tools were disabled.

Six additional prompts covered workspace inventory, JSON extraction, JavaScript, arithmetic, prose and a workspace workflow. On these, fast Zig and current Zig chose the same next token on 36/36 identical prefixes. The experimental mode matched all 12 stored wllama reference decisions. Its logits changed by up to 0.3470 across 3,228,160 values compared with current Zig. Greedy agreement on this sample does not establish equivalent accuracy across prompts.

## Implementation and verification

The opt-in path packs a block of 256 activations into signed bytes with a single floating-point scale (the block maximum absolute value divided by 1,905). Each 32-value subgroup gets an integer multiplier from 1 to 15, with a dedicated zero representation. The packed dot product and affine corrections accumulate in integers for Q4_K, Q5_K and Q6_K weights. Q6_K applies its zero-point correction in two halves to keep the intermediate result within the signed 32-bit range. Both portable SIMD128 and relaxed SIMD builds support the option. [Kernel](../../packages/console/zig/kernels.zig) · [Workspace Agent runtime selector](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx)

The rebuilt default matched the pre-change engine bit for bit on 3,228,160 fixture logits and on all 32 full-vocabulary outputs for the date prompt. In fast mode, batched and sequential prefill gave identical logits on four prompts. One- and six-thread execution gave identical logits on the six workspace-inventory steps. The evidence file contains individual runs, token IDs, module hashes and held-out cases.

For a local throughput comparison, build the console, set `FRONTBASE_BENCH_ENGINES=zig,zig-fast-256,tesseracted` and `FRONTBASE_BENCH_CONTEXTS=4096`, then run `node scripts/benchmark-device-inference.mjs <gguf-path> <chrome-executable>`. This runner uses the chosen engine order. The measurements above balanced all six orders. [Runner](../../scripts/benchmark-device-inference.mjs) · [Raw data](workspace-agent-zig-fast256-20261206.json) · [Tesseracted experiment](https://tesseracted.com/experiments-llm-os/)

The timed Tesseracted runs used a hash-pinned local copy of its published worker and inference WASM, with its own Qwen3.5-0.8B Q4_K_M model package. Frontbase used its pinned GGUF. The token diagnostic added a measurement hook to the worker to inject the common token history. The timing runs used the unmodified published worker.

The built Workspace Agent device frame streamed `L` → `LANT` → `LANTERN` through ordinary Zig, fast Zig and ordinary Zig again with a single model load. This passed in both the automatic relaxed-SIMD path and forced portable SIMD128. Kernel checks passed in native ReleaseSafe (12), relaxed-SIMD WASI (6), and portable-SIMD WASI (6). All 16 focused Workspace Agent tests, `pnpm -r check`, `pnpm -r build` and `pnpm console:check` passed. The build retained the existing Cloudflare bundle-size advisory (1,028.5 KB gzipped against a 1,024 KB target). Local packaging skipped the existing Vercel staging copy. No production deployment was performed.
