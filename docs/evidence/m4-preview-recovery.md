# M4 item 9 · Mixed preview and offline recovery

2026-12-20 · Local fix `8dbae72e` on top of pushed `abfaf651` · [Prior failures](m4-builder-stages.md#mixed-layout-and-recovery) · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9)

## Changes

- [Canvas requests](../../packages/console/src/components/builder/canvas/useIframeCanvas.ts) now pass a structured clone through the [same cleanup](../../packages/edge-core/src/layout-enrichment.ts) as page saves. The existing backend export forwards to the relocated implementation, verified byte for byte. The server still validates the strict authored layout and checks access. Neither the working layout nor undo history is stripped in place.
- The hook retains the last successfully rendered locale for the mounted canvas and derives direction with the shared locale rule. A page, preview path, origin, actor, tenant or impersonation change invalidates it. No localized rows are retained by this mechanism. Explicit layout language can also initialize an offline render. No language inference from text, browser settings or arbitrary URL segments.
- [Regression tests](../../packages/console/src/components/builder/canvas/useIframeCanvas.shared.test.tsx) cover nested table cleanup and input immutability, EN and regional AR disconnects, path and tenant changes, and a fresh explicitly tagged Arabic page.

## Signed-in Chrome checks

Repeat the [local setup](m4-builder-stages.md#how-to-repeat) using the built Console and service worker against the local Node engine. Use a fresh account, SQLite and synthetic data for each run. The two institution routes are `/first/` and `/ar/first/`. No preview body replacement or diagnostic cleanup outside the product. Keep a control row outside the Saved View filter. Wait for the iframe to render the rows before checking the panel.

| Scenario | English | Arabic |
| --- | --- | --- |
| Form, Repeater and Saved View DataTable | 12 expected cards and 12 rows | 12 expected cards and 12 rows |
| Select Form, Repeater and DataTable separately | Three panels, no writes | Three panels, no writes |
| Disconnect, edit a heading containing a variable, save locally | en/ltr, no PUT | ar/rtl, no PUT |
| Reconnect, inspect stored layout, undo, reload | One PUT 200, exact draft, 4 successful previews | One PUT 200, exact draft, 4 successful previews |
| Competing server edit | Review required, zero PUT | Review required, zero PUT |
| Session cleared before reconnect | 401, zero PUT | 401, zero PUT |
| Replace table with live count and repeat recovery | Count 12, exact draft after reconnect | Count 12, exact draft after reconnect |

The first English count control process exited with Windows code 0xC0000005 after PUT 200 and before completing the reload checks. The table reports the complete fresh rerun. The first process failure remains unattributed.

The offline tests checked the original server layout before reconnect and absence of the first live program offline. Reconnect preserved all bindings. Undo restored the original heading locally and reload returned the saved edit. The excluded program never appeared during the row checks. No inquiry sent.

**Residual observation.** One Arabic conflict run logged an additional invalid preview (422) at the local server before the successful visible preview. Its payload was not captured. Two instrumented repeats validated all eight outgoing layouts against the publication schema. The ordinary repeat received one 200. Six rapid focus refreshes plus initial load produced two 200 responses and five browser cancellations. Neither repeat reproduced the 422. Cancellation is a hypothesis only. Capture both sides on recurrence before attributing it to a specific layer.

## Gates and limits

The isolated lockfile-pinned tree matched all five changed implementation and test files. `pnpm -r check` and `pnpm -r build` passed. Console passed 101 tests in 18 files. All 12 additional suites passed, covering Builder draft, parity, canvas parity, compiler service worker no-leak, backend offline Builder, frontend layout draft, frontend edits, records, locales, enrichment, edge-core direction and localization.

The locale memory lasts for the current mounted preview. A fresh disconnected start without explicit language metadata has no prior server result. Untagged ordinary pages, browser-level account/project switches and role revocation, and the English disabled inquiry hint remain follow-ups. No hosted checks, publication, production changes or DNS changes. For rollback, revert the implementation as one unit including the edge-core export and restore the previous per-package build before rerunning the same fixture.
