# Stock FrontAgent browser qualification

On 2026-12-13 the browser profiles branch based on `b4a9077d` ran the [Workspace Agent smoke test](../../scripts/test-frontagent-profiles.mjs) in separate disposable Chrome sessions, one model at a time. Each used stock local Q4_K_M files, wllama, six CPU threads and 4,096 tokens. The published profile and workspace API used local fixtures. [Reproduction instructions](../guides/frontagent-browser.md#reproduce-the-offline-browser-smoke-test)

| Model | Greeting updates | Tool reply updates | Exact call | Returned page |
| --- | ---: | ---: | --- | --- |
| Nano | 11 | 12 | `pages_list({})` once | Orchid Observatory |
| Mini | 8 | 10 | `pages_list({})` once | Orchid Observatory |
| Vision | 12 | 10 | `pages_list({})` once | Orchid Observatory |

Each greeting streamed without a tool request. Each model fetched its decoder once. With four candidate tools, the optional English MiniLM encoder ranked the requested page tool first on Nano. Vision requested its projector only for the image turn and answered “Red” for a solid red image. The number of visible updates varies between runs. This small sample establishes working inference and dispatch. Broader task accuracy, complex image grounding and routing calibration still need [evaluation](../plans/frontagent-training.md).

## Local checks

- Serial workspace checks and builds passed. The revised console stage contains 24 JavaScript bundles and one CSS bundle. The worker and main console use the same content hashes for ONNX and wllama binaries. This removes duplicate copies without increasing the package limits. All 33 packaged acceptance checks passed. The staged framework and standalone agent browser model exports both resolved with declarations and four catalog entries.
- 108 console tests and 63 agent and control-plane tests passed. Model selection, download routes, published profiles, admin setup and wllama checks passed.
- External HTTP security and all 17 request checks passed. Nine independent simulated faults were detected and reversed after updating the mutation test to target the current request deadline call and mail rendering module.
- An additional TypeScript comparison outside the workspace check found 13 outstanding diagnostics, all present on the base commit. The same comparison found 15 on the base.

No training, production requests to workspace tools, real writes, hosted deployment or npm publication took place. The visitor widget supports text only. Docker's Qwen3.5-0.8B configuration is unchanged. Recheck downloads, profile persistence and tool behavior on the selected host before release.
