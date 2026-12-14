# Local Frontbase MCP integrations

This prototype lives at `@frontbase/agent/mcp-sdk` in the workspace. It serves trusted code using a stateless Fetch handler and the tools subset of MCP 2025-06-18. The example prepares keyword seeds offline. It has no Google credentials, campaign access or live search data.

## Try the example

From the repository root with the locked dependencies installed, run

```sh
pnpm --filter @frontbase/agent build
pnpm --filter @frontbase/agent test
node packages/agent/examples/keyword-seeds.mjs --manifest
node packages/agent/examples/keyword-seeds.mjs
```

The last command prints a loopback endpoint and an ephemeral bearer token. Keep it private. Stop the process with Ctrl+C. A client on the same machine can send `Authorization: Bearer <token>` to that URL and call `prepare_keywords` with `{"keywords":["الكويت"," Kuwait ","kuwait"]}`. Expect two unique phrases and one duplicate removed. A remote Edge Engine cannot reach this loopback address.

## Integration contract

1. Define each tool with a stable name, description, permission, effect, Zod fields and handler. Use JSON-compatible schemas and return a JSON object. The SDK derives the public input schema from the same strict object it uses for validation.
2. Call `defineIntegration` with an ID, title, numeric three-part version and unique tools. Its serializable `manifest` is catalog metadata. Keep credentials and customer data out of schemas, defaults and descriptions.
3. Mount `integration.handler(options)` at an installation-specific route. Bind the tenant from trusted deployment configuration. Authenticate each request and return the verified tenant, subject and permissions. Check credential audience, expiration, revocation and installation access in the host. The handler rejects other tenants. Resolve provider credentials separately on the server.
4. Writes require a grant and an independent host approval callback. Bind approval to installation, tenant, subject, integration version, tool and validated arguments, expire it and consume it atomically. Recheck provider account ownership in the tool. Never treat a model-supplied flag as approval.
5. Attach the URL to the server-side agent profile as a Streamable HTTP MCP server. Use a dedicated scoped credential. The test uses synthetic caller tokens in an isolated loopback setup. Never forward workspace tokens to third parties. A profile allowlist narrows discovery. The server must authorize every invocation, including direct calls.

## Install a built-in integration in a workspace

Open the Workspace Agent prompt editor, expand **Tools**, select **Manage MCP integrations**, then **Add Server**. Choose a tool source, give the installation a recognizable name and save it. Select its tools in the MCP group and publish the profile. Installing alone grants no tools. Draft tests use the current published grants.

Google Ads has one listing and one installation per account and mode. Select keyword cleanup, Keyword Planner, reporting, campaign management, asset management, bulk operations or advanced API access. You can edit capabilities later. Advanced access includes generic requests across workflows, so leave it off for narrowly scoped agents. Individual profile grants remain required.

Simulation is the default. It uses USD and sample customer 1234567890. Keyword Planner returns labeled synthetic examples. Keyword cleanup runs locally in either mode and preserves the first spelling of each phrase after Unicode and whitespace normalization. For cleanup alone, keep simulation selected and clear the other capabilities.

| Capability | Example tools | Data sent outside Frontbase in live mode |
| --- | --- | --- |
| Keyword preparation | `prepare_keywords` | None by the tool |
| Google Ads Keyword Planner | `generate_keyword_ideas` | Seed phrases, language and location IDs, customer ID and OAuth authorization go to Google |
| Google Ads REST v26 | `ads_catalog`, `ads_read`, `ads_propose` | Defaults to a credential-free simulation. A separate live installation can submit reviewed requests. |
| Google Ads Search | `list_search_campaigns`, `propose_search_campaign`, `propose_campaign_edit`, `propose_search_ad_edit` | Account reads and validation requests go to Google. Applying a reviewed proposal changes the account. |

### Marketplace and Search campaign review

