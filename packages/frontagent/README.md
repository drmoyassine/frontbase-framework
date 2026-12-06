# Frontagent

A deployed community console serves the installable tarball at `/frontbase-admin/frontagent/frontbase-frontagent-0.1.1.tgz`. Install from your instance with `npm install https://YOUR-HOST/frontbase-admin/frontagent/frontbase-frontagent-0.1.1.tgz`.

CPU-only browser inference for Qwen3.5-0.8B Q4_K_M. Build with `pnpm --filter @frontbase/frontagent build`. Run `npm pack` in this directory and install the resulting tarball in another application. Serve the contents of `dist/` together under one HTTPS path. The ES module resolves worker and WASM files relative to itself. `visitor.html` provides a standalone chat.

```js
import { createFrontagent, clockTool } from './frontagent/frontagent.js';
const agent = createFrontagent({ engine: 'wllama', context: 4096, tools: [clockTool] });
await agent.generate([{ role: 'user', content: 'What day is today?' }],
    new AbortController().signal, text => { output.textContent = text; });
await agent.close();
```

First use downloads about 508 MiB. Hosts may provide a URL for the pinned GGUF. Cross-origin-isolated hosts can use multiple threads. Each caller supplies its own tool implementations and authorization. The visitor embed contains only public configuration and runs without workspace credentials. Frontbase's authenticated workspace adds its own scoped shared-worker broker and inventory access.
