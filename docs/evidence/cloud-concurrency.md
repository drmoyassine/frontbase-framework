# Frontbase Cloud concurrent dashboard qualification

31 December 2026 · Follow-up to [project publishing](project-engine-publishing.md). This is a bounded authenticated API test on the live Cloud service. The previous signed-in master walkthrough covers the visual Builder path.

## Scope and decision

**Passed for the measured workload.** 1350 correct responses in 15.17 minutes at six simultaneous requests per wave. End-to-end p95 was 1132 ms and p99 was 1743 ms. The first six-wide pilot and the first light-load recovery missed the p95 target. Both repeats passed. Treat intermittent latency as a monitoring item.

- Target `app.frontbase.dev`, Cloud Worker `651b2de2-4cd5-4f79-8bb4-4484add2ebc3`, with the #102 fix for page reads and socket teardown. Qualification checkout `ea1e84b3`. The deployment and Hyperdrive cap of 10 were checked before, during and after the sustained stage. No infrastructure or runtime change was applied.
- One Windows client on Node 26.7, two disposable signed-in owners, separate workspaces and default projects, one starter homepage each. A width of six means three operations per owner dispatched together. Sessions were reused. No repeated login, mass signup, browser rendering, publish flood, multi-region traffic or customer accounts were part of this run.
- The acceptance goals for this check were zero unexpected responses or isolation failures, end-to-end p95 at most 2,500 ms and p99 at most 5,000 ms for the whole sustained stage, then a return to light load. These are engineering targets for the tested workload. They are not a customer SLA.
- One wave at a time, no redirects or retries, ten-second deadline per request. Stop at the first incomplete or incorrect wave, leakage, or wave over eight seconds. An overrun means a wave took longer than the target interval. The next wave waits for the prior one to finish.

## Results

Latency in milliseconds includes dispatch through response body read. Percentiles use nearest rank on individual requests, including expected 404s. Counts exclude provisioning, public probes, trace events and the two instrument calibration attempts. Writes are private saves. Every successful save must read back in the next wave.

| Stage | UTC start | Width × waves | Interval, ms | Save every N waves | Duration, s | Requests | Expected 404 | Writes | p50 | p95 | p99 | Max | Overruns | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| paired-baseline | 18:34:29 | 2 × 12 | 3000 | — | 34.3 | 24 | 2 | 0 | 760 | 1805 | 2207 | 2207 | 0 | Pass |
| four-pilot | 18:35:16 | 4 × 24 | 3000 | 10 | 71.0 | 96 | 6 | 4 | 814 | 2021 | 3666 | 3666 | 1 | Pass |
| six-pilot | 18:36:36 | 6 × 20 | 4000 | 10 | 78.5 | 120 | 10 | 2 | 991 | 3079 | 3714 | 5057 | 1 | Latency miss |
| six-repeat | 18:40:01 | 6 × 24 | 4000 | 11 | 93.4 | 144 | 10 | 4 | 623 | 1254 | 2130 | 2316 | 0 | Pass |
| sustained | 18:41:46 | 6 × 225 | 4050 | 19 | 910.1 | 1350 | 106 | 22 | 608 | 1132 | 1743 | 2425 | 0 | Pass |
| recovery | 18:57:20 | 2 × 22 | 3200 | 11 | 68.8 | 44 | 4 | 2 | 1150 | 2582 | 3650 | 3650 | 1 | Latency miss |
| recovery-repeat | 18:58:47 | 2 × 22 | 3200 | 11 | 67.7 | 44 | 4 | 2 | 575 | 1494 | 2243 | 2243 | 0 | Pass |

Across the 7 scored stages, all 1822 requests matched their expected status and body, including 142 denied reads. All 36 private saves read back correctly. There were no timeouts, 5xx responses or observed peer disclosures. Two of seven stages missed the latency goal despite returning correct results.

The initial calibration stopped twice. The first 12 requests exposed two incorrect expectations for the default managed engine. The next 18 exposed two incorrect expectations for the denial body. A new workspace includes one system engine with ID `local-edge`, and a peer page returns HTTP 404 with only `{"detail":"Page not found"}`. The runner now requires those values. The service did not change between attempts.

The first six-request pilot missed the latency target and remains in the record. The slowest response took 5,057 ms. In that pilot, 101 of 120 requests had tagged Worker traces, with 1,137 ms p95 and a maximum of 1,681 ms of Worker wall time. Three requests in one wave took about 3.7 seconds on the client even though the six matching wave events each lasted under 900 ms. This points to a delay outside measured Worker execution for at least that wave. Partial coverage and clock differences prevent attributing every delay. Repeating six-wide traffic at the same interval and on the same deployment brought p95 to 1,254 ms. The connection cap stayed at 10 throughout.

After about 24 seconds idle, the first two-wide recovery stage had a 2,582 ms p95. Its 44 tagged Worker events included a 3,081 ms page read, a 2,053 ms denied read and a 2,084 ms data-source lookup. Both reads of each pair came from isolated owners. The same 44-request sequence then passed at a 1,494 ms client p95 with a 926 ms Worker p95. Wall time includes waiting. The evidence does not identify the cause or establish that occasional slow responses are resolved.

