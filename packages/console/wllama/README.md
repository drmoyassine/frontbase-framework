# FrontAgent CPU inference

On browsers without the required WebAssembly features, Frontbase instead pairs the upstream 4.0.0 JavaScript runtime with its matching wllama-compat WASM file from the same deployment. The compatibility runtime cannot use the patched slot protocol. It runs independently and does not fetch the runtime from a CDN. Both binaries are included in the offline distribution. Online sessions fetch only the selected binary.

The console and the browser distribution load the matched `index.mjs` and `wllama.wasm` in this directory. Both are generated from the MIT-licensed wllama 4.0.0 npm sources and llama.cpp b12637 (0b51bb2). Regenerate both together. A normal Frontbase build consumes the checked-in assets without installing a native compiler. The npm dependency supplies the upstream types and the pinned source for rebuilding.

Only the bundled Qwen3.5-0.8B 4K text profile enables the low-memory options. One CPU slot keeps its live prompt, disables the second native prompt cache, and uses five recurrent checkpoints with an eviction spacing parameter of 80. The application tracks the earliest positive prefix hit in consecutive turns of that particular chat. The count comes from native token timings. A miss or lost state discards the hint.

During a switch, the slot writer can retain the last eligible shared checkpoint and the two newest checkpoints. It skips unneeded records before serialization. A missing hint, an unavailable earlier checkpoint or an unsupported layout preserves the full list. The native reader and SCKP v1 format are unchanged. The hint never authorizes reuse. Actual prefix matching is still performed by llama.cpp. Earlier edits can require replay. The existing broker retains one inactive snapshot per runtime in volatile memory and releases conversations on expiry or revocation. The download cache holds model weights. No new chat persistence is introduced.

## Rebuild

Use an environment with the workspace lockfile installed, Node 22+, Python 3.11+, Git, tar, CMake 3.31.6, Ninja 1.12.1 and an activated Emscripten 4.0.20 SDK. Run from the repository root.

```sh
python packages/console/wllama/build.py
node packages/console/wllama/verify.mjs
```

The helper fetches the pinned [llama.cpp archive](https://codeload.github.com/ggml-org/llama.cpp/tar.gz/0b51bb2) and checks its SHA-256 before extraction. Use `--archive path/to/llama.tar.gz` for a local copy. With `--prepare-only` it applies both patches and regenerates the glue schema without compiling. Temporary sources and Ninja output stay in the printed temporary directory. The SDK compiles the CPU and multimodal code with WebGPU disabled. Two build jobs limit memory pressure. The package includes its worker bootstrap in the WASM custom section via the upstream packing script.

The patches define distinct load and save messages for the paired runtime. The selector does not modify the live list. The JS entry is built from patched TypeScript including the regenerated message schema and the upstream pinned worker code. The original license texts are in `LICENSE.wllama` and `LICENSE.llama.cpp`.

Before replacing the pair, run the session, shared broker, host and retention tests. Verify two browser tabs with separate conversations, streaming, cancellation, expiry and revocation on the real model. After the workspace build, run `node packages/console/wllama/verify.mjs --dist` to check the bridge identifiers and compare the exact WASM bytes in the console, visitor builds and downloadable browser archive. See [the browser qualification](../../../docs/evidence/wllama-native-save.md) for the measured limits.

Expiry invalidates the chat's snapshot and reuse metadata. A surviving tab can keep the native heap allocated until overwrite or runtime shutdown. Do not rely on immediate memory reclamation at the deadline.
