# M4 item 10 · Docker install cache

2026-12-20 · [Architecture plan](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Layer baseline](m4-docker.md) · [Measurements](m4-docker-install-cache.csv)

**Both dependency installs now survive application source changes. The same title edit took 64.5% less time in one local rebuild pair.**

## Build contract

The [Dockerfile](../../Dockerfile) now copies the root manifest, frozen lockfile, workspace configuration, patches, package manifests and compiler launcher into a shared stage. Docker's [COPY --parents](https://docs.docker.com/reference/dockerfile/#copy---parents) preserves workspace paths and requires a Dockerfile frontend supporting 1.20 or newer. The existing stable `docker/dockerfile:1` directive resolved successfully on the tested builder. The globs follow [the workspace layout](../../pnpm-workspace.yaml).

- Build dependencies include all examples. The production install includes only the cf-full example. Both retain independent frozen installs and the existing workspace links.
- The first manifest-only trial warned that pnpm could not link [the compiler bin](../../packages/compiler/bin/frontbase.mjs). Include the launcher before installing, preserve its mode during the source copy and check the executable in both stages. The corrected builds are the candidates in the comparison.
- A change to a package manifest, lockfile, workspace configuration, patch or the launcher can invalidate both installs. An example outside cf-full affects the full workspace only. Source edits still trigger compilation and the Console and hydration gate. No new dependency store mount, shared cache service or runtime pruning.
- If a new install hook needs another file, add that input before the install and verify both scopes. Do the same for future package manager config or additional executable entries.

## Benchmark method

A is [833c002d](https://github.com/drmoyassine/frontbase-framework/commit/833c002df2ac421d08fd146c927f903f861af767). B (`55593826`) uses the same tree with only the root Dockerfile changed. Generate tar contexts using `git archive` with unchanged members and timestamps preserved. The source trial changes just `<title>Frontagent</title>` in packages/frontagent/visitor.html to `<title>Frontagent cache trial 833c002d</title>`. The edits and dependency probes exist only in disposable archives.

Use a dedicated local BuildKit docker-container builder, Linux amd64, Docker Desktop 26.1.4, BuildKit v0.35.2, Node 22.24.0 and pnpm 10.15.1. Both variants resolved `node:22-slim` at `sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`. Run `docker buildx build --builder <builder> --platform linux/amd64 --progress=plain --load --tag <tag> -` with binary tar input. Build both unedited images first. Check unchanged controls using `--output=type=cacheonly`. Check B's two dependency targets individually with the edited source, then build and load the edited images in B, A order. Do not sum dependency times because they overlap.

The local Docker Desktop daemon stopped during the initial baseline image copy. After restarting, BuildKit reused completed work to finish the baseline. Exclude that interrupted run, early fixtures and the unrelated workspace type check from the source-edit timings. The completed builds establish correctness. Compare the two edited builds with the required preceding layers already available, on the same machine and without overlapping builds. This is one pair with network, CPU and disk variability. The cache hits are the repeatable mechanism.

## Source edit results

| Measurement | A · baseline | B · candidate |
| --- | ---: | ---: |
| Elapsed through local loading | 603.98 s | 214.44 s |
| Full workspace install | 236.7 s | cached |
| Production install | 201.7 s | cached |
| Recursive build | 132.2 s | 116.9 s |
| Artifact gate | 0.4 s | 0.3 s |
| Image export including load | 131.6 s | 58.6 s |
| New compressed layers after edit | 5 of 16 | 2 of 18 |
| New compressed bytes after edit | 295,621,729 | 156,680,752 |
| Total compressed layer bytes after edit | 375,769,602 | 375,773,095 |
| Total unpacked bytes after edit | 1,246,207,398 | 1,246,207,482 |

The edited candidate finished 389.54 s earlier. Only one timing pair was collected. Reuse avoided both installs and kept the 139 MB compressed production dependency layer identical. Compiler, export and host timing varied as well, so the elapsed difference cannot be attributed entirely to dependency reuse. The full image stayed essentially the same size.

Count new bytes by summing compressed OCI layer sizes whose digest was absent in that variant's unedited image. This estimates changed content, excluding registry metadata. No image was pushed. The [CSV](m4-docker-install-cache.csv) tracks timings and digests. Blank cells mark stages outside a trial or omitted timings. A's initial install and compile measurements preceded the daemon restart. Its image data came from the completed retry. Parse plain BuildKit progress by unique step ID, since the same step heading can appear many times as parallel work alternates.

## Cache and correctness probes

| Change from the candidate | Expected behavior and local result |
| --- | --- |
| No edits | Build and production installs, compilation and artifact check all reused on both Dockerfiles. |
| FrontAgent title only | Both candidate installs reused independently and in the full build. Compilation and the artifact check ran again. The edited title reached the offline visitor page. |
| Add `@frontbase/translation: workspace:*` as a dependency of `packages/frontagent` without changing the lock | Both `--target build-deps` and `--target runtime-deps` reran and rejected the stale lock with `ERR_PNPM_OUTDATED_LOCKFILE`. |
| Add the matching `link:../translation` importer to the lock | Both installs reran successfully (253.0 s build, 208.8 s production). Temporary stages checked the new symlink and its package.json, confirmed the absence of visitor.html and checked that only the build scope included examples/cf-worker. |
| Append a comment to the lockfile or a newline to patches/drizzle-orm@0.36.4.patch in separate trials | `--target manifests` missed the corresponding COPY step each time. This checks the parent layer. The matched dependency trial above exercises full reinstallation. |
| Append whitespace to examples/cf-worker/package.json | `--target runtime-deps` reused the complete production dependency stage. BuildKit showed its final executable check as cached. |

All four loaded images used the default command and UID 1000. Each returned HTTP 200 at /health, ran the workspace CLI with `--help` and passed both offline manifest checks (44 Console and 31 FrontAgent assets). For each input pair, SHA-256 matched across Dockerfiles for the full console-dist tree, Node entry, hydration, service worker, SDK and portable archive. Runtime checks used `--network none`, anonymous /data volumes and no host ports. The workspace type check (`pnpm -r check`) passed in a separate local copy. Both Docker builds ran `pnpm -r build` and [the Docker gate](../../scripts/docker-gate.mjs).

The timed candidate had an encoding issue in comments and a failure-only diagnostic. Restored their original UTF-8 text and rebuilt the final Dockerfile with BuildKit using cache-only output. Both installs hit the cache and the recursive build and Docker gate passed. This follow-up is separate from the timing sample.

## Scope and next step

This changes the local Docker build graph. It does not measure registry transfer, remote build caches, CI, Worker CPU or cold readiness. The [prior startup result](m4-docker.md) remains open. Next measure a Node-specific runtime payload that excludes duplicate host and release artifacts while keeping package links, CLI, migrations and offline behavior. Compare cold starts separately on a quiet host. No production, registry, DNS or release change.
