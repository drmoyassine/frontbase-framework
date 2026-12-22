# Local-first applications with sync

[Integrated roadmap](framework-architecture-performance.md#integrated-roadmap) · [Original cleanup and optimization](framework-cleanup-and-optimization.md#how-the-plans-fit-together) · [Owner direction](../DECISIONS.md) · [Milestones](../MILESTONES.md)

**Owner direction, 2026-12-21.** A prepared device should let people continue useful work during a disconnection. For shared work, sync should resume when the server is reachable and the user is authorized. Show what is saved on this device, what the server has accepted and what needs attention. A public URL, confirmed reservation or delivered message needs an authoritative result.

**Status.** The behavior inventory used `17a000c8`. M6 started on consolidated main `fca9cacc` after [P13 and M5](https://github.com/drmoyassine/frontbase-framework/pull/84), [CTA workflows](https://github.com/drmoyassine/frontbase-framework/pull/73) and [selective integration](https://github.com/drmoyassine/frontbase-framework/pull/85). The owner accepted the partial M5 crawl. Hosted Vercel and Deno remain deferred. P16 passed local browser qualification. P17 retains PGlite and skips a second engine. P18 and P19 cover the local public read pilot. P20 retains the portable reader. P21 passed local recovery and two isolated HTTP rollback checks. Replacement diagnostics remain open. Physical mobile testing is deferred. Keep the six packages and existing database defaults.

## What works when the server is unreachable

A first visit needs access to the site. Browser storage belongs to the prepared origin and browser profile. A self-hosted server on a reachable local network can still answer requests during an internet outage. Its external email, data and other dependencies can fail independently.

| Surface | What a disconnected person can do today | What needs a connection |
| --- | --- | --- |
| Single-site Builder | Edit an open layout, save a draft locally and preview with the local renderer. Prepare offline access online and set a passphrase to reopen private pages after a browser restart. | Recover through the Pages API with current permissions and revision checks. Review conflicts before replacing shared work. |
| Published static pages | Reopen an eligible previously saved anonymous page with simple headings, text and containers. A saved copy can be stale. | Visit online to refresh. Signed-in pages, live lists, dynamic templates and arbitrary widgets have no general snapshot guarantee. |
| Saved Views | On the M6 branch, open an already prepared public list in the local records viewer. Search approved fields of retained rows. | Check access, refresh or request unseen pages. Only an operator-pinned list can prepare unseen results. |
| External datasource tables | Work on a layout that refers to a table. | Read or change connected rows through the configured adapter. Connecting a table never grants bulk offline replication. |
| Translations | Read text already present in a saved representation and keep the saved language and direction where supported. | Load current approved values, change translations or approve them. Offline content can lag behind a correction. |
| Publishing | Keep the local draft. | Save the authorized revision, validate and publish explicitly. Reconnecting alone cannot change the public site. |
| Workflows and inquiries | A configured single-step inquiry can save selected fields. Only a prepared, eligible draft can reopen offline. A personal inbox copy stays personal. | Submit the normal form online with fresh validation. Only the configured server action can create CRM records or send email. No auto-submit on reconnect. |
| Application documents | Keep original files on the device. A chosen file has no durable upload receipt. | Upload, quarantine, scan and associate documents before treating them as accepted. No automatic browser queue for passports or other documents. |
| Consultation bookings | A time already on screen can be stale. | Refresh availability and reserve atomically. A selected time creates no hold. Show confirmation only after server acceptance. |
| Personal app records | Use prepared local notes, chats and supported app records. Pending changes can survive reload in the same profile. | Resume scoped sync from the app, handle conflicts and check receipts. This queue has no general authority to execute business actions. |

For example, a student who previously opened an institution page has no guarantee that its program list will reopen on a train. On the M6 branch the student can browse eligible saved records in English or Arabic in the local viewer, check when they were saved and refresh later. Reserving a time would still need a connection.

See the [source offline guide](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/docs/guides/offline.md), [mixed layout recovery](../../evidence/m4-preview-recovery.md) and [identity checks](../../evidence/m4-offline-identity.md). The table describes source capabilities subject to preparation and configuration. It does not certify every hosted pairing or published package.

## Why Cloud Builder is restricted

Frontbase Cloud is a multi-tenant operating mode. Cloudflare Workers is a hosting target. The [Console guard](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/console/src/App.tsx#L201-L203) excludes Cloud and impersonation from automatic workspace and Builder draft sync. Single-site recovery evidence cannot establish safe Cloud recovery.

One signed-in account can switch projects inside the same tenant. A stale tab could reopen one project's draft under another project or replay it using a different session. [Project mismatch and permission denials](../../evidence/m4-offline-identity.md#same-tenant-cloud-project-boundary) protect the tested API requests. They do not prove the browser can safely unlock private data with no server contact.

Before enabling Cloud, partition storage, keys, queues and tabs by deployment, tenant, project, account and device. Lock on context change or impersonation. Enforce an offline access expiry and require fresh authorization before pulling or replaying. A device with no network cannot receive instant revocation. Keep sensitive data online where that delay is unacceptable. Test revocation while queued and in flight, including restart and two open tabs. Keep Cloud disabled until a separate review accepts the evidence.

## How the browser and server fit together

- **Today.** The [browser worker](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/frontagent/src/offline/db-worker.js) uses PGlite with browser storage for supported offline features. Ordinary public page views should stay independent of this download. The [local store](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/frontagent/src/offline/store.ts) and [server store](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/backend/src/api/offline-store.ts) track scoped changes, operation identities, revisions, checkpoints, deletions and conflicts. Builder draft recovery has a separate Pages API path.
- **Default direction.** Give eligible shared data local access with sync. Device-only storage has a small role for preferences, rebuildable search indexes and deliberately private scratch work. Explain loss on browser eviction or device loss, offer export for user-created work and never imply backup before acknowledgment. No standalone local-only deployment is required.
- **Data ownership.** Frontbase controls sync scope and authorization. The application's state database, connected content databases, translation store and browser store are independent choices. Browser requests go through Frontbase. Keep database credentials and unrestricted SQL on the server.

| Deployment | Server state to evaluate or retain | Browser and sync direction |
| --- | --- | --- |
| Docker with PostgreSQL | Bundled local PostgreSQL for the standard stack or configured external PostgreSQL | Keep PGlite. Sync authorized app records through Frontbase. Matching SQL dialects alone do not synchronize data. |
| Lightweight Docker | Preserve existing SQLite files opened through embedded libSQL. Evaluate a remote libSQL server separately where needed. | Keep PGlite as the control. Compare a browser WASM candidate only in isolation. The HTTP libSQL client alone supplies no durable offline browser database. |
| Cloudflare Workers | D1 or a separately configured PostgreSQL path through Hyperdrive | Keep the same browser contract. Test each server adapter separately, including retries and permission changes. |
| Vercel | External persistent state such as remote libSQL or D1 REST, qualified per pairing | Keep the same browser contract. Verify recovery across function instances. The [local HTTP libSQL fixture](framework-architecture-performance.md#why-http-libsql) tests transport and persistence only for its fixture. |
| Deno | Retain the existing artifact checks | Record hosted evidence separately before claiming support for a sync pairing. |

## Automatic sync for viewed records

**Builder experience.** Use one default for eligible Saved Views. Show what is available on this device, when it was last refreshed and how to remove it. Derive effective access from the server. A view can be read-only, writable through an approved sync operation, or unavailable while disconnected. These are outcomes, with no mode picker.

**React Query.** The [shared policy](../../../packages/console/packages/types/src/listCache.ts) keeps DataTable, Grid, Repeater, Data Inspector rows and filter choices fresh for ten minutes. The exact query still includes its filters, page and other request inputs. A manual refresh or a confirmed change invalidates related entries within the query client by datasource, schema and table. Active queries refresh, inactive ones become stale. Configured polling can run sooner. This window sets neither a polling schedule nor an offline permission lifetime. Exclude full list responses from the console's durable React Query cache. Keep schema and unrelated settings on their existing schedules.

**Local copy.** Keep only approved fields of records actually displayed to the visitor. A response can contain more than was visible. For example, if a page returns 12 cards and the visitor sees four, at most those four records qualify. In viewed coverage, never persist unseen prefetches, filter-choice responses, total counts as records, hidden fields or unopened pages. Offline search, sorting and counts must describe the local subset. Limit storage and evict older clean copies before pending changes.

**Reconnection.** Revalidate access and reconcile only the retained IDs and authorized pending operations. Remove out-of-scope records, apply newer approved translations and invalidate affected React Query entries after a successful transaction. No uploads, bookings, arbitrary writes or workflow replay follow from displaying a record. Keep the public first render independent of a database download.

## Proposed delivery sequence

**P15 proof.** The [inspector](../../evidence/m6-saved-view-inspector.mjs) uses the [policy model](../../evidence/m6-resource-policy.mjs) with one simulated, prefiltered read-only Saved View. Its HTML shows the local subset, fields, owner and expiration in English and Arabic. The fixture clears its in-memory copy on removal, expiry, scope mismatch or loss of permission. No shipped Builder controls, persistent storage, replay or server access changed.

Run `node --test docs/evidence/m6-resource-policy.test.mjs docs/evidence/m6-saved-view-inspector.test.mjs`. Eight policy and twelve inspector checks passed, including unseen rows, duplicate appearances and prefetch in both languages.

**P15 public list implementation.** [Local checks](../../evidence/m6-public-lists.md) cover server grants, hydrated visibility, PGlite and read synchronization. The [deployment policy](../../guides/offline.md#keep-public-saved-view-records-on-a-device) defaults to viewed rows for eligible lists. The owner may explicitly pin a bounded, public Saved View or a source-table binding for intermittent connections. This exception prepares all matching rows when the list opens.

**P15 integrated read path.** Administrators can now inspect approved fields, paths and limits and [set coverage](../../guides/offline.md#keep-public-saved-view-records-on-a-device) at table or Saved View scope. The [local EN/AR integration](../../evidence/m6-public-lists.md#builder-to-browser-verification) verified inheritance, visibility, browser restart, update, deletion and denial through the API and active publication.

**P15 public read lifecycle.** [Local EN/AR checks](../../evidence/m6-public-lists.md#multiple-tabs-expiry-and-replacement) cover multi-tab consistency, expiring offline copies, removal of permitted fields and same-origin deployment replacement. The new reader removes older offline copies that lack a deployment identifier. Eligible public lists can be prepared again online.

**P16 baseline.** [Local PGlite measurements](../../evidence/m6-pglite-baseline.md) at `2915e03f` include six EN/AR Chrome profiles and two additional HTTP cache controls. Public offline recovery took a median 3.74 seconds in English and 4.25 in Arabic. A separate encrypted item survived restart. The worker fetched 15.03 MiB of database assets already requested during installation, even with HTTP caching enabled.

**P16 implementation.** [Measured changes](../../evidence/m6-storage-changes.md) share a narrow worker interface, consolidate expiry and reads and reuse installed database assets by content version. The initial set had one English refresh timeout after a successful data response. All four cycles passed on repeat with the same deadline. Treat the transfer reduction as reproducible within this fixture. Startup results varied across runs.

**P16 qualification.** [Local EN/AR evidence](../../evidence/m6-storage-qualification.md) covers the old and current clients, an interrupted schema transaction and retry, rollback, encrypted notes, vector retrieval and search, Builder draft recovery and JSON exports. Reacquiring a lock after commit reproduced a 16-second stall. Readback now finishes inside the last lock. The historical trace cannot identify its own cause. The scale tests used up to 2,000 pinned records and simulated memory pressure. This leaves physical low-memory devices and cross-browser coverage to P21.

**P17 decision.** Keep PGlite as the only browser engine. Reopen a second-engine comparison only for a reproducible engine-specific bottleneck. Preserve vector search, migration safety and rollback. See the [decision and reopening criteria](../../evidence/m6-storage-qualification.md#p17-decision).

**P18 and P19 · local read pilot.** [Checkpoint evidence](../../evidence/m6-viewed-checkpoints.md) covers one anonymous Saved View in English and Arabic, two isolated tenants and projects, two operators and two disposable browser profiles. A server check precedes each bounded comparison. Only viewed IDs and approved localized fields enter a copy. Values, removals and revisions commit together per list and locale. The pilot uses SQLite and PGlite. Builder stays on the Pages API. The server still reads retained IDs. The protocol saves response data without requiring a source change feed.

**P20 · complete.** [Transfer and timing comparison](../../evidence/m6-sync-compatibility.md) found 9 sequential batches at the default 100 rows and 167 at the 2,000 maximum for a 12-row grant. Even unchanged checkpoints cost about 160 kB in header values at the maximum. Keep the portable reader. Before adding a vendor service, compare fewer authorized round trips against this baseline with realistic latency, small and large lists, approval changes and access withdrawal.

**P21 · partial.** Chrome, Edge, Firefox and Playwright WebKit passed full local recovery. Chrome also passed against local D1 metadata with two tenants. [P21 recovery evidence](../../evidence/m6-p21-recovery.md) covers multi-day simulated outages, real origin quota pressure, publication rollback and a local Docker package downgrade. The network-disabled Arabic outage control returned 503. [Follow-up HTTP verification](../../evidence/m6-p21-http-rollback.md) passed EN/AR on clean Docker images and the isolated Cloudflare Worker with a reachable test provider. Each restored the original grants and scoped records. The hosted test used a service binding and SQLite Durable Object. [Runtime and support matrix](../../evidence/m6-sync-compatibility.md#p21--local-coverage-and-limits) distinguishes protocol portability from complete deployment evidence. Cloud eligibility remains closed. Keep the hosted M5 crawl paused.

**Next work · P21.** Trace the intermittent closed channel during deployment replacement. Verify that cancellation and retry preserve records and checkpoints across tabs. Native Windows touch remains unverified because Chrome received mouse events. Keep direct inter-Worker URL routing and native hosted D1 qualification separate. Provision a disposable D1 database when capacity permits. Keep lost-device and revocation policy as prerequisites for private scope.

**Deferred by owner · physical mobile.** Resume on Android and iOS with native touch, memory pressure, OS eviction, prolonged radio loss and recovery. These checks remain unverified and do not block the current rollback work.

**Scope.** Confirm the same behavior on additional adapters before extending support. Keep private data and writes disabled. Before supporting operational workloads require device authorization, offline validity, data version and completeness indicators, encrypted storage, reconciliation, failure recovery and acceptance tests under prolonged disconnection.

| Item | Decision or change | Required evidence before proceeding |
| --- | --- | --- |
| P15 | Present automatic availability for eligible viewed rows. Show effective coverage and bounded administrator overrides in Builder. | A user can tell whether an edit is local, pending, synced, expired, conflicted or rejected. Record owner, allowed fields, maximum age and deletion policy. Existing configurations retain behavior. |
| P16 | Put the existing PGlite implementation behind a narrow browser storage contract within the current packages. | Existing notes, search, offline draft recovery and exports survive upgrade, interrupted migration and rollback. Measure initial download, cold open, memory, storage and first edit in EN/AR. |
| P17 | Decide whether a second embedded browser engine merits a prototype. Compare a Turso WASM option only if there is a measured problem. | Require durable restarts, vector search parity where used, migration safety and a repeatable win over P16. Skip or reject it if benefits are unclear. Never ship both engines by default. |
| P18 | Extend the existing application sync contract for authorized, scoped reads. Retain the Pages API for Builder. | Bind each checkpoint to identity, schema and query scope. Apply changes, deletions and checkpoint atomically. Reject mismatches, limit batch size and recover safely after interruption. |
| P19 | Pilot automatic read-only access for displayed records in one Saved View with approved EN/AR fields. | Pass the pilot below. Keep arbitrary table writes, private documents, workflows and reservations out of scope. Require a new decision for writes with deduplication, revision checks and conflict handling. |
| P20 | Evaluate provider-specific acceleration such as Electric or Turso Sync only if P19 exposes a concrete limit. | Preserve authorization and the same behavior on other adapters. Record transfer, latency, operational burden and an exit path. Skip when the existing protocol meets the need. |
| P21 | Qualify multi-device recovery and decide Cloud eligibility separately. | Verify concurrent edits, retries, deletes, expiry, role loss, project switches, impersonation, lost devices and rollback across supported browsers and hosts. Record unsupported pairings explicitly. |

## First pilot and stop conditions

1. Use isolated fixtures and a bounded catalog with two projects, two accounts and two devices. Select a Saved View, allowed columns, languages, filters, maximum rows, bytes and age. Exclude credentials, private form data and unrestricted joins. Without a valid grant, keep the response out of offline storage.
2. Observe a normal server result with displayed and unseen records. Persist only displayed IDs, approved values and translations with a revision for the selected scope. Keep live online reads intact. If a source has no reliable change feed, refresh the retained IDs atomically.
3. Disconnect and restart. Verify EN/AR search, layout direction, last-refresh time, offline limitations and exact row and column scope. Distinguish the saved subset count from a live total.
4. Change a source record, update an approval, remove a row from the filter, delete another and revoke access. Reconnect under each identity. Check refresh, removal, denial and recovery without stale cross-project data. Fail closed on permission loss. Exercise low storage, interrupted writes, retries and rollback.
5. Compare with the pinned M4 browser and M5 online baselines on the same revision and devices. Report cold and warm times, bytes, memory, sync round trips and errors separately. No additional offline runtime on ordinary public entry. Stop on any isolation breach, lost edit, false success or unexplained regression. If gains flatten, retain the simpler path and record the decision.

[Cleanup phases 9–12](framework-cleanup-and-optimization.md#how-the-plans-fit-together) retain CI, dependency, integration and evidence ownership. Record pilot scope, fixture, commit, checks and exclusions in the audit before expanding support.
