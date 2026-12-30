# Choose a FrontAgent browser model

[Local saving and sync](offline.md) start automatically in the single-site source build. Use or download a model while connected before relying on offline replies. Set an offline passphrase to reopen private workspace drafts after a disconnected restart.

In this source checkout, open **AI Agents → Workspace agent → Settings → Workspace model**, choose **FrontAgent · Browser Hosted**, select a model and save. Download it now or send the first message to start the download. Setup can also prepare Nano after creating the first admin. Selection is scoped to the workspace. Each browser profile stores its own downloads.

| Profile | Stock Q4_K_M decoder | Decoder only | Extra download on first image |
| --- | --- | ---: | ---: |
| Nano | LiquidAI LFM2.5-230M | 146 MiB | Text only |
| Mini | LiquidAI LFM2.5-350M | 219 MiB | Text only |
| Vision | LiquidAI LFM2.5-VL-450M | 219 MiB | 98 MiB |
| Qwen | Qwen3.5-0.8B | 508 MiB | 195 MiB with wllama |

Nano is the starting choice for workspaces with no saved selection, including existing workspaces that relied on the old implicit default. Explicit Qwen, Docker and provider selections remain unchanged. Docker Hosted defaults to stock Qwen3.5-0.8B. In the newer source checkout, a configured Docker service can select another compatible stock profile. See [FrontAgent setup and version differences](frontagent.md). Switching browser models starts a fresh local conversation. Visiting another provider can keep the same local session warm for up to 15 minutes. Browser storage eviction or clearing site data can require another download.

MiniLM is on by default for Nano, Mini, Vision and Qwen. Opening settings with a cached model automatically prepares any missing MiniLM files. To opt out, clear **Choose relevant tools automatically** in **Browser inference settings** and save. The workspace remembers an explicit choice across browser models.

**Download model** also prepares MiniLM when enabled. Its tokenizer and encoder add about 23 MiB once per site and browser profile. First-run setup prepares about 169 MiB for Nano with MiniLM. The progress indicator distinguishes the tokenizer and encoder. A cancelled or interrupted download can be retried. Browser storage must be available for installation. In chat the worker can still use verified bytes in memory if storage is unavailable. The image projector stays on demand.

Use **Browser inference settings** for context size. Start at 4K on a memory-constrained machine. All four profiles run on CPU through wllama. Existing browser runtime selections now use wllama, with the same model weights. The reasoning switch is specific to Qwen. For native image inputs, use Vision or Qwen with wllama. Image support in Workspace Agent does not give the model access to tabs or screenshots without an attachment.

### System 1 in Workspace Agent

The npm 0.6.0 build ranks up to three tools when at least four are available. The behavior below applies to the updated source checkout.

- The editable Guardrails ask the model to answer ordinary conversation directly. Greetings follow the same tool and reasoning policy as other messages. With MiniLM off, native calling presents all granted tools, even for “hi”, and text mode includes device time whenever the clock is granted.
- With **Choose relevant tools automatically** enabled, the browser can answer a fully specified current date, time, weekday, page list, theme list or engine list directly. This requires a published profile, the default prompt, no published skills and a unique read-only grant. Only the first ten names are displayed. An explicit read never retries through the model after dispatch.
- Other eligible text requests with at least one enabled tool use the 23 MiB English encoder and tokenizer. One single-thread worker shares the query embedding between retrieval and four small classifiers for intent, support, clarification and complexity. The worker receives the current request and granted tool names and descriptions. Attachment turns skip this routing.
- **Nano, Mini and Vision** use [the 0.45 cutoff](../evidence/frontagent-catalog-policies.md). For each eligible request, including follow-ups, MiniLM keeps at most three granted tools whose cosine similarity to the latest message is at least 0.45. Matching words in tool names can affect rank but cannot qualify a weak match. The model sees the selected tools in catalog order. If none qualify it receives no tools. Instructions and history still reach the model.
- Without a saved profile the cutoff applies only to the default clock and any explicitly enabled inventory tool. An explicit empty grant list stays empty. On Liquid profiles a failed encoder load or invalid worker reply restricts the catalog to an unambiguous, explicitly requested read. A matching granted read can also survive the cutoff for a custom prompt. The model still decides how to answer a custom prompt.
- **Browser Qwen** retains its classifier policy and uses the granted list if routing is unavailable. A clear match can narrow the list, a first request missing details can get a clarification prompt and a simple read can skip reasoning. Routing never enables thinking on its own.
- No similarity score can invoke a tool. All server calls retain the workspace authorization checks and each write still needs review. Scores are experimental and can be wrong. Turn off MiniLM to disable the shortcuts and learned routing. Public encoder assets use OPFS. The worker releases its in-memory index after 60 seconds idle or at session end.

