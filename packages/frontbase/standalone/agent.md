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
| `@frontbase-framework/agent/browser-runtime` | CPU-only Qwen inference in the browser with wllama |
| `@frontbase-framework/agent/docker` | Docker build recipe for the OpenAI-compatible Qwen server |

## Run an agent in the browser

Serve a compatible Qwen GGUF from your own origin and pass its URL to the browser runtime. Keep the runtime's WASM and worker files together. Use HTTPS or localhost, and enable cross-origin isolation for multiple inference threads.

```js
import { createFrontagent } from '@frontbase-framework/agent/browser-runtime';

const agent = createFrontagent({
  engine: 'wllama',
  context: 4096,
  modelUrl: '/models/qwen35-08b-q4km-v1.gguf',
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
