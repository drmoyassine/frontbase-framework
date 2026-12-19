# M2 item 5 · Database row ownership

2026-12-19 · [Roadmap](../history/plans/framework-architecture-performance.md) · [Audit](p1-architecture-audit.md#prioritized-refactoring-backlog) · Baseline `3859b835` → change `0891f553`

## Finding

**Keep defensive copies and isolate nested values at the registered provider boundary.** A test with a reused row showed that a caller's array edit and byte write survived into the next query. This happened in all four cases below. The previous SQLite check changed only a top-level title on a new result. It could pass while nested references were still shared. This is a local reproduction with deliberately reused data. There is no evidence here of an incident on a hosted installation.

| Read path | Baseline | With the fix |
| --- | --- | --- |
| SQL provider, baked rows | New row, shared nested values | Independent row and nested values |
| SQL provider, executor | New row, shared nested values | Independent row and nested values |
| Direct provider, baked rows | New row, shared nested values | Independent row and nested values |
| Direct provider, executor | Same row and nested values | Independent row and nested values |

[The shared copy helper](../../packages/edge-core/src/query-rows.ts) belongs to edge-core. Both the [direct provider](../../packages/edge-core/src/data.ts) and [SQL provider](../../packages/edge-infra/src/providers/base.ts) use it. The existing [edge-infra export](../../packages/edge-infra/src/providers/helpers.ts) points to the same helper. Each scalar row gets one plain object copy. A nested object starts a per-row identity map, so repeated plain objects and cycles inside a row are safe and two rows cannot share those mutable values. The map is discarded after each row. No extra copy was added to each driver.

- Return data values from registered queries. Plain records, arrays, dates, ordinary binary buffers and views, Node Buffers, null and bigint are covered. Node Buffer slices must be copied because their ordinary `slice()` can share bytes. Nested functions and unsupported class instances fail closed. Convert driver-specific classes to ordinary data in an executor before returning them.
- Treat [raw runner results](../../packages/edge-infra/src/providers/types.ts) as borrowed. Callers using `db.query` directly remain responsible for copying before mutation. Drivers still own their result format, raw error contract and statement execution. The HTTP proxy already parses its own JSON response.
- The registered SQL provider catches execution and copying failures, including a non-Error throw. It returns `query_execution_failed` and omits the driver message from logs. Unknown queries keep their existing rejection. The direct provider retains its existing executor error handling.
- Scope still belongs to the authenticated context and parameterized executor. Copying cannot repair a missing tenant predicate or an incorrectly scoped query. No changes were made to SQL, cache lifetimes, Saved View membership, approval policy or tenant resolution.

## Checks

[The regression suite](../../packages/edge-infra/test/row-ownership.mjs) runs as part of the edge-infra tests. To run it independently after building the workspace, use `node packages/edge-infra/test/row-ownership.mjs`.

1. The initial test failed at the first SQL baked sibling. After the fix, changes to nested multilingual labels, dates, byte buffers, typed arrays and an own JSON `__proto__` field left the original, sibling rows, concurrent reads and subsequent results intact. The test also covers empty rows, null, bigint, repeated driver rows and a self-reference.
2. Two concurrent tenants used a real local SQLite database. The same SQL and positional parameters ran via local D1 binding and D1 REST fixtures. Each tenant saw only its two rows. Misleading input parameters did not override context. Caller-supplied database handles did not override the provider runner. An unassigned tenant got no rows and a missing principal was refused. The public query and both D1 failure paths were checked separately.
3. Local PostgREST fixtures verified nested JSON for both the aggregate response and custom per-row envelope. Binding and REST transport fixtures exercise real adapter code with synthetic responses. Live Cloudflare, Turso, Supabase and PostgreSQL credentials were excluded.
4. Four additional in-memory faults were caught by the new test. They replaced the SQL copy with a shallow copy, bypassed the direct executor copy, used an aliasing Buffer slice, and allowed caller context to replace the runner. The existing infrastructure mutation suite detected all six faults, including removal of the tenant predicate. The D1 count suite detected both numeric-count loss and acceptance of malformed counts. Its source restoration hash matched.

## Verification and limits

On Node 22.23.4 and pnpm 10.14.0 the full edge-core and edge-infra tests, infrastructure mutation suite, workspace type checks and workspace build passed. The staged package includes the query-rows entry. Both staged providers loaded and isolated a nested write on a repeated executor read. The first offline infrastructure launch set an empty R2 override. Removing the override in the test process let the normal local R2 fixture run. No test assertion changed to accommodate the launcher.

The offline backend compatibility gate (`node test/compat-conformance.mjs --gate --behavior --diagnostic-integrity`) passed with 252 measured operations out of 334. Its complete report matched the [prior M2 report](m2-query-boundaries.md) byte for byte, SHA-256 `92ccc560501abc9cddaf33c7c65ab095c463fbd35613f11b6ea6b6fd69849bf4`. The separate strict ledger gate was not rerun. The 104 existing differences remain open. No full backend suite, hosted CPU measurement, production deployment or DNS change was performed.

## Disposition

Keep the fix. This is an isolation correction. Nested data now requires extra allocation, and the direct executor path now copies returned rows. Measure representative flat and nested results in the deferred M3 serving comparison before claiming a performance gain. Reverting the change alone would restore shared references. If a custom driver needs another data type, add explicit copy support plus a regression test.

The four M2 backlog items now have local dispositions. Review M2 exit evidence before moving to M3 item 6, browser and server projection ownership and publish-time work. Hosted qualification stays in M5.
