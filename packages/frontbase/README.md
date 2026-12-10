# Frontbase

Frontbase’s framework and headless libraries are distributed as one versioned npm package.

Set up a new project with npm install @drmoyassine/frontbase.

| Import | Purpose |
| --- | --- |
| @drmoyassine/frontbase/agent | Headless agent turn engine and host configuration |
| @drmoyassine/frontbase/agent/control-plane | Definition validation and runtime compilers |
| @drmoyassine/frontbase/agent/control-plane-api | HTTP router and store adapters |
| @drmoyassine/frontbase/liteparse | Document extraction and processing adapters |
| @drmoyassine/frontbase/liteparse/engines/rapidocr | Browser OCR |
| @drmoyassine/frontbase/liteparse/engines/moonshine | Browser speech recognition |

Load the agent and LiteParse independently. The install includes their JavaScript and type declarations. PDF.js and ONNX runtimes are optional peers. The host supplies the worker and model assets for the capabilities it enables.

From the Frontbase workspace, build the release with pnpm --filter @drmoyassine/frontbase... build. Then run pnpm --filter @drmoyassine/frontbase test. The publishable package is packages/frontbase/dist.

Both libraries retain their upstream MIT license. LiteParse bundles SheetJS 0.20.3 under the Apache-2.0 license for spreadsheet extraction.

## On-device and Docker Qwen

Import `createFrontagent` from `@drmoyassine/frontbase/agent/browser-runtime` to run Qwen in the browser. The package includes JavaScript, WASM and Worker files. Serve the runtime’s complete `dist` directory when deploying without a bundler. HTTPS or localhost enables browser storage. Cross-origin isolation enables multiple CPU threads.

Pass `modelUrl` for a pinned GGUF hosted on your own origin. For vision, pass JPEG data URLs in a user message’s `images` array. Set `projectorUrl` when using a custom model. The first image request loads the projector for built-in Qwen.

Import `buildContext` and `dockerfile` from `@drmoyassine/frontbase/agent/docker`. Convert the URLs to filesystem paths with `fileURLToPath` and use them with `docker build -f <dockerfile> <build-context>`.

The Docker server exposes `/v1/chat/completions`. Set `FRONTAGENT_CONTEXT` or `FRONTAGENT_THREADS` to override the defaults of 4,096 tokens and two CPU threads. Set `FRONTAGENT_VISION=1` to enable the optional projector. A deployed Frontbase app can issue FrontAgent API keys for external clients.

Workspace Agent accepts two files per message, up to 10 MB per file. LiteParse extracts document text and transcribes up to one minute of supported audio on the device. Image inputs can go directly to Browser Hosted wllama or vision-enabled Docker Hosted. Docker Hosted uses local OCR when vision is disabled. Video follows separately.

## Unified framework prerelease

The same package also exposes `/builder`, `/backend`, `/compiler`, `/edge-core`, `/edge-infra`, `/ui-components` and `/translation`. The `/console` and `/app` exports provide file URLs for the built console and the supported host entry points. Import server-side infrastructure from server code. The Cloudflare Worker is already bundled for its runtime.

After installing the prerelease, run `npx frontbase init my-site --full`. The generated Docker project starts the full console with SQLite and a named data volume. It binds to localhost and opens first-admin setup. The Cloudflare project uses the same application, Wrangler static assets and a D1 binding. Run the generated local command first. The generated README covers creating a remote D1 database and setting Worker secrets before deployment.

For a local archive, install it into the project that runs the CLI. Then copy the same archive into the generated site and run `npm install --save-exact ./drmoyassine-frontbase-0.3.0-next.0.tgz` there before starting either host. The published-package initializer pins its own version.

Run `pnpm --filter @drmoyassine/frontbase... build` and `pnpm --filter @drmoyassine/frontbase test:release-consumer` to reproduce the standalone npm and full-app proof. The proof requires Docker Compose and a working local Wrangler runtime. It installs the archive into a new npm project and records the evidence in its printed output directory. The prerelease is configured for the `next` npm tag.
