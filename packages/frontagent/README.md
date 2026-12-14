# Frontagent

A deployed community console serves the installable tarball at `/frontbase-admin/frontagent/frontbase-frontagent-0.1.1.tgz`. Install from your instance with `npm install https://YOUR-HOST/frontbase-admin/frontagent/frontbase-frontagent-0.1.1.tgz`.

CPU-only browser inference with wllama. Build with `pnpm --filter @frontbase/frontagent build`. Run `npm pack` in this directory and install the resulting tarball in another application. Serve the contents of `dist/` together under one HTTPS path. The ES module resolves worker and WASM files relative to itself. `visitor.html` provides a standalone chat.

```js
import { createFrontagent, clockTool } from './frontagent/frontagent.js';
const agent = createFrontagent({ model: 'nano', context: 4096, tools: [clockTool] });
await agent.generate([{ role: 'user', content: 'What day is today?' }],
    new AbortController().signal, text => { output.textContent = text; });
await agent.close();
```

Choose `nano` (146 MiB), `mini` (219 MiB), `vision` (219 MiB plus 98 MiB on the first image), or `qwen` (508 MiB plus 195 MiB on the first image). With tools enabled, the SDK uses MiniLM to select relevant tools by default. Its English tokenizer and encoder add about 23 MiB on first use. Pass `semantic: false` to skip retrieval and present the full supplied list. The SDK keeps Qwen for callers that omit the model. Hosts can mirror the pinned files with `modelUrl` and `projectorUrl`. Cross-origin-isolated hosts can use multiple threads. Each caller supplies its own tool implementations and authorization. The visitor embed accepts text and receives only public configuration. Frontbase's authenticated workspace adds a scoped shared-worker broker and inventory access.
