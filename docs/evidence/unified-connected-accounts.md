# Unified Connected Accounts verification

31 December 2026 · Framework review branch `codex/visitors-users`, source 3e1de9dc48. Isolated consumer source b255cb1250. The nine changed source and test blobs matched across the two commits.

## What to use

Open **Settings → Connected Accounts**. Use **Analytics settings** beside an active Cloudflare provider, or open **Analytics connections**. Choose **Connected account → Find sites and Workers**. Confirm the account, zone, hostname and Worker. **Check and connect** tests reporting before saving. Disconnecting removes the report grant independently of the provider.

- Discovery lists resources visible to the current provider. A single exact apex route can suggest a Worker. A missing listing permission does not necessarily prevent reporting. Use manual resource entry for restricted or partial inventories.
- Reports require account and zone analytics read access. **Permissions and reconnection** links to Cloudflare token management and the existing provider dialog. OAuth uses the host's configured scopes. Frontbase does not edit token permissions. A separate **Read-only token** remains available.
- The server references the tenant's existing encrypted provider configuration. It reads the active credential again for each report, checks for changes in flight and bypasses the shared report cache for linked connections. A disconnected provider cannot silently switch to another account.

## Reproduction

On the isolated pin with dependencies installed, run the following serially. The browser test launches a disposable loopback instance and a Chromium profile. It signs in locally and uses synthetic discovery and grant responses. The server tests exercise the actual API and encrypted store with simulated provider responses.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
node packages/backend/test/connected-cloudflare.mjs
node packages/backend/test/traffic-reports.mjs
node packages/backend/test/visitor-traffic.mjs
node examples/cf-full/test/traffic-outcomes-d1.mjs
node examples/cf-full/test/traffic-consent.mjs
node examples/cf-full/test/connected-accounts-ui.mjs
pnpm --filter @frontbase/console exec vitest run src/components/dashboard/Traffic.test.tsx src/components/dashboard/AgentsDashboard.test.tsx src/components/dashboard/settings/shared/ConnectProviderDialog.test.tsx --maxWorkers=1 --testTimeout=30000
pnpm --filter @frontbase/backend conformance
pnpm --filter @frontbase/backend test:provider-oauth
pnpm --filter @frontbase/backend test:http-policy-mutation
pnpm --filter @frontbase/backend test:conformance-fixtures
```

Workspace checks and build passed. After the disconnect and dashboard fixes, console checks and builds, the example Worker build, and a focused TypeScript check of all four changed dashboard files passed. All 19 dashboard tests passed. The browser run covered fallback, route suggestion, token-free linking, disconnect, reconnect dialog and a 390 px viewport. Earlier runs exposed retained form state after disconnect and an unrelated panel reference in AI Agents. Both were corrected before rollout.

Provider, tenant, rotation, revocation, report, consent, visitor and D1 tests passed. The D1 concurrency case recorded 16 of 16 simulated ShapBot requests with zero throttled. Conformance measured 252 of 334 operations with zero violations, 31 external-disabled, 50 expected refusals and one blocked fixture. Security checks detected all 16 OAuth, nine HTTP and four conformance fixture mutations and restored the test inputs.

## Live verification

The isolated consumer promoted Worker 245 through a zero-traffic stage. The previous Worker 244 remains the rollback reference. Post-rollout checks verified 23 bindings, both public origins, 14 English and Arabic page responses, 20 additional controls and a 401 response to anonymous resource discovery at each origin. An authenticated dashboard check showed the new Cloudflare connection dialog and read-only fallback. No active project Cloudflare account was listed. The production reporting grant remains unconfigured. Once an account is authorized, check and connect the intended site and Worker, then verify a live report in Visitors & Users.

The operator's read-only probe used an in-memory CLI session for live resource discovery and reporting. No CLI credential was persisted in Frontbase. This probe alone cannot establish that a separately stored project credential can read analytics. Google collection remained off and ShapBot throttling remained at 0%. No live form submissions or permission changes. No npm publication or merge to main.