Open **Marketplace → MCP Servers**. Built-in entries run in the workspace engine. Configured Cloudflare packages share the card grid. Filter by category or search by package or tool name. Open Details to see individual tools. Templates use the existing project review and installation dialog. Agent Tools also links to this filtered catalog in a new tab. The public manifest at `/api/mcp-marketplace` contains only built-in tool schemas. It exposes no workspace records or tool execution. Choose **Install** on Google Ads. One connection covers all enabled capabilities.

Publish the desired tool grants. An agent can list Search campaigns or prepare changes. In live mode a guided Search proposal sends the requested operations to Google with validation enabled. After validation, one encrypted proposal is held per installation for 15 minutes. To apply it, a workspace administrator must open **Review proposal**, check the account, currency, amounts, keywords, declarations and copy, and explicitly confirm. Discard the proposal to free the slot. An installation edit or disconnection cancels the pending proposal. Submitting the same approval twice cannot issue a second write. For an uncertain network result, check Google Ads before preparing a replacement.

New Search campaigns use manual CPC, Google Search, exact-match keywords, one location and language, one ad group and a responsive search ad. Only campaigns explicitly declared free of EU political advertising are supported. The campaign, ad group and ad start paused. Budget and CPC inputs are positive integer strings in micros, with 1,000,000 micros per currency unit. A campaign edit can rename a paused Search campaign or move it to a dedicated daily budget. A responsive ad edit replaces the complete headline, description and destination lists, including any old pinning. The editor requires an ad exclusively linked to the specified paused campaign. Check the campaign status again in Google Ads if other operators are making concurrent edits.

Example arguments for a simulated creation proposal

```json
{
  "name": "Example Search", "currency": "KWD", "dailyBudgetMicros": "20000000",
  "groupName": "Example group", "cpcBidMicros": "300000",
  "locationId": "2414", "languageId": "1000", "keywords": ["example product"],
  "headlines": ["Example Product", "See Product Details", "Explore Our Range"],
  "descriptions": ["View the product range online.", "Compare the available options."],
  "finalUrl": "https://example.com/",
  "euPoliticalAdvertising": "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING"
}
```

