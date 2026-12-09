# Frontbase

Frontbase’s headless libraries are distributed as one versioned npm package.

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
