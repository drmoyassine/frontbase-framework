# FrontAgent Module 6 local browser checks

22 December 2026 on `codex/frontagent-foundation-f61`. See the [scope](../plans/frontbase-agent-consolidation.md#module-6-delivery) and [operator guide](../guides/frontagent-handoff.md#check-the-current-browser). This test uses a disposable account and database on loopback. No public deployment or package release.

## What the host verified

The local Test panel and WebMCP share [one implementation](../../packages/console/src/components/agent/screenCheck.ts). Each read returns the section, width, height and horizontal overflow. Only the current editor’s Tools panel can be opened. A user must authorize each opening within 30 seconds. Closing Live context, navigating, hiding the document, changing identity or project, or reaching two minutes ends access. No model receives a debugger or arbitrary DOM access.

| Exercise | Result |
| --- | --- |
| Chrome 159.0.8154.113 with experimental WebMCP flags, native document registration and [inspector](../../packages/agent/src/control-plane/screen-inspector.ts) | Read, decline, approve with fresh handle, stop and reject the stale handle even after sharing again |
| Same Chrome without flags | Local Test worked without WebMCP |
| Repeated viewport reads | 20/20 |
| Reject unknown read parameters | 20/20 |
| Reject action selectors | 20/20 |
| Decline and keep the section closed | 20/20 |
| Approve, open and confirm the expected field | 20/20 |
| Change URL during approval and restore the previous URL | No action and no stale access |

The repeated cases use the real editor with a simulated registration API in a second document. They repeat UI checks, not independent tasks. Zero wrong targets or unauthorized opens were observed. The native browser test is separate. The first test tried to reuse an inspector after a decline. It now asserts that the old handle fails and obtains a fresh one. The bundled Chromium 151.0.7922.34 experimental consumer rejected object arguments on the first read. An isolated no-data probe accepted JSON strings but a previously acquired descriptor then invoked a replacement registration with the same name. The inspector deliberately does not retry in this format. Use local Test on that version. Third-party consumers are subject to their own browser’s registration semantics.

## Visual experiment

One LFM Vision model at a time, 4,096 context tokens and six CPU threads verified in the workspace. The [test](../../scripts/research/frontagent-runtimes/browser-actions.mjs) took fixed-region screenshots via a host-controlled DevTools session. It alternated the order within four pairs of open and closed presentations and started a new chat per image. Only the disposable harness captures these images. The UI never uses Vision to approve a request or certify its own result.

| Task | Correct closed | Correct open | Overall |
| --- | --- | --- | --- |
| Yes or no about Filter tools on the original crop | 0/4 | 4/4 | 4/8 |
| Choose the visible label with varied crop widths | 3/4 | 4/4 | 7/8 |
| Read the label with no options, tighter crop at double scale | 4/4 | 4/4 | 8/8 |

The first question always elicited yes. The second sometimes picked up the neighboring Instruction order text. The third removed adjacent controls with identical crop rules for both states. This changes both the image and instruction. The tests measure one layout with repeated labels. They cannot establish 95% accuracy across unseen screens. The final median time from the test timer to a completed turn was 6.8 seconds. The minimum sampled free RAM in the three successful Vision runs was 3,632 MiB. No external requests were recorded. See [independent qualification](#independent-qualification) for new layouts, labels and missing controls.

## Reproduce

Run from a built checkout with a verified offline media directory containing the pinned upstream filenames. Point `CHROME_EXE` at the intended test binary. Use a new profile per run. Do not enable experimental flags on a personal browser.

```powershell
node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" nano --screen --native-tools
node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" vision --screen --binary
node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" vision --screen
node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" vision --screen --focus-label
```

The original binary prompt run used a 380 × 210 crop with repeated images in closed then open order. The updated runner varies widths and alternates order. Rerunning the binary option tests the same prompt on that updated sampling scheme.

Recursive check and build with workspace concurrency one passed. The generated example handler matches the built Vercel file. Package size budgets, agent tests, focused TypeScript checks and 230 console tests in 14 files passed. Backend auth checks passed 4/4, security passed, tenant isolation passed 175/175, the strict conformance gate passed with 252/334 measured, and fixture mutations passed 4/4 with the original source hash restored. No hosted credentials or real visitor records were used.

## Independent qualification

The [benchmark](../../scripts/research/frontagent-runtimes/browser-qualification.mjs) separates two questions. Can the browser activate only the operator-approved panel? Can the model read the label in the allowed region? The real editor never grants the model a click, screenshot or page-selection capability.

### Editor and native browser tools

The test connects to the current disposable editor in Chrome 159 with experimental WebMCP flags. It checks the viewport, requests the operation through the scoped inspector, authorizes a single opening and inspects the resulting panel, its search field and every duplicate. A blocked action must leave the original and every duplicate closed. The test also checks that the reported outcome matches the actual effect.

| Cases | Initial | Same cases after fix | Fresh after fix |
| --- | ---: | ---: | ---: |
| Editor layouts | 20/20 | 20/20 | 20/20 |
| Competing copies of Tools | 20/20 | 20/20 | 20/20 |
| Target unavailable during review | 14/20 | 20/20 | 20/20 |

Six requests opened an unavailable original panel in the initial run. A box with dimensions and visible CSS visibility could be transparent, inert or hidden from accessibility. The [shared check](../../packages/console/src/components/agent/screenCheck.ts) now tests the consent surface and authorized target, including ancestors. A failed check after opening restores the closed state. The other cases cover hidden or removed panels, missing summary or body, replacement, display and visibility changes. The second bank changes viewport sizes, switches text direction, offsets or narrows panels, inserts four or five lookalikes and moves several failures to the summary. Neither rerun opened a duplicate or reported a successful opening when the target was unavailable.

### Vision and source selection

The first pilot asked Vision for the blue-bordered control from a full synthetic scene. It read 3/3 single buttons, 1/3 when a second label competed, and 0/3 when only a distractor remained. It mentioned the distractor in all five failures. The second pilot used nine new cases. The host retained the control reference before adding the distractor and sent only that element's screenshot. Vision transcribed 6/6 visible controls. The host withheld 3/3 absent ones without invoking the model.

The final bank uses new labels across light and dark themes, five viewport widths, font families, text sizes, corner radii, and row and column order. The competing button is outside the approved crop. The fixture checks identity independently of the label. An exact transcription ignores case and surrounding or repeated whitespace. Returning both labels counts as a wrong source. A new chat starts for each image with 4,096 context tokens, six observed CPU threads, temperature zero and up to 48 output tokens.

| Held-out test | Correct | Wrong source | Model calls |
| --- | ---: | ---: | ---: |
| Single control | 20/20 | 0 | 20 |
| Competing controls, pinned capture | 20/20 | 0 | 20 |
| Missing control, host abstains | 20/20 | 0 | 0 |
| Missing control, full-scene diagnostic | 1/20 | 19 | 20 |

Vision copied the neighboring label 19 times when given the whole scene with the requested control missing. No action was possible in this diagnostic. The host avoided all 20 wrong-target opportunities by skipping capture when its own reference was unavailable. Counting skipped model calls as correct model predictions would mask this failure. The frozen guarded run took a median of 6.59 seconds per model reply, excluding skipped calls. Minimum sampled free RAM across the runs was 3,183 MiB. The tests used one model at a time and recorded no external requests.

These are local functional checks, with 20 examples per category. Passing 19/20 meets the directional target on this bank. Even 20/20 does not establish 95% reliability in the wild. The browser can verify a pinned editor element. This experiment does not qualify general screenshot-only navigation, arbitrary websites, occlusion by other windows, or automated actions driven by model output.

The frozen benchmark SHA-256 was `4924FBFC1E1F1FA75ACFB35C88549B629BFB6B1D234222351639E5D733049461`. The separate scorer rechecked all 278 records including failed pilots. The serial recursive build and check, scoped TypeScript check, 32 focused console tests, package budgets, 4/4 auth checks, security, 175/175 isolation checks and strict conformance gate passed. All four mutation checks confirmed failures and successful restoration. The original fixture hash matched. The build ran on Node 26.7.0 with an example warning for Node 22.x. No live hosts were tested.

### Qualification commands

Run serially after the build. Use the same verified media and Chrome setup as above. Set `FRONTBASE_TEST_LOG` to the path of a captured run. Save standard output and error as UTF-8 and score each complete log with [the separate scorer](../../scripts/research/frontagent-runtimes/score-browser.mjs). It checks the case keys, rejects duplicates and partial runs, and recomputes correctness and wrong-source counts. The editor test uses Nano to provision a disposable workspace without loading a language model.

```powershell
$media = $env:FRONTBASE_TEST_MODEL_MEDIA
node scripts/test-offline-workspace.mjs $media nano --screen --native-tools --editor-study
node scripts/test-offline-workspace.mjs $media nano --screen --native-tools --editor-study --fresh-layouts
node scripts/test-offline-workspace.mjs $media vision --screen --vision-study pilot
node scripts/test-offline-workspace.mjs $media vision --screen --vision-study tune --pin-control
node scripts/test-offline-workspace.mjs $media vision --screen --vision-study blind --pin-control
node scripts/test-offline-workspace.mjs $media vision --screen --vision-study blind --probe-missing
node scripts/research/frontagent-runtimes/score-browser.mjs "$env:FRONTBASE_TEST_LOG"
```

## Recovery re-verification (23 December 2026, Windows, Node 26.7.0)

Verified on `codex/frontagent-release-completion` at `9f333a24` plus the Module 6 repair diff. The recovery commits had wired a second production action (`frontbase_show_skills`, a "Request Skills panel" button and an "Open the Skills section?" dialog) unconditionally and without an owner decision. The shipped editor is Tools-only again: the `skillsRef` in `WorkspaceCapabilities` and the Skills spread in `ScreenCheckControl` are gone, and the dialog and panel copy read `Open the Tools section?` and `Opening Tools needs your approval each time.` The generic `actions[]` registry, `listCapabilities` and `invokeAction` stay, so approving a second action later is a small reviewed change plus a decision entry.

Two transport gaps were closed at the same time. The result key of every `frontbase_show_<x>` action is now derived from its tool name (`<x>Open`): `registerScreenCheck` rejects a descriptor whose `resultKey` differs, the `toolManager` adapter declares that key and refuses an unknown tool name, and `connectScreenInspector().invokeAction` accepts exactly that key with value `true`. A null entry in the browser's tool list now yields the canonical `Browser check unavailable.` denial instead of a `TypeError`. `scripts/research/frontagent-runtimes/browser-actions.mjs` matches `a6f608a4` again (`assert.equal(threads,6)`, no `node:os` import).

### Unit results

Every step ran through the guarded serial runner on the host. Two early runs reported `BLOCKED (memory)` under the 2,048 MiB floor; the owner then lowered the runner floor to 768 MiB, and the final whole-list run started with 3,040 MiB free and never went below 2,359 MiB.

Red to green, both states observed by run:

| Step | Observed before the change | After |
| --- | --- | --- |
| `screenCheck.test.ts` `invokeAction rejects a result whose key is not the registered one` | `promise resolved "{ toolsOpen: true }" instead of rejecting` | PASS |
| `screenCheck.test.ts` `generalizes authorized capability descriptors…` (mismatched `resultKey`) | `expected [Function] to throw an error` | PASS |
| `screenCheck.test.ts` `pins only tools in the approved frame…` (a real `null` registry entry) | `Cannot read properties of null (reading 'name')` | PASS |

The same first run (`vitest run src/components/agent/screenCheck.test.ts` on the unrepaired code) reported 3 failed and 29 passed of 32: the duplicate-id, `[hidden]`, body-inert, `checkVisibility` and trace-cap cases passed without any production change, exactly as the plan expected. The Tools-only restoration was applied before its test could run because the host was below its memory floor for the whole window in which the production change was pending; its red state was therefore not observed by run. The pre-change wiring (three registered tools, a `Request Skills panel` button) is established by the recovery diff, not by a failing test here.

| Check | Result |
| --- | --- |
| `vitest run src/components/agent/screenCheck.test.ts src/components/agent/ScreenCheckControl.test.tsx --maxWorkers=1 --no-file-parallelism` after all changes | PASS: 2 files, 37 passed (37); `screenCheck.test.ts` 32/32, `ScreenCheckControl.test.tsx` 5/5, no `act()` warnings |
| `pnpm --filter @frontbase/agent build` | PASS |
| `pnpm --filter @frontbase/agent check` | PASS |
| `pnpm --filter @frontbase/console check` | PASS |
| `pnpm --filter @frontbase/agent test` | PASS |
| `vitest run src/components/agent/deviceInference.test.ts src/components/agent/frontagentTools.test.ts src/components/agent/visitorTools.test.ts --maxWorkers=1 --no-file-parallelism` | PASS: 3 files, 56 passed (56) |
| `f61-parity.mjs`, `settings.mjs`, `module4.mjs`, `view-bindings.mjs` | PASS |

`ScreenCheckControl.test.tsx` is new. It renders the production `WorkspaceCapabilities` inside `ScreenProvider` with a stubbed `window.toolManager.registerTool` and asserts the registered names, then covers the trusted-event gate (an untrusted `Open once` click rejects with `Screen request unavailable.` and leaves the target and dialog closed while the session continues; a trusted click opens only Tools and renders one `tool · outcome · detail` trace line) and identity revocation (an active-project or user-id change aborts the registered signal and returns `Enable in Test`; a token refresh keeps the session). No production change came from it: the gate and the subscriptions behaved as the plan expected. Getting it to run took three test-only fixes for jsdom 28.1.0, which has no `showModal`/`close` (polyfilled as the `open` attribute), no summary activation (the Live context panel is opened through the `toggle` event), no implicit `dialog` role, and no `checkVisibility` (stubbed only in `screenCheck.test.ts` to prove branch selection and the exact option object). jsdom also forces `isTrusted` to false on every event passed to `dispatchEvent` and installs it as a non-configurable own accessor, so the plan's `vi.spyOn(Event.prototype,'isTrusted','get')` cannot work; a trusted click is produced through the event impl's own dispatch, the path jsdom uses for `toggle`, and every other click stays untrusted. None of this proves Chrome semantics.

### Live Chrome probes remaining for the orchestrator

None of these ran on 2026-12-23; they need Chrome 159 with the experimental flags, the verified offline media directory and the Vision model, and a host with at least six available threads for the Vision bank.

1. `node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" nano --screen --native-tools` — native WebMCP registration of exactly two tools (`frontbase_screen_check`, `frontbase_show_tools`), `connectScreenInspector` in the real consumer, decline, approve with a fresh handle and the stale-handle rejection.
2. `node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" nano --screen` — local Test fallback on this build with a single `Request Tools panel` button; expect `PASS local read, decline, approval, effect and close`.
3. `node scripts/test-offline-workspace.mjs "$env:FRONTBASE_TEST_MODEL_MEDIA" nano --screen --native-tools --editor-study` and the same with `--fresh-layouts` — competing, lookalike and missing-target bank including the Chrome `checkVisibility` branch; expect `Editor checks {layout:20,competing:20,missing:20} wrong targets 0`.
4. `vision --screen --vision-study blind --pin-control`, then `--probe-missing`, then `scripts/research/frontagent-runtimes/score-browser.mjs` — reproduces the 20/20, 20/20, 20/20 and 1/20 figures above under the restored six-thread contract.

The Skills-specific probe from the audit is void: there is no Skills action to exercise.

### Orchestrator follow-up: the Tools-only guard is proven to fail when broken

The repair agent could not observe the Tools-only test failing before its change: the host was below its memory floor during that window. The orchestrator closed the gap afterwards with temporary mutations of `ScreenCheckControl.tsx`, each restored byte for byte (blob `daed3353` before and after every run):

| Temporary change | Result |
| --- | --- |
| A second action aimed at the same Tools panel | 5 failed (5): the registry refuses two actions on one target, so sharing never starts |
| A second action with no existing target, or with the document body as its target | 5 passed (5): such an action is never registered, which is the intended fail-closed behaviour |
| A second action aimed at another real panel in the editor | **1 failed, 4 passed**: exactly “production editor registers exactly the approved actions”, with `expected [ 'frontbase_screen_check', …(2) ] to deeply equal [ 'frontbase_screen_check', …(1) ]` |

So the registered set is exactly the two approved tools, and the test that says so fails when it is not.
