# Traffic P1 qualification

## 1 January 2027 · Scope and acceptance

- PERF-4. Keep consumer-specific images and retired paths in the isolated deployment. Recheck the actual image, content type and canonical destination. Preserve genuine misses. Never infer a redirect from a similar slug. Reject writes, preview and authenticated API requests at the early path matcher.
- PERF-5. Two adjacent 24-hour Cloudflare windows ended at 08:00 UTC on 31 December and 1 January. The public host had 36,081 then 37,556 requests, 1,982 then 5,044 misses, 309 then 635 client closures and four then three 5xx. ShapBot claims were 13,592 then 14,161. The Worker across all its hosts recorded no resource exhaustion and averaged 8.15 then 7.41 downstream requests per success. These windows span multiple releases. Never average percentiles across versions.
- For the same 00:32–08:00 UTC interval on each day the active versions each have one success group. CPU p95 was 171.9 then 147.8 ms. Wall p95 was 5.63 then 4.20 seconds. There were 8,678 then 6,552 successes, 9.78 then 8.33 downstream calls per success and 114 then 234 client disconnects. These are observations before the P1 rollout. The traffic mix changed. The new version needs another full day before claiming improvement. Do not infer a cold isolate from a new client connection.
- INT-4. In Visitors & Users → Analytics → Intelligence, select All traffic and open Review policy & audit. Check one published path per language. Review the title, description, canonical destination, language links, share image and structured metadata signals. Only the existing tenant's anonymous indexable projection is read. The review neither activates the public feed nor tests indexing by any provider. Aggregate misses and crawler successes use the response language when available.
- INT-5. Each public fact includes its canonical source, locale and read time. Require a matching canonical URL on the granted origin. Re-read publication state and enforce revocation. A read timestamp gives no assurance of the date of the last edit. Keep public discovery off on the consumer.
- INT-6. Under Conversions, measure confirmed wins divided by retained, linked, separately consented submissions per first source. Suppress rates for partial reports. Do not join anonymous crawler data to individual outcomes or treat workflow completion as a win.
- Google. No managed client or reporting relay bindings on either production Worker at preflight. Use the [operator flow](../guides/provider-oauth.md#google-reporting-in-connected-accounts) with the registered dashboard callback, a read-only grant and explicit property selection. Test reports, reconnect and revocation with an authorized account. Keep collection, tag loading and live lead tests off.

## Local evidence

The traffic operations, attribution, visitor traffic and live layout serving tests passed. Fixtures covered changed metadata, canonical mismatch, disabled sources, tenant and role boundaries, repeated submissions, erasure, English and Arabic rendering and fresh tickets. The Traffic and GoogleReporting dashboard suites passed 26/26 after correcting form path extraction. The independent URL policy passed 5/5. No visitor credentials, form values or raw traffic logs are part of this record.

## Deployment · 1 January 2027

[PR #107](https://github.com/drmoyassine/frontbase-framework/pull/107) merged at `72ac6df7`. The merge tree matched `5d010909`. [All 14 PR jobs passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/53112824139) and [main passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/53114601426). Both serial workspace builds and type checks passed. All eleven package sizes passed. Conformance measured 252 of 334, with 31 external exclusions, 50 expected refusals, one fixture blocker and no violations or unreachable operations. The four fixture and nine HTTP mutation tests, four Google suites and nine live layout suites passed. The pin repeated 26/26 dashboard tests with unchanged timeouts after a navigation test exceeded five seconds during concurrent builds.

| Host | Live | Previous |
| --- | --- | --- |
| Study in USA | Worker 250, `f484634e`, isolated source `83cb3ef` | Worker 249, `18600f2c` |
| Frontbase Cloud | Worker 88, `4fc4e611` | Worker 87, `60ecfd23` |
| VPS | EasyPanel `cmycqw2p0009w07nw3ihh6c1n` | `cmycax0t6008v07nwf27r635y` |

Both Workers were staged at zero traffic. Ten consumer modules and two Cloud modules matched their local builds. The respective 23 and 19 binding definitions were preserved. Cloud passed five community host tests and 29 smoke checks. Live Cloud and VPS dashboard entries matched local bytes, health and service worker requests succeeded and five anonymous API requests per host were denied. Authenticated Cloud and VPS journeys were not repeated.

The independent consumer passed 14 bilingual pages, 20 controls, five verified image redirects, two retired-script misses, the unresolved application path and protected endpoints. Two runs of 12 program requests checked fresh tickets without submissions. Repeat median time to headers was 604 ms English and 1,009 ms Arabic before, then 256 ms and 346 ms after. The edge location changed from Cairo to Zurich, so these small samples do not establish a speedup. All seven historical 5xx samples from the two baseline windows returned 200 on recheck with the correct canonical. The original failure cause is unresolved.

The authenticated consumer dashboard returned the correct apex canonical and both language links for each homepage and refused the known missing path. CRM attribution remains off. No leads, mail, bookings, Google collection or public discovery were enabled. ShapBot stays at 0%.

### Open verification

1. Compare the first full day from 1 January 08:44 UTC after the reporting delay on 2 January at 08:59 UTC. The private comparison excludes the cutover minute. Preserve per-version percentiles, crawler mix and application error counts. Do not present post-release targets as achieved yet.
2. The authenticated dashboard showed Cloudflare reporting required reconnection before and after promotion. Its saved source is separate from the working operator CLI. Review the linked grant without creating a duplicate. Google reports were disconnected and managed sign-in unavailable. An approved web client and operator consent remain necessary.
3. Recheck the consented rate after real opt-ins and confirmed outcomes become available. Keep delivery tests and automatic public changes separate.
