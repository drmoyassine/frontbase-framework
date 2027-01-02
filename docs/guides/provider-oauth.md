> October 31 acceptance: native Cloudflare retains its build authorization; live Supabase connect/test/discovery passes. Vercel initial integration authorization is retained through owner-bound completion, Turso activation, administrator setup and publication; no additional wizard connection is needed. [Exact acceptance and native-popup boundary](../plans/native-provider-connect-20261031.md). Independent-account and general operational qualification remain separate.

# Provider OAuth connections

## Account capabilities

Open Settings → Connected Accounts. Expand Analytics on the relevant Cloudflare card. A saved credential may need renewal. Granted means the provider listed that scope during authorization. Linked identifies the project reporting source. Use Review & upgrade permissions to check current reads for the selected site and Worker. Infrastructure links open the corresponding service, where access still depends on the selected resource.

Cloudflare connections for the same provider identity retain separate keys and dependencies. The linked card manages reports. Other cards can locate it with View reporting source. For a separate reporting credential, choose the read-only token option when no report is linked. Add Google Sheets under Database and Google reporting under Analytics. Each has its own grant. Linking reports does not start tracking.

Complete OAuth in the same browser tab within ten minutes. If the request expires, return to setup or the saved account and start a fresh attempt. Do not reload the callback. For a mismatch, select the original provider identity. After interruption, refresh accounts to check the result before retrying.

## Cloudflare reporting consent

