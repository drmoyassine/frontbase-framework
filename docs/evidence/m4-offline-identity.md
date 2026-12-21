# M4 item 9 · Offline identity and recovery

2026-12-20 · [Roadmap](../history/plans/framework-architecture-performance.md#m4-item-9) · [Mixed-layout setup](m4-preview-recovery.md) · [Eight primary trials](m4-offline-identity.csv)

**Hold promotion.** On local build `8dbae72e` (documentation through `1d1d37a6`), an existing session applied a queued edit after the fixture user's stored role changed to viewer. The saved content changed in both English and Arabic. Reopening the same role with a fresh session correctly prevented replay. No production data, DNS, deployment or billing changes.

## Results

| Condition at reconnect | EN | AR | Server and browser observations |
| --- | --- | --- | --- |
| Different administrator, same workspace | Write blocked | Write blocked | Original server draft unchanged. Prior tab still displayed the unsynced heading. |
| Same user ID, different self-hosted workspace | Write blocked | Write blocked | Independent local engines with different tenants, same URL origin and page ID. Both page copies stayed unchanged. Prior tab still displayed the heading. |
| Same user, fresh viewer session | Write blocked | Write blocked | No page update. Sync paused, but the old canvas and Save control remained visible. |
| Same user, stored viewer role, original session still open | **Failed** | **Failed** | In both 12-second observations the session still reported master, one page PUT returned 200 and the queued edit appeared in storage before access was restored. |

The last two tests used the account store in an ephemeral SQLite fixture. The viewer role was set directly in the fixture. The console's [role-management endpoint](../../packages/backend/src/routes/users.ts) offers a narrower role list. This tests the behavior of an already-issued session when authority changes. It does not measure the prevalence of this state in a hosted deployment.

**Recovery after access returned.** In all six blocked primary trials the draft marker was absent from outgoing API bodies during the identity mismatch. The Builder breadcrumb covered the sync control at its center on the 1500 × 950 desktop fixture. Keyboard navigation opened the dialog. After the original authorized login, Retry sync produced no observed request in 3.5 seconds. Earlier repeat trials also saw inconsistent retry behavior. Reopening Pages under that login re-prepared the workspace. All six then issued exactly one successful PUT, matched the complete expected layout and reloaded with the original direction and filtered results. Retain the draft until the user is back in the correct authorized workspace.

**Fresh canvas check.** In four additional runs, opening Builder under the new account or workspace showed that identity’s server content, with no previous offline marker or page write. Restoring the original authorized login and reopening recovered each exact draft once. The initial second-engine fixture could answer the API but lacked Console assets. It timed out on navigation. The completed workspace checks used the same built Console assets on both local engines.

## Same-tenant Cloud project boundary

[The app](../../packages/console/src/App.tsx) only mounts automatic offline preparation, draft sync and offline unlock for self-hosted sessions. Cloud does not expose this browser recovery path. The self-hosted workspace swap above is a separate test from the Cloud project API.

Using a local Cloud-mode API, a signed-in owner, one tenant and two projects, exercised English and Arabic fixture pages and both directions of scope mismatch. Ordinary selection returned only the selected project's page. The workspace API issued distinct scopes, rejected each mismatched scope with 409 and returned no private workspace fields. A default-project draft guard returned 403 on secondary-project reads and writes. Both stored layouts remained unchanged. The default scope resumed with 200. These results establish isolation for the checked API calls. They do not establish supported offline editing in a secondary Cloud project.

## Likely causes and repair order

1. **Current authority.** [UserStore](../../packages/backend/src/db/users.ts) updates the role separately from session generation. The [session response](../../packages/backend/src/api/routes/auth.ts) and [guarded page routes](../../packages/backend/src/api/routes/pages.ts) rely on the resolved principal. The browser's [replay check](../../packages/console/src/lib/offline-builder/drafts.ts) trusted an obsolete role. Require current membership and permission before accepting a draft, invalidate affected sessions on role changes and removal, and cover revocation during replay. Require zero writes and unchanged server state without waiting for a fresh login. Add this case to the regression suite.
2. **Visible state.** When the current workspace fails identity or permission checks, clear the stale canvas, inspector and history from view and lock authoring controls. Preserve the rightful owner's encrypted recovery data. Verify account, workspace, role and impersonation changes in the original tab and after reopening.
3. **Recovery.** [Offline storage](../../packages/frontagent/src/offline/client.ts) can forget a denied workspace pointer. [Retry](../../packages/console/src/lib/offline-builder/BuilderDraftSync.tsx) can exit early without a prepared workspace. Recheck authority and re-prepare the original workspace before retrying. Keep the draft protected and provide a clear action when reauthentication is required. Keep the control clear of the [breadcrumb](../../packages/console/src/components/builder/ComponentBreadcrumb.tsx) for keyboard, touch and pointer input. Require one conditional write, correct revision and locale, no duplicates and conflict review without a reload.
4. Preserve Cloud project isolation and the current product boundary. Reassess project-specific offline storage and draft identity before any Cloud enablement. Resume performance work only after the above gates pass.

## Evidence scope

Local Chrome used the built community Console, local service worker, mixed Form, 12 program cards and 12 Saved View rows with one excluded control. Each run used fresh synthetic data, a disconnected Builder tab and a second loopback tab sharing the current login. Checks observed browser language, computed direction, visible draft markers, API transfers and stored layouts. The first three conditions used a 3.2-second initial observation after the sync indication, followed by restoration and a separate retry window. The final condition held the stored role at viewer through the longer observation. The CSV records these primary observations only. Blank columns were outside that trial.

43 Console tests across four files passed. The local backend offline Builder, offline sync and Cloud projects suites passed. The existing backend test switches the supplied principal directly. That explains why it can pass while a retained session still reports a previous role. Used the prior checked and built implementation and compared changed source files with the pinned test tree. This verification changed documentation only. No additional workspace build, hosted database tests, production probes or external submissions.
