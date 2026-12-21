# Local-first applications with sync

[Integrated roadmap](framework-architecture-performance.md#integrated-roadmap) · [Original cleanup and optimization](framework-cleanup-and-optimization.md#how-the-plans-fit-together) · [Owner direction](../DECISIONS.md) · [Milestones](../MILESTONES.md)

**Owner direction, 2026-12-21.** A prepared device should let people continue useful work during a disconnection. For shared work, sync should resume when the server is reachable and the user is authorized. Show what is saved on this device, what the server has accepted and what needs attention. A public URL, confirmed reservation or delivered message needs an authoritative result.

**Status.** The behavior inventory used `17a000c8`. M6 started on consolidated main `fca9cacc` after [P13 and M5](https://github.com/drmoyassine/frontbase-framework/pull/84), [CTA workflows](https://github.com/drmoyassine/frontbase-framework/pull/73) and [selective integration](https://github.com/drmoyassine/frontbase-framework/pull/85). The owner accepted the partial M5 crawl. Hosted Vercel and Deno remain deferred. P16–P21 remain proposed. Keep the six packages and existing database defaults.

## What works when the server is unreachable

A first visit needs access to the site. Browser storage belongs to the prepared origin and browser profile. A self-hosted server on a reachable local network can still answer requests during an internet outage. Its external email, data and other dependencies can fail independently.

| Surface | What a disconnected person can do today | What needs a connection |
| --- | --- | --- |
| Single-site Builder | Edit an open layout, save a draft locally and preview with the local renderer. Prepare offline access online and set a passphrase to reopen private pages after a browser restart. | Recover through the Pages API with current permissions and revision checks. Review conflicts before replacing shared work. |
| Published static pages | Reopen an eligible previously saved anonymous page with simple headings, text and containers. A saved copy can be stale. | Visit online to refresh. Signed-in pages, live lists, dynamic templates and arbitrary widgets have no general snapshot guarantee. |
| Saved Views | A saved catalog can show a view name. Selecting a view in Builder can preserve its binding. | Query the current rows, count, filters and pages. A catalog entry carries no general replica of the results. |
| External datasource tables | Work on a layout that refers to a table. | Read or change connected rows through the configured adapter. Connecting a table never grants bulk offline replication. |
| Translations | Read text already present in a saved representation and keep the saved language and direction where supported. | Load current approved values, change translations or approve them. Offline content can lag behind a correction. |
| Publishing | Keep the local draft. | Save the authorized revision, validate and publish explicitly. Reconnecting alone cannot change the public site. |
| Workflows and inquiries | A configured single-step inquiry can save selected fields. Only a prepared, eligible draft can reopen offline. A personal inbox copy stays personal. | Submit the normal form online with fresh validation. Only the configured server action can create CRM records or send email. No auto-submit on reconnect. |
| Application documents | Keep original files on the device. A chosen file has no durable upload receipt. | Upload, quarantine, scan and associate documents before treating them as accepted. No automatic browser queue for passports or other documents. |
| Consultation bookings | A time already on screen can be stale. | Refresh availability and reserve atomically. A selected time creates no hold. Show confirmation only after server acceptance. |
| Personal app records | Use prepared local notes, chats and supported app records. Pending changes can survive reload in the same profile. | Resume scoped sync from the app, handle conflicts and check receipts. This queue has no general authority to execute business actions. |

For example, a student who previously opened an institution page has no guarantee that its program list will reopen on a train. The proposed first pilot would let the student browse a deliberately saved subset in English or Arabic, see when it was saved and refresh later. Reserving a time would still need a connection.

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

## Proposed delivery sequence

**P15 proof.** The [inspector](../../evidence/m6-saved-view-inspector.mjs) uses the [policy model](../../evidence/m6-resource-policy.mjs) with one simulated, prefiltered read-only Saved View. Its HTML shows the local subset, fields, owner and expiration in English and Arabic. The fixture clears its in-memory copy on removal, expiry, scope mismatch or loss of permission. No shipped Builder controls, persistent storage, replay or server access changed.

Run `node --test docs/evidence/m6-resource-policy.test.mjs docs/evidence/m6-saved-view-inspector.test.mjs`. Eight policy and ten inspector checks passed.

**P15 next.** Connect the read-only inspector to Builder with an independently verified server grant and explicit removal control. Verify scope changes, expiry and denial in both languages before introducing durable storage.

| Item | Decision or change | Required evidence before proceeding |
| --- | --- | --- |
| P15 | Define the per-resource choices in Builder. Show online only, saved snapshot, local with sync, or device only where applicable. | A user can tell whether an edit is local, pending, synced, expired, conflicted or rejected. Record owner, allowed fields, maximum age and deletion policy. Existing configurations retain behavior. |
| P16 | Put the existing PGlite implementation behind a narrow browser storage contract within the current packages. | Existing notes, search, offline draft recovery and exports survive upgrade, interrupted migration and rollback. Measure initial download, cold open, memory, storage and first edit in EN/AR. |
| P17 | Decide whether a second embedded browser engine merits a prototype. Compare a Turso WASM option only if there is a measured problem. | Require durable restarts, vector search parity where used, migration safety and a repeatable win over P16. Skip or reject it if benefits are unclear. Never ship both engines by default. |
| P18 | Extend the existing application sync contract for authorized, scoped reads. Retain the Pages API for Builder. | Bind each checkpoint to identity, schema and query scope. Apply changes, deletions and checkpoint atomically. Reject mismatches, limit batch size and recover safely after interruption. |
| P19 | Pilot one opt-in, read-only Saved View with approved EN/AR fields. | Pass the pilot below. Keep arbitrary table writes, private documents, workflows and reservations out of scope. Require a new decision for writes with deduplication, revision checks and conflict handling. |
| P20 | Evaluate provider-specific acceleration such as Electric or Turso Sync only if P19 exposes a concrete limit. | Preserve authorization and the same behavior on other adapters. Record transfer, latency, operational burden and an exit path. Skip when the existing protocol meets the need. |
| P21 | Qualify multi-device recovery and decide Cloud eligibility separately. | Verify concurrent edits, retries, deletes, expiry, role loss, project switches, impersonation, lost devices and rollback across supported browsers and hosts. Record unsupported pairings explicitly. |

## First pilot and stop conditions

1. Use isolated fixtures and a bounded catalog with two projects, two accounts and two devices. Select a Saved View, allowed columns, languages, filters, maximum rows, bytes and age. Exclude credentials, private form data and unrestricted joins. Default unconfigured views to online access.
2. Fetch the permitted subset through the server. Save the current approved translations with stable record IDs and a revision for the selected scope. Keep live online reads intact. If a source has no reliable change feed, refresh the bounded snapshot atomically.
3. Disconnect and restart. Verify EN/AR search, layout direction, last-refresh time, offline limitations and exact row and column scope. Distinguish the saved subset count from a live total.
4. Change a source record, update an approval, remove a row from the filter, delete another and revoke access. Reconnect under each identity. Check refresh, removal, denial and recovery without stale cross-project data. Fail closed on permission loss. Exercise low storage, interrupted writes, retries and rollback.
5. Compare with the pinned M4 browser and M5 online baselines on the same revision and devices. Report cold and warm times, bytes, memory, sync round trips and errors separately. No additional offline runtime on ordinary public entry. Stop on any isolation breach, lost edit, false success or unexplained regression. If gains flatten, retain the simpler path and record the decision.

[Cleanup phases 9–12](framework-cleanup-and-optimization.md#how-the-plans-fit-together) retain CI, dependency, integration and evidence ownership. Record pilot scope, fixture, commit, checks and exclusions in the audit before expanding support.
