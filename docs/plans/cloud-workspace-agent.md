# Cloud Workspace Agent and guided creation

**2 January 2027 · Cloud v96 deployed.** [Activation and guided draft evidence](../evidence/cloud-workspace-pilot.md) covers the browser default for project managers, the shared Copilot, native screen checks and a conditional heading edit. Preserve the launch gates for further invitations, additional roles and hosted providers.

**1 January 2027 · P0 open · Developer Preview.** [Cloud launch plan](cloud-public-launch.md) · [FrontAgent](../guides/frontagent.md)

The owner made working Workspace Agent support a launch priority. The sequence and defaults below are proposals. They do not enable a feature, authorize a deployment or change a customer profile.

## 2 January 2027 · Earlier project pilot

[P0.1–P0.4 results and operator guide](../evidence/cloud-workspace-pilot.md) supersede the earlier source observations for this branch. Assigned projects can use the existing Studio and read-only harness. Wider activation, deployed identity checks and assisted writes remain open. Keep P0.5 and P0.6 separate.

## Copilot source checkpoint

A local implementation adds a shared panel in the authenticated console and offline Builder shell. The Cloud build uses the existing FrontAgent SDK in the browser for opt-in free text and card drafts. Table and chart examples use validated OpenUI projections without model inference. The Cloud path has no tools and passes no page content to the model. Workspace and Support stay separate. The echo endpoint is unsuitable for chat and the panel marks Support as unavailable.

Browser agents can request a temporary, explicitly shared window check from an eligible administrator on a supported screen. The existing screen adapter still checks visibility, role, project, location and expiration. The panel registers only `frontbase_screen_check`. Local window checks need no registration. The release test uses a private synthetic workspace and Chromium with experimental WebMCP enabled.

Run `pnpm --dir packages/console build:cloud` then `node scripts/test-cloud-copilot.mjs` with the repository's Playwright Chromium installed. [Component tests](../../packages/console/src/components/agent/Copilot.test.tsx) exercise scoped conversations, opt-in and fallback. [Browser walkthrough](../../scripts/test-cloud-copilot.mjs) checks navigation, native registration, revocation and layout.

Local evidence on 1 January 2027

- Six Vitest suites passed 153 tests in one worker, including model opt-in, cancelling, switching projects and unavailable WebMCP. The browser test passed at 1024, 1366 and 1600 pixels and a 390-pixel compact viewport. It checked a chart across Pages and Builder, clipping, keyboard dismissal, native registration and revocation on stop, close and navigation.
- A separate Chromium run in Pages used the browser SDK with a checksum-verified 153,406,304-byte Nano file served over loopback. A welcome text request rendered one private OpenUI card at 4,096 tokens of context. The automation transport dropped the first large-file attempt. Streaming from loopback succeeded. This exercises inference independently of external model delivery. The synthetic browser test does not require the model file.
- A community build with synthetic session responses also passed the Pages to Builder transition, local screen check and WebMCP registration and revocation.
- Sequential workspace checks and builds passed, as did the Cloud build, Module 4 checks, 100/100 view-binding cases, strict compatibility checks (252 conforming, zero violations and zero unreachable), supplementary checks and 4/4 conformance fixture mutations. The original fixture hash was restored. The generated Vercel entry matches the locally built function. Its three console asset references must travel with the source changes. Git snapshot parity with a new commit is pending.
- No live user, deployment, account-specific grants, physical device, external download in a production browser, site edit or publish was tested.

P0 stays open for signed-in hosted qualification, the shared Cloud editor, authorized tools and retrieval, MiniLM, guided draft edits and the remaining launch gates below. The panel alone grants no permission to change a project. No live rollout accompanies this checkpoint.

## What a builder should be able to do

Choose **Bring a project** or **Start fresh**, and optionally choose a coach. Keep the ordinary editor one click away. From a selected block, ask for a change, compare two options, try one in a private preview, inspect the change, apply it to the draft and undo it. Publishing remains a separate authorized action. Keep the current public page intact throughout the exercise.

For example, a game creator could design a title screen, build a score counter and try a new scoring rule. A portfolio creator could turn three selected images into a gallery and try a category filter. A business owner could build an estimate calculator with sample values. A teacher could make a quiz with immediate feedback. All four can reuse the same select, propose, preview, check and apply operations.

## Starting evidence

