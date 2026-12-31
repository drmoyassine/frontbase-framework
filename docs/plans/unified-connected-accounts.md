# Unified Connected Accounts

2026-12-31 · [Unified Connected Accounts](../evidence/unified-connected-accounts.md) · Cloudflare account reuse and resource selection verified on isolated pin 245. No active project account was available for a live reporting grant.

31 December 2026 · Approved scope. Connect once, then explicitly authorize a supported use. The first cross-module integration is Cloudflare Infrastructure → Analytics. Existing Google, manual reporting and other provider workflows remain independent.

1. **Account inventory.** Offer active Cloudflare connections in Connected Accounts. Support starting a new connection and reauthorizing an existing one through the provider flow when offered. Do not import a workstation session or alter token permissions in the background.
2. **Resource selection.** Discover accounts, zones, host and Worker candidates on the server. Prefer an exact host mapping, preserve explicit selection where ambiguous and explain limited discovery. Never expose provider secrets to the browser.
3. **Read access.** Check zone and Worker reporting separately on failure. Reuse the encrypted credential by tenant-scoped reference, constrain the report to the selected resources and provide a read-only manual alternative. Approval for reporting cannot deploy resources, edit DNS, change Google collection or manage tokens.
4. **Lifecycle.** Recheck current account state before returning results. Test expired, removed, wrong-tenant, insufficient and changed credentials. Disconnecting reports preserves the infrastructure account. No silent fallback to another grant.
5. **Qualification.** Test with disposable credentials, run security, build and UI checks, then verify a pinned consumer rollout and rollback identity. Keep Google off and ShapBot at 0%. Record the extent of actual provider access separately. No package release or main merge.

Further integrations need their own credential compatibility and permission checks. Read-only analytics credentials cannot become deployment grants through this flow.
