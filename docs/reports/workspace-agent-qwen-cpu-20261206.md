# Workspace Agent CPU inference on the Study in USA operator machine

Measured on December 6, 2026, Kuwait time, in Chrome 158.0.8127.91 on an Intel Core i7-1165G7 with eight logical CPUs and 15.75 GiB of system memory. All inference ran locally on six CPU threads with GPU acceleration disabled. The runner used one engine at a time.

| Configured context | Engine | Median prefill tok/s | Prefill range | Median decode tok/s | Decode range |
|---:|---|---:|---:|---:|---:|
| 4,096 | Tesseracted terminal | 26.06 | 23.68–26.81 | 13.27 | 7.88–13.39 |
| 4,096 | wllama | 28.21 | 20.62–28.98 | 14.92 | 12.61–15.37 |
| 4,096 | Frontbase Zig | 5.90 | 5.56–6.43 | 4.02 | 3.57–4.75 |
| 8,192 | Tesseracted terminal | 20.66 | 20.11–30.62 | 12.19 | 7.27–15.01 |
| 8,192 | wllama | 14.62 | 13.28–22.49 | 8.87 | 8.59–9.57 |
| 8,192 | Frontbase Zig | 6.62 | 6.34–7.20 | 4.33 | 4.07–4.44 |
| 32,768 | Tesseracted direct worker | 23.38 | 20.10–26.47 | 14.70 | 9.58–17.09 |
| 32,768 | wllama | 20.91 | 20.09–21.28 | 10.63 | 10.31–10.98 |
| 32,768 | Frontbase Zig | 7.37 | 5.60–8.18 | 4.30 | 2.93–5.04 |

Each row summarizes three consecutive warm runs following one uncounted warm-up. Every run used `what day is today?`, 17 chat-template tokens, greedy sampling, thinking and tools off, and a 32-token output cap. Each turn started with fresh conversation state and resident model weights. Frontbase used its pinned 532,517,120-byte GGUF. Tesseracted used its own 534,522,624-byte package of the Q4_K_M model. Free memory and individual phase times are in the [raw measurements](workspace-agent-qwen-cpu-20261206.json).

For wllama and Zig, the last prompt evaluation produces the first reply token. With this cap they time 31 subsequent decode steps. The Tesseracted terminal and worker report their native 32-token decode statistic. Initial loading and warm-up are excluded. The prompt length stays at 17 across windows. Processing an entire 32K-token prompt requires a separate measurement. Every engine generated an incorrect current date, October 24, 2024.

The public Tesseracted terminal accepts up to 8,192 tokens of configured context. For the 32K row a local driver sent the same prompt and settings to the unmodified published worker. Its completion reported an actual context of 32,768 and a 1,316.75 MiB heap. [Tesseracted experiment](https://tesseracted.com/experiments-llm-os/) · [Published worker](https://tesseracted.com/experiments-llm-os/worker.js)

## Implementation and correctness

| Stage | Verification |
|---|---|
| Packed integer math | Disassembly verified that shipped wllama already uses WASM integer SIMD for Q4_K and Q6_K. The first Zig 8-bit activation trial matched 10 of 12 reference predictions. The adopted kernel uses signed 16-bit activations with packed weights and matched 12 of 12. Its worst top-four log-probability difference from wllama was 0.405234, compared with 0.405131 for the original Zig kernel. Five native kernel tests passed. |
| Batched prefill | Zig processes up to 32 prompt tokens per batch and preserves recurrent and attention state order. Batched and sequential logits agreed bit for bit across 248,320 vocabulary entries on three reference prompts. wllama produced the same 12-token greedy output at batch sizes 512 and 32. |
| Persistent sessions | Both engines retain the loaded model for a chat and release it on disposal. Tests covered reuse, abort, fresh chat state, frame disposal and reopening. A warm wllama correctness repeat evaluated all 17 prompt tokens with zero cache hits. |
| Multithreading | Zig uses one computing coordinator and five helpers. In Chrome all six completed 302 matrix jobs each on the real-model correctness probe. Across final prefill and the following decode step, all 248,320 logits matched the single-thread engine exactly, and both token IDs matched the wllama oracle. Every timed Zig run recorded 4,832 completed jobs per lane. wllama reported six native inference threads. |
| Workspace integration | The production-built iframe streamed `L` → `LANT` → `LANTERN` with both engines on the same machine. The iframe was cross-origin isolated and its parent console retained its original browsing context. Both engines reported six threads. |

## Study in USA

Cloudflare candidate `dd0ff18b-dacc-4094-8e6a-cd36623e54b6` was staged at zero normal traffic. Its 22 bindings match the serving version. Version-pinned HTTP requests verified all ten inference assets against the local build, the frame isolation headers, the ordinary console headers and HTTP 401 for unauthenticated model weights. The throughput run used the local browser harness. The streaming integration smoke used the production-built assets locally. Production traffic continues on `082decd6-4c4a-4ab9-b459-5eeb4dc2d5f0`. Automatic approval review rejected promotion because switching live traffic requires explicit authorization.

Workspace type checks, the full build, the Worker smoke suite and the staged console artifact checks passed. The Worker size was 1,028.5 KiB gzipped against the repository's 1,024 KiB advisory target. The existing locally modified Vercel bundle was preserved with `FRONTBASE_SKIP_VERCEL_STAGE=1`; the separate Vercel byte-identity test reports the expected mismatch with the newly built artifact. The changes are uncommitted.

## Reproduction

From the checkout, supply the pinned GGUF file and the Chrome executable. To include Tesseracted, set `FRONTBASE_BENCH_ENGINES=tesseracted,wllama,zig`. The runner visits 4K first, then 8K and 32K. It prints the native phase timings and actual worker counts for each run. [Benchmark runner](../../scripts/benchmark-device-inference.mjs)

```powershell
$env:FRONTBASE_BENCH_ENGINES = 'tesseracted,wllama,zig'
node scripts/benchmark-device-inference.mjs 'C:/models/Qwen3.5-0.8B-Q4_K_M.gguf' 'C:/Program Files/Google/Chrome/Application/chrome.exe'
```
