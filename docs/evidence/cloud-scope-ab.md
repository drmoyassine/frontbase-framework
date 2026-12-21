# Cloud tenancy and projects

[PR #58](https://github.com/drmoyassine/frontbase-framework/pull/58) merged the agreed A/B scope after [staging verification](#ab3-hosted-verification). Local development started from `cec1dad3`. The [original inventory](full-api-inventory.md) records the pre-implementation baseline. [PR 57](https://github.com/drmoyassine/frontbase-framework/pull/57) repaired cloud invitations and disconnected unfinished UI. Keep the designs at 539a6f1b for recovery.

## A · Workspace administration

Cloud owners and administrators can change the display name and workspace time zone at **Settings → Workspace & Projects**. The profile API also accepts a locale. Only the master-admin routes manage plan and status. The tenant directory counts the default and active secondary projects, sums their pages and workflows, and reports the first owner's last successful sign-in if retained in the authentication audit. Unknown application-user counts are shown as unavailable. External application-user directories are not queried.

**Open decision, 2026-12-13.** Joining a second workspace with an existing identity is undecided. Existing-account invitations remain refused. No cross-tenant identity linking, account switching or password migration. Existing workspace suspension remains in place. Do not expose permanent tenant deletion until the export, retention and recovery policy is agreed.

## B · Projects and permissions

The management surface covers listing, creating, renaming, editing descriptions via API, and archiving projects. Managers can assign or remove workspace members and select default or additional projects on a new editor/viewer invitation. Owners and workspace administrators have implicit access. Project assignments grant no platform administrator privileges. Cloud plan limits apply at creation. A PostgreSQL transaction lock and SQLite conditional write protect the last slot.

Migration 32 adds projects, member roles, resource grants and workspace preferences. Existing tenants keep their site data in its original partition. A default project is backfilled during upgrade and initialized on demand for later tenants. Secondary drafts use a server-computed partition. Project selection is per browser tab. A project archived through DELETE is hidden from active lists, loses request access and no longer consumes a plan slot. Its data is retained. The default cannot be archived. No automatic purging or restore UI.

Database connection reads for a secondary draft resolve the first assigned datasource in creation order. Sources referencing provider credentials also require the corresponding connected-account grant. Credentials stay with the workspace. These checks cover the database API, not every external integration. The platform's billing and workspace administration remain workspace-level. In A/B.2 a secondary project gets its own connected-account and resource records.

**Open decision, 2026-12-13.** The current tenant URL continues serving the default site. Secondary projects cannot publish to that URL. Additional project hostnames, URL routing and deployment targets are undecided. A/B.3 verified this refusal on Cloudflare staging.

## A/B.2 · Project isolation

[Scope resolution](../../packages/backend/src/db/cloud-projects.ts) starts with the verified session tenant. A missing project header means the default project and still requires access. Unknown, archived and foreign selections fail closed. [Protected routes](../../packages/backend/src/api/routes/cloud-projects.ts) use the resolved partition by default. Identity, projects, membership, billing, plans and platform administration retain their workspace context. The tab selection also reaches same-origin native fetch and the [builder canvas](../../examples/cf-full/src/worker.ts).

| Surface | Applied boundary | Local verification and remaining limits |
| --- | --- | --- |
| Storage | Project-owned bucket and file metadata plus a namespaced provider factory. Cloud cannot fall back to an unscoped singleton. | Two R2 fixture objects at the same path returned distinct contents via signed links. Issued links remain bearer capabilities until expiry. Third-party bucket policies still need live verification. |
| Edge resources | Engine and provider records belong to the selected partition. An administrator can separately share default-project inventory with a secondary project. | Shared inventory exposes ID, name and type only. It does not authorize configuration changes, secret access, deployment or execution. Grant, revoke and cross-project delete refusal tested. |
| Automation | Workflow drafts, versions, executions and exports use the project partition. Queue and inbound email consumers check secondary-project status. | Tested two workflows with the same name, mismatched queue delivery, successful execution, archive before delivery and CSV isolation. Jobs already running are not forcibly cancelled. No scheduler UI was added. |
| Agents | Project settings, MCP and skill stores follow the selected namespace. Public Cloud visitor profiles resolve from the host's default site. | Tested distinct settings and the same visitor ID in two sites and one draft. A foreign tenant query and a draft header were refused. Agent loop and inference packages are unchanged. |
| Imports and exports | Template and sync routes use project stores. Workflow CSV export now handles jobs without interactive authoring details. | Tested WordPress import status and foreign datasource rejection, template access denial and separate CSV output. Whole-project portability and encrypted engine transfer remain unavailable. |
| Data and builder | Authenticated data reads and canvas loads use the selected scope. Anonymous data calls require a host site and cannot select drafts. | Checked attempts to read another project's datasource. Published-site routing remains unchanged. |

The [extended tests](../../packages/backend/test/cloud-projects.mjs) passed against SQLite and a disposable loopback PostgreSQL 17 cluster. The 175-operation tenant matrix passed across 38 tables. The [console tests](../../packages/console/src/lib/cloudProject.test.ts) cover request headers, including exclusion of third-party destinations. The same 334-operation community report hash and two-tenant upgrade proof held after A/B.2.

The default workspace build stages the self-hosted console. The initial Cloud smoke run therefore missed all three Cloud shell checks. After `pnpm console:build -- --cloud` and the example rebuild, all 27 checks passed. The [two-customer browser journey](../../examples/cf-full/e2e/cloud/journey.spec.ts) passed in Chromium, including draft canvas ownership, workflow isolation, private visitor-profile drafts, continued publication on the original site and refusal on a secondary project. This local run preceded the hosted checks in A/B.3. The five focused console suites passed 21 tests. The check environment used Node 26.7.0. The example declares Node 22.x. The [backend mutation suite](../../packages/backend/test/mutation.mjs) caught all 24 injected failures. After source restoration the recursive workspace checks, SQLite project suite and whitespace checks passed again. The workspace build succeeded, followed by a focused rebuild of the backend and both consoles and host artifacts for the final visitor and shared-inventory changes.

## Verification

- [Cloud API tests](../../packages/backend/test/cloud-projects.mjs) exercise signed roles across tenants, plan contention, metadata, membership, grants, database resolution and revocation, restricted invitation acceptance, archive and data partitioning. Run with `node packages/backend/test/full-edition.mjs` after building.
- [Browser journey](../../examples/cf-full/e2e/cloud/journey.spec.ts) checks workspace edits, draft creation, two simultaneous tabs, reload, publication refusal, tenant isolation, team invitations, billing and recovery. Identity and payment providers are simulated.
- [Upgrade proof](../../packages/backend/test/release-050.mjs) checks the original v31 schema fingerprint, every v32 addition, unchanged legacy tables, two default project rows and fresh/upgrade convergence. The reference file is unchanged.
- 33 of 55 full-only operations have positive tests. The remaining 22 are below. The generated SDK and OpenAPI specifications remain unchanged.

Local results on 2026-12-13

- Workspace checks and build passed. Console tests passed across 10 files (92 tests). Cloud smoke passed 27 checks and the final two-customer Chrome journey passed in 16.2 seconds.
- The project and resource tests passed on SQLite and a disposable PostgreSQL 17.6 cluster. Membership tests use synthetic credentials. All temporary test clusters were stopped and removed.
- Community conformance including diagnostics and effects matched the preceding report byte for byte (SHA-256 `75b757b76ebe90beae0a86f750a9eeecc0ea68c9f7c520e4a91b6d8c96ae1f33`). The 0.5.0 contract and migration proof passed, including the 15 render comparisons.
- These local results precede the separate staging and GitHub CI results below. Live provider coverage remains limited.

## A/B.3 hosted verification

Completed on 2026-12-13. [PR #58](https://github.com/drmoyassine/frontbase-framework/pull/58) tested `4bd7134a0b784c8d2b6a2e9ac426f29409f49b20` and merged it as `b4a9077dab6538da0cc57453345c8a9d7baacf54`. Both had Git tree `3a80244afbed5beecebdd9a6624286818a935cef`. All 13 PR checks passed.

- Docker with SQLite, Cloudflare with a dedicated PostgreSQL schema over Hyperdrive and a protected Vercel preview with libSQL each passed 13 initial checks and seven fresh-session checks. Coverage included setup closure, authentication, absence of Cloud controls, project headers, agent settings, automation, build hashes, dashboard, builder save, publication and visitor input. Docker also restarted.
- A separate Cloudflare Worker tested multitenancy against another PostgreSQL schema. Checks covered two tenants, plan limits, drafts, canvas access, workflow and agent isolation, secondary publication refusal, archiving, invitations, viewer restrictions, resource grants, revocation and two tabs across reload. Identity and billing providers were simulated.
- The Docker backend suite passed 33 full-only operations. The community report matched the prior hash. The 334 probes, 389 contracts, two-tenant upgrade and 15 migrated renders passed.
- One invitation returned HTTP 500 before a successful retry and three more create/revoke cycles. One selector timeout was followed by two successful Chrome runs. The root causes remain unknown. The [cleanup checklist](../history/plans/framework-cleanup-and-optimization.md) tracks these observations and further live provider tests under Phase 11.

These results apply to the recorded staging revision. A/B.3 did not include a production rollout or npm publication.

## Hold until active development consolidates

| Work | Reuse and decisions before resuming |
| --- | --- |
| C · Platform FrontAgent administration (6 operations) | Compare the disconnected WorkspaceProfileEditor and Admin → Plans LLM tab with active agent profiles, revisions, MCP, skills, tools and channels. Agree platform defaults, permitted overrides and workspace/support behavior before wiring provider and profile APIs. |
| D · Credits and analytics (5) | Preserve tenant usage cards, master analytics and credit drawers in history. Reconcile the existing unlimited credit response with harness accounting. Decide who pays for browser, customer-hosted, BYO, hybrid and background runs. Test idempotent grants, consumption, resets and reporting before enforcement. |
| E · Managed infrastructure (8) | Recover catalog, grant, revoke and tenant features around existing plan billing. Verify Stripe entitlement changes, provisioning, retries, cancellation and data retention for edge DB, cache, queue, storage, vector and domains before enabling checkout. |
| F · Vector search and ingestion (2) | Compare DataTable VectorSearchInput and vector search/upsert contracts with existing RAG bucket index/search and provider adapters. Test row and document isolation separately and coordinate with FrontAgent knowledge work. |
| G · Alternate signup slug check (1) | Compare the tenant and authentication response and error contracts. Keep both definitions until SDK consumer compatibility is proven. |

The five groups account for 22 operations in the full-only contract inventory. Existing SDK definitions and agent packages are unchanged.
