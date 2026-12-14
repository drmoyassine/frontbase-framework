# Frontbase ID and the free self-hosted license

Frontbase ID uses the existing Frontbase Cloud account. Cloud master administrators can use their existing operator login directly. Each operator has a personal Frontbase ID and can manage only installations linked to that ID. Free customer signup also creates a starter workspace. The self-hosted installation keeps its own users, permissions and login. An account is optional for local use.

## Link an installation

1. Sign in to the Cloud dashboard and open **Settings → Frontbase ID**. Choose **Generate activation code**. Only the newest code works, once, for ten minutes.
2. In the self-hosted dashboard, sign in as the installation owner or master administrator. Open **Settings → Frontbase ID**, paste the code and choose **Link and activate**. Treat the code as a secret.
3. Compare the short Frontbase ID shown on both dashboards. Refresh the Cloud list to see the installation UUID. The same account can link several installations.
4. Turn on **Hide the Frontbase badge on published pages** if desired. The free license only controls branding. Local sign-out remains available.

## Disconnect and recovery

Use **Disconnect** on the installation to remove both ends of the link and restore branding. When Cloud is unavailable, the installation retains the last verified grant. **Remove locally** after a failed disconnect restores the badge offline. Revoke the remaining entry in Cloud separately.

Cloud **Revoke** invalidates the installation credential centrally. The saved free license stays usable offline until an administrator chooses **Check license**. There is no periodic phone-home. A failed network request keeps the cached license. A confirmed revocation clears it.

A code may be consumed if activation is interrupted. Refresh the list, revoke any unused entry and generate a new code. A full clone of both the database and the session secret also copies the installation identity. Keep the secret stable and protect backups. Remove the link before creating independent clones.

## Operator notes

Deploy the Cloud API and dashboard before distributing the self-hosted update. The Cloud edition requires Supabase Auth. The self-host must be able to POST to `https://app.frontbase.dev/api/frontbase-id/exchange` during activation, explicit license checks and disconnect. Keep the original host header through a reverse proxy. No inbound callback or publicly reachable installation URL is required.

The exchange carries an opaque account reference, random installation UUID, installation token and, during activation, the one-time secret. Cloud stores hashes of the credentials and activation dates. The self-host caches its grant and token encrypted with the installation's session secret in a reserved settings namespace. No schema migration is needed. No Cloud password, local session, workspace content or telemetry is sent by the linking client.

This free entitlement relies on HTTPS at redemption and the local operator's control of storage. It is unsuitable for enforcing paid subscriptions or proving license ownership to another service. It grants no marketplace, billing or Cloud workspace access.

## Local verification

Run `pnpm -r build` and `node --test packages/backend/test/frontbase-id.mjs`. Stage the Cloud UI alongside the community build with `pnpm --filter @frontbase/console exec vite build --mode cloud --outDir ../../examples/cf-full/console-dist/admin`. Then run `node examples/cf-full/test/frontbase-id-browser.mjs` with Playwright Chromium or set `MARKET_TEST_CHROME=1` for installed Chrome. Set `TEST_MASTER_ID=1` to run the same test with a Cloud master administrator. The test intercepts browser traffic and runs both engines in process using separate SQLite databases and simulated Supabase identities.
