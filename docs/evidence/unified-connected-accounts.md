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

## Initial deployment and existing permissions · 31 December 2026

The 12 implementation and test files match across framework review commit `cde9dd28` and isolated pin `432ab92`. See the [provider setup guide](../guides/provider-oauth.md). Native imported IDs previously failed reporting validation. Both the scoped import format and ordinary connections now work with the same reporting checks.

- The hosted Cloudflare wizard presents required deployment rights, optional service permissions and recommended analytics reads. Owner opt-in hands off a hostname and a 30-minute expiry in the same tab. A URL alone, an expired handoff or a reload cannot replay the opt-in. The server only inserts a missing reporting grant after checking one imported provider, exact route, Worker identity and report access. Other deployments remain usable when automatic linking is unavailable.
- Existing sites can review current or proposed reporting access, including dedicated grants. Read probes cover account and zone analytics, with discovery warnings, retry guidance, provider-managed token edits and reconnection. Frontbase neither edits Cloudflare permissions nor adds scopes outside an authorized client registration. No DNS changes, write-permission tests, provider token creation or CLI credential imports.
- Repeated the serial workspace checks and builds, direct TypeScript diagnostics on four changed UI files, backend reporting and visitor tests, D1, consent, OAuth, HTTP and compatibility suites from the earlier checkpoint. The same conformance coverage limits apply. All 27 console cases passed with `src/components/dashboard/SettingsPanel.redirect.test.tsx` added to the previous Vitest command. The expanded browser test passed on the local signed-in instance. The new API tests use an actual encrypted import with simulated credentials and provider responses, including cross-tenant and role denials, conflicting routes, incorrect workers.dev subdomains, outage, denied access and preserving existing grants.
- Installer and mutation suites passed. Reproduce with `node scripts/test-NAME.mjs` for each of `native-build-handoff`, `native-build-handoff-mutation`, `hosted-administrator`, `native-activation`, `hosted-single-activation`, `hosted-setup-handoff`, `native-handoff-routing`, `native-handoff-routing-mutation`, `deployment-setup` and `deployment-setup-mutation`.
- A disposable in-memory project used synthetic encrypted credentials and a test transport that authorized Cloudflare reads in memory. Both analytics probes returned Verified and the deployment matched the live account, zone and Worker. Automatic setup created the grant only in the disposable database. No real new installation or OAuth consent was performed.
- Worker 246 promoted after staging at zero traffic. Both origins verified, 14 English and Arabic pages, 20 controls, 23 bindings, anonymous setup and review refused. The signed-in dashboard showed no active Cloudflare connection. Permission guidance and the Connect to Cloudflare dialog opened, and cancellation preserved the unlinked state. Owner consent remains outstanding. Google off, ShapBot at 0%, no live submissions or credentials changed.

## Reporting consent repair · 31 December 2026

Both saved entries found the same account, site and Worker. Both passed the account probe and failed the selected zone probe. An independent deployment-session check passed the same zone query. The list also reused five-minute cached results on OAuth return.

- Confirmed the two scope IDs from Cloudflare's catalog. The verified public client went from eight to ten scopes. Both new permissions are optional. A staged relay preserved the three code modules and runtime. Only the scope string changed among 15 bindings. After promotion, the deployment readback matched and the public health response advertised Cloudflare. This does not renew a user's existing permissions.
- Framework source `70f7a7c1` with test follow-up `a34a4f94` matched the isolated source `0042a0c` with follow-up `b8c86f9`. The generated Vercel artifact was excluded from the Worker rollout. The SQL-backed OAuth flow retains distinct random provider IDs, serializes first-time adds by tenant and refuses a repeated add for the saved primary identity. Explicit reconnect requires a matching account and compares the stored configuration before updating. Existing entries were preserved.
- Serial workspace checks and build passed. The runner used Node 26.7.0 and reported a Node 22 engine warning for the Worker example. The four Vitest files above passed 28/28. The signed-in Chromium fixture verified the correct saved ID on return with two identical names, refresh, route detection, one-shot consent and mobile layout. Provider and traffic suites, D1 and consent passed. Provider mutation coverage expanded to 19 cases. A relay test originally conflated duplicate rejection with ownership refusal. Retesting with an explicit reconnect detected the missing ownership guard. The relay suite (`pnpm test:provider-oauth-relay`) passed including 26 relay mutations, as did nine HTTP faults and four compatibility fixture mutations. Compatibility measured 252/334 with zero violations, 31 external-disabled, 50 expected refusals and one blocked fixture.
- Worker 247 was staged and promoted to 100% with 23 bindings. Both origins passed the asset and anonymous API checks, 14 bilingual page checks and 20 production controls passed. Google remained off and ShapBot at 0%. The signed-in dashboard distinguished both saved connections and showed the reconnect dialog for the selected one. Before renewed consent, the account check passed and the selected zone check still failed. Owner consent, the post-return check and a linked report remain outstanding.

## Account capabilities and OAuth recovery · 31 December 2026

- A production OAuth attempt began at 18:41 UTC. The three callback completions at 18:54 returned 403 after the ten-minute session window. Fresh consent at 19:50 returned 200 on both finish and ticket redemption. Both analytics probes passed and the selected connection was linked to its production site and Worker before the dashboard rollout.
- Cloudflare identity groups use a local record key scoped to the returned tenant list. Separate credentials and dependent resources remain intact. Only known scope labels from saved OAuth metadata are shown. Infrastructure shortcuts open service areas. They do not test mutation rights. Only the reporting owner can manage its link from a provider card. Read-only credentials and Google reporting retain independent workflows.
- Tested identical source on the installed isolated worktree. The review worktree had no installed dependencies. Serial recursive checks and build passed, followed by a new console check, build and Worker restage after accessibility fixes. Node 26.7.0 produced an engine warning on the Node 22 example. Excluded generated Vercel output. No Vercel rollout or package release.
- Five console suites passed 33/33. Corrected tooltip context in the test fixture and separated accessible action labels. Isolated Chromium verified sign-in, anonymous refusal, saved-account targeting, report-only selection, Google form isolation, removal protection, and layout at 390 and 1440 px with simulated provider responses. Additional API checks covered same account, other tenant, allowlisted scope hints and redaction.
- Both callback modes passed 22 cases including cancellation, expiry, missing input, stale credentials, untrusted redirects and interrupted responses. Provider, reporting, traffic, D1, consent and relay suites passed, including 19 OAuth, 12 receiver, 26 relay and 15 Vercel fault injections. HTTP policy and compatibility fixture mutations passed. Compatibility measured 252/334 with zero violations, 31 external integrations disabled, 50 expected refusals and one blocked fixture.
- Staged the new public callback and timing notice on the existing Frontbase relay. All 15 bindings, runtime and two other modules were retained. Confirmed the live callback matched the tested bytes, was served with no-store, and relay health advertised Cloudflare. The timeout remained ten minutes. No additional consent or deliberate live failure was requested.
- Promoted pinned Worker 248 to 100% with 23 bindings. Verified both origins, anonymous API refusals, 14 bilingual pages and 20 production controls. The signed-in dashboard grouped two saved connections, kept reporting on the selected one and verified both Zone and Account Analytics Read. Visitors & Users loaded a live seven-day Cloudflare report at 20:12 UTC. GA4 and Search Console remained disconnected, Google tracking off and ShapBot throttling at 0%. No live form submissions.
