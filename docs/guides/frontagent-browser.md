# Choose a FrontAgent browser model

In this source checkout, open **Settings → FrontAgent → Workspace model**, choose **FrontAgent · Browser Hosted**, select a model and save. Download it now or send the first message to start the download. Setup can also prepare Nano after creating the first admin. Selection is scoped to the workspace. Each browser profile stores its own downloads.

| Profile | Stock Q4_K_M decoder | First text download | Extra download on first image |
| --- | --- | ---: | ---: |
| Nano | LiquidAI LFM2.5-230M | 146 MiB | Text only |
| Mini | LiquidAI LFM2.5-350M | 219 MiB | Text only |
| Vision | LiquidAI LFM2.5-VL-450M | 219 MiB | 98 MiB |
| Qwen | Qwen3.5-0.8B | 508 MiB | 195 MiB with wllama |

Nano is the starting choice for workspaces with no saved selection, including existing workspaces that relied on the old implicit default. Explicit Qwen, Docker and provider selections remain unchanged. Docker Hosted continues to use Qwen3.5-0.8B. Switching browser models starts a fresh local conversation. Visiting another provider can keep the same local session warm for up to 15 minutes. Browser storage eviction or clearing site data can require another download.

Use **Browser inference settings** for context size and optional MiniLM routing. Start at 4K on a memory-constrained machine. All three Liquid profiles run on CPU through wllama. The reasoning switch and experimental Zig engines are specific to Qwen. For native image inputs, use Vision or Qwen with wllama. Image support in Workspace Agent does not give the model access to tabs or screenshots without an attachment.

### System 1 in the development checkout

The npm 0.6.0 build ranks up to three tools when at least four are available. The following changes are on the System 1 development branch.

- A standalone English greeting such as “hi” reaches the model without tools or a device clock prefix, even when MiniLM is off. “Hi, what time is it?” still allows tools. The model generates its own reply.
- With **Use MiniLM for English requests (System 1)** enabled, the browser can answer a fully specified current date, time, weekday, page list, theme list or engine list directly. This requires a published profile, the default prompt, no published skills and a unique read-only grant. Only the first ten names are displayed. An explicit read never retries through the model after dispatch.
- Other eligible text requests with at least one enabled tool use the optional 23 MiB English encoder and tokenizer. One single-thread worker shares the query embedding between retrieval and four small classifiers for intent, support, clarification and complexity. The worker receives the current request and granted tool names and descriptions. Attachment turns skip this routing.
- A clear match can narrow the list to three tools in published order. A first request that needs clarification can be passed to the model without tools. A simple read can skip Qwen thinking. Routing never enables thinking on its own. A failed encoder load or invalid worker reply preserves the original authorized catalog.
- No similarity score can invoke a tool. All server calls retain the workspace authorization checks and each write still needs review. Scores are experimental and can be wrong. Turn off MiniLM to disable the shortcuts and learned routing. Public encoder assets use OPFS. The worker releases its in-memory index after 60 seconds idle or at session end.

The optional routing runs in the browser Workspace Agent. It does not change Docker Qwen, providers, visitor tool grants or how saved profiles are published. The standalone greeting filter also covers the browser SDK. [Read the evaluation and limitations](../evidence/frontagent-system1.md).

Stock models can guess missing arguments, suggest unwanted actions and produce invalid UI. Start with read-only tools. Browser workspace writes require confirmation for each call. Large write proposals that cannot be shown in full are withheld. Tool execution still goes through the authenticated workspace, its published grants and server-side validation. A local model can send data to an enabled tool. Review the profile before granting access.

## Published pages and SDKs

In the Edge Inspector agent profile editor, select **Browser Hosted** and a **Visitor browser model**, save and publish the revision. The existing embed loads the active public instructions and model on page load. Older profiles with no explicit model keep Qwen. Visitor chat accepts text only. The browser embed and standalone SDK download public weights directly from Hugging Face by default. Workspace downloads use authenticated, same-origin, pinned routes.

SDK callers can select `createFrontagent({ model: 'nano' })`, `'mini'`, `'vision'` or `'qwen'`. Omitting the option preserves Qwen. A custom URL must point to the matching pinned decoder. Supply the matching projector URL for images when mirroring. The [catalog](../../packages/agent/src/browser-models.ts) contains exact revisions and file sizes. Review upstream model terms before mirroring. Model weights retain their upstream licenses.

The [training and evaluation plan](../plans/frontagent-training.md) covers future improvements.

For direct SDK image calls, pass a JPEG data URL under 800,025 characters. The Workspace Agent prepares JPEGs from supported attachments. The raw SDK rejects a PNG data URL. In the [hosted checks](../evidence/frontagent-browser-profiles.md), Nano sometimes skipped a requested tool. Test the exact catalog you plan to publish.

## Reproduce the offline browser smoke test

After a workspace build, place copies of the catalog's stock files under these local fixture names in one directory. Keep the directory outside Git.

| Catalog entry | Local filename |
| --- | --- |
| Nano, Mini, Vision | `lfm230.gguf`, `lfm350.gguf`, `vl.gguf` |
| Vision's matching Q8_0 projector | `mmproj.gguf` |
| MiniLM INT8 encoder and tokenizer | `mini.onnx`, `mini.tokenizer.json` |

Use a machine with at least six logical cores. Set `CHROME_EXE` to a local Chrome executable or install Playwright Chromium. From the repository root run `node scripts/test-frontagent-profiles.mjs <fixture-directory>`. Append `nano`, `mini` or `vision` to run only that profile.

The test starts a disposable browser for each model, in sequence. It serves a local build of Workspace Agent, fixtures the published profile and page list, and verifies streamed updates, tool arguments, the exact page name, the 4K window and six active threads. It also checks an exact page list without generation, a bare greeting with the clock enabled, MiniLM ranking, a single decoder download and lazy image support. No credentials, live tool writes or production data are used. A separate backend test covers authenticated model selection and the public profile projection.
