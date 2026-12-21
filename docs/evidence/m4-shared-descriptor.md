# M4 item 9 · Shared editing controls

2026-12-19 · [Baseline](m4-builder-parity.md) at 8fb0e34f · [Implementation](https://github.com/drmoyassine/frontbase-framework/commit/2cf6a8e3b336c3c7f6dc28ce86ddb5eee15f1221) · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9)

## What changed

The [Builder projection](../../packages/builder/src/registry/descriptor.ts) accepts the flat agent export, an array envelope or the keyed editor shape. The host still exposes the flat agent contract with placement rules, tags and examples. Both panels consume the same presentation fields. The [build step](../../packages/builder/scripts/build-descriptor.mjs) runs the stock registry in a fresh Node process and emits data and types in Builder dist. The browser imports only the descriptor subpaths. Build edge-core and Builder before starting Console on its own.

The [Console reader](../../packages/console/src/lib/builder/registryDescriptor.ts) uses stock controls immediately. A valid host definition takes precedence as a unit, including a deliberate empty property list. Missing types retain their stock definition. Empty, malformed or duplicate definitions fail validation before caching. A mounted panel retries failed reads on reconnect. Concurrent calls share a request within the same project object. A new object starts from stock. No remote registry or draft is persisted by this adapter. Custom types that require a remote descriptor still need a successful fetch. The existing specialized panels, Styling and Actions retain precedence and the old local schemas remain available for rollback.

All 44 stock types matched across host bootstrap, credentialed fetch and bundled fallback. The [previous inventory](m4-descriptor-baseline.csv) had 14 types without offline controls. The stock registry now has 242 properties including a separate Avatar fallback. Input writes `type` and honors the four old `inputType` choices when the canonical value is absent. Avatar uses escaped fallback text when no image or initials are available. A name still generates initials. Both heading level formats display correctly. Opening a draft leaves the stored values alone. No draft migration, authority change, publication or deployment.

## Local verification

Windows, Node 22.23.4, pnpm 10.15.1, clean temporary workspace with the tracked files and a frozen lockfile. Verified the 20 changed files byte for byte. No project credentials or remote data. The original installed dependencies were left alone.

- `pnpm install --frozen-lockfile --prefer-offline`, `pnpm -r build` and `pnpm -r check` passed. The first invocation overlapped dependency linking and could not find tool binaries. The completed install needed no test alias. The final compatibility edits were rechecked with separate Builder and Console builds and a focused TypeScript check of the descriptor and hook tests. Existing Vite chunk warnings remain.
- `pnpm --filter @frontbase/builder test` now runs registry (39/39), [panel](../../packages/builder/test/panel.mjs), [canvas performance](../../packages/builder/test/canvas-perf.mjs) and [no-leak](../../packages/builder/test/no-leak.mjs). Coverage includes real agent and bootstrap responses, the embedded DOM panel, aliases, prop order and defaults, hidden and Styling controls, unsupported controls, immutable movement, preview output and browser import graphs. The original three entry points failed before assertions.
- Builder draft, parity and canvas-parity plus the compiler service-worker canary passed. Backend offline-builder and frontend-layout-draft passed after backend compilation, including tenant, revision, roles, shared saves, stale-save rejection and publication isolation. Early backend invocations lacked compiled app output.
- Console Vitest passed 96 tests across 18 files with a single thread worker and no file parallelism. This repeats the 91-test cohort and adds four [reader tests](../../packages/console/src/lib/builder/registryDescriptor.test.ts) plus a [rendered Input check](../../packages/console/src/components/builder/PropertiesPanel.test.tsx). The first Input test also selected the block-version dropdown. The corrected assertion checks the selected Email control. All six panel and reader tests passed again after the compatibility edits.
- Repeated the [loopback fixture](m4-builder-parity.md#fixture-and-parity-checks). Forced a 503 on a cold registry request, then shared a single successful retry across two calls. Five malformed samples returned null. Compared all field configurations and verified missing-worker refusal. Both languages matched the host byte for byte through the service worker and offline MessageChannel. Public DOM matched after the documented normalization. No offline draft was posted over HTTP. Chrome 159 exercised five fresh contexts per EN/AR and desktop/touch combination. All 20 passed click or tap, keyboard return, visible text, direction and overflow checks.

## Timing and scope

The restored ten-node edit-to-preview check measured 0.73 ms median and 2.72 ms p95 over 100 iterations. Reorder took 1.40 ms. The separate baseline harness initially reported 2.29, 5.80 and 18.98 ms p95 at 10, 100 and 500 nodes. Even the unchanged model was slower than in the earlier session. Treat those separate runs as diagnostics.

For a closer comparison, load the pre-change and candidate Builder builds in one Node process. Use the same immutable fixture, change the first text, move it to the end and call each host's reRender endpoint. Alternate first caller every iteration. Compare response HTML and check that source input stays intact. Discard ten warmups per size. In the repeat, reverse the module and size order and release HTML strings after comparison. All 1,200 measured pairs matched.

| Nodes | 100 pairs, prior → candidate p95 ms | 300 pairs, prior → candidate p95 ms |
| ---: | ---: | ---: |
| 10 | 1.064 → 1.122 | 1.001 → 0.940 |
| 100 | 1.992 → 2.363 | 2.754 → 2.888 |
| 500 | 5.205 → 5.597 | 12.455 → 12.459 |

The 100-node p95 was higher twice. In the larger repeat the corresponding median was 1.552 → 1.548 ms. No speedup claim. Retain this signal for the real iframe measurements. These Text and Heading fixtures bypass registry fetching and the two new static compatibility branches.

In the 20-visit repeat the median variables-ready marker was 396/354 ms on EN/AR desktop and 179/173 ms on mobile. Desktop was slower than the historical baseline. A separate comparison held the HTML fixed and alternated the previous and current hydration bundles in ABBA order twice per viewport and language. All 32 visits passed. Median variables-ready times in ms were 719 → 634 (EN desktop), 642 → 849 (AR desktop), 731 → 639 (EN mobile) and 670 → 711 (AR mobile). Median LCP moved by at most 6 ms. One control visit lacked an LCP sample. Recheck Arabic readiness under controlled load. Four observations per cell and large run-to-run shifts do not establish causality. The variables marker excludes later handler setup.

The shared static renderer now honors legacy Input and Avatar values. Service-worker gzip rose from 170,090 to 170,156 bytes and hydration gzip from 392,775 to 392,841. The embedded descriptor rose from 5,018 to 5,109 gzip bytes. These are fixture and artifact measurements. The full signed-in Console startup, media, field INP/CLS, disconnected form and data widget recovery, provider tests and deployment remain outside this local check. Next measure an actual iframe edit, undo, save and reconnect on a large bound layout. Keep hydration work on hold.

If a regression appears, revert implementation commit `2cf6a8e3` as a unit and rebuild from the previous lockfile. Preserve the test evidence. No production rollback is needed.
