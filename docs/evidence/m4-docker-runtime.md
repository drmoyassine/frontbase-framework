# M4 item 10 · Docker runtime pruning

2026-12-20 · [Roadmap](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Layer data](m4-docker-runtime.csv) · [Previous install work](m4-docker-install-cache.md) · [Original payload inventory](m4-docker.md#runtime-layers)

**372.2 MB smaller unpacked (29.9%) and 112.2 MB smaller compressed (29.9%).**

## What ships

The [application Dockerfile](../../Dockerfile) keeps the complete production install, workspace modules, compiler CLI and native bindings. The [Node entry](../../examples/cf-full/src/node-runtime.ts) serves its browser assets from the example's console-dist tree. Keep that tree and dist/node.mjs. Leave the duplicate packages/console/dist and npm packaging tree packages/frontbase/dist out of the final layers. Retain staged licenses and notices under /app/notices, including nested notices. Copy only the Node entry and browser tree from the built example, leaving the production manifest and dependencies installed by the preceding stage. This excludes Deno staging, Worker and Vercel artifacts, source and test outputs from that example.

The build still generates the complete workspace. No pnpm, compiler, app handler, deployment configuration, package budget, image base or production dependency changes. Any build time saved by selecting fewer targets needs a separate experiment.

## Measurements

| Layer group | A unpacked bytes | B unpacked bytes | A compressed bytes | B compressed bytes |
| --- | ---: | ---: | ---: | ---: |
| Production dependencies | 496,598,348 | 496,598,348 | 138,926,235 | 138,926,235 |
| Workspace copy | 364,776,410 | 86,610,038 | 100,661,123 | 20,682,278 |
| Release notices | 0 | 355,464 | 0 | 17,259 |
| Example copy | 157,411,926 | 63,030,716 | 56,018,444 | 23,767,923 |
| Shared inputs and other | 227,420,224 | 227,420,224 | 80,159,510 | 80,159,510 |
| total | 1,246,206,908 | 874,014,790 | 375,765,312 | 263,553,205 |

Use decimal MB. Match each nonempty Docker history row to the corresponding OCI layer and verify that their uncompressed bytes sum to the loaded image size. Verify the exported OCI manifest and config against their SHA-256 identifiers and the Docker image ID. Compressed bytes are the sum of layer descriptors, excluding the manifest, registry transport overhead and local layer sharing. No registry upload.

## Reproduction

1. Archive [9324602d](https://github.com/drmoyassine/frontbase-framework/commit/9324602d743ac222461af19e5a754529011ce689) with `git archive`. For B replace only Dockerfile with the version at `52c12eab`, keeping all other tar members identical. Use the same dedicated local docker-container builder for A then B, Docker Desktop Engine 26.1.4, Linux amd64, 8 CPUs, 7.63 GiB VM, pnpm 10.15.1. Both used `node:22-slim` at `sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`.
2. Stream each binary tar context to `docker buildx build --builder <builder> --platform linux/amd64 --progress=plain --load --tag <local-tag> -`. Confirm both frozen dependency stages are cached on B. Both builds ran `pnpm -r build` and [the asset gate](../../scripts/docker-gate.mjs). Separate offline `pnpm -r check` passed on a matching local workspace, comparing 2,815 source and configuration inputs excluding generated api/cms.mjs, docs and CI.
3. Run each image as shipped using `docker run --network none -d <local-tag>`, anonymous /data, no host ports, mounts or real credentials. Run probes via `docker exec`. With the default SQLite file, check /health, CLI execution, static responses and the offline manifests. Insert one marker in an isolated table via @libsql/client. Restart the container, require a healthy response and read the marker.
4. In a separate container per build, set FRONTBASE_BOOTSTRAP=1 with a random installation UUID, one-hour test token, bootstrap.example HTTPS origin and /data/iso directory. Use the [Docker setup flow](../../scripts/test-docker-bootstrap-host.mjs) via loopback with the configured Host and Origin. Check the shell, unauthenticated configuration denial, token claim, review and apply with the default SQLite deployment manifest. Verify setup closes and remains closed across restart.

## Local regression checks

The following passed for A and B.

- Docker Config objects matched, including non-root user, command, health check, port and data volume. The production install layer had the same digest. Neither install ran again on B. The reference build took 530.31 s and the candidate 182.59 s including local loading. Cache state, concurrent checks and exports differed, so these are observations only. Use layer sizes as the pruning result.
- UID 1000, executable workspace CLI and its help command, HTTP 200 from /health, 44 database tables before the test marker and a successful marker read after restart. Fresh bootstrap returned 200 for the shell, 403 for configuration without a session and 410 for a second claim and for setup after restart.
- Identical responses by status, media type and byte count for the admin redirect (302), hydration script (200), icon (200) and Builder service worker (200). The served hydration bytes matched disk. No signed-in browser or offline replay run here.
- Matching Node entry SHA-256 `e98486dcf94cc1298eeba16dcbb525bcaa9540606a257b68f01937ed9e75e41b` and sorted console-dist path and content digest `c8aa456626e082e5f3c31b8929417ed88ca2f9cf4be89b7d49856fe554ac960a`. SDK, portable archive, hydration and service worker hashes matched individually.
- Recomputed offline manifest versions for 44 Console assets (`90434cdafdde59e65e766d37`) and 31 visitor assets (`b00e1f88df844f6711bf2eb9`). The 186 unique hashes of regular files under /app with names starting LICENSE, NOTICE or THIRD-PARTY-NOTICES matched across images.
- Verified six paths present only on A. They were the release and Console dist directories, deno-dist, api/cms.mjs, dist/worker.mjs and dist/vercel.mjs. Both test images, containers, volumes and the dedicated builder were removed after the run.

## Limits and follow-up

This is a local application image comparison. No Docker registry push, Compose companion exercise, external database, production change, remote CI, DNS change or hosted qualification. The [startup comparison](m4-docker.md#startup) remains unresolved. Remeasure on a quiet host before attributing timing changes. Next map target-specific compilation and verify that single-host output matches the all-target build. Keep dependency ownership, shared bundles and startup as separate trials.