The planner uses the [Google Ads v26 keyword ideas service](https://developers.google.com/google-ads/api/docs/keyword-planning/generate-keyword-ideas). Use a ten-digit client customer ID. Supply a separate manager ID for manager access. The project needs [access to planning services](https://developers.google.com/google-ads/api/docs/api-policy/access-levels). The built-in connection check only pings the installed handler. It does not contact Google.

### Connect Google on a self-hosted workspace

1. Configure a [Google OAuth web application](https://developers.google.com/identity/protocols/oauth2/web-server) in your Ads API project. Register the exact redirect URI `https://YOUR-HOST/api/provider-oauth/google-ads/callback`. Configure consent for `https://www.googleapis.com/auth/adwords`. This scope can authorize advertising changes. Limit installed tools and published agent grants to the required capabilities.
2. Set `FRONTBASE_PUBLIC_ORIGIN` to the trusted public HTTPS origin without a trailing slash. Supply `FRONTBASE_GOOGLE_ADS_OAUTH_CLIENT_ID` and `FRONTBASE_GOOGLE_ADS_OAUTH_CLIENT_SECRET` through the server environment. Keep the encryption key stable. Do not place client secrets or refresh tokens in browser settings, manifests or source control. Restart the installed host after configuration changes. The Compose service passes both variables through.
3. As a workspace owner or admin, choose Google Ads and **Live account**, enter the customer ID, check **Connect with Google and renew access automatically**, then create the installation. Save open drafts before selecting **Connect Google** on its row. Complete consent in the same browser. The console reopens at the admin home. Reopen Tools to grant the connection to your profile.
4. Frontbase checks the selected ID against [directly accessible Google Ads customers](https://developers.google.com/google-ads/api/docs/account-management/listing-accounts). This verifies account access. Run a keyword query separately to confirm planning access. The server stores tokens encrypted and renews access on demand within 60 seconds of expiry.
5. Use **Reconnect Google** after an expired or revoked grant. **Disconnect** removes the local tokens and any pending consent attempt for this installation. It leaves the row and profile grants in place, so reconnecting restores their access. To withdraw app authorization at Google, manage the connection in the Google account. Other installations may depend on the same Google grant.

If managed sign-in is unavailable, check the host environment, public origin and your admin role. Managed sign-in is disabled in cloud mode. Manual bearer installations still accept an unexpired access token. Switching authentication modes requires a new installation.

Example tool arguments for English-language research in Kuwait

```json
{
  "keywords": ["dental clinic", "dental implants"],
  "languageId": "1000",
  "locationIds": ["2414"],
  "limit": 10
}
```

This version accepts 1–20 seed phrases, 1–10 Google location IDs and one language ID. It returns the first page of up to 20 ideas. Search counts and bid amounts retain Google's integer strings. Bid values are millionths of the account currency. Missing metrics are omitted. The planner is read only.

Use **Edit** to replace an expired access token or uncheck **Active** to pause discovery and new calls. Remove the grant from the profile before deleting a connection. Revocation cannot cancel requests already sent to a provider. A different Google Ads account requires a new installation.

### Storage and execution

The admin-only server registry uses the existing tenant-scoped `mcp_servers` table. Built-in URLs identify reviewed, compiled-in handlers. They are never fetched as remote URLs. The encrypted configuration binds each new installation to its tenant, row ID and destination. A trusted system secret must be configured. There is no independent credential per end user on the same installation. Use a separate installation per authorized account and restrict workspace administration accordingly.

New internal installations use `frontbase://google-ads/1.0.0/simulation` or `frontbase://google-ads/1.0.0/{customerId}` with optional `mcc/{managerId}/` before the customer ID. Previous 0.1.0 installations retain their existing IDs, tool scope and grants. To consolidate existing installations, create one replacement and republish profile grants before retiring old connections. Updating an external URL drops its previous credentials. Changing the target of a built-in installation is rejected.

After building the workspace, run `node --test packages/backend/test/installed-mcp.mjs packages/backend/test/google-ads-oauth.mjs` for SQLite, consent, renewal and simulated Google tests. Check the built host with `node examples/cf-full/test/google-ads-host.mjs`. From `packages/console`, run `pnpm exec vitest run src/modules/admin/components/McpServersManager.test.tsx` for the form.

## Verification boundary

The acceptance test starts an HTTP server and executes the real external MCP toolset contributor with two callers on one registration. It covers tenant denial, unauthorized direct calls, strict arguments, redaction, read-only discovery, origin rejection and a test host with a single-use write approval. It does not run a model, deploy a worker, or register a published browser visitor.

The standalone handler still needs host-enforced limits, scoped authentication, approval persistence and auditing before external hosting. Origin headers are denied unless explicitly allowed. Only operator-approved, digest-pinned Worker modules can be provisioned through this marketplace. The Google transport tests use fixtures. No live account was used.

## Google Ads REST v26

Choose **Install Google Ads** for a simulation using customer 1234567890. No credentials or network access are needed. Grant tools to a workspace agent separately. Try these arguments in order.

| Tool | Arguments |
| --- | --- |
| `ads_catalog` | `{"filter":"campaigns"}` |
| `ads_catalog` | `{"method":"googleads.customers.campaigns.mutate"}` |
| `ads_read` | `{"method":"googleads.customers.googleAds.search","body":{"query":"SELECT campaign.id FROM campaign LIMIT 5"}}` |
| `ads_propose` | `{"method":"googleads.customers.campaigns.mutate","body":{"operations":[{"update":{"resourceName":"customers/1234567890/campaigns/42","name":"Example"},"updateMask":"name"}]}}` |

Use **Review proposal → Run simulation**. The guided campaign fixtures persist up to 100 drafts and the last ten batch jobs per simulation installation. Reports use fixed USD sample metrics. The simulator models campaign creation, budget changes and bulk pauses. Other calls can return an empty result or request preview. Google validation, serving, auction behavior and policy decisions require a separate test account.

The adapter covers 177 method paths including 79 named mutate, from [Google REST discovery](https://developers.google.com/google-ads/api/rest/design/overview), revision 20261211. It uses three shared MCP tools and fourteen dedicated tools. Query a referenced message with `{"schema":"GoogleAdsGoogleadsV26Services__MutateCampaignsRequest"}`. Supply path and query parameters in `parameters` as strings. Customer ID is injected from the installation. Request bodies use REST JSON. The router checks method, parameter names, path patterns, account path and top-level fields. Google owns nested validation. The workspace tool request limit is 16,000 bytes. Streams are buffered as JSON. Use the file controls and job tools below for larger requests. To refresh, save the public discovery JSON and run `node scripts/google-ads-discovery.mjs <file>` from the root. Review changes and rerun `node --test packages/backend/test/mcp-edge-rest.mjs`.

**Live mode is a separate installation.** Select **Live account** only when authorized. Direct or manager-routed OAuth access is required. GET, GAQL searches and selected keyword requests execute immediately with the read grant. All other methods require an administrator to approve the exact stored request within 15 minutes. Responses can contain sensitive customer data. Scope agent grants accordingly. The general REST package can activate spending, change permissions, delete resources and submit data. It has none of the paused-only restrictions of the guided Search package. Review every field. Inspect Google Ads before retrying an uncertain outcome.

### Guided campaigns and manager accounts

In **Marketplace → MCP Servers**, choose **Install** on Google Ads and keep simulation mode selected. Grant tools individually in the workspace profile. The following tools share the existing one-use, 15-minute admin review. Budgets and bids use integer strings in millionths of account currency. Only make the non-political declaration when accurate.

| Tool | What it prepares |
| --- | --- |
| `propose_performance_max` | Paused campaign with brand guidelines and an asset group. Supply existing text, image and brand asset IDs. |
| `propose_display_campaign` | Paused manual CPC Display campaign with a responsive ad. |
| `propose_shopping_campaign` | Standard Shopping with a linked merchant, feed label and all-products group. |
| `propose_demand_gen` | Demand Gen image ad using existing image assets. |
| `propose_demand_gen_video` | Demand Gen video ad using an existing YouTube asset and logo. |
| `propose_youtube_asset` | Create a customer asset referencing a YouTube video ID. |
| `propose_budget_optimization` | Replace a paused campaign's budget after rechecking ID, channel, paused status and observed amount. |

For a simulation, call `propose_display_campaign` with the following test values.

```json
{"name":"Sample Display","dailyBudgetMicros":"15000000","locationId":"2414","languageId":"1000","euPoliticalAdvertising":"DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING","businessName":"Example","headline":"Discover our plans","longHeadline":"Explore available plans","description":"Compare plans today","finalUrl":"https://example.org/","landscapeImageId":"1","squareImageId":"2","logoId":"3","cpcBidMicros":"1000000"}
```

Approve with **Run simulation**. Call `campaign_performance` with `{"channel":"DISPLAY","period":"LAST_30_DAYS"}`. Use the returned campaign ID and amount as `campaignId` and `expectedBudgetMicros` in `propose_budget_optimization`, plus `channel` and the new `dailyBudgetMicros`. Review, then report again. Sample metrics are synthetic even for paused drafts. Reports return up to ten campaigns per request. Use `video_campaign_report` for [standard Video campaigns](https://developers.google.com/google-ads/api/docs/video/overview), which Google exposes for reporting only.

For future connected accounts, set **Manager account ID (MCC, optional)** during installation of Search, Planner or REST. Use one installation per manager and client pair. The installation path ends in `/mcc/{managerId}/{customerId}`. Managed OAuth verifies that the manager is directly accessible and makes a client-scoped query before saving the grant. Requests send [login-customer-id](https://developers.google.com/google-ads/api/rest/auth) to Google Ads. Manual bearer mode relies on provider authorization at request time. Switching account pairs requires a new installation.

### Bulk changes and media

Use `propose_bulk_pause` with `campaignIds`, or `propose_batch_job` with independent Google MutateOperation objects in `operations`. For larger inputs use **Stage image or batch** with a JSON array of up to 1,000 operations and 240,000 bytes. No temporary resource IDs. Admin approval creates a [batch job](https://developers.google.com/google-ads/api/docs/batch-processing/best-practices), adds groups of 100 using sequence tokens, then requests execution. Save the numeric job ID from the receipt. Poll `batch_job_status` with `jobId` until DONE. Request `batch_job_results` and follow `nextPageToken` using `pageToken`. Inspect every operation, including partial failures. CHECK_JOB indicates an uncertain submission. Check the existing job before retrying. The console keeps the receipt only while mounted.

Administrators can stage a PNG, JPEG or GIF up to 5 MiB. The server checks its signature and stores a single encrypted proposal. Review displays the byte count, MIME type and SHA-256 instead of raw image data. Google checks actual asset specifications. For [MP4 uploads](https://developers.google.com/google-ads/api/docs/assets/upload-videos), enter a title and disclosure and choose a file up to 512 MiB. Explicit confirmation starts the unlisted upload to a Google-managed channel. This is a direct administrator action, outside agent tools. The server forwards bounded chunks to the Google session. Host request and timeout limits still apply. Interrupted sessions require checking the account before restarting. Poll `video_upload_status` with the numeric `uploadId`, then use the processed video ID in `propose_youtube_asset`.

Run `node --test packages/backend/test/ads-lifecycle.mjs packages/backend/test/google-ads-oauth.mjs` after building. These tests use fake transports only. The examples do not certify live eligibility, budget minima, linked accounts or creative approvals.

## Independent Cloudflare Workers

On self-hosted Frontbase, connect a Cloudflare provider with an account ID, Workers Scripts edit token and an existing workers.dev subdomain. In the host environment set `FRONTBASE_MCP_EDGE_CATALOG` to a JSON array. Replace these illustrative values with the HTTPS URL and lowercase SHA-256 of the exact reviewed bundle.

```json
[{"id":"demo-server","title":"Demo server","version":"1.0.0","url":"https://example.org/demo.mjs","sha256":"0000000000000000000000000000000000000000000000000000000000000000"}]
```

Restart the host to load catalog changes. Omitted or invalid catalogs list no third-party packages. Only workspace administrators can see provider choices and package digests. The package must be a self-contained ES module up to 2,000,000 bytes with a default Fetch handler supporting stateless JSON MCP POST at /mcp, including tools/list and tools/call. Bundle dependencies before publication. Stdio processes, SSE-only servers and packages needing additional bindings require adaptation. Review code and data handling before listing. Workers can make outbound calls and consume account resources.

In **Marketplace → MCP Servers**, choose **Deploy** on a Cloudflare Worker card, select the account and confirm **Deploy Worker**. Each deployment receives its own script, workers.dev URL and encrypted installation credential. Frontbase checks the artifact digest, uploads a gateway and module, enables the endpoint and probes tool discovery. It records an Edge Engine and installation after discovery. The gateway removes incoming headers before invoking the package. The Worker is a trust boundary for the whole package. Grant tools separately. Deleting this managed installation also removes its Worker and engine registration. Keep the provider connected until removal. If cleanup fails, check the reported script name in Cloudflare before retrying. The provider and local database cannot commit atomically.

Local tests execute the uploaded wrapper with a fixture module and simulated Cloudflare responses. Live provider permissions, DNS propagation, billing and third-party compatibility are unverified.
