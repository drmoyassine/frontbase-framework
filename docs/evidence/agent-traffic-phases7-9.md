# Traffic intelligence · Phases 7–9

31 December 2026 · Framework review branch. The consumer runs an isolated pin. This evidence does not change edition or package release status.

## 7 · Compare independent sources

Visitors & Users → Analytics → Providers shows connection state. The Cloudflare report identifies the selected host and script, sums returned status groups including 5xx and flags missing coverage. Edge estimates, script timings, native layouts and consented visits have different scopes. Never add them together. An empty or unavailable response cannot establish absence of errors. A crawler name is a user-agent claim. Excluding recognized crawlers still includes unidentified automation.

The signed-in dashboard and a separate read-only operator query were exercised independently. The latter saw 13,592 ShapBot claims and two responses each with status 500 and 503 in a rolling day. That observation does not attribute those failures to a bot, Worker CPU or a particular route. No operator credential was copied to a project. The signed-in Providers screen on the new deployment still showed Cloudflare disconnected. Loading the selected source returned connection instructions. A dedicated read-only analytics token restricted to the zone and Worker account is still needed in Settings → Connected Accounts → Analytics connections. A live project report and its reconciliation with native counts remain open.

## 8 · Attribute opted-in outcomes

- Enable consented visits and CRM attribution in the project policy only after review. Visitors must separately opt in to linking. A matching credit and visit cookie, tenant-scoped digest, eligible retained visit, durable inquiry receipt and matching creation time are required. Refusal, DNT and GPC suppress new credit. Count the first retained eligible channel. Turning the project attribution policy off removes links.
- In Conversions confirm a verified milestone using the receipt. The same-origin authenticated admin request is `POST /api/visitors/outcomes` with `{"submissionId":"<receipt>","outcome":{"stage":"qualified"}}` or `{"submissionId":"<receipt>","outcome":{"stage":"won","currency":"USD","amountMinor":1099}}`. A won outcome is terminal. Repeating the same confirmation has no additional effect. Conflicting updates are rejected.
- This is an administrator attestation. No third-party CRM polling, sale inference from workflow completion, or upload of identifiable leads to Google. Amounts stay in minor units by currency. At most 1,000 retained submissions are summarized with an incomplete indicator above that bound. Reporting uses submission cohorts.
- Added optional new/returning and channel-by-device breakdowns against the [GA4 reporting schema](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema). Provider and consent tests use controlled responses. Google collection and reports stayed disconnected on the consumer.

## 9 · Bound execution and external reads

Analytics → Intelligence → Review policy & audit can check a missing path and its destination without changing routing. A separately armed policy applies to one HTTPS origin, exact missing path and public canonical target. It only redirects anonymous GET requests without cookies, authorization or query. A restored page wins. Threshold 1–100, cap 1–250, duration 1–168 hours. The destination is checked again on use. An atomic revision claim prevents exceeding the cap. Only a private, non-cacheable 302 is served. Remove the redirect or stop automation. Clearing reviews also clears the queue. This does not edit the publication, DNS or crawler policy.

AI Agents → Agent discovery & public sources supports separate authenticated read grants. Each publication rotates the bearer key. Use a new UUID in `Idempotency-Key` on each POST to `/api/frontagent/discovery/lookup`.

- `{"path":"/","compareWith":"/ar/","fields":["title"]}` requires comparison enabled and two approved sources. A missing source withholds both results.
- `{"path":"/catalog/","recordId":"abc12345"}` requires a separately approved list component with existing anonymous viewed-record coverage. Approval tests a public sample ID without persisting that sample in the policy. Each read requires current publication, matching path, component, language and ID. Up to eight approved columns, 8 KiB of fields. Missing permissions withhold the row. No arbitrary queries, private records, writes or general task delegation.

## Verification

Code revisions `3f85d42e` and `c225bbe5` on `codex/visitors-users`. Tested on matching pin source. The release went through these checks in sequence.

1. Recursive workspace type checks and builds, serialized for memory. Rebuilt affected packages and the full Worker after refinements. The environment used Node 26.7.0 with an engine warning for the Node 22 example. No Vercel deployment or package release.
2. API conformance measured 252 of 334, zero violations. The balance was 31 disabled external operations, 50 expected refusals and one blocked fixture. Four strict fixture mutations, sixteen OAuth mutations and nine HTTP/dispatch mutations were caught and restored.
3. Traffic attribution, operations, provider, consent, traffic, published inquiry and live-layout suites. Cases included competing sources, concurrent claims, key rotation, stop and rollback, English and Arabic record projections and cross-tenant denial. The two console suites passed 13/13. Disposable browser checks covered saved policy, simulation, clearing, denied redirect, unavailable connection and mobile defaults.
4. Cloudflare D1 emulation rejected the original combined LIKE pattern even though ordinary SQLite passed. The zero-traffic build was withheld. Split exact visitor matching from the constant consent predicate. Tested the replacement with separate D1 databases and a disposable signed-in administrator. All 16 claimed ShapBot requests were counted, none throttled and no visit IDs created. Tested a revision race and single credit for a repeated won confirmation, then erased the visit and observed an empty outcome report. Reproduce from the repo root after build with `node examples/cf-full/test/traffic-outcomes-d1.mjs`. This uses a synthetic local receipt and blocks outbound requests.

Worker 244 at 100% with 242 retained for rollback. The unused 243 received no traffic. All 23 bindings matched. The production checks passed for 14 bilingual pages, 20 route and access probes, shell and asset hashes on both hosts, protected admin reports, disabled discovery and absence of Google tags. The authenticated dashboard showed the new provider options, disconnected GA4 and Search Console, attribution off, ShapBot monitoring at 0% and observation only. Simulating returned zero eligible reviews. No production submissions, permissions, tags, redirects or external communications were activated.

Two further English and Arabic metadata runs passed for 20 HTML responses. Median client time to headers was 984.5 ms through CAI. The prior 30-response sample via LHR was 510.5 ms. Different edge locations and times prevent attributing the change to the release. Recheck matched locations and time windows before tuning.

## Remaining qualification

Use an isolated consented project for a real CRM receipt and owner-enabled record grant before making either active on a customer site. Qualify each Google property independently if connected. Wider automatic actions, broader delegation, CRM-specific adapters and additional event mappings require separate evidence.