For a relay or direct OAuth deployment, register `account-analytics.read` (Account Analytics Read) and `analytics.read` (Zone Analytics → Read) as optional scopes on the Cloudflare client. Keep all existing redirect URIs and permissions. Include both IDs in `FRONTBASE_CLOUDFLARE_OAUTH_SCOPES` on the authorization host after registration. Compare the staged version with the current one and verify the consent screen. To roll back, restore the previous relay version before removing client scopes. See [Cloudflare's client registration guide](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/).

The deployment connection can include write access. For reporting alone, use the dedicated read-only token option. Adding scopes to the application does not update an existing grant. To renew one, match the ID ending on the saved card and select **Analytics**, expand **Review & upgrade permissions**, select **Reconnect account** and authorize the same Cloudflare account with both analytics reads. Confirm the production hostname, zone and Worker, then use **Check again** and require two verified reads before **Check and connect**. Selecting a connection in the return URL never grants permissions.

If two old entries have the same name, match the ID ending on the provider card. Keep existing records until you know which references depend on each. A duplicate OAuth add is refused. Use the selected entry's reconnect action to replace credentials. **Refresh accounts** rereads the provider inventory without starting OAuth.

## Cloudflare reporting at setup

In Workers Builds, choose a persistent token for the intended account. For analytics, include Account Analytics Read on that account and Zone Analytics Read on the intended zone. Include Zone Read, Workers Routes Read and Workers Scripts Read for discovery. Account Settings Read and Workers Scripts Edit are deployment permissions. Use additional service permissions only for the resources being provisioned. Reporting needs neither DNS write access nor the ability to create tokens.

In the hosted Cloudflare setup wizard, opt into **Connect read-only analytics after I sign in** and enter the published hostname without a path. Finish sign-in in the same tab within 30 minutes. The tab retains just this hostname and an expiry for the reporting step. The server checks the imported Cloudflare account, the exact route, Worker identity and a live report. If the app runs on workers.dev, the Worker and account subdomain must match. The automatic step only creates a missing reporting grant. A custom domain without a matching Worker route, missing permissions or ambiguous results require manual review. Skipping analytics leaves deployment available.

## Review or upgrade an existing deployment

In **Settings → Connected Accounts**, open **Analytics** on the Cloudflare card, then **Review & upgrade permissions**. Choose a specific account and zone if prompted. A check tests read access without changing the saved grant. Select **Check again** after changing permissions. A retry message can indicate an outage or quota limit. An access warning can also indicate a resource outside the provider grant.

- For existing API tokens, adjust the token in Cloudflare. For OAuth, use **Reconnect account** and review Cloudflare's consent screen. The operator must include any new scopes in the registered OAuth client and host or relay configuration before consent can grant them.
- With no imported account, choose **Add Cloudflare account** or provide a separate **Read-only token**. The deployment CLI session stays on the workstation.
- Verify the hostname and Worker, then select **Check and connect**. Confirm the report in **Visitors & Users**. Disconnecting the report preserves the underlying provider. Replacing a provider credential can affect every service using it.

See [Cloudflare Analytics tokens](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/) and [required and optional OAuth scopes](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/).

## Cloudflare native build token handoff

The native Cloudflare deployer retains the API token selected in Workers Builds as an application secret and passes it through the existing encrypted bootstrap grant and one-time Connected Accounts import. Open the private owner setup link from the deployment output: the wizard already lists Cloudflare as connected. The public Worker address alone cannot authorize setup. There is no manual token field. `--setup-link-file PATH` writes the owner link to a new private local file instead of stdout for CLI/automation use; no provider token is printed in either mode.

In the provider's initial build-token selection, select a **persistent API token**, limited to the intended account, with Account Settings Read and Workers Scripts Edit (including read access). Add D1, KV or other resource permissions for the services you select at Apply; they are not required merely to open the wizard. Add Vectorize Read/Edit if you intend to use an existing Vectorize index. The build probes account/Worker access before deployment and optional Vectorize access before advertising it. These probes do not certify write permissions: each provider operation independently enforces them. Generated build tokens inspected in the owner's account on October 31 already included D1 and Vectorize; do not assume those permissions are missing. Check the selected token for the intended account. Frontbase cannot expand a token's own rights or change the native form's token-creation controls.

The API token stays in memory until uploaded through Cloudflare secret bindings. It never enters generated Wrangler variables, source, manifests, frontend responses or repository files. Activation re-encrypts it with the application session key and imports one connected account. Repeated startup cannot recreate a deleted account. A native upgrade preserves the existing installation and secrets. Short-lived `wrangler login` access tokens are refused for this persistent handoff; managed CLI deployment and the existing OAuth paths remain available.

An inherited connection is used by D1 HTTP bindings and, when the server probe confirms optional access, Vectorize HTTP bindings. Optional Vectorize access is public capability metadata, not a fabricated OAuth scope or a guarantee of write permissions. The server still checks the bound account, grant expiry and capability before resolving its private credential. A baseline OAuth connection without that capability continues to require a separately scoped Vectorize token. Revoking the build token also invalidates the installed connection; coordinate token rotation with the deployment owner. Build-token installations retain a separate secret receiver verifier. When an administrator requests another OAuth provider, the optional relay reads only its public digest from the canonical Workers runtime and creates a bounded, non-replaceable receiver registration. The build API token is never sent to that relay. Recognized older build-token installations receive this receiver configuration on upgrade; existing receiver configuration is preserved.

New native Cloudflare installations use encrypted Worker metadata and secrets for setup ownership and its durable journal; no coordinator D1 or application binding is provisioned before Review → Apply. Existing D1-backed installations retain their journal and selected resources. [Protocol, recovery limits and exact verification](../plans/cloudflare-metadata-bootstrap-20261031.md).

Candidate implementation and verification status: [October 31 handoff record](../plans/cloudflare-build-credential-handoff-20261031.md). Earlier paragraphs describe the retained OAuth path and historical native tests.

The shared hosted wizard and installed Connected Accounts support direct Cloudflare OAuth, Vercel Integration authorization and Supabase resource connections, or an explicitly configured optional callback relay. Fresh native Cloudflare and Vercel deployments have passed with the isolated relay, including real consent, activation, publication and upgrades. The current README uses the production relay for optional hosted setup; the local wizard and direct self-hosted clients remain available. See the [live acceptance evidence](../plans/provider-oauth-relay-20261027.md).

## Configure the OAuth client

Set `FRONTBASE_PUBLIC_ORIGIN` to the exact installation origin. Register its callback with the provider and configure the application server:

| Variable | Purpose |
| --- | --- |
| `FRONTBASE_CLOUDFLARE_OAUTH_CLIENT_ID` | Registered Cloudflare client ID |
| `FRONTBASE_CLOUDFLARE_OAUTH_SCOPES` | Space-separated registered scopes |
| `FRONTBASE_CLOUDFLARE_OAUTH_CLIENT_SECRET` | Optional confidential-client secret; omit for a public PKCE client |
| `FRONTBASE_VERCEL_OAUTH_CLIENT_ID` | Vercel Integration client ID |
| `FRONTBASE_VERCEL_OAUTH_CLIENT_SECRET` | Integration server secret |
| `FRONTBASE_VERCEL_OAUTH_INTEGRATION_SLUG` | Registered integration slug |
| `FRONTBASE_VERCEL_OAUTH_TEAM_SLUG` | Optional owner/allowed team slug for a private Integration dashboard entry |
| `FRONTBASE_SUPABASE_OAUTH_CLIENT_ID` | Registered Supabase OAuth app client ID |
| `FRONTBASE_SUPABASE_OAUTH_CLIENT_SECRET` | Confidential-client secret (sent as a form parameter on the token exchange) |
| `FRONTBASE_SUPABASE_OAUTH_SCOPES` | Optional; Supabase fixes scopes at app registration, so this is normally unset |

Callbacks are `/api/provider-oauth/cloudflare/callback`, `/api/provider-oauth/vercel/callback` and `/api/provider-oauth/supabase/callback` on that exact origin. Credentials and private client secrets are runtime server configuration, never browser configuration or Git content. Vercel identity-only sign-in is not a deployment management connection. Its Integration needs the team/project/environment/deployment permissions appropriate to the operations performed; a successful account read alone does not certify every provisioning permission. Cloudflare scopes must include account discovery and the selected resource operations. Operator registrations and provider consent are not implied by configuring an ID.

Cloudflare registration and protocol: https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/ and https://developers.cloudflare.com/fundamentals/oauth/integrate-with-cloudflare/ . Vercel integration protocol: https://vercel.com/docs/integrations/create-integration/vercel-api-integrations and https://vercel.com/docs/integrations/create-integration/submit-integration .

Supabase connections are **resource connections, never an install host**: the grant is admitted for `purpose: connect` only, so a Supabase state database never substitutes for Cloudflare/Vercel/Docker hosting authorization. Supabase fixes the granted scopes when the OAuth app is registered in your Supabase account — the authorize-time scope parameter is deprecated — so the optional scopes variable is normally left unset and the registration governs. Access tokens are short-lived (about an hour); the server refreshes grants through the same token endpoint with rotating refresh tokens and best-effort revokes them on disconnect (spec `POST /v1/oauth/revoke`, 204). A Supabase connection is required for the wizard's Supabase state-database entry: the browser wizard is OAuth-only for Supabase (Connect Supabase → project → schema) and offers no token field. A personal access token used once for the provisioning DDL and never stored remains available to CLI/headless profiles that bypass the browser wizard — see the PAT fallback in [Supabase setup](./supabase-setup.md). To bring your own OAuth app for a custom origin, register it in your Supabase account with the redirect URI on **your own** origin (`https://<your-origin>/api/provider-oauth/supabase/callback`) and set the three variables above; an enrolled relay serves the same callback on the relay origin for admitted installations.

## Connection behavior

The shared Bindings form shows one Cloudflare connection control when an active Cloudflare resource is selected, including D1/Vectorize HTTP adapters on other hosts. Removing the last such binding removes the control. A Vercel Marketplace selection similarly requires Vercel. Management authorization for the deployment host is a separate prerequisite of hosted activation, even when all selected runtime services use other providers.

The installed app connects through Settings → Connected Accounts → Connect Provider. Unconfigured OAuth clients preserve the existing manual provider connection flow. Authorization returns through a minimal callback document and a same-origin POST so existing Strict session cookies can be used. Only authorization codes visit the browser; access and refresh tokens are exchanged server-side. The server rechecks the initiating administrator, tenant, cookie, request origin, expiry and single-use transaction before exchanging a code. Cloudflare uses S256 PKCE. A failed exchange requires reconnecting; callbacks are not replayed.

Setup connections use a durable encrypted vault: Cloudflare's fixed coordinator, create-only encrypted Vercel environment records, or a private Docker volume. Activation re-encrypts the handoff with the application's session key and imports accounts once into the existing tenant-scoped Connected Accounts vault. An import marker prevents a subsequent restart from restoring an account the administrator deleted. Reserved binding references are resolved privately by the server and checked against the authorized account and expiry. Tokens never enter the binding manifest or browser credential snapshot. Settings selected before connection are restored from a nonsecret session manifest; manually entered keys must be re-entered after navigation.

Native D1/KV bindings keep working without a management connection. HTTP adapters using a connected account require valid authorization. Expiry is exposed as reconnect-required; automatic refresh is not claimed. Deleting a connection removes its active application reference; provider revocation is required to invalidate grants retained in historical deployments or encrypted setup handoff copies. No remote integration uninstall is performed implicitly.

## Optional private relay

The owner-approved isolated relay is implemented in [examples/oauth-relay](../../examples/oauth-relay/README.md). It retains registered client secrets on the relay server and hands an expiring encrypted grant to a specifically admitted installation through a receiver-bound, one-use server exchange. The installed app and hosted CF/Vercel/Docker wizard reuse the same owner checks and encrypted provider stores. Direct per-origin clients remain available without a relay.

Set `FRONTBASE_OAUTH_RELAY_URL` to the relay's exact HTTPS origin and `FRONTBASE_OAUTH_RELAY_TARGET` to `{"origin":"https://your-installation.example","host":"cloudflare","purpose":"connect"}` (host may instead be `vercel` or `docker`). The relay operator must explicitly enroll that origin. The relay also admits **supabase** connect grants for enrolled origins — same receiver checks, purpose-limited to resource connection; the target `host` remains the installation host. These values are trusted server configuration, never browser input. A configured relay selects the relay protocol; without it, the direct-client path remains unchanged. Cloudflare receivers require `global_fetch_strictly_public` when fetching a relay Worker. The managed CF configuration generator includes it; custom/native configurations must preserve it explicitly. See [Cloudflare fetch guidance](https://developers.cloudflare.com/workers/runtime-apis/fetch/).

Private Vercel Integrations expose an owner/allowed-team dashboard entry while the external marketplace page returns 404. The optional team slug selects that dashboard entry, but its popup return is unverified. The owner explicitly approved Unlisted visibility for the isolated test registration: it is hidden from search/browse, but direct-link visitors can request installation. The external-install route later became available and real consent, encrypted handoff and provider testing passed for the approved test projects. No callback-state checks were relaxed. A visibility change requires the operator's deliberate approval; it is not an automatic workaround.

Relay tickets last at most two minutes, pending records at most ten minutes, and consumed credential rows are deleted atomically. The receiving server independently checks its authenticated owner, original cookie, tenant, subject, origin, target and expiry before storing a grant. SQL limits, a bounded keyed-IP rate window and scheduled cleanup constrain the isolated example. Active-row deletion does not erase provider/hosting database backups. The relay's privacy/license notices describe the isolated service; they do not promise a public hosted service or override Apache-2.0/provider terms.

## Remaining native entry work

The main README buttons still point to the earlier setup snapshot. A separate native snapshot has passed fresh Cloudflare and Vercel button → consent → bindings → activation → administrator → publication and Git-upgrade checks with the isolated relay. Zero-state entries verify the Worker or ready Vercel project/deployment/alias through that relay. Native ticket redemption reserves a create-only account/project/production claim before establishing the owner capability. Claims require operator inspection and explicit reset for uncertain recovery.

The isolated relay is restricted to its configured Cloudflare account, Vercel team and enrolled reconnect origins. It cannot safely be promoted for arbitrary customers by changing button links alone. Production needs independent cross-account ownership and reconnect proof, public provider registrations, operational and privacy controls, and fresh multi-account security and deployment evidence. Docker's setup/publication/restart path has been tested; a real Docker OAuth consent flow has not. See [the production readiness assessment](../plans/provider-oauth-production-readiness-20261027.md).

## Kaggle notebook authorization

In **Settings → Connected Accounts → Kaggle**, an administrator can authorize a Kaggle account or enter a personal API token. To enable browser consent, ask Kaggle to register an organization client with the exact callback `https://<your-frontbase-host>/api/provider-oauth/kaggle/callback`. This callback is on the installed host even when other providers use an OAuth relay. [Kaggle OAuth documentation](https://www.kaggle.com/docs/api)

Set `FRONTBASE_KAGGLE_OAUTH_CLIENT_ID` to the registered `org:<slug>` and `FRONTBASE_KAGGLE_OAUTH_OWNER_USERNAME` to the organization's owner username. Store the owner's Kaggle API key in the server secret `FRONTBASE_KAGGLE_OAUTH_CLIENT_SECRET`. Frontbase requests model read and notebook read/write permissions. After consent, it stores the user's grant in the tenant's encrypted Connected Accounts store and refreshes it during notebook operations. The API key shown for a deployed model authenticates inference requests from your VPS.

## Google reporting in Connected Accounts

Open **Settings → Connected Accounts → Add account → Analytics → Google**. The reporting dialog also opens from an existing Google reporting card or the Analytics panel. Choose GA4, Search Console or both. For a spreadsheet, use **Add account → Database → Google Sheets**.

On a verified dashboard alias, choose **Connect Google** as usual. After consent, you return to the same dashboard. Sheets has its own Database connection. If the host is outside the installation's approved aliases, **Open Google setup in a new tab** opens the registered dashboard without credentials or callback data. Sign in there if prompted. Use Advanced only for your own Google OAuth client.

### Verify a dashboard alias

Keep the registered HTTPS origin and provider redirect URIs stable. On a single-tenant installation, the operator can authorize additional HTTPS dashboard origins with `FRONTBASE_OAUTH_DASHBOARD_ORIGINS`. This is a trust decision for the whole dashboard. Verify ownership, TLS and exclusive routing to this installation for the dashboard and all API paths. Never enroll a user-controlled site, shared preview, wildcard or untrusted proxy.

For a Cloudflare zone with an exclusive Worker route, run the following from the repository with read-only access to the zone, Worker routes and script settings. Supply `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` through the operator environment.

```sh
node scripts/verify-dashboard-origin.mjs my-worker https://my-worker.example.workers.dev https://dashboard.example.org
```

The command checks the active zone and account, configured primary, route conflicts and anonymous API denial on both origins. It prints the setting on success and changes nothing. For other hosting, verify the domain in the deployment provider and check the reverse proxy's exact virtual host mapping. Terminate TLS at a trusted proxy and prevent direct public access to the internal HTTP port.

1. Deploy the compatible shared relay first if in use. Keep existing receiver registrations and credentials.
2. Set the variable on the installation and redeploy. Use up to 32 comma-separated exact HTTPS origins without paths or trailing slashes. Leave it empty for primary only. Cloud tenants and initial provisioning cannot opt themselves in.
3. Sign in on the alias, connect a service and check that the same dashboard opens. Use a separate browser profile for each additional host. Cookies stay host-specific.
4. Remove the alias and redeploy **before** changing ownership or routing. Check that new attempts there are refused. The check above is point-in-time, so repeat it after infrastructure changes.

Managed Google reporting and provider OAuth keep the registered callback address. The primary forwards a matching response once to a fixed callback path on the initiating dashboard. The encrypted routing entry expires after ten minutes. The destination checks its own session, actor, tenant and flow before accepting credentials. No alias can register itself through a header or return URL. Advanced Google clients retain their own redirect configuration. Connecting reports does not activate tracking.

### Configure a sign-in button

Choose one server setup per installation. Use the exact HTTPS dashboard origin, including the hostname used for sign-in. An alternate hostname on the same Worker is a different origin.

- For a single installation, set `FRONTBASE_PUBLIC_ORIGIN` and `FRONTBASE_GOOGLE_REPORT_CLIENT_ID`. Store `FRONTBASE_GOOGLE_REPORT_CLIENT_SECRET` as a server secret. Register the Web application redirect URI `https://<dashboard-host>/api/visitors/providers/google/callback`. Enable Analytics Admin and Analytics Data for GA4, and Search Console for site reports. Configure the consent screen and any required verification using [Google's web application guide](https://developers.google.com/identity/protocols/oauth2/web-server).
- For a shared OAuth client, follow the [relay registration procedure](../../examples/oauth-relay/README.md#optional-google-reporting-relay). Each receiver needs its own registration. Do not put the relay's client secret in the console bundle.

Without server configuration, **Advanced** accepts a Google Cloud Web application client. A client ID ends in `.apps.googleusercontent.com`. Never enter a Gmail address and password in those fields.

### Link or create

1. Grant read-only access. Pick a property or site and use **Verify and link reports**. Verify the selected resources again when reconnecting. Unselected resources lose their reporting link when replacement succeeds.
2. If a resource is missing, open **Create a missing resource**. Request edit access for one service. Frontbase limits the creation session to ten minutes and requires confirmation for each operation. Refresh the list if a request is interrupted. Check Google before repeating any uncertain operation.
3. Within an existing Analytics account, [create a GA4 property](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/properties/create) and optionally [create a web stream](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/properties.dataStreams/create). Create the parent account in Google if required. The supported stream URL is an HTTPS site root.
4. For Search Console, [add a site](https://developers.google.com/webmaster-tools/v1/sites/add) using an HTTPS site root or a domain property. Complete [ownership verification](https://developers.google.com/site-verification/v1/getting_started) with Google if needed. Frontbase cannot verify ownership on your behalf.
5. Return to read-only access to link the reports. Disconnect removes the local reporting connection. Manage remote grants in Google. Neither creating resources nor linking reports installs a tag or changes **Privacy & Tracking**.
