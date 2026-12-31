# Frontbase website operations

The website is a project named **Frontbase Website** in the platform workspace. Its production publishing destination is the registered Cloudflare engine **frontbase-site**. The project holds the drafts. The Worker serves only deployed page snapshots. Customer sites on frontbase.app continue to use the [community gateway](../community-sites/README.md).

## Work on a page

1. Sign in to [Cloud](https://app.frontbase.dev/admin) as a master administrator or owner of the platform workspace. Select **Frontbase Website** in the project picker. Use another tab for other projects.
2. Choose **Pages**. Alternatively, open **Infrastructure → Edge Compute**, find **frontbase-site** with the production badge and choose **Manage pages**. Check the host before publishing.
3. Open **Homepage** or another document in Builder. Save the draft. Verify the content, links, heading and SEO metadata. Saving alone keeps the deployed snapshot intact.
4. Use **Publish** for the designated engine. Check the result signed out at the public URL. Use **View site** to open the project domain. Review the deployment badge in Pages. To roll back page content, restore a known layout from page history into a draft, check its route and metadata, then publish it. Withdrawing a page makes its URL unavailable. Withdraw it from every destination before taking it private or deleting it.
5. Return to **Platform workspace** to leave the website. Switching projects reloads the dashboard.

## Scope and build

The homepage, pricing, privacy and terms use native components. The other eleven documents retain their original Builder layouts. The theme, the interactive example inside its frame, static resources and fixed redirect destinations are release assets. The sitemap reads published paths. This site has no public editor, live form backend or project-level UI event rules. Keep private logic and secrets out of layouts.

Run `node examples/marketing/build.mjs` from the repository after the workspace build. The output is `examples/marketing/dist/worker.mjs`. Keep the existing website assets binding. The deployed renderer reads the project projection from D1 through `DB` and the verified `FRONTBASE_SITE_IDENTITY`. Use the [operator procedure](../project-engine/README.md) for initial adoption. Do not reimport the seed on routine deployments. The earlier management example and its schema are historical and excluded from the active entrypoint.

## Recovery

Keep a record of the active console and site versions before every release. Test a version preview first, including the interactive example, industry page script, sitemap, www redirect, anonymous denials and Cloud login. Roll back a faulty Worker by deploying its recorded prior version to 100% after checking the current pin. Restore the old console together with the old site if the publish contract changes. For the original transition only, reattach the exact route `app.frontbase.dev/api/platform-site/*` to the old site only if reverting both components and the route is vacant. Leave `www.frontbase.dev/*` and the custom domain alone. Keep project rows, previous release history and original layouts intact. Reconcile any publications made after the transition before restoring traffic to a prior renderer.

See [release evidence](../../docs/evidence/project-engine-publishing.md) for version pins and limits.