### Sustained stage

Each third covered 75 waves and 450 requests. The successive p95 values were 1226, 1108, 1120 ms. The slowest 15-wave window had a p95 of 1977 ms. Average achieved throughput was 1.48 requests per second including the scheduled idle time.

| Operation | Count | p50, ms | p95, ms | p99, ms | Maximum, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Page list | 204 | 757 | 988 | 1367 | 2425 |
| Projects | 130 | 463 | 681 | 2027 | 2252 |
| Session identity | 130 | 261 | 644 | 1337 | 1948 |
| Pages inventory | 208 | 1047 | 1229 | 1871 | 2207 |
| Own page | 128 | 797 | 1018 | 1381 | 1839 |
| Engines | 106 | 749 | 960 | 1840 | 1853 |
| Workspace | 106 | 460 | 905 | 1436 | 1883 |
| Peer page denial | 106 | 379 | 670 | 1218 | 1684 |
| Data sources | 102 | 370 | 502 | 701 | 1520 |
| Variables | 108 | 366 | 465 | 613 | 703 |
| Private draft save | 22 | 585 | 754 | 873 | 873 |

The tagged Worker tail captured 1140 of 1350 requests (84.4%), all on version 651b2de2. Of these, 94 returned expected 404 responses. Worker wall time p95 was 949 ms and CPU p95 was 26 ms. Captured events showed no pool exhaustion, hung-response markers or exceptions. Trace coverage was partial. All request counts and acceptance scores come from the client.

## Isolation and cleanup

Owner-scoped identity, project, managed engine, page list, inventory, page contents, data sources and variables were checked against the freshly created workspaces. Only the two test owners targeted one another’s known starter page IDs. The expected 404 checks required a single generic error field. Readback used unique per-save markers. Anonymous GETs of both public starters before, during and after load showed no private markers. Normal and cache-busted requests returned 200 during and after the test before cleanup. The database independently confirmed both draft markers and neither in published snapshots.

Both logouts returned 200. The monitor and driver exited. After a cleanup confirmation expired, the second scoped transaction completed. It checked the exact test slugs, synthetic emails, creation window, ownership, private markers and expected counts. Follow-up checks found zero matching tenants, owners, auth identities, projects, pages, snapshots or other tenant-scoped records. Both root and cache-busted public requests returned 404 for each deleted workspace.

This check did not send mail, trigger payments, change DNS or provider settings, publish private edits, or modify Study in USA or the marketing site. The legacy sites without public snapshots were outside the fixture set.

## Repeating this check

1. Run `node --test scripts/cloud-concurrency.test.mjs` from the repo. The tests model all 225 waves with a simulated clock, including an independent draft store and a stale readback failure. They make no external requests.
2. With permission for the target deployment, create two new disposable workspaces with unique `qload`-prefixed slugs and corresponding `<slug>@example.com` owner accounts. Confirm no prior records, one default project and exactly one starter homepage in each. Save and read back a private Heading marked `Private QA <slug>`. Compare both anonymous pages with the public starter. Stop if any invariant differs.
3. Import `run` from [the runner](../../scripts/cloud-concurrency.mjs). Provide two records with `{ authorized: true, slug, email, name, page, mark }`, where name is the workspace name, page is its starter ID and mark is the verified private heading. Keep session cookies outside the reports. Supply a one-attempt `send(owner, path, body?, options?)` callback. It must use only that owner's session against the pinned origin, attach `X-Project-Id: default` outside auth routes, use GET or the specified PUT, enforce the timeout and return `{ status, ms, val }` with decoded JSON. Use one unique test header and filter Worker diagnostics by header and origin. Retain only status, path class, time, version and error classification.
4. Run the stage sizes above in order, inspecting each result. For the long stage use `{ title: 'sustained', width: 6, gapMs: 4050, rounds: 225, saveEvery: 19 }`. Keep the same owner objects as the runner updates their expected markers. The code defaults to no writes when `saveEvery` is absent. The checked-in runner also rejects malformed transports, peer names and invalid fixture identifiers. The live soak used the original probe and the two recovery stages used the checked-in runner. Offline replay with simulated responses and recorded timings matched operation order, statuses and scoring across all seven stages. Response bodies were not retained.
5. Verify anonymous snapshots again. Log out and remove only the test identities and workspaces after checking ownership, creation interval and synthetic draft markers. Verify the cleanup and stop the tagged monitor even if acceptance fails.

Local checks passed with pnpm 10.15.1 and one workspace package at a time. Both recursive check and build passed. Node passed all six concurrency tests, and the backend suites for Cloud projects, Cloud publication snapshots, project publishing and Pages workspace passed. All five Pages mutations were detected with green restored baselines. Local build work overlapped part of the sustained stage on the load client.

## Remaining scope

Keep the 10-connection cap. Watch session saturation, application errors, tail latency and project selection under the invitation pilot. On recurrence, pause expansion and correlate the failing request with Worker and database events before changing connection capacity. The [independent pilot and 72-hour observation](../plans/cloud-public-launch.md) remain separate. This test establishes neither maximum throughput nor readiness for a public traffic spike.
