# M4 item 9 · Builder startup, Save and mixed layouts

2026-12-20 · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9) · [Previous interactions and build identities](m4-builder-interactions.md) · [Edit samples](m4-startup-edits.csv) · [Save samples](m4-save-stages.csv)

**Keep item 9 open.** Both builds rejected the Saved View table preview and lost Arabic direction offline. Both recovered the ordinary mixed draft. Neither finding points to a new descriptor regression. Address preview correctness first. Profile the next change against these same controls.

## What delayed the first edit

The original Arabic difference did not repeat in both orders. With the property already focused, the Arabic first edit took 222.0 → 207.8 ms in the forward pair and 227.5 → 264.6 ms in the reverse pair (A → B). This interval starts at the DOM input event. Work before input can delay the user without appearing in it.

Median milliseconds, two sessions per cell. First and prepared repeat use the same edit. Timer, menu, renderer and iframe are subintervals of the first edit. The CSV includes the gaps.

| Language | Build | First input to frame | Prepared repeat | Timer | Menu | Renderer | Iframe delivery |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| EN | A | 232.7 | 196.8 | 123.3 | 12.9 | 7.7 | 63.6 |
| EN | B | 229.3 | 188.8 | 131.3 | 14.6 | 7.4 | 44.0 |
| AR | A | 224.8 | 215.8 | 123.7 | 16.5 | 12.9 | 43.7 |
| AR | B | 236.2 | 189.7 | 125.0 | 16.8 | 12.1 | 56.1 |

In four further B visits without prior focus, timing from the automation action through the updated frame gave 458 and 645 ms in Arabic, 511 and 429 ms in English. Three visits overlapped a long task for 263–311 ms during the nominal 120 ms timer. On the other Arabic visit, 406 ms elapsed before input, including 328 ms overlapping a long task. The timer itself took 120 ms. Automation, targeting and focus contribute to the action interval. These are startup interaction measurements, not full navigation or INP. The sample cannot establish language-specific cost or p95.

Two separate B first-edit CPU profiles sampled at 1 ms attributed approximately 214 ms AR and 233 ms EN inclusive to the minified function mapped to [stampComponent](../../packages/console/src/lib/builder/editableText.ts). [IframeCanvas](../../packages/console/src/components/builder/canvas/IframeCanvas.tsx) refreshes edit markers on frame load and subsequent updates. Each plain Text node queries all marked elements and compares IDs. On this fixture 499 × 500 gives about 249,500 candidate comparisons per full pass. This is a code-derived estimate. The two profiles identify a shared source of contention. They cannot explain every previous slow visit.

**Next experiment after parity repairs.** Build a fresh ID → all matching elements index for each stamping pass. Keep repeated instances, nested labels, binding exclusions, preview clearing and mode transitions intact. Test counts and the before-input delay in each language before retaining it. Never retain references into a replaced frame.

## What delayed Save

Eight primary visits. Each row shows the median in ms across four sessions per language, both builds pooled. Visit totals range from 1,503 to 2,429 ms. Individual stage medians need not sum to the median total.

| Window | EN | AR |
| --- | ---: | ---: |
| Click through lock acquisition to first local read | 12.5 | 12.1 |
| Read page and journal, persist pending write | 811.5 | 826.2 |
| Recheck session and dispatch request | 14.8 | 17.9 |
| Page PUT including backend | 24.7 | 25.5 |
| Read pending revision, replace snapshot, clear journal and unlock | 854.3 | 816.3 |
| Unlock to visible confirmation marker | 13.7 | 11.6 |
| **Click to confirmation** | **1,776.8** | **1,716.7** |
| Subset within six local database calls | 1,683.5 | 1,632.7 |
| Subset within engine PUT | 14.5 | 13.0 |

Six local PGlite calls occupied 93.7–95.8% of each Save interval. These are elapsed waits around local queries including worker communication, excluding sealing and decoding. The engine took 10–48 ms. A/B median totals were 1,932.5/1,649.5 ms EN and 2,136.6/1,555.0 ms AR. Storage variation and sample size preclude crediting the descriptor change with that difference. These traces cannot retrospectively apportion the earlier 100-node visits.

In the four additional B sessions, the local database worker reported 55–66 IndexedDB transactions during Save, including 6–8 read/write transactions. Intersecting the union of transaction intervals with click to confirmation covered 67–71% of that window. No observed main-thread long task overlapped Save. Transactions may include concurrent work. These windows overlap the local calls and cannot be added to them. They do not measure disk or CPU time.

**Next storage experiment.** Evaluate grouping reads and conditional post-save reconciliation into short local transactions in [drafts](../../packages/console/src/lib/offline-builder/drafts.ts) and the [local store](../../packages/frontagent/src/offline/store.ts). Retain a durable pending write before PUT, never hold a transaction over the network, and check ownership, hash and revision before clearing. Test crashes, quota errors, overlapping edits and ambiguous replies before considering adoption.

