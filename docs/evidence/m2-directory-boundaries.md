# M2 · Directory validation and layout dependencies

2026-12-19 · Backlog item 3 · Local baseline `f6684952` → implementation `764c338f` · [Roadmap](../history/plans/framework-architecture-performance.md)

## What changed

Previously, source validation imported the authoring entry, which re-exported Explore factories. Those factories imported Booking list controls, which read source mappings. This put all four modules in one cycle. Publication also loaded the factories just to validate a list source.

- [Schemas](../../packages/edge-core/src/directory/configuration-schema.ts) own the data shape, defaults and issue paths. The [source decoder](../../packages/edge-core/src/directory/source-contract.ts) consumes those schemas directly. It still owns the immutable validation cache, v1 projection and v2 storage mapping.
- [The contract entry](../../packages/edge-core/src/directory/contract.ts) exposes schemas, source mapping, editorial validation and readiness. The query compiler, catalog inventory and publication reader use it. New validation-only callers should import `@frontbase/edge-core/directory/contract`.
- [Publication list inspection](../../packages/edge-core/src/directory/publication-list.ts) validates snapshot sources and walks versions without constructing a Repeater. [Starter layouts](../../packages/edge-core/src/directory/starter.ts) import their query schema directly from bindings.
- [The existing configuration entry](../../packages/edge-core/src/directory/configuration.ts) remains available for authoring, previews and migrations. Importing that entry still loads authoring helpers. No persisted layout, record, source mapping or translation needs migration.

## Verification

| Check | Local result |
| --- | --- |
| TypeScript import and re-export graph, including type-only edges | 121 edge-core files with one four-file cycle before. 124 files with zero cycles after. |
| Export comparison with baseline | Same declared names and type/value categories for configuration (92 including 13 type exports), publication (14), starter (7) and standard Repeater (4). Original configuration and starter runtime names matched too. |
| Fixture comparison | The JSON for defaults, v2 encoding, draft diagnostics, fresh Explore, migrated Explore and the generated starter matched after normalizing generated UUIDs. Both SHA-256 values were `7c1bd9ed76cfeb5f2a7d28012ea55efacdfe8205a99b3336fe3e9d458b2081ae`. |
| [Directory contract regression test](../../packages/edge-core/test/directory-contract.mjs) | Passed in a fresh process. Covers module loading, re-export identity, incomplete drafts, invalid paths, strict decoding, immutable reuse, nested lists, versioned bindings and invalid migration inputs. Two in-memory imports deliberately added to validation and publication both triggered the guard. |
| Workspace | `pnpm -r check`, `pnpm -r build`, `pnpm --filter @frontbase/edge-core test`, compiler queries and manifest passed. The staged package maps the new contract in its exports and internal imports. |
| Backend | All 14 selected suites below passed, including six saved templates, EN/AR editing with both capture formats, scope checks, live layout rendering, original routes, publication and rollback. Source-contract mutations detected 3/3 faults. Catalog controls detected 8/8. |
| Offline compatibility | `node test/compat-conformance.mjs --gate --behavior --diagnostic-integrity` passed in the backend package. The report covering 334 operations (252 measured) matched [the prior report](m2-query-boundaries.md) byte for byte. SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`. The prior 104 differences against the stored behavior ledger remain open. The separate strict behavior gate was not rerun. |

The [catalog mutation harness](../../packages/backend/test/catalog-route-inventory-controls.mjs) needed its in-memory resolver pointed at the new contract. It also targeted an obsolete scope expression. The baseline already checked `m.filter.value`. Correcting that test target restored the scope mutation without changing the predicate or the expected rejection.

Run each of these in `packages/backend` with `node test/<name>.mjs`.

- Source and configuration — `source-contract`, `source-contract-compatibility`, `source-contract-mutation`, `directory-configuration`, `site-page-reference`, `site-configuration`, `directory-preview`.
- Inventory and publication — `catalog-route-inventory`, `catalog-route-inventory-controls`, `site-publication-manifest`, `site-publication`, `landing-publication`, `template-install`, `live-layout-serving`.

## Disposition

Keep the extraction on the planning branch. Rollback is a code-only reversal of `764c338f`. The full backend suite, credentialed provider tests and hosted benchmarks were outside this local check. No production or DNS changes. This establishes a dependency improvement only. M3 and M5 retain the deferred measurements.

Next, characterize localized reads before changing them. Separate provider query counts from work selecting approved fields. Check English skip, Arabic batching, shared and separate stores, approvals and revocation, edits without republishing, tenant scope, RTL and SEO. Keep the current read path if freshness changes or evidence is mixed.
