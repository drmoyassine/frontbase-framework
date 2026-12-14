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

## Hosted checks on 2026-12-13

[PR #59](https://github.com/drmoyassine/frontbase-framework/pull/59) passed [all 13 checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/49109182392). The tree of merge commit `65cfd339` matched `2c15bb2c`. The post-merge contracts workflow passed. The original package size limits remain in place. Both console editions passed staging and the Cloud smoke test passed 27 checks.

Study in USA Worker version `7fcd7dd9-b22e-4d5c-83b3-82a955f5d54f` passed at zero traffic, then at 100% with the same 23 bindings. The VPS deployment call timed out. The live application subsequently served the expected Linux build fingerprint, matching browser catalog, visitor code and SDK. Both hosts returned 200 for health, closed setup and 401 for an unauthenticated model request. All six selections worked in the signed-in dashboards. Reloading without saving kept both Qwen selections. Docker Hosted remained Qwen3.5-0.8B.

The public visitor page streamed each reply in a separate Chrome session at 4K on six CPU threads. Each deployed SDK then received the same request to list pages. The tool returned a synthetic local page titled Orchid Observatory. No production workspace tools or writes were used.

| Both hosts | Visible greeting updates per host | Only pages_list available | Three tools available | SDK image |
| --- | ---: | --- | --- | --- |
| Nano | 8 | Missed the request | Exact call and answer | Text only |
| Mini | 9 | Exact call and answer | Untested | Text only |
| Vision | 9 | Exact call and answer | Untested | Correctly identified red |

Nano declined the one-tool request on both hosts. With pages_list, styles_list and list_engines available it called pages_list with empty arguments once and gave the correct title. This small test does not establish a general advantage for a longer tool list. Mini and Vision completed the single-tool request on both hosts. The SDK rejected a direct PNG on the VPS. JPEG worked on both. Workspace Agent converts image attachments to JPEG and the public visitor widget accepts text only. Training remains deferred.

## Local npm candidate

The 0.6.0 Developer Preview candidate uses the production source with local version and documentation updates. The framework and ten standalone packages passed installation, runtime imports, strict NodeNext and Bundler type checks and unchanged size gates. The full package has 95 exports. The framework and standalone Agent each passed 33 acceptance checks.

The [release consumer test](../../packages/frontbase/test/release-consumer.mjs) ran with a local serial runner to limit RAM use. Its loopback registry supplied unpublished dependencies. The initial scaffold install hit stale npm metadata for Wrangler 4.129.1. Refreshing metadata and resuming with the same checked tarballs resolved it. Node, Docker Compose, local Workers with D1 and a local Vercel function with HTTP libSQL each passed health, first-admin setup, closed setup, console assets and publishing a page. Local qualification did not change the registry.

## Public npm release

[PR #60](https://github.com/drmoyassine/frontbase-framework/pull/60) passed all 13 checks and merged at 7f0a6351. The framework and ten standalone packages under @frontbase-framework were published on 13 December 2026 with the latest tag. Public npm metadata for all 11 matched the SHA-512 digests of the locally qualified archives. The full framework archive initially returned HTTP 404 even after npm published the metadata. The same URL began serving the expected 26,391,251 bytes about five minutes later. No new package or tag was required.

The [public install report](npm-0.6.0.json) covers 11 new consumer directories and a fresh npm cache with empty user and global npm configuration. Each installed its named package at latest directly from the public registry. All 189 exports loaded (95 framework and 94 standalone), including CommonJS targets where present. The CLI reported 0.6.0. Every Frontbase entry in the lockfiles resolved to the verified public artifact. The first verification script incorrectly counted third-party dependencies nested under Frontbase as framework packages. The corrected check uses each dependency's own package name, and the complete installation run passed from scratch.

The [System 1 changes](frontagent-system1.md) and the fix for greetings with the clock enabled are separate from these archives.
