# M4 item 10 · Docker image and cold startup

2026-12-20 · [Architecture plan](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [SDK comparison](m4-frontagent-sdk.md) · [All layers](m4-docker-layers.csv) · [All starts](m4-docker-starts.csv)

**The SDK change avoids one compilation. Image size is essentially unchanged.** The candidate had slower readiness medians in this run. The cause remains open. Keep the SDK change for its paired build result. No deployment, DNS change, registry push, Dockerfile edit or release promotion.

## Comparison and isolation

A is [c674a411](https://github.com/drmoyassine/frontbase-framework/commit/c674a41185fbb8e394588c310cd0b9d59da90339). B is [291ab89c](https://github.com/drmoyassine/frontbase-framework/commit/291ab89c9b964fdd66db5a505988607a68356c7b), including the SDK implementation at `2d47f9ff`. Use the [root application Dockerfile](../../Dockerfile) on each Git archive. Companion services, model downloads, Compose, cloud hosting and end-user network latency are outside this measurement.

- Local Docker Desktop Engine 26.1.4, Buildx 0.14.1, Linux amd64, 8 CPUs, 7.63 GiB VM, Node 22.24.0, pnpm 10.15.1. Both resolved `node:22-slim` at `sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`.
- Started the stopped desktop engine. Used a dedicated `docker-container` BuildKit daemon with a fresh cache for A, retained for B. Runtime tests used the same local Docker engine with a separate network namespace, no external network, no published ports, no host mounts and anonymous data volumes. The VM also ran existing local workloads. CPU and disk were shared.
- Reproduce with `git archive --format=tar -o <snapshot.tar> <revision>`, then stream the archive as binary stdin to `docker buildx build --builder <isolated-builder> --platform linux/amd64 --load --progress=plain -t <local-tag> -`. Build A then B. Both passed frozen installs, recursive builds, the [Console and hydration gate](../../scripts/docker-gate.mjs) and runtime file checks. Build A logged the extra 11.36 s SDK build. B logged verified reuse.
- A took 574.5 s and B 554.2 s through local image import. The build-stage install took 143.2 / 193.8 s and the parallel runtime install 117.9 / 163.2 s. The recursive builds took 229.3 / 157.4 s and exports including load took 141.2 / 135.0 s. These stages can overlap. Different cache state and install durations preclude attributing the total delta to SDK reuse.

## Runtime layers

| Bytes | A | B | B minus A |
| --- | ---: | ---: | ---: |
| Docker image size | 1,246,201,112 | 1,246,207,063 | +5,951 |
| Compressed OCI layers | 375,763,312 | 375,778,823 | +15,511 |
| Production install | 496,598,292 | 496,598,380 | +88 |
| Copy built packages | 327,901,259 | 327,901,370 | +111 |
| Copy built example | 157,412,004 | 157,412,017 | +13 |

Use `docker history --no-trunc --human=false` and match the non-empty history entries to the exported OCI manifest in order. Verified manifest and config SHA-256 against BuildKit output and the loaded image ID. Uncompressed layer sizes sum to `docker image inspect` size. Compressed totals sum the 16 gzip blob sizes, excluding config, manifest and transport overhead. Physical disk usage depends on sharing.

Five layer digests changed (10–14). A client with only A's blobs would need **295,630,961 bytes** of B's compressed layers, about 79% of the total. This is a calculated transfer requirement. No registry was used to publish these images. Both installs ran again because the Dockerfile copies the repo or package sources before installing. The lockfile did not change. The bytes of otherwise identical copied files can also carry different archive timestamps.

**Runtime payload.** The production install accounts for 39.8% of B. The two build-stage copies account for 38.9%. The package tree includes 219.8 MB of npm release staging under `packages/frontbase/dist`. The example carries another 68.2 MB of Deno output. ONNX Runtime Web occupies 137.6 MB in the installed pnpm tree. The Node entry reads its browser assets from [the example's console-dist](../../examples/cf-full/src/node-runtime.ts). Directory sizes are apparent bytes and overlap the following duplication counts.

SHA-256 comparison found 87 common files totaling 53,292,281 bytes per copy in the Console build, example admin tree, Deno admin tree and both full and standalone npm admin trees. Four extra paths account for 213,169,124 identical file bytes. Three trees also contain the same SDK tarball name. Verify compression and disk savings with a rebuilt image before counting any of this as recoverable space.

Both images matched on the Node entry, hydration JS, Builder service worker, visitor SDK and portable archive. Recomputed the two offline manifest versions from 44 admin and 31 visitor assets in each container. Both agreed (`90434cdafdde59e65e766d37` and `b00e1f88df844f6711bf2eb9`). These checks cover staged content. See [the separate browser checks](m4-frontagent-sdk.md#verification) for offline behavior.

## Startup

| Median in ms, six starts per cell | A | B | Change |
| --- | ---: | ---: | ---: |
| Fresh database, listening | 5,506 | 6,586 | +1,080 |
| Fresh database, first healthy response | 5,564 | 6,643 | +19.4% |
| Restart, listening | 2,296 | 2,699 | +403 |
| Restart, first healthy response | 2,352 | 2,787 | +18.5% |

All 24 starts reached HTTP 200. Each fresh start used a new non-root container running the default command with a new SQLite volume. Stop cleanly and start the same container with its initialized volume for the restart. Repeat A B B A three times. Measure from Docker State.StartedAt to the timestamped listening log and the completion of the first successful GET /health. An already-running Node observer on network none shared loopback with the app via container networking and probed every 20 ms after each attempt, with no HTTP connection pooling. The health route runs a database query. Excludes image pull, unpack and container creation. Processes were cold, filesystem caches could be warm. Each adjacent A/B comparison uses two consecutive container numbers in the [raw results](m4-docker-starts.csv).

B took longer in four of six pairs for both measures. Fresh readiness spanned 3.81–7.32 s on A and 5.58–7.07 s on B. The direction changed across pairs. This is a regression signal on a shared machine with six observations per case. It does not establish a causal SDK regression or prove equivalence. Do not claim a startup improvement. Median listening-to-response time on B was 71 ms fresh and 72 ms on restart. Most elapsed time preceded the listener.

**[Separate phase probes](m4-docker-phases.csv).** Four additional new containers per build, in A B B A order twice. Start a Node ES module probe and use performance.now() at probe entry, the existing missing-session-secret warning near the beginning of [createConfiguredNode](../../examples/cf-full/src/node-runtime.ts) and the [listening callback](../../examples/cf-full/src/node.ts). Dynamically import the same dist/node.mjs. The warning is a timing marker on isolated empty databases with the default configuration. No secret was supplied or retained. These probes measure process wall time and exclude Docker startup. Medians of different phases need not add to the median total.

| Median in ms | A | B |
| --- | ---: | ---: |
| Import and module initialization before configuration | 3,296 | 3,643 |
| Database, engine and listener setup | 2,129 | 2,222 |
| Node clock at listening | 5,669 | 5,828 |

Separate Node module hooks counted 1,215 file paths before configuration and 1,220 by listening on each build. The largest groups by count included backend (299), jose (139), edge-core (114), undici (109) and drizzle-orm (103). Hashing sorted paths and contents in additional probes gave the same 10,245,350 file bytes and SHA-256 `d5ba581d52c65b48ecbc0b6f11f44d1e858afc948420582fbe1c870c2cabfc3d` for both. This comparison covers files observed by the loader. It does not measure individual module CPU or external system load. No isolated timing here separates migrations from other configuration work.

## Priorities and checks

1. **Keep installs reusable.** First copy only the required workspace manifests, lockfile, patches and install inputs before frozen installs. Copy changing sources afterward. Repeat with a source-only edit and a dependency edit. Require both install steps to hit the cache for the first and invalidate correctly for the second. Recheck completely clean builds.
2. **Reduce runtime copies.** Separately test a Node-specific runtime stage. Retain the complete Node dependency closure, native bindings, notices, Console, SDK archive, offline database and hydration. Exclude npm staging, alternate hosts and duplicate browser outputs where proven safe. Confirm smaller compressed and unpacked sizes, unchanged non-root launch, asset hashes, setup, offline recovery and persistent restart. Review the production dependency closure separately. A large browser dependency alone is insufficient proof it can be removed.
3. **Resolve the startup signal.** Repeat unchanged A/A controls on a quiet host before attributing timing to a code change. Profile eager imports first, then separate SQLite initialization, migrations and engine setup. Make one change at a time and check both volume states. Preserve all authorization and readiness gates. Stop if gains do not repeat.

HTTP libSQL on Vercel, hosted timings, field metrics and M5 qualification remain open.
