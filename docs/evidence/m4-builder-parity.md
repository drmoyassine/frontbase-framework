# M4 item 9 · Builder and preview baseline

2026-12-19 · [Pinned code](https://github.com/drmoyassine/frontbase-framework/commit/2a4618b397814e4031c4efe9adc45f43e76a4218) · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9) · [Field inventory](m4-descriptor-baseline.csv) · [Chrome observations](m4-browser-baseline.csv)

**The same stored layouts rendered consistently. The editing controls changed when the registry was unavailable.** Prioritize a tested descriptor and fallback contract. Keep the existing renderer and preserve specialized panels. This review changed documentation only. The measurements use disposable loopback fixtures and no production connections.

## Editing contract

The [full host](../../examples/cf-full/src/worker.ts) registers components, checks Builder authorization and supplies a tenant-aware enrichment callback. [BuilderEngine](../../packages/builder/src/BuilderEngine.ts) serves the flat registry at `GET /builder/api/registry` and separately assembles a keyed descriptor for the initial edit document. [Console](../../packages/console/src/lib/builder/registryDescriptor.ts) reshapes the flat response and caches it in module memory. The two serialized descriptors matched for all 44 registered types and 241 declared properties. The in-memory Console result adds undefined description keys that disappear in JSON. Flat JSON measured 37,157 bytes, 6,142 gzip. The keyed descriptor measured 30,672 bytes, 5,018 gzip. The keyed form omits structure constraints, tags and examples, so it cannot replace the full agent export.

With the first registry request forced to HTTP 503, the client returned null. Two concurrent calls after that shared one successful request. A later read used the cached result. The hook fetches on mount. This test does not establish automatic recovery in a mounted panel or cache invalidation across identity changes.

[Panel dispatch](../../packages/console/src/components/builder/PropertiesPanel.tsx) and the [local schema](../../packages/console/src/components/builder/registry/propertySchemas.ts) give the following results. Counts refer to names before text alias normalization and conditional UI. Common styling and actions are separate.

| Path when registry is unavailable | Types | Result |
| --- | ---: | --- |
| Custom editor or styling path | 16 | Includes Gallery's early return and the registered types with explicit exceptions. Form has a separate branch outside the 44-type sample. |
| Local schema | 13 | 33 locally declared controls versus 78 mapped online fields. Some use different names. |
| Embed | 1 | Display panel fallback. |
| No type-specific panel | 14 | Row, Column, Section, Stack, Divider, Breadcrumb, Tabs, Accordion, Hero, Features, CTA, FAQ, AuthForm and Separator. These map to 56 generic fields online. |

Two concrete mismatches reproduced through the [static renderer](../../packages/edge-core/src/ssr/components/static.ts). Setting only the local Input key `inputType=email` rendered a text input. The registry key `type=email` rendered an email input. If both were set, `type` won. Avatar with only `fallback="Ada Builder"` produced no initials. The same string in `name` produced AB. Treat arbitrary fallback text and name-derived initials separately. Text with either `content` or `text` rendered the intended value. Preserve the [alias rules](../../packages/console/src/lib/builder/textProperty.ts).

Malformed-input probes also found a gap. The reshape function accepted an invalid string-valued components map and empty collections. A descriptor containing `Text: {}` reached the field mapper and threw. These were isolated function probes. A full Console crash was not demonstrated.

## Render paths and authority

- [Canvas orchestration](../../packages/console/src/components/builder/canvas/useIframeCanvas.ts) prepares versions and online live-record, directory and menu data. Missing live previews clear stale output. Controlled online pages try the [virtual POST](../../packages/console/src/lib/builder/builderApi.ts) first and fall back to the host. The host can enrich unsaved bindings. The [Builder service worker](../../packages/console/src/sw/builder-sw.ts) renders the supplied payload.
- Local drafts use [MessageChannel](../../packages/console/src/lib/offline-builder/render.ts) after verifying the registration, scope and script. This path also works when the document is outside Builder scope. It must fail locally if the renderer is missing. Disconnected rendering does not establish freshness of remote records or entitlement to saved data.
- [Published rendering](../../packages/edge-core/src/engine.ts) resolves public versions, document options, live context and tickets. [Browser hydration](../../packages/hydrate/src/entry.tsx) adds interactions. Compare equivalent authored content and test private and public differences separately. Never inject public tickets into preview.

### Fixture and parity checks

Use Node 22.23.4, pnpm 10.14.0 and a fresh loopback origin. Call `registerComponents()` before constructing the Builder app. Use a synthetic page loader, disable writes and capture the initial serialized descriptor through the template callback. Use the actual registry export, Console fetch functions, Canvas service worker bundled with the [Vite plugin settings](../../packages/console/vite.config.ts) and a fresh [hydrate build](../../packages/hydrate/vite.config.ts). The isolated harness tested render APIs directly. It excluded the Console shell, host authentication, datasource enrichment and production credentials.

Construct two 112-node layouts with empty root settings. Use a Heading bound to `{{ page.title }}`, the [program tabs](../../packages/edge-core/src/directory/booking-actions.ts) with three plain Text panels, and 100 numbered Text siblings. Use Study and الدراسة, English/LTR and Arabic/RTL with authored localized tab labels. Test the following on identical inputs.

1. Compare the host reRender body, the controlled service worker POST and the installed worker's message response while Chrome is offline on an uncontrolled page. Both languages were byte-identical across the three paths. Only the two intended host renders reached the server. An uninstalled worker returned the install error. Editing the heading offline and restoring it reproduced the original HTML.
2. The published DOM matched for both languages after removing the host marker and public Frontbase badge and collapsing whitespace between tags. The raw published bytes differed. This check covers the fixture only.
3. A fresh browser bundle of the draft entry and the Builder service worker contained no backend or edge-infra paths in the esbuild input graph and no checked driver or password markers. The worker measured 631,254 bytes raw and 170,090 gzip. The compiler's separate browser-manifest canary passed. The original Builder no-leak test still needs repair.

## Local measurements

Headless Chrome 159.0.8154.112 on Windows, no throttling, gzip and no-store, five fresh contexts per group on one local browser. HTML came from the published renderer. Each case loaded the real hydration bundle, selected Application by click or tap, then returned to Inquiry by keyboard with direction-aware arrows. All 20 passed, with the expected language, direction, panel text, no viewport overflow and no uncaught page errors.

| Viewport | Language | HTML transfer bytes | Hydration response end ms | Variables ready ms | LCP ms | Max event per visit, median ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1440 × 900 | EN | 9,424 | 57.6 | 174.6 | 54 (4/5) | 24 |
| 1440 × 900 | AR | 9,519 | 64 | 177.6 | 52 | 32 |
| 390 × 844 touch | EN | 9,424 | 62 | 169.9 | 56 | 48 |
| 390 × 844 touch | AR | 9,519 | 58.8 | 172.5 | 56 | 48 |

Timings are medians from navigation start except event durations. The JS bundle was 1,392,077 bytes raw, 392,775 gzip and 393,075 transferred including headers. Vite warned about chunk size. The client event `frontbase:variables-ready` occurs before all delegated handlers are wired. Treat it as a marker only. Buffered paint observation missed one English desktop LCP. No unexpected layout shifts were observed in the short sampling window. Event Timing used a 16 ms threshold and captured the first tab activation. These are local diagnostics. INP, full-session CLS, React data widgets, real media, lower-end hardware and field measurements remain unverified.

| Nodes | Model edit + move median / p95 ms | Including Builder reRender median / p95 ms |
| ---: | ---: | ---: |
| 10 | 0.022 / 0.043 | 0.328 / 0.514 |
| 100 | 0.187 / 0.520 | 0.851 / 1.972 |
| 500 | 0.833 / 1.529 | 2.366 / 3.949 |

Use alternating Text and Heading nodes. Update the first node and move it to the end through the [current immutable model](../../packages/builder/src/canvas/model.ts). Verify order, displayed edit and unchanged input. Five warmups then 40 samples per size, nearest-rank percentiles. Includes in-process request and body read. Excludes DOM, network and persistence. After one warmup, 15 offline message round trips per language measured median/p95 of 1.5/2.2 ms EN and 1.8/2.5 ms AR. Neither measures end-to-end typing latency.

## Verification and next gate

- Builder registry 39/39, draft, parity and canvas parity passed. Backend offline-builder and frontend-layout-draft passed, covering tenant and revision checks, shared saves, stale rejection, bindings and publication isolation. Compiler sw-no-leak passed from its package directory after an initial root invocation resolved the wrong path.
- Console Vitest passed 91 tests in 17 files across separate runs. Coverage included properties, canvas, offline drafts, offline automation, menus, version undo and redo, layout wrapping, moving, record cards and live selectors. The first 82 passed on the installed dependencies. The last nine used a temporary alias to a SHA-512-verified copy of lockfile-pinned user-event 14.6.1 because the installed package lacked its setup index. The repository install was left untouched.
- Three standalone Builder tests stopped before assertions. [Panel](../../packages/builder/test/panel.mjs) imports a missing PropertyPanel module, [canvas-perf](../../packages/builder/test/canvas-perf.mjs) imports removed toLayout and uses the old state shape, and [no-leak](../../packages/builder/test/no-leak.mjs) reads a removed Canvas.tsx. The [package test script](../../packages/builder/package.json) runs registry only. The auxiliary probes do not clear those broken gates.
- Next, restore executable gates against today's model and actual Console panel. Add tests for malformed responses, a cold registry failure, reconnect, conflicting aliases, unsupported types and a missing worker. Then evaluate a shared, validated descriptor with a bundled safe fallback and explicit custom-editor precedence. Preserve existing drafts and keep the old adapter available for rollback. Repeat these cohorts before promoting any change. Do not combine this with a renderer rewrite or hydration split.
- This was a documentation baseline. Workspace-wide check and build, mutation suites, remote providers, deployments and production tests were outside this pass. The hydration package and local bundles were built separately. No published layouts, production services, DNS or billing changed.
