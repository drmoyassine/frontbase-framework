# Integrated release and next work

1 January 2027 · [P1 verification](../evidence/traffic-p1.md). Private page audits, localized discovery evidence and consented win rates implemented. Production qualification, client registration and Google consent tracked separately.

## Release record

[PR #105](https://github.com/drmoyassine/frontbase-framework/pull/105) reconciled Visitors & Users, site branding, team invitations, analytics, public serving and Connected Accounts with Cloud publishing and FrontAgent on main. The integrated application source is `9c03d186`. The final test-only follow-up `c700c347` updated the two-customer browser journey to use Visitors & Users → Team and assert the legacy settings redirect. PR #105 merged at `84e93b25`. [Pull request checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/53065728169) · [Main checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/53067750070).

| Instance | Active revision | Rollback |
| --- | --- | --- |
| Study in USA | Worker 249, `18600f2c`, independent pin `e4928c0` with the private calendar correction | Worker 248, `bceb79fb` |
| Frontbase Cloud | Worker 87, `60ecfd23` | Worker 85, `651b2de2` |
| VPS | EasyPanel action `cmycax0t6008v07nwf27r635y` | EasyPanel action `cmy94jmrg007h07pdgq0u2nbf` |

Study in USA receives selected and tested changes independently. No direct link to main or future agent experiments. The January 1 check covered 14 bilingual page responses, 20 additional controls, both admin bundles, the corrected Arabic inquiry copyright, static assets and anonymous denial. Google loaders stayed off and ShapBot throttling stayed at 0%. No submission was made. The old inbound mail route was left alone.

Cloud was staged with zero traffic. Version 86 was superseded before promotion so the console would use the canonical asset stamp. Version 87 matched both local Worker modules, all 19 binding definitions, handlers and runtime settings before promotion. The release used the final application sources. Only the browser journey test changed between staging and the PR head. The Cloud dashboard entry matched the staged bytes. The VPS uses the main branch of the framework repository and the existing visitor-host Compose service. Both hosts passed health, service worker, dashboard, anonymous access denial and reporting UI bundle probes. No provider registration, DNS, billing or inbound routing change was requested.

## Evidence and limits

- [Scope and local tests](../evidence/serving-traffic-google.md). Parallel source development was followed by a serial workspace build and check. The integration reran OAuth, relay, reporting, rendering, HTTP policy, mutation and conformance tests. The local gate reached all 334 operations. The Cloud smoke exercised 29 cases. The two-tenant Chromium journey with local providers passed in 10.4 seconds. The hosted customer test was skipped. Production checks were anonymous. No production Google consent, remote resource creation, authenticated multi-tenant exercise, npm publication or hosted Vercel deployment was included.
- CI first caught a Vercel asset stamp difference caused by a local CRLF copy of a console input. A new failure-only artifact allowed comparison to the neutral function. Normalizing the working files to their Git bytes reproduced it locally. The edge-core archive then exceeded its compression limit by 786 bytes. Reusing the Builder's separate declaration and JS emit steps retained type documentation and source maps. Local packed size dropped from 517,231 to 477,094 bytes against the unchanged 516,445 limit. All 11 archive budgets passed.
- Study in USA's same 14 URLs had a median first-byte time of 818.5 ms on 248 and 581.5 ms on 249. Four responses at or above one second fell to zero. This pair of single runs has different cache and load conditions. From 00:30:30 to 00:36:38 UTC, January 1, the first Worker sample showed 62 successful requests and 704 subrequests, CPU p95 177.864 ms, wall p95 3,734.216 ms and no recorded resource failures. The separate apex estimate had 59 requests, seven 404s, zero 429s and zero 503s. These aggregates cannot attribute CPU to a particular URL or prove sustained gains.

Two comparable-duration windows outside the deployment checks give an early signal. These are estimates on different traffic mixes.

| January 1 UTC | Successful Worker calls | Subrequests per success | CPU p95 | Wall p95 | Apex 404s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before, 00:03–00:23 | 236 | 12.45 | 192.6 ms | 6.68 s | 6 of 240 |
| After, 00:31–00:51 | 176 | 10.60 | 177.9 ms | 4.52 s | 13 of 177 |

Each interval had one client disconnect. Neither had recorded resource failures, apex 429s or apex 503s. Twelve of the later 404s lacked a trailing slash. This alone does not establish that a redirect is correct.

## Priority order

1. **PERF-4 and PERF-5.** Sample the missing paths, repair only verified targets and retain genuine 404s. Compare representative cold and warm English and Arabic pages, report traffic mix, subrequests, p95 and failures over matched 24-hour windows. Keep the [original targets](serving-and-traffic-qualification.md) open. Verify fresh public data, tenant boundaries and per-response tickets before expanding reuse.
2. **Google reporting activation.** Register a web client for the correct dashboard origin or enroll an installation in the optional relay. Follow the [operator guide](../guides/provider-oauth.md#google-reporting-in-connected-accounts). Test read-only consent, resource selection, report access, reconnect and revocation. Only create missing resources with explicit permission. Google tagging and collection require a separate privacy decision. Preserve Cloudflare reporting.
3. **INT-4–6 and Module 12.** Prioritize broken routes and localized SEO, test the freshness and provenance of facts for agent retrieval, then measure consented conversion attribution. Keep anonymous discovery disabled on Study in USA until explicitly enabled. Review recommendations privately before any public action. Do not infer unique people, verified crawler identity or citations from request headers.
4. **Onboarding and application acceptance.** Check authenticated dashboard updates across the three hosts. Finish TM-5/6 separately. Use controlled recipients and explicit approval for live delivery, booking and CRM tests. Keep inbound mail unchanged.
5. **Independent product work.** Keep the [Cloud launch review](../evidence/cloud-launch-review.md), [FrontAgent research](frontagent-modules-9-11.md), [agent interoperability](frontagent-module-12.md), physical mobile, hosted adapter qualification and the next npm release on their own gates. A successful deployment does not close them.
