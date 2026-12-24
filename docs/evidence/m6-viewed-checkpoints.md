# M6 P18 and P19 · localized Saved View checkpoints

2026-12-22 · `codex/m6-resource-inspector` · Starting commit `6dafd8ec` · [Roadmap](../history/plans/framework-local-first-sync.md#proposed-delivery-sequence) · [Operating guide](../guides/offline.md#keep-public-saved-view-records-on-a-device)

## Boundary

The pilot extends the existing public list protocol. It covers anonymous, approved, read-only data. An operator controls coverage in Builder. The server always applies the published component, audience, datasource and Saved View constraints before checking revisions. The device sends no credentials. The pilot did not enable private synchronization, upload replay, bookings, publishing or arbitrary writes. Builder continues using the Pages API.

1. The [viewer and tracker](../../packages/frontagent/src/offline/list-store.js) probe deployment identity and publication before disclosing retained IDs. The server derives identity from the owner, origin and deployment identifier. A replacement project must have its own deployment identifier, even on a reused hostname. Separate trust boundaries still require separate origins.
2. For viewed coverage, the request carries a bounded ordered list of IDs and matching revisions. A fresh copy sends null revisions. A legacy copy first rechecks its retained IDs. The [serving handler](../../packages/backend/src/api/live-layout-serving.ts) and [comparison code](../../packages/backend/src/api/offline-list-policy.ts) bind the checkpoint to the anonymous audience, site, publication, locale, exact route and query string, component version, source, schema, table, view, filter scope, field selection, coverage, policy limits and fixed ID query. Only opaque digests leave the server for these revisions. A checkpoint is never an access credential.
3. The server re-reads the authorized IDs and approved localized projection. A row revision covers its ID and ordered field values in that scope. Equal values suppress transfer. Changed values arrive with the new checkpoint. Null marks removal. HTTP 204 requires all requested rows to be present and unchanged. Values are matched by ID even when sorted differently. The protocol has no provider change feed. Small edits can cost more than full responses because of revision metadata.
4. PGlite commits records, removals, expiry, saved time and the checkpoint in a single JSONB transaction per list and locale. No network work runs inside that transaction. Incomplete or failed saves leave the previous committed state until retry or expiry. Denial or scope mismatch removes the affected copy. Disabled access cannot be detected while disconnected. Pinned coverage retains complete, bounded replacement. Server responses remain uncached.

## Isolated verification

The [pilot](../../examples/cf-full/test/offline-checkpoints.mjs) uses SQLite, the real publication and permission paths, synthetic operator sessions, an in-process translation provider and two persistent Chrome profiles on loopback. Both projects use the same component, route and record IDs. The second tenant deliberately reuses the first deployment label to test the owner boundary. The profiles are separate simulated devices, not two physical phones.

- Two operator sessions could each read their own controls and could not use the other session. The record endpoint denied cookies, credentials and project headers. Cross-tenant, cross-locale and malformed checkpoints were refused. Prior and reordered batches returned only approved fields.
- An Explore Repeater received four permitted rows. Each profile displayed IDs 1, 2 and 3 in both languages. Only those IDs and the approved title were persisted. ID 4 remained unseen and ID 9 was out of scope. Restart offline restored the six local memberships, count, saved-time display, direction and subset search.
- An approved Arabic-only edit changed one Arabic value and left the English revision intact. A subsequent source edit, translation update, filter exit and deletion were reconciled. One profile hit an injected quota error after the real upsert, then closed during an open transaction. Offline restart recovered the exact prior payloads and checkpoints. Retry converged with the independent profile.
- Editing the Saved View predicates rejected both old checkpoints. Tenant replacement removed both language copies before any retained IDs reached the new owner. Separate integrated tests cover explicit revocation, expiry, tab updates and deployment changes.

The [two-batch PGlite test](../../packages/frontagent/test/viewed-checkpoints.mjs) returns a failure or an incomplete response in batch two, after changing and removing rows in batch one. The previously committed values and revisions survive both attempts. Retry commits both batches together. A different scope on the second response discards the list.

## Transfer and startup observations

For the two-ID probe the previous endpoint returned 532 bytes of English JSON and 554 bytes of Arabic JSON. A first iteration of the incremental reader still sent metadata on unchanged batches. The final server answers HTTP 204 with no response body after validating the complete ID set. The incremental request adds 224 bytes of checkpoint values for two IDs, plus HTTP headers. This is not a total wire-byte measurement. The bilingual viewer sent two scope checks and two list checks for three IDs per language. All four responses were 204 with no body. There is no reduction in the number of calls.

With no configured offline grant, neither the English nor Arabic control downloaded offline database assets or started a database worker. The same local build and catalog were used for these controls. The table records one run per case with Chrome at 390 × 680. Response end is the navigation timing, measured from navigation start. Heap is a page JS heap sample excluding worker memory. First save ends when the saved count appears. The second route in each profile was Arabic, so its smaller transfers cannot be attributed to language. The cold and repeat controls share one separate profile.

| Profile and route | Response end ms | Subresource bytes | Page heap bytes | First save ms | Two further rows ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Control EN first | 31 | 1,398,005 | 5,784,180 | — | — |
| Control EN repeat | 12 | 1,397,705 | 8,968,048 | — | — |
| Control AR first | 11 | 1,397,705 | 12,100,716 | — | — |
| Control AR repeat | 19 | 1,397,705 | 15,286,696 | — | — |
| A EN first install | 37 | 18,186,528 | 7,451,544 | 6,380 | 3,220 |
| A AR installed | 19 | 6,158 | 12,641,308 | 2,526 | 3,170 |
| B EN first install | 35 | 18,186,528 | 7,427,292 | 6,382 | 2,686 |
| B AR installed | 20 | 6,158 | 12,683,872 | 2,497 | 2,684 |

On the final local run the first installation in each fresh profile transferred 16,781,197 database resource bytes. The second route transferred zero additional database bytes. The browser reported 2,624 ms from offline viewer navigation to the restart checks, including verification of the persisted copies. The prior run alongside a build took 14.41 and 16.11 seconds to first save and 3.96 seconds to verify restart. The pilot intentionally injected failed writes and scope denials. These are not user-facing error rates.

These single samples include local host contention. First-time installation and persistence are still expensive. The [M4 browser measurements](m4-browser-comparison.md) used different pages and readiness events. The [M5 result](m5-final-qualification.md) measured hosted serving. Neither is an interchangeable timing control. The current same-build comparison establishes loading behavior only. No new hosted crawl, physical-device measurement, field latency result or general speedup claim. Keep P20 focused on whether the cost of retained-ID revalidation warrants a provider change.

## Checks

The full workspace type checks and build passed. The first comparison with Git identified the expected old Vercel snapshot. The rebuilt entry and staged function matched, and the committed snapshot check passed. The first legacy browser run caught an extra request for an already viewed ID. A null marker now distinguishes an already checked legacy server from an uninitialized copy. Legacy appends read only newly viewed IDs and renegotiate checkpoint support at the next full check. The existing regression expectation stayed intact.

Run these checks from the repository root with local Chrome and workspace dependencies.

```powershell
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
$env:CHROME_CHANNEL='chrome'
node examples/cf-full/test/offline-checkpoints.mjs
node examples/cf-full/test/offline-viewed-records.mjs
node examples/cf-full/test/offline-coverage.mjs
node scripts/test-frontagent-offline.mjs
node packages/frontagent/test/viewed-checkpoints.mjs
node packages/frontagent/test/browser-storage.mjs
node packages/frontagent/test/offline-replication.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node packages/backend/test/live-layout-serving.mjs
node packages/backend/test/live-list-consistency.mjs
node packages/backend/test/live-list-consistency-mutation.mjs
node packages/backend/test/translation-live-list.mjs
node packages/backend/test/translation-live-list-mutation.mjs
node packages/backend/test/saved-view-query.mjs
node packages/backend/test/saved-view-query-mutation.mjs
node packages/edge-core/test/offline-database-assets.mjs
Push-Location packages/compiler
node test/sw-no-leak.mjs
Pop-Location
```

Mutation checks detected 3 live-list faults, 9 translation faults and both Saved View query faults. No production deployments, DNS changes, live customer reads or writes were needed. P21 still owns cross-host and prolonged device qualification.