## Mixed layout and recovery

Loopback only. The institution fixture used a site configuration, local publication, /first/ and /ar/first/, localized labels, a title binding, two-field inquiry Form, Repeater and either a bound count or a Saved View DataTable. Filter country = 22 selected 12 synthetic programs and excluded one control. No live contacts, form submissions or hosted translation reads. The local translation adapter had no external translations.

| Check | Result |
| --- | --- |
| Form, cards and count, unmodified A and B in EN/AR | 4/4 recovered. Editing offline left the server untouched. Live results dropped out while disconnected. One successful PUT on reconnect preserved the expected draft. Undo restored the original heading locally. Reload showed the saved edit and scoped results. |
| Arabic offline direction | Failed on A and B. The online localized preview used ar/rtl. Editing offline switched to en/ltr while keeping Arabic copy. Reconnecting restored ar/rtl. Ordinary Arabic pages also defaulted to en/ltr. |
| Form, cards and Saved View DataTable, unmodified | 4/4 initial preview requests returned HTTP 422 with “Invalid record preview” before editing. This blocks normal mixed table verification. |
| Diagnostic replay only | Cleaning a cloned preview payload restored 200 and scoped rows. With this temporary projection, all four reconnects saved once and passed draft, undo and reload checks. Arabic direction still failed offline. |
| B panel checks after diagnostic cleanup | Waited for 12 rendered table rows in EN and AR for each Form, Repeater and DataTable selection. All six displayed their respective panels and all 12 expected titles in cards and table. No excluded title or PUT. |
| B concurrent draft and expired session with count | Both EN/AR conflicts preserved the competing server edit and required review. Clearing the session returned 401. All four trials observed zero PUTs. These checks cover the observation interval only. |

**Why the 422 occurs.** The loaded layout includes runtime dataRequest and a second datasourceId alongside dataSourceId in the table binding. Removing just one runtime property from both binding locations still returned 422. Removing both returned 200. Applying [stripLayoutEnrichment](../../packages/backend/src/api/enrichment.ts) to a clone also returned 200. Compare the [strict binding](../../packages/edge-core/src/directory/live-list.ts), [publication schema](../../packages/edge-core/src/directory/publication.ts) and [preview handler](../../packages/backend/src/api/routes/frontend-edit.ts). Share the pure authoring projection at the request boundary and retain strict validation and permissions. Repeat without interception.

**Why direction changes.** [useIframeCanvas](../../packages/console/src/components/builder/canvas/useIframeCanvas.ts) applies locale and direction from the online result. Offline rendering needs the same explicit language context scoped to the current page and session. Check ordinary and routed pages, switches of project, account and language, revoked roles and disconnected placeholders. An English inquiry-unavailable hint also remains in the Arabic preview.

## How to repeat

Use the [paired setup](m4-builder-interactions.md#how-to-repeat) with A at 8fb0e34f and B at 2cf6a8e3. Package sources are unchanged from B through c1d28680. Isolated Windows desktop Chrome 159.0.8154.112, 1500 × 950, Node 22.23.4, pnpm 10.15.1, fresh signed-in sessions, synthetic local SQLite data. Browser traffic restricted to loopback. Diagnostic instrumentation was temporary. CSVs contain observations only.

1. Use one {{ page.title }} heading and 499 Text blocks with an alternate version on the last block. Use English and Arabic copy and browser locales. Ordinary pages render en/ltr in this setup. The separate routed checks above exercise actual RTL.
2. Run A-EN, B-EN, A-AR, B-AR and reverse the order. Focus the title property, wait for the bound heading in the initial frame, then change its prefix. Wait for workspace preparation plus 700 ms, restore the initial prefix, wait 250 ms and repeat the first change. Time each DOM input, 120 ms timer, menu fetch, service worker render, srcdoc assignment and next animation frame with the expected resolved heading and sibling order. A frame opportunity approximates visible delivery.
3. After 200 ms save once. Capture lock, local reads, codec boundaries, journal writes, session check, PUT, reconciliation, unlock and success toast. Verify the entire stored layout against the expected edit and exactly one PUT per session. All 12 traces passed.
4. Runs 9–12 use B in AR, EN, EN, AR order. Omit initial focus, mark each action before field lookup, add 800 ms before Save, and observe transaction start and completion inside the database worker. Blank columns indicate no probe. Keep these runs separate from the first eight.
5. In the mixed fixture, prepare the workspace before disconnect. Observe the server independently. Reconnect once, compare the stored layout, undo locally and reload. Repeat with a competing write and an expired login. Preserve raw preview failures before changing any payload for diagnosis.

**Regression gates.** B passed 96 Console tests across 18 files, Builder draft, parity and canvas parity, compiler service worker no-leak, backend offline Builder and frontend layout draft. This evidence-only pass changed no runtime code. No full rebuild, hosted checks, deployment, DNS change or release decision. Published desktop and touch work remains separate.
