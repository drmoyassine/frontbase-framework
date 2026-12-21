# M4 item 9 · Offline authorization and recovery repairs

2026-12-20 · Implementation `72a0e663` on `codex/framework-cleanup-plan` · [Original failures](m4-offline-identity.md) · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9)

## What changed

- [UserStore](../../packages/backend/src/db/users.ts) advances the tenant-scoped session generation on a role change or removal, including removal followed by reuse of the ID. The full [host](../../examples/cf-full/src/worker.ts) reads current membership, role and generation in one query before accepting a session. [Versioned API sessions](../../packages/backend/src/api/app.ts) and the native console resolver also check membership. Injected unversioned identities retain their external authority model. Runners with batches or transactions apply both changes atomically. Statement-only adapters invalidate first. A failed second statement there may require a new login.
- [Builder](../../packages/console/src/lib/offline-builder/BuilderDraftSync.tsx) checks the original identity on reconnect, focus and relevant storage events. A cross-tab identity hint can lock the tab. Only a matching server response can unlock it. The [protected route](../../packages/console/src/components/auth/ProtectedRoute.tsx) hides and disables the editor while access is being checked. Recovery uses the existing sign-in dialog. The sync control sits above the breadcrumb. The draft guard, conditional revision and conflict checks remain in force.
- During the first repair attempt, the account check passed after reauthentication but the old browser sync lock and workspace enrollment lock were both still held across eight five-second observations. Terminating the database worker during a pending read can leave its caller waiting indefinitely. [OfflineStore](../../packages/frontagent/src/offline/store.ts) now refuses further access immediately, checks for closure before exchange and lets an active sync settle before closing the database. Retry can re-prepare a missing device reference with the original login. A definitive refusal after dispatch or an uncertain write still requires reconciliation before another attempt.

## Local verification

Used the community Console, service worker, local Node engine and SQLite fixtures in headless Chrome at 1500 × 950. Used synthetic users and an isolated origin. The editor tab lost connectivity while a second tab shared its cookie. Each layout contained a bound heading, Form, 12 Repeater cards and 12 DataTable rows. Checked both result sets and the excluded row, stored layout equality, LTR/RTL, server requests and the reloaded document. No public submissions or hosted access.

| Scenario | English | Arabic |
| --- | --- | --- |
| Different administrator in the same workspace | Locked, recovered once | Locked, recovered once |
| Same ID, other workspace, matching page ID | Locked, touch retry once | Locked, touch retry once |
| Existing cookie after stored role became viewer | 401, recovered once | 401, recovered once |
| New viewer login | Locked, recovered once | Locked, recovered once |
| Ordinary reconnect | Exact save, undo, reload | Exact save, undo, reload |
| Concurrent server edit | Conflict, zero writes | Conflict, zero writes |
| Expired session | Zero writes | Zero writes |

For each of the first eight runs, save a marked edit while disconnected, change access through the second tab or account store, then reconnect. Verify the old canvas and Save are inaccessible, including after pressing Retry with the wrong session. Require zero draft transmissions and unchanged storage until the authorized login returns. Then use Retry on the original tab and require one successful conditional PUT before any navigation. Check the restored layout and both data components again on reload. English used click and Arabic used Enter, with emulated touch for both workspace changes. A preview in an intermediate run had the expected row count before the Arabic text check passed. The final check waits for all expected labels and still tests row count and exclusion. Four initial final-run attempts stopped in the browser harness before session setup due to a touch-option variable scope error. Those cases were rerun after fixing the harness. One English expiry run exited before producing output. Its standalone rerun passed.

The role change used the account store directly. The same-tenant Cloud project test separately exercised both languages and both directions of a workspace scope mismatch (409), guarded secondary reads and writes (403), unchanged server copies and successful restoration of the original scope. Cloud browser offline editing remains disabled. A disconnected device cannot discover an out-of-band revocation until it receives a local identity signal or reconnects.

## Regression gates

- Checked all 21 implementation and test files against the disposable tree, allowing only Windows line ending differences. Frozen offline install with pnpm 10.15.1. `pnpm -r build` and `pnpm -r check` passed. A first check started before edge-core declarations existed and was repeated after dependencies built.
- 54 Console tests passed in eight files, including [cross-tab signals and Retry](../../packages/console/src/lib/offline-builder/BuilderDraftSync.test.tsx), [worker shutdown](../../packages/console/src/lib/offline-builder/workspaceLock.test.ts), the in-lock role check, session recovery, sign-out and project selection.
- [Signed session regression](../../packages/backend/test/offline-builder.mjs), offline sync, Cloud projects, administrator account and MFA, password reset, compatibility authentication, tenant isolation and FrontAgent offline replication passed. Direct role changes, no-op updates, foreign tenant updates, stale credentials, deletion and re-creation are covered. The backend tests used local SQLite. The replication test used local PGlite and SQLite.
- The compatibility behavior and diagnostic integrity gate completed with 252 conforming operations out of 334 and no violations. It separately classified 31 external limitations, 50 expected refusals and one blocked move-job fixture. Schema conformance does not establish full behavior for every operation.
- Backend mutation checks caught 24/24 deliberate faults on the rerun. The first run caught 23 and missed a multiline source anchor due to CRLF. Normalizing the disposable copy to LF and running the same harness with incremental compilation exercised the omitted guard. Primary form mutations passed 3/3 and conformance fixture mutations passed 4/4. Both reported restoration of the original source hash. The tenant matrix covered 175 operations and 39 tenant-scoped tables.

Remaining scope includes cold offline reopen without language metadata, browser-level impersonation transitions, physical devices, other browser engines and hosted adapter checks. No production changes, DNS changes, billing changes or release decision.
