# F2 · FrontAgent Studio reconciliation

21 December 2026. Owner: FrontAgent integration. Local work on `codex/frontagent-foundation-f2`, based on [F1](frontagent-foundation-f1.md) at `2d19faf2`. The reference is the approved local `frontagent-studio.html` revision with Direct, Tool loop and Smart. The mock is not shipped. [Checkpoint order and scope](../plans/frontbase-agent-consolidation.md#foundation-handoff).

## How to review

Open **AI Agents → Workspace Agent**. Edit **Prompt**, **Loop** and **Settings**. Use **Test** with a free-form message, then switch between Draft and Published. **Steps** shows the path, **Input** identifies the instruction blocks the harness assembled, and **Stats** reports available limits and usage. A direct calculation can skip generation entirely. The Input list precedes token budgeting and model formatting. It carries ordered labels only. It does not reconstruct private data, raw tokens, generated tool arguments or provider internals.

The [Studio exercise](../../scripts/test-frontagent-studio.mjs) checked 375 px and desktop widths, keyboard movement, editing, a saved draft that leaves the active profile alone, publication, the conditional Direct branch, real Nano inference, clearing guidance, keyboard disclosure and focus, isolated draft calculations, a forced model turn and rollback. The initial rerun stopped when its label lookup included the saved text. Using the textbox's accessible name fixed that test. Two full repeats passed. The final run added restoration of the default order and checked that Top P, Top K, Min P and disabled prefix reuse survived publication. The 375 px check is a browser layout simulation.

## Disposition against the mock

“Supported” covers the specified path. **Live** means actual inference in a disposable local workspace. **Fixture** means forced responses, transport inspection or an isolated permission test. **Unsupported** means the current adapter or policy prevents the behavior. **Deferred** identifies the owning future checkpoint. The interface keeps unsupported mock controls out of the common path.

| Area | Supported behavior | Limits and evidence |
| --- | --- | --- |
| 0A · Identity and scope | Personal workspace profile, name, validated settings, draft test, explicit publish, revision history and rollback. The same profile contract supplies all three execution paths. | Existing profiles keep their defaults. A draft may narrow the published grants. It cannot add effective privileges. [Profile tests](../../packages/backend/test/workspace-agent-profiles.mjs) and [shared revision](../../scripts/research/frontagent-runtimes/bank.mjs). Global enablement, scheduling and quotas from the mock are deferred to Modules 7–8. |
| 0A · Audience | Browser and Docker visitors use published public instructions, runtime, allowed browser model and optional clock. | A visitor never inherits the workspace system prompt, tools or private memory. Remote-only hosting cannot serve the Docker visitor. [Public projection](../../scripts/research/frontagent-runtimes/application.mjs) and [visitor checks](../../scripts/research/frontagent-runtimes/hosted.mjs). Real offline coverage is scoped below. |
| 0B · Static content | Sortable rich-text sections, editable titles, persona, objectives, guardrails, examples and custom instructions. H2 titles in preview. The model receives the instruction bodies. | [Editor](../../packages/console/src/components/agent/WorkspacePromptEditor.tsx). No hardcoded greeting filter. |
| 0B · Dynamic placement | Drag or use arrows to order the authored prompt, workspace role, current screen, tool guidance, cards, skill text and response format. Blank or unavailable blocks drop out. Restore default order preserves the content. | [Assembly](../../packages/agent/src/control-plane/workspace-policy.ts) expands a five-item order in memory. Old role and screen labels retain their separators. Sample and actual turns share the assembler. The caller supplies allowlisted context labels. Free-form identity fields, email, arbitrary URLs and filter injection are unsupported. |
| 0B · Context and capabilities | Limit previous turns, choose memory scope and local references, set count and position, grant tools and skills, choose always, relevant or off. Time is an authorized tool. Browser semantic ranking and hosted keyword matching are distinct. | History, tool schemas, data, the user role and assistant prefix keep their protocol boundaries. The current adapters offer no safe per-agent Jinja override. Raw templates and moving untrusted data into system instructions are unsupported. F3 qualifies discovery and F4 qualifies memory. |
| 0B · Output | Optional response format guidance works with Direct. Tool guidance appears only when tools are available. The existing cards switch changes instructions. | Instructions do not enforce an output schema or authorize operations. Rich UI work remains on hold. [Order and validation tests](../../packages/console/src/components/agent/workspaceDispatch.test.ts). |
| 0C · Loop | Direct withholds tools without erasing grants. Tool loop offers allowed tools. Smart can narrow the catalog, ask for clarification or resolve eligible reads and calculations. Branches can override a turn. | [Loop editor](../../packages/console/src/components/agent/WorkspaceLoopEditor.tsx). Each visible node leads to its policy or relevant settings. Review result and At limit now focus the actual pass limit or deadline. The final pass reserves the answer. The runtime clamps redundant passes to the call budget plus one. Arbitrary executable graphs belong to Module 5. |
| 0C · Tool and reasoning controls | Read-only or reviewed writes, independent read batches, retries on eligible temporary reads, explain or fail, pass and call caps, deadline and calculation policy. Browser text turns can prefer text tools. Native tools apply to eligible image and hosted turns. | Qwen browser thinking supports default, off and adaptive. No invented thinking budget on LFM. No unrestricted parallel writes, automatic write retries, configurable permission bypass or free-form denial branches. MiniLM thresholds remain runtime policy. |
| 0C / 0D · Handoff | Explicit reviewed second opinion with a validated ordered list of allowed destinations. The selected destination gets the reviewed text. | Automatic failover, delegation chains, nested handoffs, unattended jobs and scheduling are deferred to Modules 7–8. [Controls](../../packages/backend/test/workspace-agent-profiles.mjs). |
| 0D · Runtime | Model and device window are selected separately from the published profile. Temperature, Top P, output cap and stop phrases travel with the revision where supported. Context allocation and turn deadline follow the harness. | [Browser sampler](../../packages/console/src/components/agent/wllamaSession.test.ts), [hosted transport](../../packages/backend/test/workspace-models.mjs). Device threads, Top K, Min P, repeat penalty, prefix reuse and warm session retention apply to wllama. A provider may impose additional constraints. The Anthropic fixture covers a recognized model plus an unknown model where the SDK omits unsupported sampling fields. Provider internals are not observable from the submitted request. |
| 0D · Fixed preset | The Gradio Space accepts messages only. Its greedy 512-token limit now determines the harness reserve and inspection result, retaining the agent's saved value for other runtimes. | [Fixture](../../packages/backend/test/huggingface-spaces.mjs) set a 73-token preference, checked the 512-token report, no tools and preserved preference. Tool calls, stop phrases and sampler overrides are unsupported on this preset. No live Hugging Face GPU was started. |
| 0E · Access | Published grants, exact reviewed operation and arguments, workspace and principal, expiry, replay protection and cancellation. The server pins native and preview tools to the same revision check as Smart and sends the revision tag for write reviews. | [Transport matrix](../../scripts/research/frontagent-runtimes/settings.mjs). A stale revision before dispatch or during a read returned 409. No protected title reached the next model packet or output. Authorization still runs at the endpoint. A forced page update produced only a review request. Changing the revision invalidated that request before dispatch. No write was retried on uncertainty. Cancellation stopped the browser stream and reached Docker. Workers AI cancellation stops local consumption. Provider-side termination is unverified. |

## Runtime replay

The [browser](../../scripts/research/frontagent-runtimes/browser.mjs) and [hosted](../../scripts/research/frontagent-runtimes/hosted.mjs) tests use the real API, synthetic pages, normal local sign-in and matching published revisions. One model at a time. Browser and Docker used a 4,096-token window and six CPU threads. Workers AI used the same harness budget. Its internal window and compute threads are provider-managed. Vision ran text only.

| Runtime | Structured | Correct reads | Expected term | Custom reply updates | Minimum sampled free MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Browser Nano | 18/18 | 8/8 | 1/2 | 26 | 4,217 |
| Browser Mini | 18/18 | 8/8 | 0/2 | 4 | 4,363 |
| Browser Vision | 18/18 | 8/8 | 2/2 | 14 | 4,349 |
| Browser Qwen | 18/18 | 8/8 | 2/2 | 26 | 3,385 |
| Docker Qwen | 18/18 | 8/8 | 2/2 | 27 | 4,040 |
| Workers AI Gemma | 18/18 | 8/8 | 2/2 | 12 | 4,450 |

The 48 reads are included in the structured exercises. Zero wrong sources. The two factual prompts are known regressions, outside the structured score. Mini answered “North” for the opposite of east and “Red” for a ripe lemon. Nano missed the lemon. A term match alone cannot establish factual accuracy. Keep these failures for F5, including Mini's single-update answers. Do not infer a 95% qualification from this pilot.

The custom revision used Direct, a one-turn history limit, separate screen placement, a response format, a granted page tool and unused tool guidance. All six returned nonempty text in multiple visible updates with zero offered tools. Browser instrumentation confirmed six active threads and the applied order. The hosted adapters received the exact ordered system text, one prior exchange, the question, temperature 0.2, Top P 0.88, 48 output tokens and one stop phrase. Browser-only controls did not enter either hosted packet. The [browser adapter tests](../../packages/console/src/components/agent/deviceInference.test.ts) and scripted transports separately exercise all three modes with cards both on and off, including denied writes. Live provider calls alone cannot reliably force rare errors.

## Verification record

- Recursive workspace check and build passed serially. Each agent and framework acceptance runner passed 33 checks. All eleven archive budgets passed. The backend measured 2,330,640 bytes compressed and 16,289,237 unpacked. The tracked Vercel function was regenerated. Console pin, Vercel configuration, host and Worker smoke checks and the standalone SDK handoff passed.
- 384/384 console and offline-builder tests across 37 files. The [workspace exercise](../../scripts/research/frontagent-workspace/integration.mjs) passed 1,282/1,282 checks in 22 groups. [Studio transport scenarios](../../scripts/research/frontagent-studio/hosted.mjs) passed 240/240 scripted checks with 80 dispatches and zero wrong selections. The explicit settings matrix also passed 11 scenarios per hosted adapter. The shared validator and each hosted fixture preserved all 27 loop, 16 context and three generation fields in one published revision. Rollback restored the original profile. Round trips establish persistence. Execution checks use the adapter-specific subsets above. These are deterministic fixtures, separate from the live sample.
- 175/175 tenant probes across 39 tables, auth guard 4/4 and compatibility security passed. The API conformance run measured 252/334 operations with zero violations. The remaining 82 consist of 31 unavailable external operations, 50 expected refusals and one blocked fixture. Client and generated API schemas matched. No Supabase management token or live Supabase migration was used.
- Agent verification, adapter, workspace and review controls passed. Calibration covered 709 checks and switching covered 20 queue boundaries. Provider fixtures include the Anthropic SDK and the Gradio preset. Live model coverage is restricted to the six rows above. No independent rerun of every connected account, raw model template, physical mobile device or production deployment is implied.

- All 110 memory-access mutations and five workspace faults were detected. Restored workspace baselines passed. The isolated kernel fixture warned that no generic write-tool pack was configured. Workspace writes use their own [review boundary](../../packages/agent/src/workspace-turn.ts). The explicit proposal test verified zero write dispatches and a stale-review refusal. This does not certify a third party's tool pack.
- The [offline visitor exercise](../../scripts/test-offline-visitor-model.mjs) rejected an interrupted install (503), retried from local media, restored Nano after restart and used six CPU threads offline. Reconnect synced two conversations and one memory, recovered a lost acknowledgement, isolated accounts and preserved opt-out through reload. Minimum sampled free memory was 3,858 MiB.
- An additional strict TypeScript pass found a possibly absent last message in the browser calculator path. The explicit user-role guard fixed it. Strict checking of all ten touched console files, 43 focused tests and the recursive check, build and package checks passed on repeat. The six live pilots and full console suite preceded that guard. Their input messages all had user roles.

## Reproduction and boundaries

The F2 source and test snapshot has digest `92efb7faec2bbfb880abaa3029af1e812c3a9f2876b006d7fd28426db524ae37`. Hash the UTF-8 concatenation of each repository-relative path, one space, its lowercase SHA-256 hex digest and LF, sorted by path. Include the 25 new or changed files under packages, examples and scripts relative to `2d19faf2`, including the generated Vercel entry and new matrix. Exclude docs and ignored outputs.

Use the [F1 build and check commands](frontagent-foundation-f1.md) with one workspace worker. Set `FRONTBASE_SKIP_VERCEL_STAGE=0` for the full build. Use the [3H runtime prerequisites](frontagent-runtimes-3h.md) with local, verified model files and an isolated Workers AI config. The remote test sends synthetic messages to a live model. Allow one model to finish and exit before starting the next. The fixture forces output, so its language scores are meaningless.

```powershell
node scripts/research/frontagent-runtimes/settings.mjs
node packages/backend/test/huggingface-spaces.mjs
node packages/backend/test/agent-memory-mutation.mjs
node packages/backend/test/pages-workspace-mutation.mjs
node scripts/test-offline-visitor-model.mjs nano "$media/LFM2.5-230M-Q4_K_M.gguf" "$media/model_int8.onnx" "$media/tokenizer.json" --local-media --restart --interrupt-install --isolated --natural --clock
node scripts/research/frontagent-studio/hosted.mjs
node --expose-gc scripts/test-frontagent-studio.mjs "$models/lfm230.gguf"
$env:FRONTAGENT_VERIFY_SETTINGS = '1'
$env:FRONTAGENT_PILOT = '1'
foreach ($model in 'nano','mini','vision','qwen') {
    node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --runtimes $model
    if ($LASTEXITCODE) { throw "Replay failed on $model" }
}
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
```

Keep model bytes, access credentials, private data and the approved mock outside the repository. Live tests exercised an isolated application using the local build. No production site, installed package, existing profile or external account configuration was changed. Production CI and rollout remain separate.