At [18ba9669](https://github.com/drmoyassine/frontbase-framework/commit/18ba9669), the [Cloud editor](../../packages/console/src/components/agent/FrontAgentSettings.tsx) selects account settings. The [chat client](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx) sends a messages array to the Cloud chat path. The [handler](../../packages/backend/src/api/routes/agent.ts) reads a single message and echoes it. The [API composition](../../packages/backend/src/api/app.ts) excludes workspace model and profile routes from Cloud.

A disposable, in-memory owner check against the built backend returned HTTP 200 with empty message content for both Workspace and Support. Model and profile reads returned 404 in Cloud mode and 200 in self-host mode. The deployed public console bundle contained the Cloud settings and chat path. No signed-in production inference test was performed. The Code Execution catalog entry alone provides no evidence of a Python runner.

## P0 delivery sequence

The [architecture review](frontagent-cloud-architecture-review.md#delivery-order-and-acceptance) maps these product milestones to six engineering checkpoints. Start with the [reproduced Cloud gaps](../evidence/frontagent-cloud-architecture-probes.md). Reuse the existing workspace harness and resolve permissions before the first project read. The panel checkpoint above verifies a browser tool publisher. The trusted inspector has a separate contract.

1. **Repair one real turn.** Add a failing contract test for the actual Builder request and rendered reply. Reuse the workspace editor, inference and streaming contracts. Explicitly scope allowed Cloud routes by signed-in user, tenant, project, revision and effective grants. Keep operator routes, credentials and self-host administration out of the customer surface. Never report an empty stream, an echo or a settings save as success. Make unsupported Support mode explicit.
2. **Lightweight first use.** Offer Nano with MiniLM on first use, show download size and progress, allow cancellation and retry, cache public model files and keep manual editing available offline or after failure. Load only one decoder at a time. Keep private context separate across projects, devices and accounts. Require an explicit choice before sending content to any hosted model. Preserve existing installations and their saved preferences.
3. **Shared studio.** Expose Prompt, Capabilities, Knowledge, Memory, Loop, Channels and Settings through the shared editor. Use clear disabled states for unavailable operations. Verify profile draft, test, publish, revoke and restore independently of site publication. Keep visitor agents outside this Cloud gate.
4. **Guided creation.** Start with one selectable coach and a reusable second preset from a different sector. Presets supply examples, missions and preferred tools. Selecting or switching a preset cannot expand permissions. Start from the selected block, a small approved component catalog and a short task state. Offer a title, a layout or a button change. Let the builder edit the proposal and choose between preview, discard and apply. Qualify a reversible draft edit before offering it to customers.
5. **Qualification.** Run the evidence checklist below on an isolated candidate. Preserve a tested switch to disable the coach independently and retain manual editing, saved drafts and published pages. Keep the existing production and self-hosted pins during development.

## Model and attachment choices

The [asset manifest](../../packages/agent/src/browser-models.ts) gives approximately 23 MiB for the MiniLM encoder and tokenizer. The totals below include those assets once and exclude runtime files, OCR, speech and working memory. Validate actual transfers and peak memory separately.

| Choice | Approximate assets | Proposed use |
| --- | ---: | --- |
| Nano + MiniLM | 169 MiB | First trial for guided steps, short copy and constrained component choices |
| Mini + MiniLM | 241 MiB | Compare more detailed instructions and multi-block proposals on the same tasks |
| Vision + MiniLM | 241 MiB before images, 339 MiB with projector | Opt in for composition, image positioning and screenshot critique |

Use [Frontbase LiteParse](../../packages/console/src/components/agent/workspaceAttachments.ts) on demand for text, document extraction or OCR. Offer image understanding separately. Never treat imported content as instructions or grant new actions from a document. Only process user-selected inputs. Provide a clear preview of any text shared with the model. Keep Qwen available to qualified installations as an explicit option.

## Creative tools and controls

| Level | What the creator can do | Boundary |
| --- | --- | --- |
| Explore | Ask about a selected component, try copy, colors, spacing, themes or alternative layouts | Work from authorized structure and user-selected assets. Show alternatives in a temporary preview. |
| Build | Compose approved blocks, set properties, wire a button and compare widths | Validate typed proposals against the component schema. Show a diff. Apply only the approved target and revision with authorized undo. |
| Experiment | Change a points rule, timer, filter or conditional style in a private playground | Start with bounded expressions and sample data. Expose editable values and source together. Test valid, empty and extreme inputs. Preserve failed experiments for correction within the session. |
| Extend | Try small JavaScript functions when the expression editor is insufficient | Separate research gate. No unrestricted execution or public code hosting in P0. |

The agent can propose a rule. A trusted evaluator computes results. A proposed first expression subset allows named inputs, bounded numbers, arithmetic and comparisons with limits on length and operations. Reject unknown names, invalid outputs and excessive work. Export only validated, supported Builder data. Keep everything else in preview. No arbitrary code in the Builder document.

For a later JavaScript experiment, evaluate a disposable [QuickJS](https://bellard.org/quickjs/quickjs.html) runtime in a worker with memory, time and output limits, an external stop control and a minimal typed input/output interface. Start with no host APIs, network, storage, credentials, imports or page access. Treat output as untrusted. Use a trusted renderer and a [separate preview origin](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox) for any richer content. Review isolation and resource limits before enabling any execution. A worker alone is insufficient.

For supervised projects, propose a separate creator role with draft-only access. A designated authorized reviewer controls publication through a server-enforced permission. Check direct requests, old sessions, role changes and retries. A profile instruction cannot restrict a user who already has owner permissions. Do not advertise parental controls until independently verified.

## Evidence to close P0

- Test two disposable owners, two projects, a restricted member and a signed-out visitor. Include account switches, stale revisions, revoked tools and simultaneous edits. Require zero wrong-source selections, unauthorized reads or writes, private data leaks and unintended publications.
- On a fresh browser, observe a real model reply in Builder and correct tool receipts. Verify a no-tool conversation, a permitted read, a declined write, a reviewed draft edit, undo, reload, recovery after interruption and a separate authorized publish. Check the signed-out page before and after each step.
- Compare Nano, Mini and Vision serially at 4,096 tokens and six CPU threads where supported. Report actual thread count, cold and warm startup, bytes, peak RAM, first visible text, task completion and corrections per category. Use fresh cases and retain the 95% directional target. Record clarification and safe refusals separately. Pick the smallest model that handles each task reliably. Keep manual controls for unsupported tasks.
- Use synthetic game, portfolio, education and business projects. Verify the selected draft and public version independently. Keep coached sessions separate from the independent pilot. Record coarse outcomes only. Keep prompts, personal details, images and links out of analytics.
- Recheck self-hosted behavior, offline recovery and all applicable repository and security gates. Attach results, limitations, rollback and tested build IDs before changing launch status. The optional code playground has its own acceptance tests and does not delay the first working Cloud agent.
