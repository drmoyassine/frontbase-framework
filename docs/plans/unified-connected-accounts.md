# Unified Connected Accounts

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
