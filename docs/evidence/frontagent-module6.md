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
