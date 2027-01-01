# Unified Connected Accounts

## Connected Accounts UX

- CA-UX-0/1. Audit provider configurations, grants and reporting sources. Adapt existing capability labels and provider mappings for discovery. Distinguish declared capabilities from active grants and verified reports.
- CA-UX-2. Show each saved identity once in All. Filter by capability, search and open the account from its compact card. Put actions under the overflow menu. Make badges keyboard accessible.
- CA-UX-3. Add account opens a single searchable, capability-filtered list. Use selects an existing account. Connect starts the appropriate sign-in or credential form. Keep scope warnings visible. Respect locked contexts and eligible providers.
- CA-UX-4/5. Retain explicit Cloudflare reporting selection, token fallback, credential access checks, Google reporting and Sheets setup. Keep account retirement and new provider management probes separate from this UI change.
- CA-UX-6/7. Reuse the picker where account selection is supported. Preserve provider-specific management, keyboard navigation, help and compact layouts.
- CA-UX-8. Run targeted browser component tests, build, workspace checks and package budgets. Preserve the independent consumer pin and existing consent, mail and traffic settings.

## Account cards

In Settings → Connected Accounts, expand Connection details to review stored grants, check usage, test or reconnect an individual entry. A linked reporting source takes priority. Without a link an explicit OAuth return or selection takes priority, followed by an active Analytics grant. Names alone never combine accounts. Granted describes the saved scope at sign-in. Unverified requires a service check. Check reporting access reads only the services on that card.

Check usage looks for saved references in the same workspace across Cloudflare reporting, the workspace agent, edge resources, buckets and data sources. Removal checks again before revocation and stops if those checks fail. This inventory cannot rule out external integrations, implicit provider selection or concurrent changes. Keep existing credentials until an operator confirms retirement.

Show one card per verified Cloudflare identity within a workspace. Preserve individual encrypted credentials, active resource references and explicit OAuth reconnect targets. Show permissions for the selected connection, with other grants available in connection details. Keep provider health on the corresponding account, including a separate read-only token when applicable. Test duplicate names, divergent grants, linked and stale IDs, provider isolation and in-use removal. Roll out to the independently pinned consumer, Cloud and Docker after checks. No tracking, consent or throttling changes.

Operators can set FRONTBASE_GOOGLE_REPORT_ORIGIN to the exact HTTPS dashboard origin in addition to FRONTBASE_GOOGLE_REPORT_RELAY_URL and FRONTBASE_GOOGLE_REPORT_RECEIVER_SECRET. Without an override the installation public origin applies. [Receiver registration](../../examples/oauth-relay/README.md) is server-side. Link reports in Settings → Connected Accounts. Check reporting access reads a single day for each selected service and bypasses cached responses. It sends no visitor events. Missing permissions, revoked grants and installations without renewal credentials still require operator action. A linked status alone is not a live provider check.

1 January 2027 · Reporting continuity. Use one dedicated Google web application on the shared relay and one receiver key per installation. Start with approved testers only. Offer read-only Google sign-in and a manual client fallback. Check linked services individually on demand. Renew expiring Cloudflare grants with a tenant-scoped lease and save Google rotation before report retrieval. Verify failures, isolation, concurrent requests and deployment rollback. Consent, visitor collection and traffic controls remain independent.

1 January 2027 · [Rollout, evidence and next work](integrated-analytics-rollout.md). PR #105 reached all three instances. Google collection remains off. Public serving and traffic measurements still need matched qualification.

## CA-1–6 · Google authorization, discovery and creation

31 December 2026 · [Implemented and tested locally](../evidence/serving-traffic-google.md) alongside PERF and INT. Live registration and consent remain open. No live resource creation, relay enrollment, deployment, DNS edits, Google tracking, form submissions or changes to ShapBot policy.

1. CA-1. Register supported capabilities by provider and expose a single Connect path from either account settings or analytics. Preserve existing Google Sheets, Cloudflare and manual integrations. Do not advertise unsupported services.
2. CA-2. Provide a managed Google authorization button via an opt-in server-configured relay and retain advanced direct web OAuth. Separate application credentials from user sign-in. Require exact installation, origin, actor and tenant matching, expiring one-use state, encrypted token storage and safe errors.
3. CA-3. Discover GA4 accounts and properties and Search Console sites with read-only grants. Offer explicit creation of a GA4 property in an existing account, optional web stream and Search Console site addition. Require deliberate write authorization and confirmation. Never infer domain ownership or turn on tracking. Handle incomplete or duplicate operations safely.
4. CA-4. Review requested permissions, pick resources, verify a report before linking, support reconnect, cancel and disconnect. Preserve the existing link on failed replacement.
5. CA-5. Route supported analytics choices through a shared provider catalog. Keep new reporting sources extensible. Do not mix aggregate counts across providers or grants.
6. CA-6. Test disposable accounts and synthetic provider replies, selection, authorization refusal, stale and replayed callbacks, missing credentials, access denial, revocation, redaction and deployment isolation. Record workspace checks and unresolved live registration or consent separately.

Google tracking remains separately controlled through Privacy & Tracking. Creation is always an explicit action. A user with no Analytics account must first obtain one through Google. Document any provider registration and verification prerequisites before production rollout.

## Provider capabilities and OAuth recovery · 31 December 2026

