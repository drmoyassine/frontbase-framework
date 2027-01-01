# Serving, traffic and Google reporting · Isolated checks

The framework review branch and isolated consumer pin contain the same source changes in these commits. No live accounts, resources, DNS, deployments, tracking, delivery or traffic policy were changed. Google remains off and ShapBot stays at 0%.

| Work | Framework | Isolated pin |
| --- | --- | --- |
| PERF-1–3 | 0f757f04 | e65b367 |
| INT-1–3 | 8ad5d4b7 | e67c08e |
| CA-1–6 | 0efc91c7 | e4928c0 |

## Serving and intelligence

- Public rendering can emit bounded template and language samples to an optional host observer. Timings measure elapsed work. Fetch attempts are calls through the injected adapter. Neither represents provider CPU or a complete edge subrequest count. Host telemetry collection is still pending.
- Batched policy and publication reads, per-request schema, form choice and translation reuse avoid redundant work. Private HTML and signed tickets stay request-specific. Cold and warm fixtures check reads, fresh settings, failure recovery, edited data and tenant boundaries. Identical form retries retain the original idempotent response. Conflicting or obsolete submissions are refused.
- Native reports separate declared crawlers, suspected automation, diagnostic clients, likely human requests and unclassified requests. Crawler purposes distinguish training, search, user retrieval and mixed or unknown claims. These signals neither verify identity nor count unique visitors. Cloudflare group limits and partial replies remain visible. Historical aggregate rows cannot be reclassified from discarded user agents.
- No production improvement is claimed. Compare matched cold and warm English and Arabic route samples after a separately authorized rollout, with provider failures, CPU, wall time and downstream requests tracked separately.

## Google reporting

[Operator instructions](../guides/provider-oauth.md#google-reporting-in-connected-accounts) cover host configuration and [relay registration](../../examples/oauth-relay/README.md#optional-google-reporting-relay). The Analytics panel and Connected Accounts use one catalog. No Google Sheets permission is reused.

The local harness runs the API and relay with disposable SQLite stores and simulated Google responses. It exercises direct web credentials, server-managed sign-in, relay exchange, expiry, denial, cross-tenant and cross-user returns, stale callbacks, link verification, read-only refresh rotation and revocation. The fixture observes one property creation for two concurrent requests with the same revision (200 and 409). Web stream and site addition each dispatch once. Temporary edit access cannot save a reporting connection. Ownership remains a Google check.

## Verification


All commands below passed against the isolated pin. The framework commits carry the same changed source and tests.

- `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build`. The generated Vercel function matched the local build output and was excluded from the commits. Rebuild and qualify it on the release platform before a Vercel rollout.
- Console Vitest with one worker, 30/30 across GoogleReporting (13), Traffic (11) and AccountCapabilities (6).
- `pnpm test:provider-oauth` including 19 mutation checks and `pnpm test:provider-oauth-relay` including explicit receiver enrollment and incomplete configuration.
- In packages/backend, `pnpm test:google-reporting` (four suites), `pnpm test:live-layout` (nine suites), `pnpm test:http-policy-mutation`, `pnpm test:conformance-fixtures` (4/4) and `pnpm conformance` (334 operations, zero unreachable).
- In packages/backend/test, ran visitor-traffic, connected-cloudflare, traffic-attribution, traffic-operations and providers-cloudflare individually with Node. All passed.

Remaining qualification requires a registered Google client or enrolled relay, a deployed dashboard on the registered origin, consent and real report checks. Browser layout and live Google API writes were not tested. Keep collection off until separately configured. No tracked production bundle was published.
