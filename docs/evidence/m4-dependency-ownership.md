# M4 item 10 · Dependency ownership and ONNX Runtime Web

2026-12-20 · [Pinned source 9d6e3791](https://github.com/drmoyassine/frontbase-framework/tree/9d6e3791da35b61199ffdd0fc2ba4b3fd31c72e2) · [Host build baseline](m4-host-builds.md) · [Dependency inventory](m4-dependency-ownership.csv) · [Roadmap](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification)

**Recommendation.** Trial moving only `onnxruntime-web@1.27.0` from dependencies to devDependencies in the private Console. Keep the runtime in browser builds, its notice and the optional LiteParse peer. This audit changed only isolated inputs. The repository's manifests, lockfile, deployment configuration and release scope are unchanged.

## Four host outputs

| Local output | Final server JS bytes | Gzip bytes | ONNX bundled into server | ONNX browser WASM + loader | Production install impact |
| --- | ---: | ---: | ---: | ---: | --- |
| Docker Node entry | 341,214 | 89,840 | 0 | 13,504,158 | Trial removes 33,167,028 compressed layer bytes |
| Cloudflare Worker and pg-worker | 5,657,441 | 1,528,162 | 0 | 13,504,158 | No server bundle saving identified |
| Vercel api/cms.mjs | 6,633,964 | 1,782,025 | 0 | 13,504,158 | No server bundle saving identified |
| Deno deno-dist/deno.mjs | 5,415,710 | 1,428,383 | 0 | 13,504,158 | No server bundle saving identified |

The [host compiler](../../examples/cf-full/build.mjs) uses external workspace modules on Node. Entry sizes exclude installed libraries. Cloudflare totals sum both files compressed independently. Local gzip uses level 9. No ONNX inputs or external imports appeared in any of the five server entry graphs. Final files contained no ONNX package or WASM filename markers. Verified each Vercel and Deno staged entry against its own compiled artifact. The shared static directory contains 95 files totaling 62,689,502 bytes. The Deno copy matched all relative names and SHA-256 digests. See [Docker](../../Dockerfile), [Workers assets](../../examples/cf-full/wrangler.toml) and [Vercel output](../../examples/cf-full/vercel.json).

These are local staging measurements. A provider may trace more files or apply its own upload, compression and caching policy. This comparison makes no claim about provider deployment sizes, startup, page loads or request CPU.

## Why the costs differ

- [Console](../../packages/console/package.json) owns the direct browser dependency. [MiniLM](../../packages/console/src/components/agent/miniLM.ts) and its [worker](../../packages/console/src/components/agent/miniLMWorker.ts) use it for on-device ranking. [Workspace attachments](../../packages/console/src/components/agent/workspaceAttachments.ts) use it for OCR and speech. Preserve [LiteParse](../../packages/liteparse/package.json) optional Web and Node peers and development fixtures. The Node engine is a separate dependency.
- [Vite](../../packages/console/vite.config.ts) and [FrontAgent](../../packages/frontagent/build.mjs) share a single 13,479,978-byte WASM and 24,180-byte loader in the hosted browser tree. Together they gzip to 3,429,824 bytes. This count excludes worker JavaScript, wrappers and model data. Both the Console reference and the visitor chunk resolve to the same files. Admin and visitor offline lists rehashed to 44 entries (`2ddc5b43ad68fc0298e948eb`) and 31 (`b00e1f88df844f6711bf2eb9`). The visitor list contains both files.
- The 6,684,024-byte downloadable SDK tarball includes its own identical pair. Omitting their tar members for a diagnostic recompression reduced gzip by about 3.43 MB. Keep it portable. Shipping an archive does not establish that browsers fetch it on page load. [npm staging](../../packages/frontbase/stage.mjs) excludes this tarball. The full app and standalone Console and Agent packages each include the same loose browser pair. None of the 11 staged manifests requires ONNX Runtime Web as a direct dependency. The full and LiteParse packages expose it as an optional peer.
- Docker's frozen production install additionally includes 506 regular ONNX Runtime Web files totaling 137,516,389 bytes. They include the standard WASM and three more variants for JSEP, Asyncify and JSPI. The extra variants alone total 66,129,374 bytes. The private workspace manifest currently brings the entire package into the production dependency stage.

## Isolated Docker comparison

| Linux amd64 production dependency stage | Pinned | Trial | Reduction |
| --- | ---: | ---: | ---: |
| pnpm virtual store package directories in node_modules/.pnpm | 313 | 298 | 15 |
| Install layer regular file bytes | 496,545,561 | 351,842,184 | 144,703,377 (29.1%) |
| Install layer gzip bytes | 138,925,772 | 105,758,744 | 33,167,028 (23.9%) |
| Install layer uncompressed tar including headers and padding | 548,084,736 | 401,192,960 | 146,891,776 |
| All dependency-stage layers compressed | 219,085,230 | 185,918,198 | 33,167,032 |

Single paired size comparison. The 15 removed directories were onnxruntime-web, onnxruntime-common, flatbuffers, guid-typescript, platform, protobufjs and nine @protobufjs helpers. The shared long package remained. No new package directory appeared. No other workspace lost a direct production dependency. Regular file counts exclude hard link entries, symlinks and tar overhead. The complete application image and build duration were outside the trial.

## Inventory and priorities

[CSV](m4-dependency-ownership.csv) covers 85 dependency, 157 development, 3 optional and 10 peer declarations from the root, packages and examples. The existing guard counts the first 245 declarations and 166 unique names. The Docker columns mark declared dependencies resolved directly for that workspace in the two production trees. The last four columns report package-wide esbuild input bytes before final output processing and mark external imports. A package named by several workspaces repeats the same attribution. Do not sum repeated rows. Empty cells mean no matching direct link or detected contribution under that name. Dynamic loading, aliases, browser assets and transitive dependencies require their own checks.

1. Qualify the single Console ownership change first. Rebuild the full image from clean manifests. Compare clean build and install, CLI, native SQLite, fresh setup, authorization, restart persistence, package imports, notices, SDK download, both offline manifests and EN/AR browser use including ranking, OCR and speech. Check for broken workspace links after the build-stage copy. Retain only with parity and a measured final-image reduction.
2. Review pdfjs-dist (37,211,583 bytes) and wllama (12,366,898) individually. Confirm browser and server consumers first. Keep the compiler's TypeScript and esbuild, the native canvas and libSQL variants and offline database assets until their platform requirements are proven. Package directory counts overlap dependency paths and are not additive savings.
3. For the shared bundle review, investigate the Vercel undici contribution (735,620 bytes before final processing) and the shared backend code. Trace actual imports and runtime features before proposing any changes. Keep SDK distribution and startup attribution separate.

## Verification and reproduction

1. Use the [pinned host build](m4-host-builds.md) with Node 22.23.5 and pnpm 10.15.1. Instrument a temporary sibling copy of the compiler to pass `metafile: true` to esbuild builds and save each result. Group output inputs by the package following the last node_modules segment or the workspace under packages. Check external specifiers, staged files, hashes, imported assets and SDK tar members independently. Use final file sizes for the table.
2. Use the [Dockerfile](../../Dockerfile) through runtime-deps, node:22-slim at `sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`, Linux amd64. For the trial, move only the Console declaration and its lockfile importer entry, preserving version and integrity. Keep the full build dependency set. Run `docker buildx build --target runtime-deps --provenance=false --output type=oci,dest=stage.tar .` in each isolated context. Verify manifest, config, compressed digests and raw diff IDs. Compare the pnpm install layer and count its regular files. A local Docker import stopped early, so both measurements use verified OCI exports. Removed the dedicated builder.
3. Both stages passed a network-disabled non-root test resolving Hono, its Node adapter, MCP SDK, Vercel Functions and Zod, opening an in-memory libSQL client and reading 42. The production stages contain manifests and installed dependencies only. Application startup needs the full image.
4. The pinned workspace passed `pnpm quality:packages` including eight guard tests and all 11 archive budgets, Worker and host smoke checks, 97 Console tests and 62 LiteParse tests. The Console retry used its supported Vitest flags. A clean offline LiteParse fixture restored a missing Vitest CLI. Packed Console and LiteParse and installed both in a clean offline production consumer without auto-installed peers. Both imported, neither could resolve ONNX Web or Node, and Console assets retained the WASM. Checked the [ONNX notice](../../packages/frontagent/THIRD-PARTY-NOTICES.txt). Model tests include mocks. No live model, browser inference, hosted provider, registry, remote CI or production test ran. No tracked product code edits, deployment, DNS or billing change.