2026-12-31 · [Account capabilities and OAuth recovery](../evidence/unified-connected-accounts.md) verified on the review branch and pinned Worker 248. Both permission checks and a live seven-day Cloudflare report passed.

1. Replace the separate analytics accordion with one provider inventory. Let administrators manage capabilities from the relevant card, including Cloudflare reporting and model deployments. Keep Google reporting and dedicated read-only access discoverable without requiring a deployment account. Preserve deep links, mobile access, keyboard controls and scoped permissions.
2. Show evidence for the selected account. Distinguish saved credentials, permissions, the project reporting link and active collection. Discover resources through existing read checks. Do not imply that a saved connection grants all services. Group duplicate identities only with evidence. Keep individual records and dependent references intact.
3. Handle late callbacks at the shared relay and installation. Explain expiry, missing browser state, changed credentials, denied consent and retryable failures without revealing provider responses. Give a safe path back to the original flow, never replay a code or extend the grant window.
4. Test fresh and expired returns, mismatches, report-only mode, duplicate names, dashboard navigation and service boundaries. Push to the review branch. Verify the isolated pin before promotion and check both live origins afterwards. Keep Google off, ShapBot at 0%, DNS, billing and mail unchanged. Track any owner consent separately.


## Cloudflare reporting repair · 31 December 2026

2026-12-31 · [Cloudflare reporting repair](../evidence/unified-connected-accounts.md) verified on the review branch and pin 247. Owner reauthorization and live reporting checks pending.

1. Compare the registered OAuth client and live relay against Cloudflare's scope catalog. Add only supported analytics reads, preserve deployment scopes and redirect URIs, verify both ends and record rollback. If consent cannot cover a read, keep the existing dedicated read-only option explicit.
2. Let an administrator reauthorize the selected connection in place. Bind callbacks to the same tenant and Cloudflare identity. Return to reporting, check both scopes on the correct resources and never replace the reporting grant on failure.
3. Refresh the provider list after OAuth even when an earlier list is cached. Show setup status immediately without persisting consent details or triggering another authorization.
4. Prevent repeated Cloudflare consent from adding duplicate records. Give existing duplicates distinct choices and preserve their references. Test concurrent saves, other accounts, tenant isolation, provider failures and stale dashboards. Do not delete existing connections automatically.

Verify code and tests on the framework review branch and the isolated consumer. Stage before promotion, recheck both origins and guide the owner through consent. Do not change Google collection, traffic throttles, DNS, mail, billing or live forms.

2026-12-31 · [Initial deployment and permission review](../evidence/unified-connected-accounts.md) · Verified initial setup and existing reporting controls on the review branch. Pinned rollout 246 passed. Live owner authorization remains pending.

2026-12-31 · [Unified Connected Accounts](../evidence/unified-connected-accounts.md) · Cloudflare account reuse and resource selection verified on isolated pin 245. No active project account was available for a live reporting grant.

31 December 2026 · Approved scope. Connect once, then explicitly authorize a supported use. The first cross-module integration is Cloudflare Infrastructure → Analytics. Existing Google, manual reporting and other provider workflows remain independent.

1. **Account inventory.** Offer active Cloudflare connections in Connected Accounts. Support starting a new connection and reauthorizing an existing one through the provider flow when offered. Do not import a workstation session or alter token permissions in the background.
2. **Resource selection.** Discover accounts, zones, host and Worker candidates on the server. Prefer an exact host mapping, preserve explicit selection where ambiguous and explain limited discovery. Never expose provider secrets to the browser.
3. **Read access.** Check zone and Worker reporting separately on failure. Reuse the encrypted credential by tenant-scoped reference, constrain the report to the selected resources and provide a read-only manual alternative. Approval for reporting cannot deploy resources, edit DNS, change Google collection or manage tokens.
4. **Lifecycle.** Recheck current account state before returning results. Test expired, removed, wrong-tenant, insufficient and changed credentials. Disconnecting reports preserves the infrastructure account. No silent fallback to another grant.
5. **Qualification.** Test with disposable credentials, run security, build and UI checks, then verify a pinned consumer rollout and rollback identity. Keep Google off and ShapBot at 0%. Record the extent of actual provider access separately. No package release or main merge.

Further integrations need their own credential compatibility and permission checks. Read-only analytics credentials cannot become deployment grants through this flow.

## Deployment permissions and upgrades · 31 December 2026

1. Show required deployment permissions, optional analytics and discovery reads, resource-specific needs and excluded privileges during Cloudflare setup. Preserve the native build handoff. Never import temporary CLI sessions, grant token-management rights or edit DNS as a side effect.
2. Give owners a setup path that reuses their imported account. Discover the project and verify reporting before enabling it. Require explicit consent and a confirmed deployment match. Keep setup usable if discovery or reporting fails.
3. Offer Review & upgrade permissions for existing installations, including empty inventories. Show capability evidence, distinguish missing access from outages, guide token edits or provider consent, and allow retesting without redeployment. Keep working grants in place on failure.
4. Use the same server probes for both paths. Check tenant isolation, rotation, expiry, least privilege, ambiguous resources, fallback, opt-out and safe retries. Qualify the dashboard, installer and pinned Worker. Record what needs real owner authorization separately. Keep Google off and ShapBot at 0%.
5. Extend the same review pattern to further providers when their own permissions and flows are qualified. No changes to unrelated connections or package releases.