Routing runs on the device. Docker Qwen, remote providers and profile publishing are unchanged. [Read the evaluation and limitations](../evidence/frontagent-system1.md).

Stock models can guess missing arguments, suggest unwanted actions and produce invalid UI. Start with read-only tools. Browser workspace writes require confirmation for each call. Large write proposals that cannot be shown in full are withheld. Tool execution still goes through the authenticated workspace, its published grants and server-side validation. A local model can send data to an enabled tool. Review the profile before granting access.

## Published pages and SDKs

In the Edge Inspector agent profile editor, select **Browser Hosted** and a **Visitor browser model**, save and publish the revision. The existing embed loads the active public instructions and model on page load. Older profiles with no explicit model keep Qwen. Visitor chat accepts text only. For browser agents with tools, the visitor and standalone SDK use MiniLM by default to select relevant tools. An explicit clock request can offer the built-in clock directly. If retrieval fails, other requests proceed without tools. The browser embed and standalone SDK download public weights directly from Hugging Face by default. Workspace downloads use authenticated, same-origin, pinned routes.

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

The test starts a disposable browser for each model, in sequence. It serves a local build of Workspace Agent, fixtures the published profile and page list, and verifies streamed updates, tool arguments, the exact page name, the 4K window and six active threads. It also checks an exact page list without generation, a bare greeting with the clock enabled, MiniLM ranking, a single decoder download and lazy image support. No credentials, live tool writes or production data are used. A separate backend test covers authenticated model selection and the public profile projection. The original clock-only smoke includes a conversational quality assertion. A model can fail it when all permitted tools remain visible.

## Compare the full catalog with no tools

Run `node --expose-gc scripts/test-frontagent-profiles.mjs <fixture-directory> --catalog` after a workspace build. Append a model ID to repeat a single profile. This text-only comparison needs just the selected decoder files. The development backend publishes two profiles in a disposable SQLite database with the same default prompt. A browser runs each model at 4K with six CPU threads. It gets all 13 built-ins on the first 19 requests and repeats the 12 non-tool prompts with an empty grant list. MiniLM and image processing stay off. Workspace results are fixtures, the clock is local and the runner denies write confirmations.

The JSON rows include every native proposal, tool events, final reply, token timings and first-text latency. `exact` measures structured call behavior only. For conversation it means no native proposal or tool event occurred. Review the actual text to catch irrelevant answers, refusals and tool syntax emitted as text. [Read the results](../evidence/frontagent-catalog.md).

## Repeat the same prompts with System 1

Add the pinned MiniLM encoder and tokenizer to the fixture directory. Run `node --expose-gc scripts/test-frontagent-profiles.mjs <fixture-directory> --catalog --system1`. This switches on the existing browser router, leaving the prompt, profiles, fixture facts and prompt order unchanged. The four direct reads skip the decoder. Grant-free controls skip ranking. All other turns must have a validated MiniLM result. The test reports the top three candidates, decision, routing time and exact names offered to the decoder. For an exact direct read it counts the actual dispatch and verifies a nonempty reply without a model pass.

Compare runs by model, condition and prompt. Review content separately, especially on a repeated call or an unexpected tool. Compare the first turn separately from warm turns and check `prompt_n` and `cache_n` in the timing records when the offered tools change. [Original classifier comparison](../evidence/frontagent-catalog-system1.md) and [cutoff results](../evidence/frontagent-catalog-policies.md).

### Compare five routing policies

Use `--catalog --system1` or `--catalog --policy=B` for the current LFM router. Choose one letter per run. A reproduces the previous classifier policy. C ranks a virtual no-tool candidate, D offers the decoder a native response function with the full catalog and System 1 off, and E combines B and C. The comparison flags are offline benchmark options. No real tool grant is added. Use the same directory, profile order and prompts for every policy. Run one command at a time and let the browser exit before starting another.

The [five-policy report](../evidence/frontagent-catalog-policies.md) explains scoring and how to compare the first pass with all passes, including tool retries. Read `virtual.rank` on C and E and `passes[].terminal` on D to see when each placeholder was used.
