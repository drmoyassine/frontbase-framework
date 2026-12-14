# Frontbase Agent

**Embed Frontbase's agent runtime in your own app.** Run agent turns, tools, and model adapters without installing the visual builder or admin console.

> **Standalone Developer Preview.**

```sh
npm install @frontbase-framework/agent
```

## Choose an entry point

| Import | Use it for |
| --- | --- |
| `@frontbase-framework/agent` | Turn engine, profiles, tools, and approval hooks |
| `@frontbase-framework/agent/control-plane` | Agent definition validation and runtime compilation |
| `@frontbase-framework/agent/control-plane-api` | HTTP router and store adapters |
| `@frontbase-framework/agent/browser-runtime` | CPU-only browser inference with wllama |
| `@frontbase-framework/agent/browser-models` | Pinned model filenames, sizes and capabilities |
| `@frontbase-framework/agent/docker` | Docker build recipe for the OpenAI-compatible Qwen server |

## Run an agent in the browser

Choose `nano` (LFM2.5-230M), `mini` (LFM2.5-350M), `vision` (LFM2.5-VL-450M) or `qwen` (Qwen3.5-0.8B). Existing SDK calls without a model keep Qwen. Keep the WASM and worker files together. MiniLM filters granted tools on the device by default. The English encoder and tokenizer download once per browser profile and origin (about 23 MiB). Set `semantic: false` to skip filtering. Use HTTPS or localhost and enable cross-origin isolation for multiple inference threads.

The SDK uses a pinned Hugging Face download by default. To serve the same files locally, pass `modelUrl` and, for image inputs, the corresponding `projectorUrl`. Enforce authorization for every tool in your host application.

Use JPEG data URLs in `images` when calling the SDK directly. The Workspace Agent prepares JPEGs from supported attachments. The visitor widget accepts text only. Stock Nano can skip an available tool even when named explicitly. Test your exact tool list and handle missed calls in the application.

```js
import { createFrontagent } from '@frontbase-framework/agent/browser-runtime';

const agent = createFrontagent({
  context: 4096,
  model: 'nano',
});
const { signal } = new AbortController();

await agent.generate(
  [{ role: 'user', content: 'Summarize what this app does.' }],
  signal,
  text => console.log(text),
);
await agent.close();
```

## Embed on a server

Use `runAgentTurn` to embed the turn engine. Authenticate callers in your application before invoking the HTTP router. Keep model credentials and privileged store credentials on the server. [Agent integration reference](https://github.com/drmoyassine/frontbase-framework/tree/main/packages/agent)

The engine retains its MIT license. The bundled browser runtime and Docker recipe use the Frontbase Apache-2.0 license.
