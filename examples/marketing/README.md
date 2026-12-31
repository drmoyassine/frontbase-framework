# Frontbase website operations

This is the platform site at [frontbase.dev](https://frontbase.dev). Ordinary customer sites use the [community gateway](../community-sites/README.md). A self-hosted install has no dependency on this Worker.

## Editing

1. Sign in to [Infrastructure](https://app.frontbase.dev/admin/edge?tab=compute) with the platform account in the root workspace. Open **Edge Compute**. The website appears above the other engines. Refresh status to see the live Worker version and homepage revision.
2. Select **Create private Builder draft** once. After that use **Edit in Builder**. The page lives in the root workspace under the reserved slug `frontbase-marketing-home`. Keep its slug and visibility unchanged. This is an explicit action, never a side effect of opening Infrastructure.
3. Edit the heading and introduction, followed by the feature headings and text. The first two blocks must be Heading and Text. The template supports up to 32 blocks with up to 100 characters per heading and 680 per paragraph. Text is escaped. Navigation, the interactive example, fixed page structure, pricing and legal copy remain code-managed. New component types require a renderer and tests.
4. Save. Use **Publish** in Builder or **Review and publish** in Infrastructure. Check the sandboxed preview, then explicitly publish. Reloading a changed draft or a stale release requires a new review. Check the public page signed out.
5. In Infrastructure, **Release history** restores a previous public revision as a new revision. Revision zero is the bundled copy. **Switch to previous site** delegates the homepage to the preserved original handler. Neither changes the private draft. Preview and publish again to switch back.

## Boundaries

- Only the fixed console host may call `/api/platform-site/*`. The Worker forwards the one session cookie through its Cloud service binding and rechecks the signed-in user's own role and tenant on every action. Only master administrators and owners in `_root` are eligible. An owner of a customer workspace cannot manage the main site. Project overrides and cross-origin writes are refused.
- The Worker reads its private draft via the authenticated Pages API. Only reviewed plain text becomes public. D1 keeps immutable release records, with an atomic compare-and-insert against the last revision. The Worker does not expose arbitrary database access, Cloudflare credentials or script uploads.
- This manages the live website, serving mode and release history. Worker binary deployments, secrets, DNS and bindings remain separately controlled infrastructure operations.

## Reproduce and reverse

Run `node --test examples/marketing/managed.test.mjs` using Node with node:sqlite. Test the Cloud console build and the Cloud Playwright journey before production.

`legacy.mjs` is an operator build input. Supply the unmodified entry point of the original frontbase-site Worker from the archived release, never the wrapper from a later deployment. Keep this private source out of Git. Stage the four modules as ES modules using `worker.mjs` as the main module. Preserve the original compatibility date, D1 DB, assets and secret bindings. Add the CLOUD service binding to the existing platform console and the SITE_VERSION version metadata binding. Apply only [schema.sql](schema.sql) to the marketing database. This adds a single independent table. Preserve the Cloud backend code and settings when upgrading console assets.

Test the version preview without traffic first. Check public navigation, the interactive sample, the legacy enterprise page and admin path, plus the rollback version. Compare deployment settings and bindings against the pin. Publish the verified version. Keep the custom domain. The two additional routes are `www.frontbase.dev/*` and `app.frontbase.dev/api/platform-site/*`. Leave all wildcard, customer, OAuth and consumer routes unchanged.

For a code-level rollback, verify active version IDs first. Restore the previous Cloud console version, remove only the two new route IDs if they still match the recorded patterns and service, then restore the prior frontbase-site Worker version. Keep the release table and private drafts. Recheck the old homepage, /enterprise, console login, customer page serving, and signup. The operator's release record holds version IDs and route receipts.
