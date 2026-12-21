# M4 item 9 · Signed-in Builder interactions

2026-12-20 · [Architecture roadmap](../history/plans/framework-architecture-performance.md#m4-item-9) · [Descriptor review](m4-shared-descriptor.md) · [Individual trials](m4-builder-interactions.csv)

**Keep the change under review.** All 24 online trials and all 12 prepared offline round trips passed. The 100-node comparison found no repeatable slowdown by the stated rule. The first Arabic edit on a 500-node page was slower in both orders. That difference disappeared in a separate prepared-session check. Keep the startup question open.

## Comparison

A is `8fb0e34f` and B is `2cf6a8e3`. The next two commits through the pushed `3f600d63` changed documentation only. The [previous timings](m4-shared-descriptor.md#timing-and-scope) measured a model and static renderer in isolation. These measurements include the actual signed-in Console, browser, service worker, iframe and local backend. Keep these figures separate from hosted Worker CPU and published-page metrics.

### 100 nodes

Each cell shows the two observed times in milliseconds. A1 ran before B1. B2 ran before A2. The repeat column shows the absolute difference between the first two same-build runs on A for that language. Those four same-build measurements stay in the CSV and are excluded from paired figures.

| Operation | EN repeat | EN A | EN B | AR repeat | AR A | AR B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Input focus | 1589 | 1597 / 1722 | 1682 / 1980 | 2 | 1679 / 1700 | 1639 / 1778 |
| First iframe | 1591 | 1810 / 1905 | 1903 / 2205 | 34 | 1913 / 1902 | 1872 / 2009 |
| Edit | 133 | 413 / 457 | 325 / 496 | 28 | 331 / 331 | 416 / 310 |
| Move | 129 | 440 / 572 | 373 / 449 | 25 | 445 / 419 | 432 / 396 |
| Undo | 143 | 434 / 482 | 401 / 465 | 10 | 369 / 415 | 396 / 374 |
| Save through response | 4034 | 5371 / 7158 | 5743 / 7651 | 624 | 5282 / 5773 | 4796 / 5004 |
| Page PUT in engine | 12 | 24 / 38 | 27 / 27 | 6 | 26 / 33 | 23 / 32 |
| Reload to iframe | 572 | 1430 / 1722 | 1601 / 2021 | 458 | 1385 / 1543 | 1365 / 1442 |
| Workspace ready | 10581 | 12875 / 17819 | 12725 / 15647 | 2458 | 12955 / 13632 | 12157 / 12774 |
| Offline edit | 109 | 253 / 289 | 273 / 282 | 23 | 286 / 286 | 281 / 292 |
| Local save acknowledgement | 2123 | 3118 / 3748 | 2663 / 3712 | 28 | 3656 / 3136 | 3147 / 3115 |
| Reconnect to stored change | 1662 | 3503 / 5250 | 3901 / 5091 | 136 | 3980 / 4364 | 3452 / 3549 |

No 100-node operation met the repeated slowdown threshold. Arabic reconnect improved in both pairs by 528 and 815 ms. The direction of the edit difference reversed in both languages. Two pairs cannot attribute those results to the descriptor change.

**Save deserves separate measurement.** In the eight paired trials, the engine spent 23–38 ms handling the page PUT. The Save interaction took 4,796–7,651 ms. The remainder includes the client, transport and scheduling. In particular, the browser journals the change and checks the session before sending it. Time those stages individually before proposing a change. Preserve the account and revision guards. The [iframe hook](../../packages/console/src/components/builder/canvas/useIframeCanvas.ts) also waits 120 ms after changes before it requests a render. The edit column includes this delay.

### Size checks

One online trial per build and language at 10 nodes. The 500-node condition ran once per language and build, then once again in the opposite order after the first Arabic slowdown. Times are in milliseconds. Each pair is A → B. The size checks start as soon as the control and iframe are usable. They can overlap offline preparation. Compare builds within each size. Use these observations to catch broken interactions. The final two rows are the reverse-order check.

| Nodes | Language | Control | Iframe | Edit | Move | Undo | Save | Reload |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | EN | 669 → 659 | 861 → 856 | 307 → 286 | 413 → 227 | 428 → 251 | 3338 → 2174 | 636 → 605 |
| 10 | AR | 559 → 558 | 743 → 733 | 229 → 244 | 249 → 250 | 233 → 216 | 2072 → 2013 | 629 → 600 |
| 500 | EN | 805 → 557 | 976 → 738 | 647 → 463 | 587 → 535 | 612 → 363 | 2387 → 1991 | 762 → 637 |
| 500 | AR | 660 → 850 | 858 → 1048 | 505 → 653 | 538 → 547 | 394 → 628 | 1791 → 2616 | 587 → 688 |
| 500 | EN | 889 → 541 | 1116 → 747 | 646 → 397 | 733 → 533 | 632 → 466 | 2420 → 1438 | 691 → 625 |
| 500 | AR | 580 → 630 | 784 → 865 | 462 → 595 | 676 → 533 | 689 → 533 | 1562 → 1539 | 656 → 655 |

### First edit versus prepared session

On 500 Arabic nodes, the first edit took 505 → 653 ms and 462 → 595 ms. The change was +148 and +133 ms. English moved in the opposite direction. The size checks did not wait for workspace readiness before input.

To isolate the stage, run a separate A/B/B/A check with the Arabic 500-node page. Wait for workspace preparation and another 700 ms, then alternate Welcome and Study at in Arabic six times with 220 ms between edits. Keep the binding, wait for the matching frame each time and assert no PUT. All four sessions passed.

| Build | Preparation (ms) | Six edits in order (ms) | Median (ms) |
| --- | ---: | --- | ---: |
| A | 5,630 | 278, 491, 412, 493, 406, 371 | 409 |
| B | 5,572 | 295, 309, 345, 269, 299, 268 | 297 |
| B | 5,650 | 291, 305, 307, 231, 309, 247 | 298 |
| A | 6,005 | 270, 342, 412, 328, 380, 333 | 337.5 |

The prepared sessions do not reproduce the initial slowdown. The later runs also occurred under different machine load. The six edits within a session are correlated. Profile the first edit alongside workspace setup, menu loading, render dispatch and iframe replacement in the same session before attributing a cause. Do not promote a speed claim from these samples.

## Correctness and scope

- All 24 online trials finished. One move followed by one undo restored the original node order and kept the edited text. Across the recorded rows the serialized root and content matched the expected edit, including IDs, the title expression and the untouched alternate version. Reload showed the same resolved title. No uncaught page error was observed.
- All 12 prepared 100-node trials completed an offline edit. The server copy stayed unchanged while disconnected, no offline page PUT reached it, and exactly one page PUT followed reconnection. The final layout matched the prior saved layout with only the intended text change. In a separate early disconnect during setup, B refused a local save before preparation finished. The refusal left SQLite unchanged. Describe this as an unavailable workspace, never as a saved draft.
- In four further sign-ins, force the registry to return 503 and change the 10-node server draft independently while the browser is offline. Both builds in both languages showed **Review offline drafts**, retained the competing server value and sent no page PUT. With the registry still down and the service worker blocked in a fresh context, all four connected edits rendered through the server fallback. These are simulated failures on localhost.
- The ordinary page showed English document language and LTR direction even with Arabic content and an ar-KW browser on both builds. The [iframe hook](../../packages/console/src/components/builder/canvas/useIframeCanvas.ts) sets the locale from the localized record preview. Verify that separately with a synthetic institution, the published EN/AR routes and the real `canvas-preview` endpoint. Both builds returned 200, kept the record title and rendered the edited label with en/LTR at `/first/` and ar/RTL at `/ar/first/`. The edge bundle refused a local SQLite file as its external datasource (422). The successful record check used the Node engine from the same build's smoke bundle with SQLite and an empty translation response. Only a local disposable publication was involved. This verifies direction and bindings on the record path. Arabic defaults on ordinary pages and disconnected RTL continuity remain open.
- Re-ran [offline Builder](../../packages/backend/test/offline-builder.mjs) and [shared layout drafts](../../packages/backend/test/frontend-layout-draft.mjs) on B. Both passed, including account, role, tenant, metadata, stale revision and publication isolation. The shared-layout suite covers EN/AR desktop and mobile preview. Those API checks do not simulate changing accounts in a running browser. No hosted, credential-gated, delivery or production tests ran.
- This review added documentation and measurement data only. The previous [workspace checks](m4-shared-descriptor.md) still apply to the same implementation. The comparison used desktop input, no touch emulation. A mixed Form, 12-card Repeater and data widget, browser account and project switches, revocation, post-recovery undo, and published-page interaction checks remain open.

## How to repeat

1. Build each revision in its own clean directory with the corresponding frozen lockfile, Node 22.23.4 and pnpm 10.15.1. Build the Console, backend and their dependencies, then stage the local `examples/cf-full` engine with `node build.mjs`. Follow the [browser fixture](../../examples/cf-full/test/shared-layout-browser.mjs) for sign-in. Use an ephemeral localhost port, a random synthetic owner and an in-memory SQLite runner per trial. Serve the built assets, including the offline database worker and WASM with its correct MIME type. Block outbound browser traffic and external data requests.
2. Launch a fresh headless Chrome 159.0.8154.112 with Playwright, a 1500 × 950 viewport and en-US or ar-KW. No CPU or network throttling was requested. Browser routing restricts network traffic to localhost and disables the ordinary HTTP cache. Allow the real service worker and offline store. Start timing after login from navigation to the Builder with `?element=heading`.
3. Use a private page named University or الجامعة. Start with a Heading whose text is `Study at {{ page.title }}` or `الدراسة في {{ page.title }}`, level `h2`, empty `content` and layer name Intro. Follow with a Text node and enough numbered Text siblings to reach the target. Keep one alternate text version on the last sibling. The [layout controls](../../packages/edge-core/src/layout-draft.ts) exclude versioned nodes from ordinary moves. During setup, selecting the versioned heading itself produced no Move control in either language on A. This comparison tests preservation of that sibling. Dragging a versioned heading remains outside the comparison.
4. Measure navigation to focus of the binding input (`ready`) and to the resolved iframe text (`first`) independently. On 100 nodes, wait for the [prepared event](../../packages/console/src/lib/offline-builder/automatic.ts) before editing and again after reload. Record the initial event relative to browser navigation as `prep`. Reacquire the actual binding by value after the panel finishes mounting. Its index can change when controls appear.
5. Replace the prefix with Welcome or مرحبا using the property input. Retain `{{ page.title }}`. Use the Move tile later and Undo controls. For each change, wait for the real iframe to contain the resolved value and expected order, with positive heading width, then cross another animation frame and confirm that document is still mounted. These are end-to-end browser timings to a paint opportunity, including automation overhead. They do not measure GPU presentation, field INP or pure rendering CPU.
6. Time Save from the button action through the finished page PUT. Measure the inner engine request separately as `api`. Check saved JSON and the binding in the reloaded control and iframe. On 100 nodes, disconnect via the browser context, verify the offline state, edit the prefix to Apply or طلب, save and wait for the local acknowledgement. Check SQLite before reconnect. Time reconnect to observation of the new server value by polling every 25–50 ms. Reload and compare the stored layout again. [Draft save and sync](../../packages/console/src/lib/offline-builder/drafts.ts) includes journaling, identity and revision checks. Retain these safeguards when profiling.
7. Run the order in the CSV serially. Use the first A/A observations per language to screen for noise. Before comparing builds, set a flag for a slowdown only when **both** paired differences exceed the largest of 50 ms, 10% of the paired A time and that operation's A/A difference. This is a diagnostic screen for a small sample. It cannot establish a release criterion or a p95 estimate. Any lost change, unauthorized write, duplicated sync or broken binding warrants investigation regardless of timings.

## Build fingerprints

SHA-256 of the local files used. Generated assets may include build-specific identifiers.

| Build | File | SHA-256 |
| --- | --- | --- |
| A | pnpm-lock.yaml | 4e96a0b3bf547f38f8122c7fd03e1cdcd5c3355506fd45c4c8d70a015fd0e49a |
| A | packages/console/dist/index.html | 2a41761e330d0ae66ad287362ca3925bba3e7acada531c76c67d941639bc34a3 |
| A | packages/console/dist/builder-sw.js | 420c4f6cf54b85f90b47a87e62857ad628bb54ac9e493ee2c4692aeebadec9b8 |
| A | examples/cf-full/dist/worker.mjs | 03d78444ba32712f99757563f9ec787ce6cf91134e04ac798b490fe5257a1557 |
| B | pnpm-lock.yaml | 5b779ac22446b2bb9430c39f239a9c19daa22b186cb2c3ae627cbd3822bbcecb |
| B | packages/console/dist/index.html | 82243f5af5b9663c934c5ea44c2b64b7e42d01d5cef10484559ab38210b9cc76 |
| B | packages/console/dist/builder-sw.js | 19bf6ba9f0b0e4eefb4cb445b125a4fb6df9ab51b9fa1a7c3b3f691a265918cb |
| B | examples/cf-full/dist/worker.mjs | f66b4f1f824e58b80b9631690298a5af0b395b158781e8316048f57b55fe93bd |
