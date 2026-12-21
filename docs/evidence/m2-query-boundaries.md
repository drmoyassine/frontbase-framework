# M2 · Separate database queries from administrative routes

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md) · [P1 baseline](p1-architecture-audit.md#what-depends-on-what) · [Release audit](../history/PUBLIC-RELEASE-AUDIT.md)

## Outcome

The six-module dependency cycle through the sync routes is gone. The [application](../../packages/backend/src/api/app.ts) still registers the administrative HTTP routes. Shared query callers can now load without importing those handlers. There is no migration, provider change, new public endpoint or change to the Saved View format. No CPU improvement is claimed.

| Owner | Contract |
| --- | --- |
| [Column metadata](../../packages/backend/src/api/query/columns.ts) | ColumnInfo and validation against the list reported by the current datasource |
| [Inspection](../../packages/backend/src/api/query/inspection.ts) | List tables, inspect metadata and discover relationships through the supplied runner. Preserve optional foreign keys, PostgreSQL batching and SQLite per-table discovery. |
| [Filter construction](../../packages/backend/src/api/query/filters.ts) | Parse and bound input filters. Build SQLite and PostgreSQL predicates and ordered parameters. No request, database connection, role or tenant lookup. |
| [Saved Views](../../packages/backend/src/api/saved-view-query.ts) | Keep group semantics, PostgreSQL tuple eligibility, parameter offsets and membership rules separate from the shared predicate builder. |
| [Administrative HTTP](../../packages/backend/src/api/routes/sync.ts) | Preserve route guards, datasource choice, request validation, write placeholders, mutations and response handling. Forward the four existing named helper exports. [Package entry](../../packages/backend/src/index.ts) keeps inspectTable. |

The change applies to ten consumers across form choices and writes, frontend editing, localized views, record metadata, single-table RPCs, Saved View predicates, aggregates, legacy database requests and data execution. A helper only validates against the schema it receives. Callers remain responsible for selecting the authorized runner and filters.

## Evidence

- Source baseline `17a0a752` matches `8c605704` under packages. Before extraction, the original helper source was transpiled in isolation and run against the new SQLite and PostgreSQL fixture assertions. Reassembling the extracted helper bodies, excluding import and export changes, reproduced the original block. The remainder of the sync handlers and all ten caller implementations also matched.
- The [P1 dependency scan](p1-architecture-audit.md#scope-and-method) covered 302 backend sources after adding the three modules, up from 299. The original six-file cycle through sync, Saved Views, record fields, public access, aggregation and single-table RPC is absent. The separate two-file publication cycle remains outside this change.
- [Regression test](../../packages/backend/test/query-primitives.mjs) rejects loading the sync module from the query consumers and checks compatibility by function identity. It covers schema rejection, metadata normalization, foreign-key suppression, composite relationship exclusion, parameter order, search and invalid filters in both dialects. PostgreSQL metadata uses a test runner. No live provider or customer data is required.


## Verification of 61dcdbb0

Node 22.23.4, pnpm 10.14.0, frozen offline install. The first build began before the install finished linking Vite and the first check reached the education example before the backend entry existed. Both complete reruns passed.

- **Build and types** — `pnpm -r build` and `pnpm -r check` passed. No generated example bundle was retained.
- **Targeted tests** — 27 backend scripts passed, comprising the 24 checks below and the first three mutation suites. Run from packages/backend using `node test/<name>.mjs` or their grouped package commands.
  - Query and data checks — query-primitives, saved-view-query, single-binding-filters, record-fields, postgrest-inspector, datasource-schema, datasource-selection, compat-sync-functional, pilot-live-lists, editable-view-conversion, published-live-query, read-failure.
  - Serving and forms — live-page-settings, live-query-batch, live-layout-serving, form-record-retry, form-workflow-retry, form-protection, form-view-choices, live-layout-routes, live-translation.
  - Administrative checks — supabase-bootstrap, admin-tenants, authz.
- **Mutation gates** — saved-view-query-mutation caught 2 faults, record-fields-mutation caught 3 and saved-view-mutation caught 4. Separately, single-binding-filters-mutation with FRONTBASE_CI_INCREMENTAL=1 caught 2 faults and restored the baseline. The mutation now targets the actual [filter module](../../packages/backend/src/api/query/filters.ts). Both restored JS files matched the clean staged build. An extra in-memory reintroduction of the sync import into Saved Views triggered the new dependency assertion.
- **Offline API compatibility** — `node test/compat-conformance.mjs --gate --behavior --diagnostic-integrity` passed. Of 334 operations, 252 conformed, 50 were expected refusals, 31 had external integrations disabled, and one move job lacked a second provider. Zero contract violations, unreachable operations or missing schemas. Classifications alone do not prove intended effects for every operation.

### Pre-existing ledger discrepancy

The additional `--behavior-gate` comparison against the [stored ledger](../../packages/backend/contracts/behavior.ledger.json) failed on **104 entries on both revisions**. To isolate the refactor, load the pre-change source of the twelve modified backend modules at `17a0a752` using a Node module hook with the same TypeScript emit settings. Confirm the hook's emitter matches current tsc output, reject attempts to load the new query modules, then run the same offline probe with `--report`. Eleven of those twelve modules loaded in this probe. The package root export has an independent compatibility assertion.

All 334 operations and diagnostic outcomes matched. Both complete JSON reports had SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`. The 104 drift messages were identical. Preserve the current ledger and review the mismatches independently before any ledger update. This comparison establishes no new drift in those fixtures. It does not clear the existing gate.

## Disposition

Retain the extraction on the isolated branch. No live databases, hosted performance tests, production or DNS changes. The full backend suite was not run. M3 owns hosted comparisons and M5 owns independent qualification. Rollback is a code-only reversal of 61dcdbb0, including the test target. The next M2 candidate is to characterize directory schema dependencies separately from starter layouts, with import and migration parity before any extraction.
