# M4 item 10 · Target-aware compilation

2026-12-20 · [Roadmap](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Build commands](../../examples/cf-full/README.md#build-one-host) · [Serial samples](m4-host-builds.csv) · [Previous Docker comparison](m4-docker-runtime.md)

**Decision.** Retain explicit targeting on the planning branch. The default release build still compiles every host and stages the npm packages. Keep the [pause rule](../history/plans/framework-architecture-performance.md#when-to-continue-or-pause) in force. No rollout, DNS change or artifact publication.

## What changed

The [root runner](../../scripts/build.mjs) selects the workspace dependencies and standalone FrontAgent for a host build. The [host compiler](../../examples/cf-full/build.mjs) builds shared browser and setup assets, then emits the selected server entries. Omitted targets default to the full build. Invalid and repeated target flags fail before compilation. Existing outputs for other hosts are left alone.

- Docker builds 12 workspace projects plus the Node host. It sources [runtime notices](../../scripts/runtime-notices.mjs) separately from the npm release trees. The [image](../../Dockerfile) keeps the previously verified production install, workspace and Node entry.
- Cloudflare and community deploy scripts build the Worker and PostgreSQL adapter. [Wrangler](../../examples/cf-full/wrangler.toml) restricts additional modules to pg-worker.mjs even if another host was previously built.
- Vercel and Deno select their targets in the source configs and deploy scripts. Both retain the local state-db helper needed after dry-run validation. Vercel stages the tracked function. Deno refreshes its standalone tree. Existing native snapshots using the earlier Vercel command remain recognizable.
- The default build retains the smoke binaries, operator and browser fixtures, npm assembly and all host entries. Unmodified CI and external build commands that request all targets will still build all targets.

## Local measurements

| Compiler | Round 1 | Round 2 | Round 3 | Median | Change from full |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pinned full | 19.31 s | 19.12 s | 46.28 s | 19.31 s | — |
| Docker | 2.28 s | 1.93 s | 7.20 s | 2.28 s | -88.2% |
| Cloudflare | 7.09 s | 5.21 s | 16.95 s | 7.09 s | -63.3% |
| Vercel | 17.94 s | 10.12 s | 21.45 s | 17.94 s | -7.1% |
| Deno | 19.34 s | 20.78 s | 23.35 s | 20.78 s | +7.6% |

Docker and Cloudflare saved compiler time in each round. Vercel showed a smaller median gain. Deno was slower in two rounds, and its third round benefited from an unusually slow control. Retain host selection for output isolation and pause further speed claims. The CSV repeats invocation time for each file checked. Group by order for 15 independent process invocations. Byte sizes are recorded for the three variable server bundles.

The control used the [pinned compiler](https://github.com/drmoyassine/frontbase-framework/blob/2c307b72529c743f68ab293ae0e04928f25f5d27/examples/cf-full/build.mjs) at the same directory depth as the candidate at `d2028fe5`. Three rounds on Windows, Node 22.23.5, pnpm 10.15.1, already-built workspace dependencies, same browser inputs, new process per invocation. Measure wall time through process exit for the compiler only. Exclude dependency installation, workspace compilation, subsequent hashing and upload. Compare the old full build with each requested output, recording order in the CSV. Earlier runs that overlapped Docker installs are excluded. Filesystem warmth and system load still varied. Three samples give directional evidence only.

The Docker build from a clean tar context used a dedicated local Linux amd64 BuildKit builder. The Node build step took 201.0 s, compared with 210.2 s for the full build step in the earlier pruning baseline. End to end including installation and local import, this build took **588.14 s versus 530.31 s previously**. The runs were separate and had different install, export and host loads. No end-to-end Docker speedup established. The application image measured 873,682,672 bytes unpacked and 263,543,463 compressed, compared with 874,014,790 and 263,553,205. This trial changes compilation scope. The earlier pruning result accounts for the large reduction in image size.

## Output and regression checks

The Node entry, pg-worker, state-db and five sampled shared assets matched byte for byte. The raw Worker, Vercel and Deno bundle hashes varied even across repeated full builds of the pinned compiler. For diagnosis only, ignoring occurrences of `"use strict";` yielded one digest per entry across the six samples for that entry. This comparison does not prove equivalence. We preserved the original outputs and raw digests. Every Vercel and Deno staged entry matched its own bundle byte for byte. Config and host and Worker smoke tests passed again after the timing rounds. Byte reproducibility remains open.

- `pnpm -r check` and the default `pnpm run build` (recursive `pnpm -r build`) passed in the isolated workspace. The latter selected 17 projects and staged the full and standalone npm packages.
- [Target regression test](../../examples/cf-full/test/build-targets.mjs) passed sequential host switches after a full build. It checks invalid selectors, selected writes, untouched unrelated entries and fixtures, staged copies and browser assets.
- Passed the Worker and host smoke suites, Vercel/Deno config, native button checks, Docker asset gate and deployment gate tests. The three local deploy scripts passed with `--dry-run`. Wrangler's own dry run emitted worker.mjs and one extra module, pg-worker.mjs. No provider changes.
- Compared two disposable network-disabled Docker containers against the previous local evidence. UID, CLI, startup, HTTP responses, SQLite marker after restart, initial setup, unauthenticated denial and setup closure after restart matched. Node, Console, Builder service worker, hydration, SDK and archive hashes matched, as did the 44 and 31 offline manifest assets and 186 unique notice/license hashes. Removed the local test image and dedicated builder.

## Boundary

Local checks exercise build outputs, simulated host requests and real local Docker. No real Vercel or Deno platform, Cloudflare deployment, hosted external database, production credentials, signed-in browser session, remote CI or startup attribution. Next inventory dependency ownership and measure the runtime dependency closure before removing packages. Keep shared bundle changes and startup as separate trials.
