# Dedicated project publishing

This is an operator-assisted path for a Cloud project with a dedicated Cloudflare Worker and D1 binding. It does not provision a domain, copy credentials or replace self-hosted publishing. Ordinary project members never control the destination through request data.

## Adoption checklist

1. Verify the signed-in operator and the provider account. Read the Worker custom domain, active deployments, pinned version and D1 inventory. Call `discover(target, {domain, deployments, version, databaseId})` from [adopt.mjs](adopt.mjs) with the matching custom domain, the deployments array (newest first), the version response and independently verified DB ID. Stop on split traffic or any mismatch. Preserve previous version IDs and asset bindings.
2. Use the authorized workspace's non-default project and a new engine ID. Set a unique host, Worker, binding and environment. Register an active Cloudflare engine in the same project namespace as the page records. Example operator manifest value for `FRONTBASE_PROJECT_TARGETS` (JSON text on the Cloud Worker only)

```json
[{
  "tenant":"example",
  "project":"33deba62-9fe4-4386-8625-d75c02d78f16",
  "engine":"54b72c01-53c4-4b27-9ea9-0c26fe65ec47",
  "worker":"example-site",
  "environment":"production",
  "host":"site.example",
  "binding":"FB_PUBLISH_EXAMPLE",
  "reservedPaths":["/robots.txt","/sitemap.xml"]
}]
```

3. Inventory **public, published snapshots** only. Where a legacy store has drafts alongside published versions, compare hashes with the last verified publication first. Never promote current drafts based on a flag alone. Supply verified native rows and explicitly reviewed native conversions to `adopt(rows, target, conversions)`. This returns the project namespace and stable IDs, paths, layouts and hashes. Only approved native conversions can replace a matching source slug. Confirm that there is exactly one homepage. HTML requires conversion and a rendered comparison.
4. Stage [schema.sql](schema.sql) additively in a dedicated database. An empty destination receives exactly one `fb_project_target` row with singleton 1, engine, host, scope, environment and worker. Check all fields before reuse. Bind this database as the named publishing binding on Cloud and as DB on the website. Set the website's `FRONTBASE_SITE_IDENTITY` to the JSON object containing only engine, host, environment and worker. Avoid default routes to another project.
5. Recheck the source, deployment pins and scope. Within a Cloud database transaction, insert only the authorized project's registry entry and proposed private working copies with matching initial versions. The project scope is the server-computed project namespace. The Cloud copy is marked eligible for a public snapshot but never published through the local default engine. Insert only reviewed snapshots into `fb_public_pages` before traffic. Compare IDs, hashes, complete documents and routes in both stores. Stop on collisions or conflicting changes. D1 and Cloud Postgres have separate transactions. Keep traffic on the prior version until both inventories match.
6. Test preview rendering and access, then promote the verified console and site in order. The server checks project access, engine registration and binding configuration. A conditional D1 statement verifies destination identity and prevents route theft. Deployment badges use the actual destination. D1 triggers keep the release history even after withdrawal. If a network failure interrupts a publish, inspect the destination history and Cloud version before retrying. Neither host grants browser access to the underlying database.

## Verification

Run `node examples/project-engine/qualification.mjs` and, after a backend build, `node packages/backend/test/project-publishing.mjs` and `node examples/project-engine/d1.test.mjs`. Exercise an owner save and publish on an isolated test host. Check a second project with the same slug, a different tenant with the same project ID, unknown targets, withdrawal and rollback. Keep route ownership, engine code upgrades, credentials and binding changes under operator control. This adapter only supports standalone public layouts. Site-wide atomic releases, shared live data, files and arbitrary provider imports need separate adapters and qualification.