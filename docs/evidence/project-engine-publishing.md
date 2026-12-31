# Project publishing qualification

31 December 2026 · Developer Preview · [Plan](../plans/project-engine-publishing.md) · [Website operations and rollback](../../examples/marketing/README.md) · [Operator procedure](../../examples/project-engine/README.md)

## What changed

| Phase | Verified result |
| --- | --- |
| P1 | Cloud resolves the project from the session and a validated project choice. The platform site requires a root master administrator or owner. The operator manifest, active engine and destination database guard publication. The console uses the project switcher and project site origin. |
| P2 | Pages and Builder use the registered production or staging engine. Save preserves the public snapshot. Targeted publish and withdrawal update a separate store. Pages reads live deployment badges. A published document must be withdrawn before trash or a change to private. |
| P3 | Matched the provider account's custom domain, production service, sole live version and D1 binding before adoption. Rechecked all twelve public legacy layouts and the empty prior marketing revision table before promotion. Discovery and initial registration require a trusted operator. |
| P4 | Added the default Platform workspace entry and the separate Frontbase Website project under the platform tenant. The new project contains one active engine, 15 distinct working copies and 15 initial page versions. Postgres checks matched all 15 layout hashes. No customer workspace or tenant was repurposed. |
| P5 | Eleven existing industry pages retain native layouts. The reviewed homepage replaces the legacy homepage and pricing, terms and privacy add three pages. New dedicated D1 tables hold destination identity, released pages and append-only history. Matched all 15 destination documents and hashes to the import proposal. No legacy layout deletion. |
| P6 | Exercised the isolated owner flow, two customers and permissions, version preview, responsive rendering, collision denial and page recovery. Details below. |
| P7 | Promoted both verified versions. Removed the special website management panel and the exact `app.frontbase.dev/api/platform-site/*` route. The ordinary Cloud authentication boundary now returns 401 for that anonymous path. Verified that every other route in the zone remained unchanged, including www. |

## Validation

- The serial workspace check and build passed. Rechecked and rebuilt the backend after the final badge, privacy and exact-write corrections. The Cloud build passed its staged asset check and 29/29 smoke checks. The tracked Vercel function was refreshed and matched the local artifact. No Vercel rollout.
- `node packages/backend/test/cloud-projects.mjs` and `node packages/backend/test/project-publishing.mjs` passed. Two projects and a second tenant using the same project ID and page slug had separate stores. Cross-project page IDs, unauthorized root access, wrong engines, default fallback, archive, stale identity and forbidden routes were denied. Production and staging remained independent.
- `node packages/backend/test/page-changes-mutation.mjs` detected 12/12 injected faults, with a clean rebuild after each and identical final source hashes. An earlier attempt stopped during a TypeScript edit. The full rerun passed.
- `node examples/project-engine/qualification.mjs` exercised metadata checks, stale identities, adoption, withdrawal and replay of the original revision into a new release. `node examples/project-engine/d1.test.mjs` passed using local workerd D1, including route conflict, trigger history and exact affected-row verification. Recovery was rehearsed on a disposable database only.
- The local Chromium customer journey passed twice with simulated identity and payment providers. The separate hosted payment test was skipped. The prior marketing and OAuth regression tests passed 5/5. An isolated master browser selected the site, opened its engine and Pages, changed the homepage in Builder, saved privately, published to its assigned database, switched back and confirmed the industry pages were absent. Service workers were disabled in this fixture. Background connection warnings did not prevent these assertions.
- The preview initially lacked a static script mapping. Fixed the path and matched the old hydration script byte for byte. The static projection returns an empty public UI event list. The updated sitemap now covers all 15 releases. All 15 preview headings matched the previous site and canonical URLs were verified. Eleven industry titles now use their existing descriptive SEO title instead of the shorter page name.
- Production matched all 15 preview response bodies byte for byte immediately after promotion. Verified one H1 per route, titles, canonical URLs, sitemap membership, www redirect with query, six navigation redirects and five closed routes. Checked the interactive example and responsive layout locally at 320, 390, 768, 1024 and 1366 pixels. Tested six pages at both 390 and 1366 pixels on the final preview and live site with no first-party request failures or browser exceptions. Third-party images and analytics were blocked during these browser checks.
- The production Cloud login and Pages shell, hashed bundle, health and signup redirect passed. Projects, pages and engine APIs returned 401 without a session. The available dashboard session had expired. A live signed-in owner walkthrough remains open. No synthetic owner or test page was created on production.

## Runtime pins

| Worker | Active at verification | Prior version |
| --- | --- | --- |
| frontbase-cloud-staging (app.frontbase.dev) | `7c45637f-27d2-49a7-977a-2cd04da85c7d` | `ee72f7f6-6156-4287-a2d3-fe613c901a55` |
| frontbase-site (frontbase.dev) | `1a418552-6538-4aad-8f40-add1687f64de` | `ca6e27a5-2d47-4a53-beae-80657f93a0bf` |

Both were verified at 100% with the existing runtime configuration and bindings preserved. The Cloud version adds the publishing D1 binding and its project manifest. The website adds the fixed target identity. The Cloud deployment ID is `db32dc4b-8741-4bf9-be23-719223210625`. The website deployment ID is `22e818c3-c32d-4d62-9dbb-8fa2276a874d`. See the operator instructions before reverting either.

The community gateway stayed on `a39776b0-da3a-4620-ae30-e7822ddec552`. A separate Study in USA Connected Accounts deployment at 10:25 UTC preceded these two promotions at 10:40 UTC. The 14 English and Arabic read-only checks passed with that independent release (`7a4ce286-6974-4324-9e63-e7202441f73b`). No Study in USA writes, submissions, DNS, billing or OAuth changes by this rollout.

## Remaining acceptance

Use an authorized platform session to open **Frontbase Website → Infrastructure → Edge Compute → frontbase-site → Manage pages**, check the 15 Pages, open the homepage and verify the production destination without changing content. Switch to Platform workspace and verify separation. No provider self-service onboarding or general availability claim follows from this rollout.