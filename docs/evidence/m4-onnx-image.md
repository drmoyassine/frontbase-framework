# M4 item 10 · ONNX Runtime Web in the application image

2026-12-20 · [Previous audit](m4-dependency-ownership.md) · [Reproduction probe](m4-onnx-probe.mjs) · [Public model URLs and SHA-256](m4-onnx-models.json) · [Roadmap](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification)

**Result.** Retain the change at `c430e96c` on the planning branch. [Console](../../packages/console/package.json) still installs ONNX Runtime Web 1.27.0 during the build. The frozen production install omits it. The [application Dockerfile](../../Dockerfile) excludes the corresponding workspace links from the build-stage copy. Browser features keep their compiled JavaScript, loader, WASM and notices. LiteParse's optional peers and native adapters are unchanged. No deployment, registry publication or DNS change.

## Full Docker image

| Full image | Baseline | Optimized | Reduction |
| --- | ---: | ---: | ---: |
| Unpacked bytes | 873,682,130 | 728,976,740 | 144,705,390 (16.6%) |
| Compressed layer bytes | 263,571,732 | 230,377,967 | 33,193,765 (12.6%) |

Build [e66167de](https://github.com/drmoyassine/frontbase-framework/tree/e66167de7f372daef533360eecd24af4baff9a1a) and the candidate with the same local Docker Desktop engine, dedicated docker-container builder, Linux amd64 and node:22-slim at `sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`. Compare both source archives by relative path and SHA-256. Of 3,461 files only Dockerfile, packages/console/package.json and pnpm-lock.yaml differed. Documentation and the probe are outside the image. Build each with `docker buildx build --builder <local-builder> --progress=plain --load --provenance=false -t <local-tag> -` using the tar context on stdin.

Measure unpacked bytes using Docker image inspect and verify the sum from history. Read the local BuildKit manifest and config by digest, verify their SHA-256 and the loaded image ID, and sum the compressed layer descriptors. This excludes registry overhead and local sharing. Build through local import took 692.30 s for the candidate first and 763.86 s for the baseline second. The runs were sequential on a shared machine with other checks running. Only size is assessed. No serving latency, Worker CPU or build speed claim.

## Inference and offline recovery

Chrome 159 on Windows ran the actual MiniLM worker and LiteParse attachment handler loaded from the candidate container. A local proxy forwarded the CMS on loopback. Only the public model transport was redirected to a local mirror. No generated vectors, transcripts, OCR results or fake ONNX sessions were supplied. The probe uses the checkout's shell installer and MiniLM download helper to populate a fresh browser profile. It calls the built modules directly, without signing into the editor.

| Check | Online | Browser closed, restarted offline |
| --- | --- | --- |
| Tomorrow's temperature vs three tool descriptions | Weather, similarity 0.676141 | Same score |
| Appointment schedule vs three tool descriptions | Calendar, similarity 0.677084 | Same score |
| OCR of freshly rasterized text | FRONTBASE 2468 | FRONTBASE 5826 |
| Speech recognition of synthetic WAV | The quick brown fox jumps over the lazy dog | Same transcript |

Both queries returned 384-dimensional unit vectors. Compare OCR after normalizing case and whitespace. The second image was generated after the restart. The English voice clip exercised automatic language selection with English and Arabic model files. It does not establish Arabic transcription accuracy. No user content or microphone input was used.

The browser was closed, the local proxy stopped and Chrome opened again with the same profile, browser networking disabled and no model route. The installed service worker served the Console with HTTP 200. All three inference paths ran again. Reopening the proxy, enabling networking and reloading returned HTTP 200 for the Console and health endpoint. This covers installed browser recovery. Cold use without prior downloads, authenticated draft synchronization, additional browsers and deployed services are separate checks.

**Reproduce.** Use an initialized, disposable CMS container on a random loopback port with an empty volume and throwaway admin credentials. Run from a frozen workspace with Chrome installed. Populate `<fixture-directory>/models/` with the public files in the linked JSON using its keys as filenames. Place a 16 kHz mono 16-bit PCM recording of the test sentence in `<fixture-directory>/speech.wav`. This run used Windows System.Speech, Microsoft David Desktop at rate −1. Run `node docs/evidence/m4-onnx-probe.mjs <loopback-port> <fixture-directory>`. The probe checks all 15 hashes, runs both phases and deletes its own temporary browser profile. Remove only the disposable containers and volumes afterwards.

The first uninitialized container redirected to setup and offline installation correctly failed. An early test using a large Playwright response lost its online page during speech loading. The exact cause was not established. Streaming the same model files from disk passed twice with fresh profiles, including the committed probe with its distinct offline image.

## Other gates

- Both containers ran as UID 1000, passed CLI and health checks, initialized 44 tables, preserved the synthetic SQLite marker across restart, denied unauthenticated setup configuration, activated and kept setup closed on restart.
- The production pnpm tree omitted ONNX Web and neither Console nor LiteParse carried a dead ONNX Web link. Identical Node entry, complete static tree, hydration, Builder service worker, FrontAgent SDK and downloadable archive hashes. Both offline manifests rehashed successfully (44 Console assets and 31 visitor assets).
- Unique license and notice hashes fell from 186 to 182. The four removed hashes belonged only to platform, protobufjs and @protobufjs helper packages in the excluded dependency tree. The application notices and browser ONNX attribution remained intact.
- The clean pre-build check could not resolve the unbuilt translation package. In the same frozen offline workspace, `pnpm -r build` then `pnpm -r check` passed. Package quality passed including all 11 size budgets. Both host and Worker smoke suites passed. 97 Console and 62 LiteParse tests passed. The packed Console and LiteParse modules both imported in a clean offline production consumer without ONNX peers.
- Only local Docker and Chrome were exercised for live inference. No server-side native ONNX deployment, remote CI or hosted runtime qualification.

The next M4 task is a shared bundle profile. Keep any dependency move for pdfjs-dist or wllama separate and require runtime evidence first.
