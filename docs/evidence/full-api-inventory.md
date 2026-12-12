# Full-only API review after Phase 8

Reviewed on 2026-12-13 at [539a6f1b](https://github.com/drmoyassine/frontbase-framework/commit/539a6f1b71cec2f8e7023937df4267e254d7afa2). The [Phase 8 test](../../packages/backend/test/full-edition.mjs) compares the two OpenAPI documents and probes the cloud-mode backend. Of 55 additional operations, 16 have successful assertions. Each of the other 39 lacks a matching registered handler and returns the router's exact 404.

## Recommended disposition

| Count | Finding | Action |
| ---: | --- | --- |
| 3 | Cloud Team depends on an absent invitation API | Repair the connected flow and test it under real roles. |
| 19 | Deferred platform agent controls and add-on services | Remove unavailable controls from navigation or gate them on actual capabilities. Keep normal plans, checkout and per-workspace agent settings. |
| 1 | Signup uses a different, implemented slug check | Candidate for deprecation after SDK consumer review. |
| 16 | Project management, tenant editing and vector operations with incomplete or unconfirmed consumers | Decide scope and access rules before implementing or retiring them. |

This review changes no API or generated client. The [generator](../../packages/console/openapi-ts.config.ts) takes the full specification as input. All 39 operations generate client methods. Absence of an internal caller cannot establish that external consumers do not exist.

## Reproduced console issues

A disposable Chrome profile loaded the cloud Vite build against an in-memory SQLite backend. A local Playwright harness intercepted browser requests, served the compiled assets and forwarded API requests to the real application with cookie sessions. No hosted provider, customer data or deployment was involved. The harness was temporary. The following are manual reproduction steps for the existing cloud test environment.

1. Log in as a tenant owner. Open **Settings → Team**. The plan request returned 200, listing invitations returned router 404, and the panel showed the owner a message reserving invitations for owners and admins. Creation and revocation were blocked in the UI. The full-edition test separately confirmed their routes are absent.
2. Open **Settings → Plan & Usage**. The page raised `useState is not defined` before the add-on request. [PlanUsageSection](../../packages/console/src/components/dashboard/settings/shared/PlanUsageSection.tsx#L29) calls an unimported hook. Treat the potential add-on 404 as a separate issue.
3. Sign in as a master admin in a clean profile. Login and session restoration returned `is_master: true`. The admin links were absent and both [protected admin routes](../../packages/console/src/App.tsx#L228) redirected to the dashboard. Admin widget callers below are source evidence only.

Investigate session propagation first. [FrameworkAuthClient](../../packages/console/src/lib/auth/FrameworkAuthClient.ts#L318) broadcasts a session to [useAuth](../../packages/console/src/lib/auth/useAuth.ts#L86). [AdminRoute](../../packages/console/src/routes/adminRoutes.tsx), [the shell](../../packages/console/src/modules/dbsync/components/Layout.tsx#L37) and [Team](../../packages/console/src/components/dashboard/settings/shared/TenantTeamPanel.tsx#L27) read the Zustand store. Verify that these consumers see the same server-verified identity after login, reload, sign-out and account changes. Keep all backend permission checks intact.

## Operation inventory

Each row below is one method and path in [the full specification](../../packages/backend/contracts/openapi.full.json). The group counts are disjoint.

### Cloud team invitations · 3

The [Team panel](../../packages/console/src/components/dashboard/SettingsPanel.tsx#L91) mounts in cloud mode. Its [service](../../packages/console/src/services/tenantTeamApi.ts) expects pending invitations, invite links, project grants and revocation. The existing [settings invitation handler](../../packages/backend/src/api/routes/settings.ts#L236) creates a record and returns a message. It cannot directly satisfy that contract. Reuse storage, acceptance and the [plan cap tests](../../packages/backend/test/cloud-plan-gates.mjs#L143). Test tenant isolation, roles, pending plus occupied seats, concurrency, expiry, single use and revocation. Never silently discard requested project restrictions.

- `GET /api/tenants/me/invites`
- `POST /api/tenants/me/invites`
- `DELETE /api/tenants/me/invites/{invite_id}`

### Platform agent administration · 11

The [scope decision](../history/DECISIONS.md#L1499) defers these controls. It calls them stubs, but this build has no registered handlers. [TenantsDirectory](../../packages/console/src/modules/admin/pages/TenantsDirectory.tsx#L902), [PlansManager](../../packages/console/src/modules/admin/pages/PlansManager.tsx#L54) and [WorkspaceProfileEditor](../../packages/console/src/modules/admin/components/WorkspaceProfileEditor.tsx#L321) reference these services. The config PUT has a wrapper with no confirmed UI invocation. [Workspace settings and unlimited credits](../../packages/backend/src/api/routes/agent.ts#L283) do not implement platform-wide policies, metering or quotas.

- `GET /api/admin/agents/analytics`
- `GET /api/admin/agents/config`
- `PUT /api/admin/agents/config`
- `GET /api/admin/agents/profiles`
- `PUT /api/admin/agents/profiles/{use_type}`
- `GET /api/admin/agents/providers`
- `POST /api/admin/agents/providers/{provider_id}/set-default`
- `GET /api/admin/agents/quota/balances`
- `POST /api/admin/agents/quota/reset-daily`
- `POST /api/admin/agents/quota/{tenant_id}/grant`
- `POST /api/admin/agents/quota/{tenant_id}/reset-daily`

### Managed add-ons and provisioning · 8

The [cloud launch scope](../CLOUD-LAUNCH.md#L37) identifies the unused add-on UI. [Checkout](../../packages/backend/src/api/routes/billing.ts#L206) explicitly refuses paid add-ons. The provisioning contract requires the matching add-on. [Plan management](../../packages/console/src/modules/admin/pages/PlansManager.tsx#L515), [tenant management](../../packages/console/src/modules/admin/pages/TenantsDirectory.tsx#L1169) and [plan usage](../../packages/console/src/components/dashboard/settings/shared/PlanUsageSection.tsx#L39) contain callers. The billing sync and provisioning methods have no confirmed application caller. Keep add-on failures separate from supported plan and billing operations.

- `GET /api/admin/addons`
- `PUT /api/admin/addons/{addon_id}`
- `POST /api/admin/billing/sync-addons`
- `POST /api/admin/managed/provision`
- `GET /api/admin/tenant-addons`
- `POST /api/admin/tenant-addons`
- `DELETE /api/admin/tenant-addons/{addon_id}`
- `GET /api/tenants/me/addons`

### Superseded signup path · 1

[Signup](../../packages/console/src/pages/auth/SignupPage.tsx#L68) calls the implemented [authentication slug check](../../packages/backend/src/api/routes/auth.ts#L299). No application caller was found for the tenant-scoped spelling. Check request and response compatibility before deprecation or an alias.

- `GET /api/tenants/check-slug/{slug}`

### Project scope · 12

[The service](../../packages/console/src/services/projectsApi.ts) wraps all twelve operations. [DashboardHeader](../../packages/console/src/components/dashboard/DashboardHeader.tsx#L65) can load projects through [the store](../../packages/console/src/stores/useActiveProject.ts), but [the active app](../../packages/console/src/App.tsx#L207) mounts the unified shell. Member and datasource cards require an [active project](../../packages/console/src/components/dashboard/settings/shared/TenantTeamPanel.tsx#L190). No project list request occurred during the tested journeys. Metadata updates, deletion and connected-account grants have no confirmed live UI callers. The distinct singular project settings endpoint worked in the test.

A [project limit](../../packages/backend/src/api/routes/admin-plans.ts#L24) and a client-selected project ID do not establish access rights. Require server-side membership, tenant checks, resource scoping and negative tests before activating these workflows.

- `GET /api/projects`
- `POST /api/projects`
- `DELETE /api/projects/{project_id}`
- `PATCH /api/projects/{project_id}`
- `POST /api/projects/{project_id}/connected-accounts`
- `DELETE /api/projects/{project_id}/connected-accounts/{account_id}`
- `GET /api/projects/{project_id}/datasources`
- `POST /api/projects/{project_id}/datasources`
- `DELETE /api/projects/{project_id}/datasources/{datasource_id}`
- `GET /api/projects/{project_id}/members`
- `POST /api/projects/{project_id}/members`
- `DELETE /api/projects/{project_id}/members/{user_id}`

### Tenant details · 2

Both operations have generated methods. No console service caller was found. Current session and plan reads cover some display needs. They do not provide general tenant editing. Decide whether editable tenant settings belong in scope.

- `GET /api/tenants/me`
- `PUT /api/tenants/me`

### Vector data operations · 2

[VectorSearchInput](../../packages/console/src/components/dashboard/DataTable/VectorSearchInput.tsx#L53) contains a direct search request. No mounted consumer of that component or application call to upsert was found. Neither URL appeared in the tested console bundles. Vector resource management does not establish a search or ingestion API. Require a supported embedding model, datasource authorization and tenant isolation before enabling either.

- `POST /api/vector/search`
- `POST /api/vector/upsert`

## Verification and next work

Run `node packages/backend/test/full-edition.mjs` and `node packages/backend/test/cloud-plan-gates.mjs` after a workspace build. Both passed. Compare the printed unregistered method/path pairs with the rows above after any route change. When implementing a handler, replace the corresponding absence expectation with a positive scenario and the relevant negative controls. Preserve [the historical comparison](independence-phase8.md).

Recommended sequence for a separate implementation PR

1. Fix the Plan & Usage render error and session propagation. Test owner, member, master, sign-out, refresh and role changes in the cloud browser suite.
2. Handle unavailable add-ons and platform agent controls explicitly. Keep the existing tenant and billing journeys green.
3. Implement the Team invitation lifecycle or disable the unavailable actions until supported. Resolve project-restricted invites before promising that option.
4. Review external client compatibility and confirm project, tenant details and vector scope before changing the full contract.
